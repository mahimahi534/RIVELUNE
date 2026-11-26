import assert from 'node:assert/strict'
import test from 'node:test'
import { getCheckoutQuote, placeGuestOrder } from '../src/services/checkoutApi.js'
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
