import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { createPaymentsService } from '../src/services/payments.service.js'
import { createPrivatePaymentReceiptStorage } from '../src/services/privatePaymentReceiptStorage.js'

const origin = 'http://localhost:5173'
const receiptBytes = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
  'hex',
)

async function withTemporaryStorage(callback) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rivelune-payment-receipts-'))
  const storage = createPrivatePaymentReceiptStorage({ directory })
  try {
    await callback({ directory, storage })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

function createPaymentPool({
  method = 'easypaisa',
  status = 'pending',
  orderNumber = 'RL-20261124-ABCDEF0123456789ABCD',
  phone = '+923001234567',
} = {}) {
  const state = {
    payment: {
      id: '8',
      order_id: '5',
      order_number: orderNumber,
      customer_name: 'Amina Khan',
      customer_phone: phone,
      method,
      status,
      amount: '450.00',
      currency: 'PKR',
      transaction_reference: null,
    },
    receipts: [],
    history: [],
    audits: [],
    nextReceiptId: 20,
  }

  async function execute(sql, values = []) {
    if (sql.includes('WHERE order_record.order_number = ?')) {
      const matched = values[0] === state.payment.order_number &&
        values[1] === state.payment.customer_phone
      return [matched ? [{
        order_id: state.payment.order_id,
        order_number: state.payment.order_number,
        payment_id: state.payment.id,
        method: state.payment.method,
        status: state.payment.status,
      }] : [], []]
    }
    if (sql.startsWith('SELECT id') && sql.includes('FROM payment_receipts')) {
      return [
        state.receipts.filter((receipt) => receipt.payment_id === String(values[0]))
          .map((receipt) => ({ id: receipt.id })),
        [],
      ]
    }
    if (sql.startsWith('INSERT INTO payment_receipts')) {
      const receipt = {
        id: String(state.nextReceiptId++),
        payment_id: String(values[0]),
        storage_key: values[1],
        original_filename: values[2],
        content_type: values[3],
        size_bytes: values[4],
        sha256: values[5],
      }
      state.receipts.push(receipt)
      return [{ insertId: receipt.id, affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE payments')) {
      if (sql.includes("status = 'pending'")) {
        state.payment.status = 'pending'
        state.payment.transaction_reference = values[0]
      } else if (sql.includes("status = 'failed'")) {
        state.payment.status = 'failed'
        state.payment.verified_by_admin_id = values[0]
        state.payment.verified_at = '2026-11-24 10:00:00'
      } else {
        state.payment.status = 'verified'
        state.payment.verified_by_admin_id = values[0]
        state.payment.verified_at = '2026-11-24 10:00:00'
      }
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('SELECT payment.id, payment.order_id')) {
      return [[{
        id: state.payment.id,
        order_id: state.payment.order_id,
        method: state.payment.method,
        status: state.payment.status,
      }], []]
    }
    if (sql.startsWith('SELECT payment.id, payment.method')) {
      return [[{ id: state.payment.id, method: state.payment.method, status: state.payment.status }], []]
    }
    if (sql.startsWith('SELECT storage_key, content_type')) {
      const receipt = state.receipts.find((item) =>
        item.id === String(values[0]) && item.payment_id === String(values[1]),
      )
      return [receipt ? [{
        storage_key: receipt.storage_key,
        content_type: receipt.content_type,
      }] : [], []]
    }
    if (sql.startsWith('INSERT INTO payment_status_history')) {
      state.history.push({ sql, values })
      return [{ insertId: state.history.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO admin_audit_logs')) {
      state.audits.push({ sql, values })
      return [{ insertId: state.audits.length, affectedRows: 1 }, []]
    }
    throw new Error(`Unexpected payment query: ${sql}`)
  }

  return {
    state,
    execute,
    async getConnection() {
      let snapshot
      return {
        execute,
        async beginTransaction() {
          snapshot = structuredClone(state)
        },
        async commit() {
          snapshot = null
        },
        async rollback() {
          if (snapshot) {
            for (const key of Object.keys(state)) state[key] = snapshot[key]
          }
        },
        release() {},
      }
    },
  }
}

async function withServer(pool, receiptStorage, callback) {
  const server = createServer(createApp({
    databaseHealthCheck: async () => true,
    databasePool: pool,
    paymentReceiptStorage: receiptStorage,
  }))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    await callback(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
}

function proofForm({ file = receiptBytes, type = 'image/png', filename = 'transfer.png' } = {}) {
  const form = new FormData()
  form.set('orderNumber', 'RL-20261124-ABCDEF0123456789ABCD')
  form.set('phone', '03001234567')
  form.set('transactionReference', 'EP-20261124-884221')
  form.set('receipt', new Blob([file], { type }), filename)
  return form
}

test('private payment receipt storage verifies image bytes and keeps keys private', async () => {
  await withTemporaryStorage(async ({ storage }) => {
    const saved = await storage.save({
      buffer: receiptBytes,
      size: receiptBytes.length,
      mimetype: 'image/png',
      originalname: '..\\transfer.png',
    })
    assert.match(saved.storageKey, /^[0-9a-f-]{36}\.png$/i)
    assert.equal(saved.contentType, 'image/png')
    assert.equal(saved.originalFilename, 'transfer.png')
    assert.deepEqual(await storage.read(saved.storageKey), receiptBytes)
    await assert.rejects(storage.read('..\\transfer.png'), { code: 'PAYMENT_RECEIPT_NOT_FOUND' })
    await storage.delete(saved.storageKey)
    await assert.rejects(storage.read(saved.storageKey), { code: 'PAYMENT_RECEIPT_NOT_FOUND' })
  })
})

test('customer receipt endpoint stores one verified proof and rejects duplicates and invalid uploads', async () => {
  await withTemporaryStorage(async ({ storage }) => {
    const pool = createPaymentPool()
    await withServer(pool, storage, async (baseUrl) => {
      const unauthorizedReceiptView = await fetch(
        `${baseUrl}/api/admin/payments/8/receipts/20`,
      )
      assert.equal(unauthorizedReceiptView.status, 401)

      const invalid = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin },
        body: proofForm({ file: Buffer.from('not an image') }),
      })
      assert.equal(invalid.status, 400)
      assert.equal((await invalid.json()).error.code, 'INVALID_PAYMENT_RECEIPT')
      assert.equal(pool.state.receipts.length, 0)

      const submitted = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin },
        body: proofForm(),
      })
      assert.equal(submitted.status, 201, await submitted.clone().text())
      assert.equal((await submitted.json()).payment.paymentStatus, 'pending')
      assert.equal(pool.state.payment.transaction_reference, 'EP-20261124-884221')
      assert.equal(pool.state.receipts.length, 1)

      const duplicate = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin },
        body: proofForm(),
      })
      assert.equal(duplicate.status, 409)
      assert.equal((await duplicate.json()).error.code, 'PAYMENT_PROOF_ALREADY_SUBMITTED')

      const wrongPhone = proofForm()
      wrongPhone.set('phone', '03009999999')
      const mismatch = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin },
        body: wrongPhone,
      })
      assert.equal(mismatch.status, 404)
      assert.equal(pool.state.receipts.length, 1)
    })
  })
})

