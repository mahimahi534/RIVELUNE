import { CATALOG_API_BASE_URL } from './catalogApi.js'
import { getStoreRequestHeaders } from './storeContext.js'

export class NewsletterApiError extends Error {
  constructor(message, { status, code, cause } = {}) {
    super(message, { cause })
    this.name = 'NewsletterApiError'
    this.status = status
    this.code = code
  }
}

export async function subscribeToNewsletter(email) {
  let response
  try {
    response = await fetch(`${CATALOG_API_BASE_URL}/newsletter/subscriptions`, {
      method: 'POST',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...getStoreRequestHeaders(),
      },
      body: JSON.stringify({ email }),
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new NewsletterApiError(
      'We could not reach the newsletter service. Check your connection and try again.',
      { code: 'NETWORK_ERROR', cause: error },
    )
  }

  let payload
  try {
    payload = await response.json()
  } catch (error) {
    throw new NewsletterApiError('The newsletter service returned an invalid response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      cause: error,
    })
  }

  if (!response.ok) {
    const apiError = payload?.error
    throw new NewsletterApiError(
      typeof apiError?.message === 'string'
        ? apiError.message
        : 'Your subscription could not be saved. Please try again.',
      {
        status: response.status,
        code: typeof apiError?.code === 'string' ? apiError.code : 'NEWSLETTER_ERROR',
      },
    )
  }

  const subscription = payload?.subscription
  if (
    subscription?.subscribed !== true ||
    typeof subscription.alreadySubscribed !== 'boolean'
  ) {
    throw new NewsletterApiError('The newsletter service returned an invalid response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
    })
  }
  return { alreadySubscribed: subscription.alreadySubscribed }
}
