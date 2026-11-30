import assert from 'node:assert/strict'
import test from 'node:test'
import { promotePlatformAdmin } from '../src/scripts/promotePlatformAdmin.js'

function createHarness(options = {}) {
  const state = {
    queries: [],
    transactions: [],
    events: [],
    logs: [],
    cleanupErrors: [],
    closePoolCalls: 0,
  }
  const connection = {
    async query(sql, values = []) {
      state.queries.push({ sql, values })
      if (sql.includes('FROM admin_users')) {
        const admins = options.adminRecords ?? [{
          id: '7201',
          email: 'admin@example.com',
          company_id: '43',
          role: 'owner',
          is_active: true,
        }]
        return [
          admins.filter((admin) => admin.email === values[0] && admin.is_active === true),
          [],
        ]
      }
      if (sql.startsWith('UPDATE admin_users')) return [{ affectedRows: 1 }, []]
      if (sql.includes('INSERT INTO admin_audit_logs')) {
        if (options.auditError) throw options.auditError
        return [{ affectedRows: 1 }, []]
      }
      throw new Error(`Unexpected SQL in test: ${sql}`)
    },
    async beginTransaction() {
      state.transactions.push('begin')
    },
    async commit() {
      state.transactions.push('commit')
    },
    async rollback() {
      state.transactions.push('rollback')
    },
    release() {
      state.events.push('connection release')
    },
  }
  const pool = {
    async getConnection() {
      state.events.push('get connection')
      return connection
    },
  }

  return {
    state,
    async run(email = ' ADMIN@EXAMPLE.COM ') {
      return promotePlatformAdmin(email, {
        pool,
        async closePool() {
          state.closePoolCalls += 1
          state.events.push('pool close')
          if (options.closePoolError) throw options.closePoolError
        },
        logger: {
          log(message) {
            state.logs.push(message)
          },
          error(message, error) {
            state.cleanupErrors.push({ message, error })
          },
        },
      })
    },
  }
}

test('promotes an existing administrator and audits the original company ID', async () => {
  const mock = createHarness()
  await mock.run()

  const select = mock.state.queries.find(({ sql }) => sql.includes('FROM admin_users'))
  const update = mock.state.queries.find(({ sql }) => sql.startsWith('UPDATE admin_users'))
  const audit = mock.state.queries.find(({ sql }) => sql.includes('INSERT INTO admin_audit_logs'))
  assert.match(select.sql, /WHERE email = \$1 AND is_active = TRUE LIMIT 1 FOR UPDATE/)
  assert.deepEqual(select.values, ['admin@example.com'])
  assert.equal(update.sql, "UPDATE admin_users SET role = 'platform_admin', company_id = NULL WHERE id = $1")
  assert.deepEqual(update.values, ['7201'])
  assert.match(audit.sql, /VALUES \(\$1, \$2, 'admin\.promoted\.platform', 'admin_user', \$3, '\{\}'::jsonb\)/)
  assert.deepEqual(audit.values, ['7201', '43', '7201'])
  assert.deepEqual(mock.state.transactions, ['begin', 'commit'])
  assert.deepEqual(mock.state.logs, [
    'Promoted the existing administrator account admin@example.com to platform administrator.',
  ])
  assert.ok(mock.state.events.indexOf('connection release') < mock.state.events.indexOf('pool close'))
  assert.equal(mock.state.closePoolCalls, 1)
  for (const { sql } of mock.state.queries) {
    assert.doesNotMatch(sql, /\?|JSON_OBJECT/)
  }
})

test('missing or inactive administrator is rejected and rolled back', async (t) => {
  const cases = [
    ['missing', []],
    ['inactive', [{
      id: '7201',
      email: 'admin@example.com',
      company_id: '43',
      role: 'owner',
      is_active: false,
    }]],
  ]
  for (const [stateName, adminRecords] of cases) {
    await t.test(stateName, async () => {
      const mock = createHarness({ adminRecords })
      await assert.rejects(mock.run(), /No active administrator account matched that email/)

      const select = mock.state.queries.find(({ sql }) => sql.includes('FROM admin_users'))
      assert.match(select.sql, /is_active = TRUE/)
      assert.deepEqual(mock.state.transactions, ['begin', 'rollback'])
      assert.equal(mock.state.queries.some(({ sql }) => sql.includes('INSERT INTO admin_audit_logs')), false)
      assert.ok(mock.state.events.includes('connection release'))
      assert.equal(mock.state.closePoolCalls, 1)
    })
  }
})

test('audit failure rolls back the promotion and still releases the connection and pool', async () => {
  const auditError = new Error('audit insert failed')
  const mock = createHarness({ auditError })

  await assert.rejects(mock.run(), (error) => error === auditError)
  assert.deepEqual(mock.state.transactions, ['begin', 'rollback'])
  assert.ok(mock.state.events.includes('connection release'))
  assert.equal(mock.state.closePoolCalls, 1)
})

test('pool cleanup failure does not replace the original promotion failure', async () => {
  const promotionError = new Error('audit insert failed')
  const mock = createHarness({
    auditError: promotionError,
    closePoolError: new Error('pool close failed'),
  })

  await assert.rejects(mock.run(), (error) => error === promotionError)
  assert.equal(mock.state.cleanupErrors.length, 1)
  assert.match(mock.state.cleanupErrors[0].error.message, /pool close failed/)
})

test('email validation and command usage remain unchanged', async () => {
  const mock = createHarness()

  await assert.rejects(
    mock.run('not-an-email'),
    /npm run admin:promote-platform -- admin@example\.com/,
  )
  assert.equal(mock.state.events.includes('get connection'), false)
  assert.equal(mock.state.closePoolCalls, 0)
})
