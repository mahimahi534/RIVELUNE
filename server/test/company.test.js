import assert from 'node:assert/strict'
import test from 'node:test'
import { createCompanyService } from '../src/services/company.service.js'
import {
  companyRegistrationSchema,
} from '../src/validators/company.schemas.js'

const validRegistration = {
  companyName: 'North Atelier Ltd',
  storeName: 'North Atelier',
  subdomain: 'north-atelier',
  ownerName: 'Amina Khan',
  ownerEmail: 'owner@example.test',
  password: 'a-long-test-password',
  country: 'Pakistan',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
}

test('company registration validates slug, email, and a strong owner password', () => {
  assert.equal(companyRegistrationSchema.body.safeParse(validRegistration).success, true)
  assert.equal(companyRegistrationSchema.body.safeParse({
    ...validRegistration,
    subdomain: 'bad slug',
  }).success, false)
  assert.equal(companyRegistrationSchema.body.safeParse({
    ...validRegistration,
    password: 'short',
  }).success, false)
})

function companyRow(overrides = {}) {
  return {
    id: '42',
    company_name: 'North Atelier Ltd',
    store_name: 'North Atelier',
    subdomain: 'north-atelier',
    custom_domain: null,
    custom_domain_verified_at: null,
    logo_url: null,
    favicon_url: null,
    tagline: null,
    primary_color: null,
    secondary_color: null,
    theme: 'default',
    description: null,
    contact_email: 'owner@example.test',
    contact_phone: null,
    address: null,
    city: null,
    country: 'Pakistan',
    currency: 'PKR',
    timezone: 'Asia/Karachi',
    setup_completed_at: null,
    is_active: true,
    ...overrides,
  }
}

function assertPlaceholders(sql, count) {
  assert.deepEqual(
    Array.from(sql.matchAll(/\$(\d+)/g), ([, index]) => Number(index)),
    Array.from({ length: count }, (_, index) => index + 1),
  )
}

