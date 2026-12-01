import assert from 'node:assert/strict'
import test from 'node:test'
import { config } from '../src/config/env.js'
import {
  isTrustedOrigin,
  requireAdminCsrf,
  requireAdminSession,
  requireTrustedOrigin,
} from '../src/middleware/adminAuth.js'
import { createAdminAuthService } from '../src/services/adminAuth.service.js'
import { hashPassword } from '../src/utils/passwordHash.js'
import { ADMIN_SESSION_COOKIE, hashToken } from '../src/utils/adminSession.js'

const password = 'Admin-auth-test-password-2026!'

async function withVercelEnvironment(overrides, callback) {
  const original = Object.fromEntries(
    Object.keys(overrides).map((key) => [key, process.env[key]]),
  )
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    await callback()
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

async function withTrustedOriginConfig(overrides, callback) {
  const original = {
    frontendOrigins: config.frontendOrigins,
    storefrontRootDomain: config.storefrontRootDomain,
  }
  Object.assign(config, overrides)
  try {
    await callback()
  } finally {
    Object.assign(config, original)
  }
}

function createAuthPool({ failAudit } = {}) {
  const state = {
    calls: [],
    connectionCalls: [],
    transactions: [],
    released: false,
  }
  const admin = {
    id: '17',
    email: 'owner@example.test',
    password_hash: null,
    full_name: 'Test Owner',
    role: 'owner',
    company_id: '4',
    is_active: true,
  }

  async function query(sql, values = [], connection = false) {
    const call = { sql, values }
    state.calls.push(call)
    if (connection) state.connectionCalls.push(call)

    if (sql.includes('FROM admin_users')) return [[admin], []]
    if (failAudit && sql.includes('INSERT INTO admin_audit_logs')) throw failAudit
    return [{ affectedRows: 1 }, []]
  }

  const connection = {
    query: (sql, values) => query(sql, values, true),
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
      state.released = true
    },
  }

  return {
    state,
    admin,
    pool: {
      query: (sql, values) => query(sql, values),
      async getConnection() {
        return connection
      },
    },
  }
}

test('login creates an eight-hour PostgreSQL session and records UTC timestamps and audit metadata', async () => {
  const mock = createAuthPool()
  mock.admin.password_hash = await hashPassword(password)
  const service = createAdminAuthService(mock.pool)

  const result = await service.login(mock.admin.email, password, {
    companyId: '4',
    ipAddress: '127.0.0.1',
  })

  const sessionInsert = mock.state.connectionCalls.find(({ sql }) =>
    sql.includes('INSERT INTO admin_sessions'),
  )
  const expiredCleanup = mock.state.connectionCalls.find(({ sql }) =>
    sql.includes('DELETE FROM admin_sessions'),
  )
  const lastLoginUpdate = mock.state.connectionCalls.find(({ sql }) =>
    sql.includes('UPDATE admin_users SET last_login_at'),
  )
  const auditInsert = mock.state.connectionCalls.find(({ sql }) =>
    sql.includes('INSERT INTO admin_audit_logs'),
  )
  const [loginLookup] = mock.state.calls
  assert.match(loginLookup.sql, /WHERE email = \$1 AND is_active = TRUE/)
  assert.deepEqual(loginLookup.values, [mock.admin.email])

  assert.match(sessionInsert.sql, /VALUES \(\$1, \$2, \$3, CURRENT_TIMESTAMP \+ INTERVAL '8 hours'\)/)
  assert.doesNotMatch(sessionInsert.sql, /RETURNING/i)
  assert.match(expiredCleanup.sql, /expires_at <= CURRENT_TIMESTAMP/)
  assert.deepEqual(mock.state.transactions, ['begin', 'commit'])
  assert.match(lastLoginUpdate.sql, /last_login_at = CURRENT_TIMESTAMP WHERE id = \$1/)
  assert.match(auditInsert.sql, /VALUES \(\$1, \$2, 'admin\.login\.success', 'admin_user', \$3, \$4, \$5\)/)
  assert.deepEqual(JSON.parse(auditInsert.values[3]), { role: 'owner' })
  assert.deepEqual(auditInsert.values[4], Buffer.from([127, 0, 0, 1]))
  assert.equal(mock.state.released, true)
  assert.deepEqual(result.admin, {
    id: '17',
    email: 'owner@example.test',
    fullName: 'Test Owner',
    role: 'owner',
    companyId: '4',
  })
  assert.equal(result.expiresIn, 8 * 60 * 60)

  for (const { sql } of mock.state.calls) {
    assert.doesNotMatch(sql, /\?|UTC_TIMESTAMP|DATE_ADD|JSON_OBJECT/)
  }
})

