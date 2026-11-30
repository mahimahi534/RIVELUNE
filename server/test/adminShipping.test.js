import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminShippingService } from '../src/services/adminShipping.service.js'

function createPool({ executeClient = async () => [[], []], executePool = async () => [[], []] } = {}) {
  const calls = []
  const events = []
  const connection = {
    async beginTransaction() {
      events.push('begin')
    },
    async execute(sql, values = []) {
      calls.push({ scope: 'client', sql, values })
      return executeClient(sql, values)
    },
    async commit() {
      events.push('commit')
    },
    async rollback() {
      events.push('rollback')
    },
    release() {
      events.push('release')
    },
  }
  return {
    calls,
    events,
    pool: {
      async execute(sql, values = []) {
        calls.push({ scope: 'pool', sql, values })
        return executePool(sql, values)
      },
      async getConnection() {
        return connection
      },
    },
  }
}

const admin = { id: '17', companyId: '23' }

test('settings use PostgreSQL upsert placeholders and preserve the stored currency', async () => {
  const harness = createPool({
    async executeClient(sql) {
      if (sql.includes('INSERT INTO admin_audit_logs')) return [{ affectedRows: 1 }, []]
      return [{ affectedRows: 1 }, []]
    },
    async executePool(sql) {
      if (sql.includes('FROM companies')) return [[{ currency: 'USD' }], []]
      if (sql.includes('FROM shipping_settings')) {
        return [[{
          currency: 'USD',
          default_shipping_fee: '12.50',
          free_shipping_threshold: '100.00',
          cash_on_delivery_enabled: true,
          updated_at: '2026-11-29T00:00:00.000Z',
        }], []]
      }
      return [[], []]
    },
  })
  const service = createAdminShippingService(harness.pool)

  const result = await service.updateSettings({
    defaultShippingFee: '12.50',
    freeShippingThreshold: '100.00',
    cashOnDeliveryEnabled: true,
  }, admin)

  const upsert = harness.calls.find(({ sql }) => sql.includes('INSERT INTO shipping_settings'))
  assert.match(upsert.sql, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6\)/)
  assert.match(upsert.sql, /ON CONFLICT \(company_id\) DO UPDATE/)
  assert.match(upsert.sql, /default_shipping_fee = EXCLUDED\.default_shipping_fee/)
  assert.doesNotMatch(upsert.sql, /currency\s*=\s*EXCLUDED\.currency/)
  assert.deepEqual(upsert.values, ['23', 'USD', '12.50', '100.00', true, '17'])
  const audit = harness.calls.find(({ sql }) => sql.includes('INSERT INTO admin_audit_logs'))
  assert.match(audit.sql, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6\)/)
  assert.deepEqual(JSON.parse(audit.values[5]), {
    defaultShippingFee: '12.50',
    freeShippingThreshold: '100.00',
    cashOnDeliveryEnabled: true,
  })
  assert.deepEqual(result, {
    currency: 'USD',
    defaultShippingFee: '12.50',
    freeShippingThreshold: '100.00',
    cashOnDeliveryEnabled: true,
    updatedAt: '2026-11-29T00:00:00.000Z',
  })
  assert.deepEqual(harness.events, ['begin', 'commit', 'release'])
})

