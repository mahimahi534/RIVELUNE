import { CATALOG_API_BASE_URL } from './catalogApi.js'
import { getStoreRequestHeaders } from './storeContext.js'

export class CheckoutApiError extends Error {
  constructor(message, { status, code, details, cause } = {}) {
    super(message, { cause })
    this.name = 'CheckoutApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

async function post(path, body, idempotencyKey) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...getStoreRequestHeaders(),
  }
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey

  let response
  try {
    response = await fetch(`${CATALOG_API_BASE_URL}${path}`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(body),
    })
  } catch (error) {
    throw new CheckoutApiError('Checkout could not reach the store. Check your connection and try again.', {
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }

  let payload
  try {
    payload = await response.json()
  } catch (error) {
    throw new CheckoutApiError('The store returned an invalid response. Please try again.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      cause: error,
    })
  }

  if (!response.ok) {
    const apiError = payload?.error
    throw new CheckoutApiError(
      typeof apiError?.message === 'string'
        ? apiError.message
        : 'The request could not be completed. Please try again.',
      {
        status: response.status,
        code: typeof apiError?.code === 'string' ? apiError.code : 'CHECKOUT_ERROR',
        details: Array.isArray(apiError?.details) ? apiError.details : [],
      },
    )
  }
  return payload
}

export async function getCheckoutQuote(body) {
  const payload = await post('/checkout/quote', body)
  const quote = payload?.quote
  if (!quote || !Array.isArray(quote.items) || !quote.totals || typeof quote.currency !== 'string') {
    throw new CheckoutApiError('The store returned an invalid checkout quote.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return quote
}

export async function placeGuestOrder(body, idempotencyKey) {
  const payload = await post('/checkout/orders', body, idempotencyKey)
  const order = payload?.order
  if (!order || typeof order.orderNumber !== 'string' || !Array.isArray(order.items) || !order.totals) {
    throw new CheckoutApiError('The store returned an invalid order confirmation.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return order
}

export async function trackGuestOrder(body) {
  const payload = await post('/orders/track', body)
  const order = payload?.order
  if (!order || typeof order.orderNumber !== 'string' || !Array.isArray(order.history)) {
    throw new CheckoutApiError('The store returned an invalid tracking response.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return order
}

export async function submitGuestPaymentProof(body, file) {
  const formData = new FormData()
  formData.append('orderNumber', body.orderNumber)
  formData.append('phone', body.phone)
  formData.append('transactionReference', body.transactionReference)
  formData.append('receipt', file, file.name)

  let response
  try {
    response = await fetch(`${CATALOG_API_BASE_URL}/orders/payment-proof`, {
      method: 'POST',
      headers: { Accept: 'application/json', ...getStoreRequestHeaders() },
      credentials: 'include',
      body: formData,
    })
  } catch (error) {
    throw new CheckoutApiError('Payment proof could not reach the store. Check your connection and try again.', {
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }

  let payload
  try {
    payload = await response.json()
  } catch (error) {
    throw new CheckoutApiError('The store returned an invalid response. Please try again.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      cause: error,
    })
  }
  if (!response.ok) {
    const apiError = payload?.error
    throw new CheckoutApiError(
      typeof apiError?.message === 'string'
        ? apiError.message
        : 'Payment proof could not be submitted. Please try again.',
      {
        status: response.status,
        code: typeof apiError?.code === 'string' ? apiError.code : 'PAYMENT_PROOF_ERROR',
        details: Array.isArray(apiError?.details) ? apiError.details : [],
      },
    )
  }
  if (payload?.payment?.submitted !== true || payload.payment.paymentStatus !== 'pending') {
    throw new CheckoutApiError('The store returned an invalid payment confirmation.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return payload.payment
}