test('login packs IPv4 and IPv6 addresses into audit BYTEA values and safely handles invalid addresses', async (t) => {
  const cases = [
    ['IPv4', '127.0.0.1', Buffer.from([127, 0, 0, 1])],
    ['compressed IPv6', '2001:db8::1', Buffer.from([
      0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 1,
    ])],
    ['IPv4-mapped IPv6', '::ffff:192.0.2.1', Buffer.from([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0xff, 0xff, 192, 0, 2, 1,
    ])],
    ['missing address', undefined, null],
    ['empty address', '', null],
    ['invalid address', 'not-an-ip-address', null],
  ]
  const passwordHash = await hashPassword(password)

  for (const [label, ipAddress, expected] of cases) {
    await t.test(label, async () => {
      const mock = createAuthPool()
      mock.admin.password_hash = passwordHash
      const request = { companyId: '4' }
      if (ipAddress !== undefined) request.ipAddress = ipAddress
      const result = await createAdminAuthService(mock.pool).login(
        mock.admin.email,
        password,
        request,
      )
      const audit = mock.state.connectionCalls.find(({ sql }) =>
        sql.includes('INSERT INTO admin_audit_logs'),
      )
      assert.deepEqual(audit.values[4], expected)
      assert.equal(result.admin.id, '17')
      assert.equal(mock.state.released, true)
      assert.deepEqual(mock.state.transactions, ['begin', 'commit'])
    })
  }
})

test('session middleware checks expiry and updates last-seen time with PostgreSQL SQL', async () => {
  const token = 'a'.repeat(43)
  const expectedHash = hashToken(token)
  const calls = []
  let nextError
  const pool = {
    async query(sql, values = []) {
      calls.push({ sql, values })
      if (sql.includes('FROM admin_sessions session')) {
        return [[{
          csrf_token_hash: 'csrf-hash',
          id: '17',
          email: 'owner@example.test',
          full_name: 'Test Owner',
          role: 'owner',
          company_id: '4',
        }], []]
      }
      return [{ affectedRows: 1 }, []]
    },
  }

  await requireAdminSession(pool)(
    {
      headers: { cookie: `${ADMIN_SESSION_COOKIE}=${token}` },
    },
    {},
    (error) => {
      nextError = error
    },
  )

  assert.equal(nextError, undefined)
  assert.match(calls[0].sql, /session\.token_hash = \$1/)
  assert.match(calls[0].sql, /session\.expires_at > CURRENT_TIMESTAMP/)
  assert.deepEqual(calls[0].values, [expectedHash])
  assert.match(calls[1].sql, /last_seen_at = CURRENT_TIMESTAMP WHERE token_hash = \$1/)
  assert.deepEqual(calls[1].values, [expectedHash])
})

test('expired sessions are rejected without updating last-seen time', async () => {
  const token = 'b'.repeat(43)
  const calls = []
  let nextError
  const pool = {
    async query(sql, values = []) {
      calls.push({ sql, values })
      return [[], []]
    },
  }

  await requireAdminSession(pool)(
    {
      headers: { cookie: `${ADMIN_SESSION_COOKIE}=${token}` },
    },
    {},
    (error) => {
      nextError = error
    },
  )

  assert.equal(nextError?.statusCode, 401)
  assert.equal(calls.length, 1)
  assert.match(calls[0].sql, /session\.expires_at > CURRENT_TIMESTAMP/)
})

test('login rolls back and releases its checked-out client when audit insertion fails', async () => {
  const failure = new Error('audit insert failed')
  const mock = createAuthPool({ failAudit: failure })
  mock.admin.password_hash = await hashPassword(password)
  const service = createAdminAuthService(mock.pool)

  await assert.rejects(
    service.login(mock.admin.email, password, { companyId: '4' }),
    (error) => error === failure,
  )

  assert.deepEqual(mock.state.transactions, ['begin', 'rollback'])
  assert.equal(mock.state.released, true)
})

test('logout deletes by parameter and writes empty JSONB audit metadata', async () => {
  const mock = createAuthPool()
  const service = createAdminAuthService(mock.pool)

  await service.logout({
    admin: { id: '17', companyId: '4' },
    adminSession: { tokenHash: 'hashed-session-token' },
  })

  const [deleteSession, auditInsert] = mock.state.calls
  assert.match(deleteSession.sql, /WHERE token_hash = \$1/)
  assert.deepEqual(deleteSession.values, ['hashed-session-token'])
  assert.match(auditInsert.sql, /VALUES \(\$1, \$2, 'admin\.logout', 'admin_user', \$3, '\{\}'::jsonb\)/)
  assert.deepEqual(auditInsert.values, ['17', '4', '17'])
})

