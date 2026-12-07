import assert from 'node:assert/strict'
import express from 'express'
import { readFile } from 'node:fs/promises'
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

test('nested admin routes rewrite to the shared API function and preserve requests', async () => {
  const vercelConfig = JSON.parse(await readFile(
    new URL('../../vercel.json', import.meta.url),
    'utf8',
  ))
  const adminRewrite = vercelConfig.rewrites.find(
    ({ source }) => source === '/api/admin/:adminPath*',
  )

  assert.ok(adminRewrite)
  assert.equal(adminRewrite.destination, '/api/[...path]')
  assert.equal(Object.hasOwn(adminRewrite, 'methods'), false)
  assert.match(vercelConfig.rewrites[1].source, /\(\?!api/)

  const adminPaths = [
    '/api/admin/dashboard',
    '/api/admin/orders',
    '/api/admin/company',
  ]
  const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  const testApp = express()
  testApp.use(express.json())
  testApp.all(adminPaths, (request, response) => {
    response.json({
      method: request.method,
      path: request.path,
      query: request.query,
      body: request.body ?? null,
    })
  })

  const handler = createVercelApiHandler(testApp)
  const server = createServer((request, response) => {
    request.query = Object.fromEntries(
      new URL(request.url, 'http://localhost').searchParams.entries(),
    )
    const pathname = new URL(request.url, 'http://localhost').pathname
    request.query['...path'] = pathname.slice('/api/'.length)
    request.query.adminPath = pathname.slice('/api/admin/'.length)
    handler(request, response)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    const port = server.address().port

    for (const path of adminPaths) {
      for (const method of methods) {
        const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
          ? { method, path }
          : undefined
        const response = await fetch(
          `http://127.0.0.1:${port}${path}?page=1&limit=5&sort=newest`,
          {
            method,
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined,
          },
        )
        const payload = await response.json()

        assert.equal(response.status, 200, `${method} ${path}`)
        assert.deepEqual(payload, {
          method,
          path,
          query: { page: '1', limit: '5', sort: 'newest' },
          body: body ?? null,
        })
      }
    }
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
