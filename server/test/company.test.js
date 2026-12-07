import assert from 'node:assert/strict'
import test from 'node:test'
import { createCompanyController } from '../src/controllers/company.controller.js'
import { createCompanyService } from '../src/services/company.service.js'
import {
  companyUploadCompleteSchema,
  companyUploadSchema,
  companyRegistrationSchema,
  companyUpdateSchema,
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

const validPlatformCompany = {
  companyName: 'North Atelier Ltd',
  storeName: 'North Atelier',
  subdomain: 'north-atelier',
  ownerName: 'Amina Khan',
  ownerEmail: 'owner@example.test',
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

test('company image validation accepts a separate stamp target and rejects unknown targets', () => {
  assert.equal(companyUploadSchema.body.safeParse({ brandType: 'stamp' }).success, true)
  assert.equal(companyUploadSchema.body.safeParse({ brandType: 'seal' }).success, false)
  assert.equal(companyUpdateSchema.body.safeParse({
    stampUrl: 'https://images.example.test/stamp.png',
  }).success, true)
  assert.equal(companyUpdateSchema.body.safeParse({
    stampUrl: 'http://images.example.test/stamp.png',
  }).success, false)
  assert.equal(companyUploadCompleteSchema.body.safeParse({
    brandType: 'stamp',
    uploadedImage: {
      publicId: 'rivelune/companies/42/123e4567-e89b-42d3-a456-426614174000',
      timestamp: 1800000000,
      signature: 'a'.repeat(40),
      context: 'company_id=42|target=brand:stamp|upload_token=123e4567-e89b-42d3-a456-426614174000',
    },
  }).success, true)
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
    stamp_url: null,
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

test('platform store creation atomically creates tenant settings and an owner invitation', async () => {
  const statements = []
  const connection = {
    async beginTransaction() { statements.push('BEGIN') },
    async query(sql, values = []) {
      statements.push({ sql, values })
      if (sql.includes('INSERT INTO companies')) {
        return [{ affectedRows: 1, insertId: '84' }, []]
      }
      if (sql.startsWith('SELECT id FROM admin_users')) return [[], []]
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
      assert.deepEqual(values, ['84'])
      return [[companyRow({
        id: '84',
        company_name: validPlatformCompany.companyName,
        store_name: validPlatformCompany.storeName,
        subdomain: validPlatformCompany.subdomain,
        contact_email: validPlatformCompany.ownerEmail,
      })], []]
    },
  }

  const result = await createCompanyService(pool).createCompany(
    validPlatformCompany,
    { id: '7' },
  )

  assert.equal(result.company.id, '84')
  assert.equal(result.company.subdomain, validPlatformCompany.subdomain)
  assert.equal(typeof result.invitationToken, 'string')
  assert.ok(result.invitationToken.length >= 40)
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO shipping_settings (company_id')))
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO payment_settings (company_id)')))
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO company_subscriptions')))
  assert.ok(statements.some((entry) => entry?.sql?.includes('INSERT INTO admin_invitations')))
  const audit = statements.find((entry) => entry?.sql?.includes("'company.created'"))
  assert.deepEqual(audit.values.slice(0, 3), ['7', '84', '84'])
  assert.ok(statements.includes('COMMIT'))
  assert.ok(statements.includes('RELEASE'))
  assert.equal(statements.includes('ROLLBACK'), false)
})

test('store settings edits persist only against the selected company and audit the changed fields', async () => {
  const calls = []
  const pool = {
    async query(sql, values = []) {
      calls.push({ sql, values })
      if (sql.startsWith('UPDATE companies SET')) return [{ affectedRows: 1 }, []]
      if (sql.includes("'company.settings.updated'")) return [{ affectedRows: 1 }, []]
      if (sql.includes('FROM companies WHERE id = $1')) {
        return [[companyRow({
          store_name: 'North Atelier Updated',
          subdomain: 'north-atelier-updated',
          logo_url: 'https://images.example.test/logo.png',
        })], []]
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  }

  const result = await createCompanyService(pool).updateCompany('42', {
    storeName: 'North Atelier Updated',
    subdomain: 'north-atelier-updated',
    logoUrl: 'https://images.example.test/logo.png',
  }, { id: '7' })

  assert.equal(result.id, '42')
  assert.equal(result.subdomain, 'north-atelier-updated')
  assert.equal(result.logoUrl, 'https://images.example.test/logo.png')
  assert.match(calls[0].sql, /store_name = \$1, subdomain = \$2, logo_url = \$3 WHERE id = \$4/)
  assert.deepEqual(calls[0].values, [
    'North Atelier Updated',
    'north-atelier-updated',
    'https://images.example.test/logo.png',
    '42',
  ])
  const audit = calls.find(({ sql }) => sql.includes("'company.settings.updated'"))
  assert.deepEqual(audit.values.slice(0, 3), ['7', '42', '42'])
  assert.deepEqual(JSON.parse(audit.values[3]), {
    fields: ['storeName', 'subdomain', 'logoUrl'],
  })
})

test('completed stamp uploads update only the selected company stamp field', async () => {
  const calls = []
  const row = companyRow({
    logo_url: 'https://images.example.test/logo.png',
    favicon_url: 'https://images.example.test/favicon.png',
  })
  const pool = {
    async query(sql, values = []) {
      calls.push({ sql, values })
      if (sql.startsWith('UPDATE companies SET stamp_url')) {
        row.stamp_url = values[0]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes("'company.settings.updated'")) return [{ affectedRows: 1 }, []]
      if (sql.includes('FROM companies WHERE id = $1')) return [[row], []]
      throw new Error(`Unexpected query: ${sql}`)
    },
  }
  const storageCalls = []
  const controller = createCompanyController(pool, {
    async saveUploadedBrandImage(upload, companyId, brandType) {
      storageCalls.push({ upload, companyId, brandType })
      return {
        url: 'https://images.example.test/stamp.png',
        storagePublicId: 'rivelune/companies/42/123e4567-e89b-42d3-a456-426614174000',
      }
    },
    async delete(publicId) {
      storageCalls.push({ deleted: publicId })
    },
  })
  let responseBody
  const request = {
    companyId: '42',
    admin: { id: '7' },
  }
  const response = {
    locals: {
      validatedRequest: {
        body: {
          brandType: 'stamp',
          uploadedImage: { publicId: 'rivelune/companies/42/123e4567-e89b-42d3-a456-426614174000' },
        },
      },
    },
    json(payload) { responseBody = payload },
  }

  await controller.completeBrandImageUpload(request, response)

  assert.equal(storageCalls[0].companyId, '42')
  assert.equal(storageCalls[0].brandType, 'stamp')
  assert.equal(responseBody.company.stampUrl, 'https://images.example.test/stamp.png')
  assert.equal(responseBody.company.logoUrl, 'https://images.example.test/logo.png')
  assert.equal(responseBody.company.faviconUrl, 'https://images.example.test/favicon.png')
  assert.equal(calls[0].sql, 'UPDATE companies SET stamp_url = $1 WHERE id = $2')
  assert.deepEqual(calls[0].values, ['https://images.example.test/stamp.png', '42'])
  assert.deepEqual(storageCalls.some(({ deleted }) => deleted), false)
})

test('public store settings expose the company stamp independently', async () => {
  const row = companyRow({
    logo_url: 'https://images.example.test/logo.png',
    favicon_url: 'https://images.example.test/favicon.png',
    stamp_url: 'https://images.example.test/stamp.png',
  })
  const calls = []
  const service = createCompanyService({
    async query(sql, values) {
      calls.push({ sql, values })
      return [[row], []]
    },
  })

  const result = await service.getPublicCompany('42')

  assert.equal(result.stampUrl, 'https://images.example.test/stamp.png')
  assert.equal(result.logoUrl, 'https://images.example.test/logo.png')
  assert.equal(result.faviconUrl, 'https://images.example.test/favicon.png')
  assert.match(calls[0].sql, /id = \$1 AND is_active = TRUE/)
  assert.deepEqual(calls[0].values, ['42'])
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