test('exact Vercel Preview origin is trusted by origin and CSRF middleware', async () => {
  const hostname = 'rivelune-preview-branch.vercel.app'
  const origin = `https://${hostname}`
  const csrfToken = hashToken('valid-preview-csrf-token')

  await withTrustedOriginConfig(
    { frontendOrigins: [], storefrontRootDomain: null },
    async () => {
      await withVercelEnvironment({
        VERCEL_ENV: 'preview',
        VERCEL_URL: hostname,
      }, async () => {
        assert.equal(isTrustedOrigin(origin), true)

        let originError
        requireTrustedOrigin(
          { get: (name) => name === 'origin' ? origin : undefined },
          {},
          (error) => { originError = error },
        )
        assert.equal(originError, undefined)

        let csrfError
        requireAdminCsrf(
          {
            get(name) {
              if (name === 'origin') return origin
              if (name === 'x-csrf-token') return csrfToken
              return undefined
            },
            adminSession: { csrfTokenHash: csrfToken },
          },
          {},
          (error) => { csrfError = error },
        )
        assert.equal(csrfError, undefined)
      })
    },
  )
})

test('Vercel Preview origin exception rejects non-exact origins', async (t) => {
  const hostname = 'rivelune-preview-branch.vercel.app'
  const cases = [
    ['different Preview deployment', 'https://other-preview.vercel.app'],
    ['arbitrary Vercel hostname', 'https://another-project.vercel.app'],
    ['wildcard Vercel origin', 'https://*.vercel.app'],
    ['non-HTTPS origin', `http://${hostname}`],
    ['explicit default port', `https://${hostname}:443`],
    ['unexpected port', `https://${hostname}:8443`],
  ]

  await withTrustedOriginConfig(
    { frontendOrigins: [], storefrontRootDomain: null },
    async () => {
      await withVercelEnvironment({
        VERCEL_ENV: 'preview',
        VERCEL_URL: hostname,
      }, async () => {
        for (const [label, origin] of cases) {
          await t.test(label, () => {
            assert.equal(isTrustedOrigin(origin), false)
          })
        }
      })
    },
  )
})

test('Vercel Preview origin exception rejects Production, missing, and invalid deployment URLs', async (t) => {
  const hostname = 'rivelune-preview-branch.vercel.app'
  const origin = `https://${hostname}`

  await withTrustedOriginConfig(
    { frontendOrigins: [], storefrontRootDomain: null },
    async () => {
      await t.test('Production deployment', async () => {
        await withVercelEnvironment({
          VERCEL_ENV: 'production',
          VERCEL_URL: hostname,
        }, async () => {
          assert.equal(isTrustedOrigin(origin), false)
        })
      })

      await t.test('missing VERCEL_ENV', async () => {
        await withVercelEnvironment({
          VERCEL_ENV: undefined,
          VERCEL_URL: hostname,
        }, async () => {
          assert.equal(isTrustedOrigin(origin), false)
        })
      })

      const invalidUrls = [
        ['missing', undefined],
        ['empty', ''],
        ['protocol included', `https://${hostname}`],
        ['port included', `${hostname}:443`],
        ['path included', `${hostname}/path`],
        ['wildcard', '*.vercel.app'],
        ['invalid hostname label', '-invalid.vercel.app'],
        ['non-Vercel domain', 'preview.example.com'],
      ]

      await withVercelEnvironment({ VERCEL_ENV: 'preview' }, async () => {
        for (const [label, vercelUrl] of invalidUrls) {
          await t.test(label, async () => {
            await withVercelEnvironment({ VERCEL_URL: vercelUrl }, async () => {
              assert.equal(isTrustedOrigin(origin), false)
            })
          })
        }
      })
    },
  )
})

test('configured frontend origins and storefront domains keep their existing trust behavior', async () => {
  await withTrustedOriginConfig(
    {
      frontendOrigins: ['https://configured.example.com'],
      storefrontRootDomain: 'shops.example.com',
    },
    async () => {
      await withVercelEnvironment({
        VERCEL_ENV: 'production',
        VERCEL_URL: 'rivelune-preview-branch.vercel.app',
      }, async () => {
        assert.equal(isTrustedOrigin('https://configured.example.com'), true)
        assert.equal(isTrustedOrigin('https://north.shops.example.com'), true)
        assert.equal(isTrustedOrigin('https://other.example.com'), false)
      })
    },
  )
})
