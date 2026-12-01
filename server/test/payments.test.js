import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import test from 'node:test'
import { fileTypeFromBuffer } from 'file-type'
import { createApp } from '../src/app.js'
import { createPaymentsService } from '../src/services/payments.service.js'

const origin = 'http://localhost:5173'
const receiptBytes = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
  'hex',
)

async function withMockReceiptStorage(callback) {
  const receipts = new Map()
  function createMetadata(storageKey, originalFilename) {
    return {
      storageKey,
      contentType: 'image/png',
      sizeBytes: receiptBytes.length,
      sha256: createHash('sha256').update(receiptBytes).digest('hex'),
      originalFilename,
    }
  }
  const storage = {
    async save(file) {
      const detectedType = await fileTypeFromBuffer(file.buffer)
      if (!detectedType || detectedType.mime !== file.mimetype) {
        throw Object.assign(new Error('Invalid payment receipt.'), {
          statusCode: 400,
          code: 'INVALID_PAYMENT_RECEIPT',
        })
      }
      const storageKey = `${randomUUID()}.png`
      const result = createMetadata(
        storageKey,
        file.originalname.replace(/\\/g, '/').split('/').pop(),
      )
      receipts.set(storageKey, Buffer.from(file.buffer))
      return result
    },
    createUploadAuthorization(paymentId) {
      const uuid = randomUUID()
      return {
        cloudName: 'rivelune-test',
        apiKey: 'test-key',
        publicId: `rivelune/payment-receipts/${uuid}`,
        folder: 'rivelune/payment-receipts',
        timestamp: Math.floor(Date.now() / 1000),
        signature: 'a'.repeat(40),
        context: `payment_id=${paymentId}|upload_token=${randomUUID()}`,
        type: 'authenticated',
        resourceType: 'image',
        allowedFormats: ['jpg', 'png', 'webp'],
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      }
    },
    async saveUploaded(uploadAuthorization) {
      const uuid = uploadAuthorization.publicId.split('/').pop()
      const storageKey = `${uuid}.png`
      const result = createMetadata(storageKey, uploadAuthorization.originalFilename)
      receipts.set(storageKey, Buffer.from(receiptBytes))
      return result
    },
    async read(storageKey) {
      const receipt = receipts.get(storageKey)
      if (!receipt) {
        const error = new Error('Payment receipt was not found.')
        error.code = 'PAYMENT_RECEIPT_NOT_FOUND'
        error.statusCode = 404
        throw error
      }
      return receipt
    },
    async delete(storageKey) {
      receipts.delete(storageKey)
    },
  }
  await callback({ storage })
}

