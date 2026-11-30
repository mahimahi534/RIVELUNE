import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { createNewsletterService } from '../src/services/newsletter.service.js'
import { newsletterSubscriptionSchema } from '../src/validators/newsletter.schemas.js'

const origin = 'http://localhost:5173'

function createNewsletterPool({ duplicate = false, fail = false } = {}) {
  const subscriptions = []
  const calls = []
  const pool = {
    subscriptions,
    calls,
    async query(sql, values) {
      calls.push({ sql, values })
      if (sql.includes('FROM companies')) return [[{ id: '17' }], []]
      assert.match(sql, /INSERT INTO newsletter_subscribers/)
      assert.match(sql, /VALUES \(\$1, \$2\)/)
      subscriptions.push(values)
      if (duplicate) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' })
      }
      if (fail) {
        throw Object.assign(new Error('private database details'), { code: 'ECONNREFUSED' })
      }
      return [{ affectedRows: 1 }, []]
    },
  }
  return pool
}

async function withServer(pool, callback) {
  const server = createServer(createApp({
    databaseHealthCheck: async () => true,
    databasePool: { ...pool, execute: pool.query },
  }))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    await callback(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
}

async function postSubscription(baseUrl, email, headers = {}) {
  return fetch(`${baseUrl}/api/newsletter/subscriptions`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ email }),
  })
}

test('newsletter subscription validation trims and normalizes email addresses', () => {
  const result = newsletterSubscriptionSchema.body.parse({
    email: '  Fashion.Team@Example.Test ',
  })
  assert.deepEqual(result, { email: 'fashion.team@example.test' })
  assert.equal(newsletterSubscriptionSchema.body.safeParse({ email: 'invalid' }).success, false)
  assert.equal(newsletterSubscriptionSchema.body.safeParse({
    email: 'a'.repeat(250) + '@example.test',
  }).success, false)
  assert.equal(newsletterSubscriptionSchema.body.safeParse({
    email: 'valid@example.test',
    extra: 'unexpected',
  }).success, false)
})

test('newsletter service reports duplicates and safely handles database failures', async () => {
  const loggerCalls = []
  const duplicateCalls = []
  const duplicateService = createNewsletterService({
    async query(sql, values) {
      duplicateCalls.push({ sql, values })
      throw Object.assign(new Error('duplicate key'), { code: '23505' })
    },
  })
  assert.deepEqual(
    await duplicateService.subscribe('reader@example.test', '17'),
    { alreadySubscribed: true },
  )
  assert.deepEqual(duplicateCalls, [{
    sql: 'INSERT INTO newsletter_subscribers (company_id, email) VALUES ($1, $2)',
    values: ['17', 'reader@example.test'],
  }])

  const failingService = createNewsletterService({
    async query() {
      throw Object.assign(new Error('sensitive database detail'), { code: 'ECONNREFUSED' })
    },
  }, {
    logger: { error: (...args) => loggerCalls.push(args) },
  })
  await assert.rejects(
    failingService.subscribe('reader@example.test', '17'),
    (error) => error.statusCode === 503 && error.code === 'NEWSLETTER_UNAVAILABLE',
  )
  assert.deepEqual(loggerCalls, [[
    'Newsletter subscription could not be stored.',
    { code: 'ECONNREFUSED' },
  ]])
})

test('newsletter API stores normalized tenant-scoped addresses and returns duplicate feedback', async () => {
  const pool = createNewsletterPool()
  await withServer(pool, async (baseUrl) => {
    const subscribed = await postSubscription(baseUrl, '  Style@Example.Test  ', {
      'X-Store-Slug': 'north-atelier',
    })
    assert.equal(subscribed.status, 201)
    assert.deepEqual(await subscribed.json(), {
      subscription: { subscribed: true, alreadySubscribed: false },
    })
    assert.deepEqual(pool.subscriptions[0], ['17', 'style@example.test'])

    const invalid = await postSubscription(baseUrl, 'not-an-email')
    assert.equal(invalid.status, 400)
    assert.equal(pool.subscriptions.length, 1)
  })

  await withServer(createNewsletterPool({ duplicate: true }), async (baseUrl) => {
    const duplicate = await postSubscription(baseUrl, 'style@example.test')
    assert.equal(duplicate.status, 200)
    assert.deepEqual(await duplicate.json(), {
      subscription: { subscribed: true, alreadySubscribed: true },
    })
  })
})

test('newsletter API masks persistence errors and limits repeated attempts', async () => {
  await withServer(createNewsletterPool({ fail: true }), async (baseUrl) => {
    const response = await postSubscription(baseUrl, 'reader@example.test')
    const payload = await response.json()
    assert.equal(response.status, 503)
    assert.equal(payload.error.code, 'NEWSLETTER_UNAVAILABLE')
    assert.equal(JSON.stringify(payload).includes('private database details'), false)
  })

  const pool = createNewsletterPool()
  await withServer(pool, async (baseUrl) => {
    const responses = []
    for (let index = 0; index < 6; index += 1) {
      responses.push(await postSubscription(baseUrl, `reader${index}@example.test`))
    }
    assert.deepEqual(responses.map((response) => response.status), [
      201, 201, 201, 201, 201, 429,
    ])
  })
})
