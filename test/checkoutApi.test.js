import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getCheckoutQuote,
  placeGuestOrder,
  submitGuestPaymentProof,
} from '../src/services/checkoutApi.js'
import { canSubmitCheckout, getCheckoutQuoteView } from '../src/data/checkoutQuoteState.js'

async function withFetch(fetchImpl, callback) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await callback()
  } finally {
    globalThis.fetch = originalFetch
  }
}

test('checkout API sends an idempotency key and returns the server order response', async () => {
  const order = {
    orderNumber: 'RL-20261124-ABCDEF0123456789ABCD',
    items: [],
    totals: { total: '0.00' },
  }
  await withFetch(async (url, options) => {
    assert.match(url, /\/checkout\/orders$/)
    assert.equal(options.headers['Idempotency-Key'], '17cb1f34-1803-4f07-9741-c2468e5435c1')
    assert.equal(options.credentials, 'include')
    return new Response(JSON.stringify({ order }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }, async () => {
    assert.deepEqual(
      await placeGuestOrder({}, '17cb1f34-1803-4f07-9741-c2468e5435c1'),
      order,
    )
  })
})

test('checkout API preserves safe validation errors and rejects malformed quote payloads', async () => {
  await withFetch(async () => new Response(JSON.stringify({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed.',
      details: [{ field: 'customer.phone', message: 'Enter a valid phone number.' }],
    },
  }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  }), async () => {
    await assert.rejects(
      getCheckoutQuote({}),
      (error) => error.code === 'VALIDATION_ERROR' &&
        error.details[0].field === 'customer.phone',
    )
  })

  await withFetch(async () => new Response(JSON.stringify({ quote: {} }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }), async () => {
    await assert.rejects(
      getCheckoutQuote({}),
      (error) => error.code === 'INVALID_RESPONSE',
    )
  })
})

test('checkout API returns the server-calculated quote without changing its totals', async () => {
  const quote = {
    items: [{ productId: '12', variantSku: 'DRESS-BLK-M', lineTotal: '12500.00' }],
    totals: { subtotal: '12500.00', discount: '0.00', shipping: '250.00', total: '12750.00' },
    currency: 'PKR',
    paymentOptions: [{ method: 'cod', label: 'Cash on delivery' }],
  }
  await withFetch(async (url, options) => {
    assert.match(url, /\/checkout\/quote$/)
    assert.equal(options.method, 'POST')
    return new Response(JSON.stringify({ quote }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }, async () => {
    assert.deepEqual(await getCheckoutQuote({ items: [] }), quote)
  })
})

test('payment receipt submission uploads directly to authenticated Cloudinary and finalizes by metadata', async () => {
  const upload = {
    cloudName: 'rivelune-test',
    apiKey: 'public-api-key',
    publicId: 'rivelune/payment-receipts/123e4567-e89b-42d3-a456-426614174000',
    folder: 'rivelune/payment-receipts',
    timestamp: 1800000000,
    signature: 'a'.repeat(40),
    context: 'payment_id=8|upload_token=123e4567-e89b-42d3-a456-426614174000',
    type: 'authenticated',
    allowedFormats: ['jpg', 'png', 'webp'],
    overwrite: false,
    uniqueFilename: false,
    useFilename: false,
  }
  const file = new Blob(['image bytes'], { type: 'image/png' })
  Object.defineProperty(file, 'name', { value: 'transfer.png' })
  const calls = []

  await withFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    if (String(url).endsWith('/orders/payment-proof/upload-authorization')) {
      return new Response(JSON.stringify({ upload }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (String(url).includes('api.cloudinary.com')) {
      assert.match(url, /\/image\/upload$/)
      assert.equal(options.method, 'POST')
      assert.equal('credentials' in options, false)
      const form = options.body
      assert.equal(form.get('api_key'), upload.apiKey)
      assert.equal(form.get('signature'), upload.signature)
      assert.equal(form.get('type'), 'authenticated')
      assert.equal(form.get('public_id'), upload.publicId.split('/').pop())
      assert.equal(form.get('folder'), upload.folder)
      assert.equal(form.has('api_secret'), false)
      return new Response('{"secure_url":"must-not-be-forwarded"}', { status: 200 })
    }
    assert.ok(String(url).endsWith('/orders/payment-proof'))
    const body = JSON.parse(options.body)
    assert.deepEqual(body.uploadedReceipt, {
      publicId: upload.publicId,
      timestamp: upload.timestamp,
      signature: upload.signature,
      context: upload.context,
      originalFilename: 'transfer.png',
    })
    assert.equal(JSON.stringify(body).includes('must-not-be-forwarded'), false)
    return new Response(JSON.stringify({
      payment: { submitted: true, paymentStatus: 'pending' },
    }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }, async () => {
    const result = await submitGuestPaymentProof({
      orderNumber: 'RL-20261124-ABCDEF0123456789ABCD',
      phone: '03001234567',
      transactionReference: 'EP-20261124-884221',
    }, file)
    assert.deepEqual(result, { submitted: true, paymentStatus: 'pending' })
  })

  assert.equal(calls.length, 3)
})

test('failed direct receipt uploads do not submit payment proof metadata', async () => {
  const upload = {
    cloudName: 'rivelune-test',
    apiKey: 'public-api-key',
    publicId: 'rivelune/payment-receipts/123e4567-e89b-42d3-a456-426614174000',
    folder: 'rivelune/payment-receipts',
    timestamp: 1800000000,
    signature: 'a'.repeat(40),
    context: 'payment_id=8|upload_token=123e4567-e89b-42d3-a456-426614174000',
    type: 'authenticated',
    allowedFormats: ['jpg', 'png', 'webp'],
  }
  const file = new Blob(['image bytes'], { type: 'image/png' })
  Object.defineProperty(file, 'name', { value: 'transfer.png' })
  const calls = []

  await withFetch(async (url) => {
    calls.push(String(url))
    if (calls.length === 1) {
      return new Response(JSON.stringify({ upload }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response('provider error', { status: 400 })
  }, async () => {
    await assert.rejects(
      submitGuestPaymentProof({
        orderNumber: 'RL-20261124-ABCDEF0123456789ABCD',
        phone: '03001234567',
        transactionReference: 'EP-20261124-884221',
      }, file),
      { code: 'RECEIPT_UPLOAD_FAILED' },
    )
  })
  assert.equal(calls.length, 2)
})

test('checkout quote state represents loading, success, failure, and null responses safely', () => {
  const requestKey = 'current-request'
  const items = [{ productId: '12' }]
  const paymentOption = { method: 'cod' }
  const validQuote = {
    items: [],
    totals: { subtotal: '0.00', discount: '0.00', shipping: '0.00', total: '0.00' },
    currency: 'PKR',
  }

  const loading = getCheckoutQuoteView(
    { key: '', status: 'idle', value: null, error: '' },
    requestKey,
    true,
  )
  assert.deepEqual(loading, { currentQuote: null, quoteError: '', quoteLoading: true })
  assert.equal(canSubmitCheckout({
    ...loading,
    previewItems: [],
    requestItems: items,
    selectedOption: paymentOption,
  }), false)

  const success = getCheckoutQuoteView(
    { key: requestKey, status: 'success', value: validQuote, error: '' },
    requestKey,
    true,
  )
  assert.equal(success.currentQuote, validQuote)
  assert.equal(success.quoteLoading, false)
  assert.equal(canSubmitCheckout({
    ...success,
    previewItems: [],
    requestItems: items,
    selectedOption: paymentOption,
  }), true)

  const failure = getCheckoutQuoteView(
    { key: requestKey, status: 'error', value: null, error: 'Shipping quote unavailable.' },
    requestKey,
    true,
  )
  assert.equal(failure.currentQuote, null)
  assert.equal(failure.quoteError, 'Shipping quote unavailable.')
  assert.equal(canSubmitCheckout({
    ...failure,
    previewItems: [],
    requestItems: items,
    selectedOption: paymentOption,
  }), false)

  const nullQuote = getCheckoutQuoteView(
    { key: requestKey, status: 'success', value: null, error: '' },
    requestKey,
    true,
  )
  assert.equal(nullQuote.currentQuote, null)
  assert.match(nullQuote.quoteError, /valid checkout quote/i)
  assert.equal(canSubmitCheckout({
    ...nullQuote,
    previewItems: [],
    requestItems: items,
    selectedOption: paymentOption,
  }), false)
})