function createPaymentPool({
  method = 'easypaisa',
  status = 'pending',
  orderNumber = 'RL-20261124-ABCDEF0123456789ABCD',
  phone = '+923001234567',
  companyId = '1',
  submissionCount = '0',
  submissionRows = [],
  settingsRows = [],
  failHistoryInsert = false,
  duplicateTransactionReference = false,
  failCommitAfterPersist = false,
} = {}) {
  const state = {
    payment: {
      id: '8',
      order_id: '5',
      company_id: companyId,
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
    submissionCount,
    submissionRows,
    settingsRows,
    calls: [],
  }

  async function query(sql, values = []) {
    state.calls.push({ sql, values })
    if (sql.includes('WHERE order_record.order_number = $1')) {
      const matched = values[0] === state.payment.order_number &&
        values[1] === state.payment.customer_phone &&
        String(values[2]) === String(state.payment.company_id)
      assert.equal(String(values[2]), String(companyId))
      assert.match(sql, /order_record\.company_id = \$3/)
      return [matched ? [{
        order_id: state.payment.order_id,
        order_number: state.payment.order_number,
        payment_id: state.payment.id,
        method: state.payment.method,
        status: state.payment.status,
      }] : [], []]
    }
    if (sql.startsWith('SELECT id') && sql.includes('FROM payment_receipts')) {
      if (sql.includes('storage_key = $1')) {
        return [
          state.receipts.filter((receipt) => receipt.storage_key === String(values[0]))
            .map((receipt) => ({ id: receipt.id })),
          [],
        ]
      }
      return [
        state.receipts.filter((receipt) => receipt.payment_id === String(values[0]))
          .map((receipt) => ({ id: receipt.id })),
        [],
      ]
    }
    if (sql.startsWith('INSERT INTO payment_receipts')) {
      assert.match(sql, /VALUES \(\$1, 'private_object', \$2, \$3, \$4, \$5, \$6\)\s+RETURNING id/i)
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
        if (duplicateTransactionReference) {
          throw Object.assign(new Error('duplicate transaction reference'), { code: '23505' })
        }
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
    if (sql.startsWith('SELECT payment.id, payment.order_id') && sql.includes('WHERE payment.id = $1')) {
      assert.match(sql, /payment\.id = \$1/)
      assert.match(sql, /order_record\.company_id = \$2/)
      if (String(values[1]) !== String(state.payment.company_id)) return [[], []]
      return [[{
        id: state.payment.id,
        order_id: state.payment.order_id,
        method: state.payment.method,
        status: state.payment.status,
      }], []]
    }
    if (sql.startsWith('SELECT payment.id, payment.method')) {
      assert.match(sql, /payment\.id = \$1/)
      assert.match(sql, /order_record\.company_id = \$2/)
      if (String(values[1]) !== String(state.payment.company_id)) return [[], []]
      return [[{ id: state.payment.id, method: state.payment.method, status: state.payment.status }], []]
    }
    if (sql.startsWith('SELECT storage_key, content_type')) {
      if (String(values[2]) !== String(state.payment.company_id)) return [[], []]
      const receipt = state.receipts.find((item) =>
        item.id === String(values[0]) && item.payment_id === String(values[1]),
      )
      return [receipt ? [{
        storage_key: receipt.storage_key,
        content_type: receipt.content_type,
      }] : [], []]
    }
    if (sql.startsWith('INSERT INTO payment_status_history')) {
      if (failHistoryInsert) throw new Error('payment history insert failed')
      state.history.push({ sql, values })
      return [{ insertId: state.history.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO admin_audit_logs')) {
      state.audits.push({ sql, values })
      return [{ insertId: state.audits.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('SELECT COUNT(DISTINCT payment.id)')) {
      assert.match(sql, /payment\.status = \$1/)
      assert.match(sql, /order_record\.company_id = \$2/)
      return [[{ total: state.submissionCount }], []]
    }
    if (sql.includes('JOIN payment_receipts receipt ON receipt.id')) {
      assert.match(sql, /payment\.status = \$1/)
      assert.match(sql, /order_record\.company_id = \$2/)
      assert.match(sql, /LIMIT \$3 OFFSET \$4/)
      return [state.submissionRows ?? [], []]
    }
    if (sql.startsWith('SELECT easypaisa_enabled')) {
      assert.match(sql, /company_id = \$1/)
      assert.equal(String(values[0]), String(state.payment.company_id))
      return [state.settingsRows, []]
    }
    throw new Error(`Unexpected payment query: ${sql}`)
  }

  return {
    state,
    query,
    execute: query,
    async getConnection() {
      let snapshot
      return {
        query,
        execute: query,
        async beginTransaction() {
          snapshot = structuredClone(state)
        },
        async commit() {
          snapshot = null
          if (failCommitAfterPersist) throw new Error('database connection lost after commit')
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

const proofDetails = {
  orderNumber: 'RL-20261124-ABCDEF0123456789ABCD',
  phone: '03001234567',
}

test('payment settings map PostgreSQL booleans without numeric coercion', async () => {
  const pool = createPaymentPool({
    settingsRows: [{
      easypaisa_enabled: true,
      easypaisa_account_name: 'RIVELUNE',
      easypaisa_account_number: '03001234567',
      easypaisa_instructions: 'Use order number.',
      jazzcash_enabled: false,
      jazzcash_account_name: null,
      jazzcash_account_number: null,
      jazzcash_instructions: null,
      updated_at: '2026-11-29T00:00:00.000Z',
    }],
  })
  const settings = await createPaymentsService(pool, {}).getSettings('1')
  assert.equal(settings.easypaisa.enabled, true)
  assert.equal(settings.jazzcash.enabled, false)
  assert.deepEqual(pool.state.calls[0].values, ['1'])
  assert.match(pool.state.calls[0].sql, /company_id = \$1/)
})

test('payment submission listing validates totals and receipt sizes and binds pagination', async (t) => {
  const submission = {
    id: '9007199254740993',
    order_id: '9007199254740994',
    order_number: 'RL-20261124-ABCDEF0123456789ABCD',
    customer_name: 'Amina Khan',
    customer_phone: '+923001234567',
    method: 'easypaisa',
    status: 'pending',
    amount: '450.00',
    currency: 'PKR',
    transaction_reference: 'EP-20261124-884221',
    created_at: '2026-11-24T00:00:00.000Z',
    receipt_id: '9007199254740995',
    content_type: 'image/png',
    size_bytes: '5242880',
    uploaded_at: '2026-11-24T00:00:00.000Z',
  }
  const query = { status: 'pending', page: 2, limit: 10 }

  await t.test('safe results preserve BIGINT IDs as strings', async () => {
    const pool = createPaymentPool({ submissionCount: '21', submissionRows: [submission] })
    const result = await createPaymentsService(pool, {}).listSubmissions(query, '1')
    assert.equal(result.items[0].id, submission.id)
    assert.equal(result.items[0].orderId, submission.order_id)
    assert.equal(result.items[0].receipt.id, submission.receipt_id)
    assert.equal(result.items[0].receipt.sizeBytes, 5242880)
    assert.deepEqual(result.pagination, { page: 2, limit: 10, total: 21, totalPages: 3 })
    const [countCall, pageCall] = pool.state.calls
    assert.match(countCall.sql, /payment\.status = \$1/)
    assert.match(countCall.sql, /order_record\.company_id = \$2/)
    assert.deepEqual(countCall.values, ['pending', '1'])
    assert.match(pageCall.sql, /payment\.status = \$1/)
    assert.match(pageCall.sql, /order_record\.company_id = \$2/)
    assert.match(pageCall.sql, /LIMIT \$3 OFFSET \$4/)
    assert.deepEqual(pageCall.values, ['pending', '1', 10, 10])
  })

  await t.test('unsafe submission count is rejected', async () => {
    const pool = createPaymentPool({ submissionCount: '9007199254740992' })
    await assert.rejects(
      createPaymentsService(pool, {}).listSubmissions(query, '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })

  await t.test('unsafe receipt size is rejected', async () => {
    const pool = createPaymentPool({
      submissionCount: '1',
      submissionRows: [{ ...submission, size_bytes: '9007199254740992' }],
    })
    await assert.rejects(
      createPaymentsService(pool, {}).listSubmissions(query, '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })
})

test('receipt finalization cleans unregistered assets but preserves assets retained by a commit', async (t) => {
  for (const scenario of [
    { name: 'transaction reference unique violation', options: { duplicateTransactionReference: true }, expectedCode: 'PAYMENT_REFERENCE_ALREADY_USED' },
    { name: 'history write failure', options: { failHistoryInsert: true }, expectedCode: undefined },
    {
      name: 'connection loss after a committed transaction',
      options: { failCommitAfterPersist: true },
      expectedCommitError: true,
      expectedPersisted: true,
    },
  ]) {
    await t.test(scenario.name, async () => {
      await withMockReceiptStorage(async ({ storage }) => {
        const pool = createPaymentPool(scenario.options)
        const deletedKeys = []
        const receiptStorage = {
          async save(file) {
            const result = await storage.save(file)
            return result
          },
          async delete(key) {
            deletedKeys.push(key)
            return storage.delete(key)
          },
          read: (key) => storage.read(key),
        }
        const service = createPaymentsService(pool, receiptStorage)
        await assert.rejects(
          service.submitProof({
            orderNumber: pool.state.payment.order_number,
            phone: pool.state.payment.customer_phone,
            transactionReference: 'EP-20261124-884221',
            file: {
              buffer: receiptBytes,
              size: receiptBytes.length,
              mimetype: 'image/png',
              originalname: 'receipt.png',
            },
          }, '1'),
          scenario.expectedCode
            ? { code: scenario.expectedCode }
            : scenario.expectedCommitError
              ? /database connection lost after commit/
              : /payment history insert failed/,
        )
        assert.equal(pool.state.receipts.length, scenario.expectedPersisted ? 1 : 0)
        assert.equal(pool.state.payment.status, 'pending')
        assert.equal(pool.state.history.length, scenario.expectedPersisted ? 1 : 0)
        assert.equal(deletedKeys.length, scenario.expectedPersisted ? 0 : 1)
        if (scenario.expectedPersisted) {
          assert.ok(await storage.read(pool.state.receipts[0].storage_key))
        } else {
          await assert.rejects(storage.read(deletedKeys[0]), { code: 'PAYMENT_RECEIPT_NOT_FOUND' })
        }
      })
    })
  }
})

test('customer receipt endpoints authorize Cloudinary uploads and reject invalid or duplicate proofs', async () => {
  await withMockReceiptStorage(async ({ storage }) => {
    const pool = createPaymentPool()
    await withServer(pool, storage, async (baseUrl) => {
      const unauthorizedReceiptView = await fetch(
        `${baseUrl}/api/admin/payments/8/receipts/20`,
      )
      assert.equal(unauthorizedReceiptView.status, 401)

      const uploadAuthorizationResponse = await fetch(
        `${baseUrl}/api/orders/payment-proof/upload-authorization`,
        {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(proofDetails),
        },
      )
      assert.equal(uploadAuthorizationResponse.status, 200)
      const uploadAuthorization = (await uploadAuthorizationResponse.json()).upload
      assert.equal(uploadAuthorization.type, 'authenticated')
      assert.equal('apiSecret' in uploadAuthorization, false)

      const submissionBody = {
        ...proofDetails,
        transactionReference: 'EP-20261124-884221',
        uploadedReceipt: {
          publicId: uploadAuthorization.publicId,
          timestamp: uploadAuthorization.timestamp,
          signature: 'invalid',
          context: uploadAuthorization.context,
          originalFilename: 'transfer.png',
        },
      }
      const invalid = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(submissionBody),
      })
      assert.equal(invalid.status, 400)
      assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR')
      assert.equal(pool.state.receipts.length, 0)

      const submitted = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...submissionBody,
          uploadedReceipt: {
            ...submissionBody.uploadedReceipt,
            signature: uploadAuthorization.signature,
          },
        }),
      })
      assert.equal(submitted.status, 201, await submitted.clone().text())
      assert.equal((await submitted.json()).payment.paymentStatus, 'pending')
      assert.equal(pool.state.payment.transaction_reference, 'EP-20261124-884221')
      assert.equal(pool.state.receipts.length, 1)

      const duplicate = await fetch(`${baseUrl}/api/orders/payment-proof`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...submissionBody,
          uploadedReceipt: {
            ...submissionBody.uploadedReceipt,
            signature: uploadAuthorization.signature,
          },
        }),
      })
      assert.equal(duplicate.status, 409)
      assert.equal((await duplicate.json()).error.code, 'PAYMENT_PROOF_ALREADY_SUBMITTED')

      const mismatch = await fetch(`${baseUrl}/api/orders/payment-proof/upload-authorization`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...proofDetails, phone: '03009999999' }),
      })
      assert.equal(mismatch.status, 404)
      assert.equal(pool.state.receipts.length, 1)
    })
  })
})

test('disallowed origins cannot request payment receipt upload authorization', async () => {
  await withMockReceiptStorage(async ({ storage }) => {
    const pool = createPaymentPool()
    await withServer(pool, storage, async (baseUrl) => {
      const denied = await fetch(`${baseUrl}/api/orders/payment-proof/upload-authorization`, {
        method: 'POST',
        headers: {
          Origin: 'https://not-rivelune.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(proofDetails),
      })
      assert.equal(denied.status, 403)
      assert.equal(pool.state.receipts.length, 0)
    })
  })
})

test('administrators can approve or reject pending wallet transfers with history and audits', async () => {
  await withMockReceiptStorage(async ({ storage }) => {
    const approvedPool = createPaymentPool()
    const approvedService = createPaymentsService(approvedPool, storage)
    const admin = { id: '3', role: 'owner', companyId: '1' }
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
    }, '1')
    const approval = await approvedService.approve('8', admin)
    assert.equal(approval.status, 'verified')
    assert.equal(approvedPool.state.payment.verified_by_admin_id, '3')
    assert.equal(approvedPool.state.paymentHistory?.length ?? approvedPool.state.history.length, 2)
    assert.ok(approvedPool.state.audits.some(({ values }) => values.includes('payment.approved')))
    const receipt = await approvedService.readReceipt('8', approvedPool.state.receipts[0].id, '1')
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
    }, '1')
    const rejection = await rejectedService.reject('8', 'Transaction amount could not be matched.', admin)
    assert.equal(rejection.status, 'failed')
    assert.equal(rejectedPool.state.payment.verified_by_admin_id, '3')
    assert.ok(rejectedPool.state.history.some(({ values }) =>
      values.includes('Transaction amount could not be matched.'),
    ))
    assert.ok(rejectedPool.state.audits.some(({ values }) => values.includes('payment.rejected')))
  })
})
