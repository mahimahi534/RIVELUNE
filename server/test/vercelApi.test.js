import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import test from 'node:test'
import app, { createVercelApiHandler } from '../../api/[...path].js'
import { validateRequest } from '../src/middleware/validateRequest.js'
import { productListSchema } from '../src/validators/catalog.schemas.js'

test('Vercel catch-all exports Express and preserves the incoming /api path', async () => {
  const server = createServer(app)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    const port = server.address().port
    const response = await fetch(`http://127.0.0.1:${port}/api/route-probe`)
    const payload = await response.json()

    assert.equal(response.status, 404)
    assert.equal(payload.error.code, 'NOT_FOUND')
    assert.match(payload.error.message, /GET \/api\/route-probe/)
    assert.equal(response.headers.get('content-type').includes('application/json'), true)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
})

test('Vercel catch-all query metadata is removed before strict product-list validation', async () => {
  const testApp = express()
  testApp.get(
    '/api/products',
    validateRequest(productListSchema),
    (_request, response) => {
      response.json({ query: response.locals.validatedRequest.query })
    },
  )

  const handler = createVercelApiHandler(testApp)
  const server = createServer((request, response) => {
    request.query = Object.fromEntries(
      new URL(request.url, 'http://localhost').searchParams.entries(),
    )
    request.query['...path'] = 'products'
    handler(request, response)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    const port = server.address().port
    const response = await fetch(
      `http://127.0.0.1:${port}/api/products?page=1&limit=12&sort=newest&category=dresses&search=linen`,
    )
    const payload = await response.json()

    assert.equal(response.status, 200)
    assert.deepEqual(payload.query, {
      search: 'linen',
      category: 'dresses',
      sort: 'newest',
      page: 1,
      limit: 12,
    })
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
})
