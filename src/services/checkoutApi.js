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

async function uploadPrivateReceiptToCloudinary(file, upload) {
  const formData = new FormData()
  formData.append('file', file, file.name)
  formData.append('api_key', upload.apiKey)
  formData.append('timestamp', String(upload.timestamp))
  formData.append('signature', upload.signature)
  formData.append('folder', upload.folder)
  formData.append('public_id', upload.publicId.slice(upload.folder.length + 1))
  formData.append('type', upload.type)
  formData.append('context', upload.context)
  formData.append('overwrite', String(upload.overwrite))
  formData.append('unique_filename', String(upload.uniqueFilename))
  formData.append('use_filename', String(upload.useFilename))
  formData.append('allowed_formats', upload.allowedFormats.join(','))

  let response
  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(upload.cloudName)}/image/upload`,
      {
        method: 'POST',
      body: formData,
      },
    )
  } catch (error) {
    throw new CheckoutApiError('The receipt upload could not reach its storage provider. Try again.', {
      code: 'NETWORK_ERROR',
      cause: error,
    })
  }
  if (!response.ok) {
    throw new CheckoutApiError('The receipt could not be uploaded. Check the image and try again.', {
      status: response.status,
      code: 'RECEIPT_UPLOAD_FAILED',
    })
  }
  await response.body?.cancel()
}

export async function submitGuestPaymentProof(body, file) {
  const authorizationPayload = await post('/orders/payment-proof/upload-authorization', {
    orderNumber: body.orderNumber,
    phone: body.phone,
  })
  const upload = authorizationPayload?.upload
  if (
    typeof upload?.cloudName !== 'string' ||
    typeof upload.apiKey !== 'string' ||
    typeof upload.publicId !== 'string' ||
    typeof upload.folder !== 'string' ||
    typeof upload.timestamp !== 'number' ||
    typeof upload.signature !== 'string' ||
    typeof upload.context !== 'string' ||
    upload.type !== 'authenticated' ||
    !Array.isArray(upload.allowedFormats)
  ) {
    throw new CheckoutApiError('The store returned invalid receipt upload authorization.', {
      code: 'INVALID_RESPONSE',
    })
  }
  await uploadPrivateReceiptToCloudinary(file, upload)

  const payload = await post('/orders/payment-proof', {
    ...body,
    uploadedReceipt: {
      publicId: upload.publicId,
      timestamp: upload.timestamp,
      signature: upload.signature,
      context: upload.context,
      originalFilename: file.name,
    },
  })
  if (payload?.payment?.submitted !== true || payload.payment.paymentStatus !== 'pending') {
    throw new CheckoutApiError('The store returned an invalid payment confirmation.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return payload.payment
}