test('oversized receipts and disallowed upload origins are rejected', async () => {
  await withTemporaryStorage(async ({ storage }) => {
    const pool = createPaymentPool()
    await withServer(pool, storage, async (baseUrl) => {
      const oversizedBytes = Buffer.alloc(5 * 1024 * 1024 + 1)
      receiptBytes.copy(oversizedBytes)
      const oversized = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin },
        body: proofForm({ file: oversizedBytes }),
      })
      assert.equal(oversized.status, 413)
      assert.equal((await oversized.json()).error.code, 'PAYMENT_RECEIPT_TOO_LARGE')

      const denied = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: 'https://not-rivelune.example' },
        body: proofForm(),
      })
      assert.equal(denied.status, 403)
      assert.equal(pool.state.receipts.length, 0)
    })
  })
})

test('administrators can approve or reject pending wallet transfers with history and audits', async () => {
  await withTemporaryStorage(async ({ storage }) => {
    const approvedPool = createPaymentPool()
    const approvedService = createPaymentsService(approvedPool, storage)
    const admin = { id: '3', role: 'owner' }
    await approvedService.submitProof({
      orderNumber: approvedPool.state.payment.order_number,
      phone: approvedPool.state.payment.customer_phone,
      transactionReference: 'EP-20261124-884221',
      file: {
        buffer: receiptBytes,
        size: receiptBytes.length,
        mimetype: 'image/png',
        originalname: 'receipt.png',
      },
    })
    const approval = await approvedService.approve('8', admin)
    assert.equal(approval.status, 'verified')
    assert.equal(approvedPool.state.payment.verified_by_admin_id, '3')
    assert.equal(approvedPool.state.paymentHistory?.length ?? approvedPool.state.history.length, 2)
    assert.ok(approvedPool.state.audits.some(({ values }) => values.includes('payment.approved')))
    const receipt = await approvedService.readReceipt('8', approvedPool.state.receipts[0].id)
    assert.deepEqual(receipt.data, receiptBytes)

    const rejectedPool = createPaymentPool()
    const rejectedService = createPaymentsService(rejectedPool, storage)
    await rejectedService.submitProof({
      orderNumber: rejectedPool.state.payment.order_number,
      phone: rejectedPool.state.payment.customer_phone,
      transactionReference: 'EP-20261124-884222',
      file: {
        buffer: receiptBytes,
        size: receiptBytes.length,
        mimetype: 'image/png',
        originalname: 'receipt.png',
      },
    })
    const rejection = await rejectedService.reject('8', 'Transaction amount could not be matched.', admin)
    assert.equal(rejection.status, 'failed')
    assert.equal(rejectedPool.state.payment.verified_by_admin_id, '3')
    assert.ok(rejectedPool.state.history.some(({ values }) =>
      values.includes('Transaction amount could not be matched.'),
    ))
    assert.ok(rejectedPool.state.audits.some(({ values }) => values.includes('payment.rejected')))
  })
})