test('company registration atomically creates a tenant owner and tenant settings', async () => {
  const statements = []
  const connection = {
    async beginTransaction() { statements.push('BEGIN') },
    async query(sql, values = []) {
      statements.push({ sql, values })
      if (sql.includes('INSERT INTO companies')) {
        assert.match(sql, /RETURNING id/)
        assertPlaceholders(sql, 7)
        return [{ affectedRows: 1, insertId: '42' }, []]
      }
      if (sql.includes('INSERT INTO admin_users')) {
        assert.match(sql, /RETURNING id/)
        assertPlaceholders(sql, 4)
        return [{ affectedRows: 1, insertId: '99' }, []]
      }
      return [{ affectedRows: 1 }, []]
    },
    async commit() { statements.push('COMMIT') },
    async rollback() { statements.push('ROLLBACK') },
    release() { statements.push('RELEASE') },
  }
  const pool = {
    async getConnection() { return connection },
    async query(sql, values) {
      assert.match(sql, /FROM companies WHERE id = \$1/)
      assert.deepEqual(values, ['42'])
      return [[companyRow()], []]
    },
  }

  const result = await createCompanyService(pool).registerCompany(validRegistration)
  assert.equal(result.company.id, '42')
  assert.equal(result.company.setupComplete, false)
  assert.equal(result.company.isActive, true)
  assert.deepEqual(result.owner, {
    id: '99',
    email: validRegistration.ownerEmail,
    fullName: validRegistration.ownerName,
    role: 'owner',
  })
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO shipping_settings (company_id')))
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO payment_settings (company_id)')))
  const subscriptionInsert = statements.find((entry) => entry?.sql?.includes('INSERT INTO company_subscriptions'))
  assert.match(subscriptionInsert.sql, /CURRENT_TIMESTAMP \+ INTERVAL '14 days'/)
  const auditInsert = statements.find((entry) => entry?.sql?.includes("'company.registered'"))
  assert.match(auditInsert.sql, /'\{\}'::jsonb/)
  assert.deepEqual(auditInsert.values, ['99', '42', '42'])
  const ownerInsert = statements.find((entry) => entry?.sql?.includes('INSERT INTO admin_users'))
  assert.match(ownerInsert.values[2], /^\$2/)
  assert.notEqual(ownerInsert.values[2], validRegistration.password)
  assert.ok(statements.includes('COMMIT'))
  assert.ok(statements.includes('RELEASE'))
  assert.equal(statements.includes('ROLLBACK'), false)
})

test('company registration maps PostgreSQL unique violations and rolls back', async () => {
  const events = []
  const connection = {
    async beginTransaction() { events.push('BEGIN') },
    async query(sql) {
      if (sql.includes('INSERT INTO companies')) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' })
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
    async commit() { events.push('COMMIT') },
    async rollback() { events.push('ROLLBACK') },
    release() { events.push('RELEASE') },
  }
  const service = createCompanyService({ async getConnection() { return connection } })

  await assert.rejects(
    service.registerCompany(validRegistration),
    (error) => error.statusCode === 409 && error.code === 'REGISTRATION_UNAVAILABLE',
  )
  assert.deepEqual(events, ['BEGIN', 'ROLLBACK', 'RELEASE'])
})

test('administrator management scopes targets by company and prohibits managing owners', async () => {
  const calls = []
  const events = []
  const connection = {
    async beginTransaction() { events.push('BEGIN') },
    async query(sql, values) {
      calls.push({ sql, values })
      return [[{ id: '99', role: 'owner' }], []]
    },
    async commit() { events.push('COMMIT') },
    async rollback() { events.push('ROLLBACK') },
    release() { events.push('RELEASE') },
  }
  const service = createCompanyService({ async getConnection() { return connection } })
  await assert.rejects(
    service.updateCompanyAdmin('42', '99', { isActive: false }, { id: '7' }),
    (error) => error.code === 'ADMIN_NOT_FOUND',
  )
  assert.match(calls[0].sql, /id = \$1 AND company_id = \$2/)
  assert.deepEqual(calls[0].values, ['99', '42'])
  assert.deepEqual(events, ['BEGIN', 'ROLLBACK', 'RELEASE'])
})

test('company administrator updates number dynamic placeholders and preserve PostgreSQL booleans', async () => {
  const calls = []
  const events = []
  const connection = {
    async beginTransaction() { events.push('BEGIN') },
    async query(sql, values = []) {
      calls.push({ sql, values })
      if (sql.startsWith('SELECT id, role FROM admin_users')) {
        return [[{ id: '99', role: 'staff' }], []]
      }
      return [{ affectedRows: 1 }, []]
    },
    async commit() { events.push('COMMIT') },
    async rollback() { events.push('ROLLBACK') },
    release() { events.push('RELEASE') },
  }
  const pool = {
    async getConnection() { return connection },
    async query(sql, values) {
      calls.push({ sql, values })
      assert.match(sql, /FROM admin_users WHERE company_id = \$1/)
      return [[{
        id: '99',
        email: 'staff@example.test',
        full_name: 'Store Staff',
        role: 'manager',
        is_active: true,
        created_at: '2026-11-29T00:00:00.000Z',
      }], []]
    },
  }
  const result = await createCompanyService(pool).updateCompanyAdmin(
    '42',
    '99',
    { role: 'manager', isActive: false },
    { id: '7' },
  )

  assert.equal(result.isActive, true)
  const targetLookup = calls.find(({ sql }) => sql.startsWith('SELECT id, role FROM admin_users'))
  assert.match(targetLookup.sql, /id = \$1 AND company_id = \$2/)
  assert.deepEqual(targetLookup.values, ['99', '42'])
  const update = calls.find(({ sql }) => sql.startsWith('UPDATE admin_users'))
  assert.match(update.sql, /role = \$1, is_active = \$2 WHERE id = \$3 AND company_id = \$4/)
  assert.deepEqual(update.values, ['manager', false, '99', '42'])
  assert.deepEqual(events, ['BEGIN', 'COMMIT', 'RELEASE'])
})

test('company currency changes reject unsafe database counts', async () => {
  const calls = []
  const service = createCompanyService({
    async query(sql, values) {
      calls.push({ sql, values })
      return [[{ products: '9007199254740992', orders: '0' }], []]
    },
  })

  await assert.rejects(
    service.updateCompany('42', { currency: 'USD' }, { id: '7' }),
    (error) => error.statusCode === 500 && error.code === 'NUMERIC_PRECISION_LIMIT',
  )
  assert.match(calls[0].sql, /products WHERE company_id = \$1/)
  assert.match(calls[0].sql, /orders WHERE company_id = \$2/)
  assert.deepEqual(calls[0].values, ['42', '42'])
  assert.equal(calls.some(({ sql }) => sql.startsWith('UPDATE companies')), false)
})

test('platform subscription foreign-key errors retain the controlled validation response', async () => {
  const calls = []
  const events = []
  const connection = {
    async beginTransaction() { events.push('BEGIN') },
    async query(sql, values = []) {
      calls.push({ sql, values })
      if (sql.includes('FROM subscription_plans')) return [[{ plan_key: 'starter' }], []]
      if (sql.includes('FROM company_subscriptions')) {
        return [[{ plan_key: 'starter', status: 'trialing' }], []]
      }
      if (sql.startsWith('UPDATE company_subscriptions')) {
        throw Object.assign(new Error('foreign key violation'), { code: '23503' })
      }
      return [{ affectedRows: 1 }, []]
    },
    async commit() { events.push('COMMIT') },
    async rollback() { events.push('ROLLBACK') },
    release() { events.push('RELEASE') },
  }
  const service = createCompanyService({ async getConnection() { return connection } })

  await assert.rejects(
    service.updatePlatformCompany('42', { planKey: 'starter' }, { id: '7' }),
    (error) => error.statusCode === 400 && error.code === 'SUBSCRIPTION_PLAN_INVALID',
  )
  const subscriptionLock = calls.find(({ sql }) => sql.includes('FROM company_subscriptions'))
  assert.match(subscriptionLock.sql, /company_id = \$1 FOR UPDATE/)
  assert.deepEqual(subscriptionLock.values, ['42'])
  const subscriptionUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE company_subscriptions'))
  assert.match(subscriptionUpdate.sql, /plan_key = \$1, status = \$2/)
  assert.match(subscriptionUpdate.sql, /CASE WHEN \$3 = 'active'/)
  assert.match(subscriptionUpdate.sql, /WHERE company_id = \$4/)
  assert.deepEqual(subscriptionUpdate.values, ['starter', 'trialing', 'trialing', '42'])
  assert.deepEqual(events, ['BEGIN', 'ROLLBACK', 'RELEASE'])
})
