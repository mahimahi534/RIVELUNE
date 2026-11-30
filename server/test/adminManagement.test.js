import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminShippingService } from '../src/services/adminShipping.service.js'
import { createPaymentsService } from '../src/services/payments.service.js'

function createTransactionalPool({ failAudit = false, settings } = {}) {
  const calls = []
  const connection = {
    async beginTransaction() {
      calls.push('begin')
    },
    async query(sql) {
      calls.push(sql)
      if (failAudit && sql.includes('INSERT INTO admin_audit_logs')) {
        throw new Error('audit write failed')
      }
      if (sql.includes('FROM payment_settings')) return [[{ id: 1 }], []]
      if (sql.includes('UPDATE payment_settings')) {
        return [{ affectedRows: 0 }, []]
      }
      if (sql.includes('INSERT INTO shipping_zones')) {
        return [{ insertId: 12, affectedRows: 1 }, []]
      }
      return [{ affectedRows: 1 }, []]
    },
    execute(sql, values) {
      return this.query(sql, values)
    },
    async commit() {
      calls.push('commit')
    },
    async rollback() {
      calls.push('rollback')
    },
    release() {
      calls.push('release')
    },
  }
  return {
    calls,
    getConnection: async () => connection,
    async query(sql) {
      calls.push(sql)
      if (sql.includes('FROM payment_settings')) return [[settings], []]
      throw new Error(`Unexpected pool query: ${sql}`)
    },
    execute(sql, values) {
      return this.query(sql, values)
    },
  }
}

const admin = { id: '7', companyId: '23' }
const paymentSettings = {
  easypaisa_enabled: true,
  easypaisa_account_name: 'Rivelune',
  easypaisa_account_number: '03001234567',
  easypaisa_instructions: 'Use order number as reference.',
  jazzcash_enabled: false,
  jazzcash_account_name: null,
  jazzcash_account_number: null,
  jazzcash_instructions: null,
  updated_at: '2026-11-24 10:00:00',
}
const walletSettings = {
  easypaisa: {
    enabled: true,
    accountName: 'Rivelune',
    accountNumber: '03001234567',
    instructions: 'Use order number as reference.',
  },
  jazzcash: {
    enabled: false,
    accountName: '',
    accountNumber: '',
    instructions: '',
  },
}

test('payment settings and their audit entry commit together', async () => {
  const pool = createTransactionalPool({ settings: paymentSettings })
  const service = createPaymentsService(pool, {})

  const result = await service.updateSettings(walletSettings, admin)

  assert.equal(result.easypaisa.enabled, true)
  assert.equal(result.jazzcash.enabled, false)
  assert.ok(pool.calls.includes('commit'))
  assert.ok(pool.calls.some((sql) => typeof sql === 'string' && sql.includes('INSERT INTO admin_audit_logs')))
  assert.ok(pool.calls.some((sql) => typeof sql === 'string' && /company_id = \$1 LIMIT 1 FOR UPDATE/.test(sql)))
  assert.ok(pool.calls.some((sql) => typeof sql === 'string' && /easypaisa_enabled = \$1/.test(sql)))
  assert.ok(pool.calls.indexOf('commit') < pool.calls.indexOf('release'))
  assert.equal(pool.calls.includes('rollback'), false)
})

test('payment settings roll back when the audit entry cannot be recorded', async () => {
  const pool = createTransactionalPool({ failAudit: true })
  const service = createPaymentsService(pool, {})

  await assert.rejects(service.updateSettings(walletSettings, admin), /audit write failed/)
  assert.ok(pool.calls.includes('rollback'))
  assert.equal(pool.calls.includes('commit'), false)
  assert.ok(pool.calls.includes('release'))
})

test('shipping zone creation rolls back when the audit entry cannot be recorded', async () => {
  const pool = createTransactionalPool({ failAudit: true })
  const service = createAdminShippingService(pool)

  await assert.rejects(
    service.createZone({ code: 'central', name: 'Central', isActive: true }, admin),
    /audit write failed/,
  )
  assert.ok(pool.calls.includes('rollback'))
  assert.equal(pool.calls.includes('commit'), false)
  assert.ok(pool.calls.includes('release'))
})
