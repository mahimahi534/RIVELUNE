import assert from 'node:assert/strict'
import test from 'node:test'
import { createFirstAdmin } from '../src/scripts/createFirstAdmin.js'

function createHarness(options = {}) {
  const state = {
    queries: [],
    transactions: [],
    events: [],
    passwordPrompts: [],
    logs: [],
    cleanupErrors: [],
    insertValues: null,
    auditValues: null,
    closePoolCalls: 0,
    lockAttempts: 0,
  }
  const connection = {
    async query(sql, values = []) {
      state.queries.push({ sql, values })
      if (sql.includes('pg_try_advisory_lock')) {
        state.lockAttempts += 1
        const acquired = options.lockResults
          ? options.lockResults[state.lockAttempts - 1] ?? false
          : true
        return [[{ acquired }], []]
      }
      if (sql.includes('pg_advisory_unlock')) {
        state.events.push('unlock')
        if (options.unlockError) throw options.unlockError
        return [[{ released: options.lockReleased !== false }], []]
      }
      if (sql.includes('FROM admin_users')) {
        return [options.existingAdmins ?? [], []]
      }
      if (sql.includes('INSERT INTO admin_users')) {
        state.insertValues = values
        return [{ insertId: options.insertId ?? '508', affectedRows: 1 }, []]
      }
      if (sql.includes('INSERT INTO admin_audit_logs')) {
        state.auditValues = values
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
  const prompts = {
    async question(prompt) {
      if (prompt === 'Administrator email: ') {
        return options.email ?? ' ADMIN@EXAMPLE.COM '
      }
      if (prompt === 'Administrator full name: ') {
        return options.fullName ?? ' First RIVELUNE Admin '
      }
      throw new Error(`Unexpected prompt: ${prompt}`)
    },
    close() {
      state.events.push('prompts close')
    },
  }
  const passwords = options.passwords ?? ['correct horse battery', 'correct horse battery']
  let passwordIndex = 0

  return {
    state,
    async run() {
      return createFirstAdmin({
        pool,
        prompts,
        async readHidden(prompt) {
          state.passwordPrompts.push(prompt)
          return passwords[passwordIndex++]
        },
        async hashPassword(password) {
          state.hashedPassword = password
          return 'hashed-password-for-test'
        },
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
        lockTimeoutMs: options.lockTimeoutMs,
        lockPollIntervalMs: options.lockPollIntervalMs,
      })
    },
  }
}

test('creates the first administrator using a PostgreSQL advisory lock and returned ID', async () => {
  const mock = createHarness({ insertId: '90071992547409930' })
  await mock.run()

  const lockQuery = mock.state.queries.find(({ sql }) => sql.includes('pg_try_advisory_lock'))
  const unlockQuery = mock.state.queries.find(({ sql }) => sql.includes('pg_advisory_unlock'))
  const adminInsert = mock.state.queries.find(({ sql }) => sql.includes('INSERT INTO admin_users'))
  const auditInsert = mock.state.queries.find(({ sql }) => sql.includes('INSERT INTO admin_audit_logs'))
  assert.equal(lockQuery.sql, 'SELECT pg_try_advisory_lock($1, $2) AS acquired')
  assert.deepEqual(lockQuery.values, [0x52495645, 1])
  assert.equal(unlockQuery.sql, 'SELECT pg_advisory_unlock($1, $2) AS released')
  assert.deepEqual(unlockQuery.values, lockQuery.values)
  assert.match(adminInsert.sql, /VALUES \(1, \$1, \$2, \$3, 'owner', TRUE\)\s+RETURNING id/)
  assert.deepEqual(adminInsert.values, [
    'admin@example.com',
    'hashed-password-for-test',
    'First RIVELUNE Admin',
  ])
  assert.match(auditInsert.sql, /'\{\}'::jsonb/)
  assert.deepEqual(auditInsert.values, ['90071992547409930', '90071992547409930'])
  assert.deepEqual(mock.state.transactions, ['begin', 'commit'])
  assert.deepEqual(mock.state.passwordPrompts, [
    'Password (12–72 bytes; input hidden): ',
    'Confirm password (input hidden): ',
  ])
  assert.equal(mock.state.hashedPassword, 'correct horse battery')
  assert.deepEqual(mock.state.logs, [
    'Created the first RIVELUNE administrator: admin@example.com',
  ])
  assert.equal(mock.state.closePoolCalls, 1)
  assert.equal(mock.state.events.at(-1), 'pool close')
  assert.ok(mock.state.events.indexOf('unlock') < mock.state.events.indexOf('connection release'))
  for (const { sql } of mock.state.queries) {
    assert.doesNotMatch(sql, /\?|GET_LOCK|RELEASE_LOCK|JSON_OBJECT/)
  }
})

test('times out while polling the non-blocking advisory lock and still cleans up', async () => {
  const mock = createHarness({
    lockResults: [false],
    lockTimeoutMs: 8,
    lockPollIntervalMs: 1,
  })

  await assert.rejects(mock.run(), /Could not acquire the administrator setup lock/)
  assert.ok(mock.state.lockAttempts >= 1)
  assert.deepEqual(mock.state.transactions, [])
  assert.equal(mock.state.queries.some(({ sql }) => sql.includes('pg_advisory_unlock')), false)
  assert.ok(mock.state.events.includes('connection release'))
  assert.equal(mock.state.closePoolCalls, 1)
})

test('existing administrator is not replaced and the acquired lock is released after rollback', async () => {
  const mock = createHarness({ existingAdmins: [{ id: '13' }] })

  await assert.rejects(mock.run(), /An administrator already exists/)
  assert.deepEqual(mock.state.transactions, ['begin', 'rollback'])
  assert.equal(mock.state.queries.some(({ sql }) => sql.includes('INSERT INTO admin_users')), false)
  assert.ok(mock.state.queries.some(({ sql }) => sql.includes('pg_advisory_unlock')))
  assert.ok(mock.state.events.indexOf('unlock') < mock.state.events.indexOf('connection release'))
  assert.equal(mock.state.closePoolCalls, 1)
})

test('audit failure rolls back, releases the lock, and remains the reported error if cleanup fails', async () => {
  const auditError = new Error('audit insert failed')
  const mock = createHarness({
    auditError,
    closePoolError: new Error('pool close failed'),
  })

  await assert.rejects(mock.run(), (error) => error === auditError)
  assert.deepEqual(mock.state.transactions, ['begin', 'rollback'])
  assert.ok(mock.state.queries.some(({ sql }) => sql.includes('pg_advisory_unlock')))
  assert.ok(mock.state.events.includes('connection release'))
  assert.equal(mock.state.closePoolCalls, 1)
  assert.equal(mock.state.cleanupErrors.length, 1)
  assert.match(mock.state.cleanupErrors[0].error.message, /pool close failed/)
})

test('reports advisory unlock failure after still releasing the connection and pool', async () => {
  const mock = createHarness({ lockReleased: false })

  await assert.rejects(mock.run(), /advisory lock was not released/)
  assert.deepEqual(mock.state.transactions, ['begin', 'commit'])
  assert.ok(mock.state.events.includes('connection release'))
  assert.equal(mock.state.closePoolCalls, 1)
})

test('preserves email and password byte-length validation before acquiring a connection', async (t) => {
  await t.test('invalid email', async () => {
    const mock = createHarness({ email: 'not-an-email' })
    await assert.rejects(mock.run(), /Enter a valid email address/)
    assert.equal(mock.state.events.includes('get connection'), false)
    assert.equal(mock.state.closePoolCalls, 1)
  })

  await t.test('password shorter than 12 bytes', async () => {
    const mock = createHarness({ passwords: ['short', 'short'] })
    await assert.rejects(mock.run(), /Password must be between 12 and 72 bytes/)
    assert.equal(mock.state.events.includes('get connection'), false)
    assert.equal(mock.state.closePoolCalls, 1)
  })
})