test('zone and rate inserts return generated IDs and scope zone lookup to the company', async () => {
  const harness = createPool({
    async executeClient(sql, values) {
      if (sql.includes('SELECT id FROM shipping_zones')) return [[{ id: values[0] }], []]
      if (sql.includes('INSERT INTO shipping_zones')) return [{ insertId: '41' }, []]
      if (sql.includes('INSERT INTO shipping_rates')) return [{ insertId: '72' }, []]
      return [{ affectedRows: 1 }, []]
    },
  })
  const service = createAdminShippingService(harness.pool)

  const zone = await service.createZone({
    code: 'central',
    name: 'Central',
    description: null,
    isActive: true,
  }, admin)
  const rate = await service.createRate({
    shippingZoneId: '41',
    city: 'Lahore',
    area: 'Central',
    shippingFee: '5.00',
    freeShippingThreshold: null,
    minimumDeliveryDays: 2,
    maximumDeliveryDays: 4,
    isActive: true,
  }, admin)

  assert.equal(zone.id, '41')
  assert.equal(rate.id, '72')
  const zoneInsert = harness.calls.find(({ sql }) => sql.includes('INSERT INTO shipping_zones'))
  const rateInsert = harness.calls.find(({ sql }) => sql.includes('INSERT INTO shipping_rates'))
  assert.match(zoneInsert.sql, /VALUES \(\$1, \$2, \$3, \$4, \$5\)\s+RETURNING id/)
  assert.match(rateInsert.sql, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, \$9\)\s+RETURNING id/)
  assert.deepEqual(zoneInsert.values, ['23', 'central', 'Central', null, true])
  assert.deepEqual(rateInsert.values, ['23', '41', 'Lahore', 'Central', '5.00', null, 2, 4, true])
  assert.ok(harness.calls.some(({ sql, values }) =>
    sql.includes('FROM shipping_zones WHERE id = $1 AND company_id = $2') &&
    values[0] === '41' && values[1] === '23',
  ))
  assert.ok(harness.calls.filter(({ sql }) => sql.includes('INSERT INTO admin_audit_logs')).length === 2)
})

test('zone and rate updates use ordered PostgreSQL placeholders and tenant predicates', async () => {
  const harness = createPool({
    async executeClient(sql) {
      if (sql.includes('SELECT id FROM shipping_zones')) return [[{ id: '41' }], []]
      if (sql.includes('FROM shipping_rates')) {
        return [[{
          shippingZoneId: '41',
          city: 'Lahore',
          area: 'Central',
          shippingFee: '5.00',
          freeShippingThreshold: null,
          minimumDeliveryDays: 2,
          maximumDeliveryDays: 4,
          isActive: true,
        }], []]
      }
      return [{ affectedRows: 1 }, []]
    },
  })
  const service = createAdminShippingService(harness.pool)

  await service.updateZone('41', { name: 'Central City', isActive: false }, admin)
  await service.updateRate('72', { city: 'Lahore City', shippingFee: '6.00' }, admin)

  const zoneUpdate = harness.calls.find(({ sql }) => sql.includes('UPDATE shipping_zones'))
  assert.match(zoneUpdate.sql, /name = \$1, is_active = \$2 WHERE id = \$3 AND company_id = \$4/)
  assert.deepEqual(zoneUpdate.values, ['Central City', false, '41', '23'])
  const rateSelect = harness.calls.find(({ sql }) => sql.includes('FROM shipping_rates'))
  assert.match(rateSelect.sql, /WHERE id = \$1 AND company_id = \$2[\s\S]*FOR UPDATE/)
  assert.deepEqual(rateSelect.values, ['72', '23'])
  const rateUpdate = harness.calls.find(({ sql }) => sql.includes('UPDATE shipping_rates'))
  assert.match(rateUpdate.sql, /city = \$1, shipping_fee = \$2 WHERE id = \$3 AND company_id = \$4/)
  assert.deepEqual(rateUpdate.values, ['Lahore City', '6.00', '72', '23'])
})

test('PostgreSQL unique violations retain the shipping conflict response', async () => {
  const harness = createPool({
    async executeClient(sql) {
      if (sql.includes('INSERT INTO shipping_zones')) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' })
      }
      return [[], []]
    },
  })
  const service = createAdminShippingService(harness.pool)

  await assert.rejects(
    service.createZone({ code: 'central', name: 'Central', isActive: true }, admin),
    (error) => error.statusCode === 409 &&
      error.code === 'SHIPPING_CONFIGURATION_CONFLICT',
  )
  assert.ok(harness.events.includes('rollback'))
  assert.ok(harness.events.includes('release'))
})

test('shipping audit failures roll back and always release the checked-out client', async () => {
  const harness = createPool({
    async executeClient(sql) {
      if (sql.includes('INSERT INTO shipping_zones')) return [{ insertId: '41' }, []]
      if (sql.includes('INSERT INTO admin_audit_logs')) throw new Error('audit failed')
      return [[], []]
    },
  })
  const service = createAdminShippingService(harness.pool)

  await assert.rejects(
    service.createZone({ code: 'central', name: 'Central', isActive: true }, admin),
    /audit failed/,
  )
  assert.deepEqual(harness.events, ['begin', 'rollback', 'release'])
})
