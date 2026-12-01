import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import express from 'express'
import { z } from 'zod'
import { createApp } from '../src/app.js'
import { config } from '../src/config/env.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { notFound } from '../src/middleware/notFound.js'
import { validateRequest } from '../src/middleware/validateRequest.js'

async function withServer(application, callback) {
  const server = createServer(application)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    const address = server.address()
    await callback(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
}

test('GET /api/health reports an available database', async () => {
  const app = createApp({ databaseHealthCheck: async () => true })
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`)
    const body = await response.json()

    assert.equal(response.status, 200)
    assert.equal(body.status, 'ok')
    assert.equal(body.service, 'rivelune-api')
    assert.deepEqual(body.database, { status: 'available' })
    assert.ok(Number.isFinite(Date.parse(body.timestamp)))
  })
})

test('GET /api/health reports a degraded API when the database is unavailable', async () => {
  const app = createApp({ databaseHealthCheck: async () => false })
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`)
    const body = await response.json()

    assert.equal(response.status, 503)
    assert.equal(body.status, 'degraded')
    assert.deepEqual(body.database, { status: 'unavailable' })
    assert.equal(JSON.stringify(body).includes('password'), false)
  })
})

test('unknown API routes return a JSON 404', async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/not-a-route`)
    const body = await response.json()

    assert.equal(response.status, 404)
    assert.equal(body.error.code, 'NOT_FOUND')
  })
})

test('disallowed CORS origins are rejected through the error handler', async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://not-allowed.example' },
    })
    const body = await response.json()

    assert.equal(response.status, 403)
    assert.equal(body.error.code, 'CORS_ORIGIN_DENIED')
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  })
})

test('CORS accepts the exact current Vercel Preview deployment origin', async () => {
  const hostname = 'rivelune-preview-cors.vercel.app'
  const origin = `https://${hostname}`
  const originalEnvironment = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
  }
  const originalConfig = {
    frontendOrigins: config.frontendOrigins,
    storefrontRootDomain: config.storefrontRootDomain,
  }

  process.env.VERCEL_ENV = 'preview'
  process.env.VERCEL_URL = hostname
  config.frontendOrigins = []
  config.storefrontRootDomain = null

  try {
    await withServer(createApp({ databaseHealthCheck: async () => true }), async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: origin },
      })

      assert.equal(response.status, 200)
      assert.equal(response.headers.get('access-control-allow-origin'), origin)
    })
  } finally {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    Object.assign(config, originalConfig)
  }
})

test('checkout CORS preflight permits the idempotency header from the storefront origin', async () => {
  const app = createApp()
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/checkout/orders`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,idempotency-key',
      },
    })
    assert.equal(response.status, 204)
    assert.match(response.headers.get('access-control-allow-headers'), /idempotency-key/i)
  })
})

test('request validation returns a safe 400 response for invalid parameters', async () => {
  const validationApp = express()
  validationApp.get(
    '/api/items/:id',
    validateRequest({ params: z.object({ id: z.string().uuid() }) }),
    (request, response) => response.json(response.locals.validatedRequest),
  )
  validationApp.use(notFound)
  validationApp.use(errorHandler)

  await withServer(validationApp, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/items/not-a-uuid`)
    const body = await response.json()

    assert.equal(response.status, 400)
    assert.equal(body.error.code, 'VALIDATION_ERROR')
    assert.equal(body.error.message, 'Request validation failed.')
    assert.equal(body.error.details[0].field, 'id')
  })
})
