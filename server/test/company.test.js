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

test('company registration atomically creates a tenant owner and tenant settings', async () => {
  const statements = []
  const connection = {
    async beginTransaction() { statements.push('BEGIN') },
    async execute(sql, values = []) {
      statements.push({ sql, values })
      if (sql.includes('INSERT INTO companies')) return [{ insertId: 42 }, []]
      if (sql.includes('INSERT INTO admin_users')) return [{ insertId: 99 }, []]
      return [{ affectedRows: 1 }, []]
    },
    async commit() { statements.push('COMMIT') },
    async rollback() { statements.push('ROLLBACK') },
    release() { statements.push('RELEASE') },
  }
  const pool = {
    async getConnection() { return connection },
    async execute(sql, values) {
      assert.match(sql, /FROM companies WHERE id = \?/)
      assert.deepEqual(values, ['42'])
      return [[{
        id: '42',
        company_name: 'North Atelier Ltd',
        store_name: 'North Atelier',
        subdomain: 'north-atelier',
        custom_domain_verified_at: null,
        setup_completed_at: null,
        is_active: 1,
        currency: 'PKR',
        country: 'Pakistan',
        timezone: 'Asia/Karachi',
      }], []]
    },
  }

  const result = await createCompanyService(pool).registerCompany(validRegistration)
  assert.equal(result.company.id, '42')
  assert.equal(result.company.setupComplete, false)
  assert.deepEqual(result.owner, {
    id: '99',
    email: validRegistration.ownerEmail,
    fullName: validRegistration.ownerName,
    role: 'owner',
  })
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO shipping_settings (company_id')))
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO payment_settings (company_id)')))
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO company_subscriptions')))
  const ownerInsert = statements.find((entry) => entry?.sql?.includes('INSERT INTO admin_users'))
  assert.match(ownerInsert.values[2], /^\$2/)
  assert.notEqual(ownerInsert.values[2], validRegistration.password)
  assert.ok(statements.includes('COMMIT'))
  assert.ok(statements.includes('RELEASE'))
  assert.equal(statements.includes('ROLLBACK'), false)
})

test('administrator management scopes the target by company and cannot manage owners', async () => {
  const calls = []
  const connection = {
    async beginTransaction() {},
    async execute(sql, values) {
      calls.push({ sql, values })
      return [[], []]
    },
    async commit() {},
    async rollback() {},
    release() {},
  }
  const service = createCompanyService({ async getConnection() { return connection } })
  await assert.rejects(
    service.updateCompanyAdmin('42', '99', { isActive: false }, { id: '7' }),
    (error) => error.code === 'ADMIN_NOT_FOUND',
  )
  assert.match(calls[0].sql, /id = \? AND company_id = \?/)
  assert.deepEqual(calls[0].values, ['99', '42'])
})
