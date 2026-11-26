import assert from 'node:assert/strict'
import test from 'node:test'
import { NewsletterApiError, subscribeToNewsletter } from '../src/services/newsletterApi.js'

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('newsletter client returns new and duplicate subscription results', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const responses = [
    jsonResponse(201, {
      subscription: { subscribed: true, alreadySubscribed: false },
    }),
    jsonResponse(200, {
      subscription: { subscribed: true, alreadySubscribed: true },
    }),
  ]
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return responses.shift()
  }
  try {
    assert.deepEqual(
      await subscribeToNewsletter('reader@example.test'),
      { alreadySubscribed: false },
    )
    assert.deepEqual(
      await subscribeToNewsletter('reader@example.test'),
      { alreadySubscribed: true },
    )
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(requests[0].url.endsWith('/newsletter/subscriptions'))
  assert.equal(requests[0].options.credentials, 'omit')
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    email: 'reader@example.test',
  })
})

test('newsletter client surfaces safe API errors and rejects malformed success payloads', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => jsonResponse(503, {
    error: {
      code: 'NEWSLETTER_UNAVAILABLE',
      message: 'Please try again later.',
    },
  })
  try {
    await assert.rejects(
      subscribeToNewsletter('reader@example.test'),
      (error) => error instanceof NewsletterApiError &&
        error.code === 'NEWSLETTER_UNAVAILABLE' &&
        error.message === 'Please try again later.',
    )

    globalThis.fetch = async () => jsonResponse(201, { subscription: {} })
    await assert.rejects(
      subscribeToNewsletter('reader@example.test'),
      (error) => error instanceof NewsletterApiError && error.code === 'INVALID_RESPONSE',
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
