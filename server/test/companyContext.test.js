import assert from 'node:assert/strict'
import test from 'node:test'
import {
  requireAdminCompanyScope,
  resolveStoreContext,
} from '../src/middleware/companyContext.js'

function runMiddleware(middleware, request) {
  return new Promise((resolve) => {
    middleware(request, {}, (error) => resolve(error ?? null))
  })
}

test('store administrators cannot override their authenticated company with a request header', async () => {
  const calls = []
  const middleware = requireAdminCompanyScope({
    async execute(...args) {
      calls.push(args)
      return [[{ id: '99' }], []]
    },
  })
  const request = {
    admin: { id: '7', role: 'owner', companyId: '42' },
    get: () => '99',
  }

  assert.equal(await runMiddleware(middleware, request), null)
  assert.equal(request.companyId, '42')
  assert.equal(request.admin.companyId, '42')
  assert.equal(calls.length, 0)
})

test('platform administrators can select only an existing active company', async () => {
  const calls = []
  const middleware = requireAdminCompanyScope({
    async execute(sql, values) {
      calls.push({ sql, values })
      return values[0] === '42' ? [[{ id: '42' }], []] : [[], []]
    },
  })
  const allowed = { admin: { id: '1', role: 'platform_admin', companyId: null }, get: () => '42' }
  assert.equal(await runMiddleware(middleware, allowed), null)
  assert.equal(allowed.companyId, '42')
  assert.match(calls[0].sql, /is_active = TRUE/)

  const denied = { admin: { id: '1', role: 'platform_admin' }, get: () => '43' }
  const error = await runMiddleware(middleware, denied)
  assert.equal(error.code, 'STORE_NOT_FOUND')
})

test('storefront tenant selection resolves the requested tenant slug from the database', async () => {
  let query
  const middleware = resolveStoreContext({
    async execute(sql, values) {
      query = { sql, values }
      return [[{ id: '42' }], []]
    },
  })
  const request = {
    hostname: 'localhost',
    get(name) {
      return name === 'x-store-slug' ? 'north-atelier' : undefined
    },
  }

  assert.equal(await runMiddleware(middleware, request), null)
  assert.equal(request.companyId, '42')
  assert.deepEqual(query.values, ['north-atelier', 'north-atelier', null, null])
  assert.match(query.sql, /is_active = TRUE/)
})
