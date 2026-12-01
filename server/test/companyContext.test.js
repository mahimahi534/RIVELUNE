import assert from 'node:assert/strict'
import test from 'node:test'
import { config } from '../src/config/env.js'
import {
  requireAdminCompanyScope,
  resolveStoreContext,
} from '../src/middleware/companyContext.js'

function runMiddleware(middleware, request) {
  return new Promise((resolve) => {
    middleware(request, {}, (error) => resolve(error ?? null))
  })
}

function createQueryPool(getRows = () => []) {
  const calls = []
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values })
      return [getRows(sql, values), []]
    },
  }
}

function createRequest({ hostname = 'localhost', headers = {} } = {}) {
  return {
    hostname,
    get(name) {
      return headers[name]
    },
  }
}

async function withStorefrontConfig(overrides, callback) {
  const original = {
    storefrontRootDomain: config.storefrontRootDomain,
    defaultCompanySlug: config.defaultCompanySlug,
  }
  Object.assign(config, overrides)
  try {
    await callback()
  } finally {
    Object.assign(config, original)
  }
}

async function withVercelEnvironment(overrides, callback) {
  const original = Object.fromEntries(
    Object.keys(overrides).map((key) => [key, process.env[key]]),
  )
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
  try {
    await callback()
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  }
}

test('store administrators cannot override their authenticated company with a request header', async () => {
  const pool = createQueryPool(() => [{ id: '99' }])
  const middleware = requireAdminCompanyScope(pool)
  const request = {
    admin: { id: '7', role: 'owner', companyId: '42' },
    get: () => '99',
  }

  assert.equal(await runMiddleware(middleware, request), null)
  assert.equal(request.companyId, '42')
  assert.equal(request.admin.companyId, '42')
  assert.equal(pool.calls.length, 0)
})

test('platform administrators can select only an existing active company', async () => {
  const pool = createQueryPool((_sql, values) =>
    values[0] === '42' ? [{ id: '42' }] : [],
  )
  const middleware = requireAdminCompanyScope(pool)
  const allowed = {
    admin: { id: '1', role: 'platform_admin', companyId: null },
    get: () => '42',
  }
  assert.equal(await runMiddleware(middleware, allowed), null)
  assert.equal(allowed.companyId, '42')
  assert.equal(allowed.admin.companyId, '42')
  assert.match(pool.calls[0].sql, /id = \$1 AND is_active = TRUE/)
  assert.deepEqual(pool.calls[0].values, ['42'])

  const denied = {
    admin: { id: '1', role: 'platform_admin' },
    get: () => '43',
  }
  const error = await runMiddleware(middleware, denied)
  assert.equal(error.code, 'STORE_NOT_FOUND')

  const invalid = {
    admin: { id: '1', role: 'platform_admin' },
    get: () => '0',
  }
  const invalidError = await runMiddleware(middleware, invalid)
  assert.equal(invalidError.code, 'COMPANY_CONTEXT_REQUIRED')
  assert.equal(pool.calls.length, 2)
})

test('local hosts retain the default company selection without a database lookup', async () => {
  const pool = createQueryPool(() => [])
  const request = createRequest({ hostname: 'localhost' })

  assert.equal(await runMiddleware(resolveStoreContext(pool), request), null)
  assert.equal(request.companyId, '1')
  assert.equal(pool.calls.length, 0)
})

test('storefront tenant selection resolves and normalizes a valid slug using PostgreSQL parameters', async () => {
  const pool = createQueryPool(() => [{ id: '42' }])
  const middleware = resolveStoreContext(pool)
  const request = createRequest({
    headers: { 'x-store-slug': ' North-Atelier ' },
  })

  assert.equal(await runMiddleware(middleware, request), null)
  assert.equal(request.companyId, '42')
  assert.deepEqual(pool.calls[0].values, ['north-atelier', 'north-atelier', null, null])
  assert.match(pool.calls[0].sql, /\$1::text IS NOT NULL AND subdomain = \$2::text/)
  assert.match(pool.calls[0].sql, /\$3::text IS NOT NULL AND custom_domain = \$4::text/)
  assert.match(pool.calls[0].sql, /custom_domain_verified_at IS NOT NULL/)
  assert.match(pool.calls[0].sql, /is_active = TRUE/)
  assert.doesNotMatch(pool.calls[0].sql, /\?/)
})

test('storefront query safely handles both nullable resolution parameters', async () => {
  await withStorefrontConfig(
    { storefrontRootDomain: 'stores.example.com', defaultCompanySlug: null },
    async () => {
      const pool = createQueryPool(() => [])
      const request = createRequest({ hostname: 'stores.example.com' })

      const error = await runMiddleware(resolveStoreContext(pool), request)

      assert.equal(error.code, 'STORE_NOT_FOUND')
      assert.deepEqual(pool.calls[0].values, [null, null, null, null])
      assert.match(pool.calls[0].sql, /\$1::text IS NOT NULL/)
      assert.match(pool.calls[0].sql, /\$3::text IS NOT NULL/)
    },
  )
})

test('Preview deployment host and domain header resolve the configured default company slug', async () => {
  const deploymentHost = 'rivelune-preview-branch.vercel.app'

  await withVercelEnvironment({
    VERCEL_ENV: 'preview',
    VERCEL_URL: deploymentHost,
  }, async () => {
    await withStorefrontConfig(
      { defaultCompanySlug: 'preview-default-store' },
      async () => {
        const pool = createQueryPool(() => [{ id: '84' }])
        const request = createRequest({
          hostname: deploymentHost,
          headers: { 'x-store-domain': deploymentHost },
        })

        assert.equal(await runMiddleware(resolveStoreContext(pool), request), null)
        assert.equal(request.companyId, '84')
        assert.deepEqual(pool.calls[0].values, [
          'preview-default-store',
          'preview-default-store',
          null,
          null,
        ])
        assert.match(pool.calls[0].sql, /is_active = TRUE/)
      },
    )
  })
})

test('Preview default resolution does not apply when either host identifier differs', async (t) => {
  const deploymentHost = 'rivelune-preview-branch.vercel.app'

  await withVercelEnvironment({
    VERCEL_ENV: 'preview',
    VERCEL_URL: deploymentHost,
  }, async () => {
    await t.test('request hostname differs from VERCEL_URL', async () => {
      const pool = createQueryPool(() => [])
      const request = createRequest({
        hostname: 'other-preview.vercel.app',
        headers: { 'x-store-domain': deploymentHost },
      })

      const error = await runMiddleware(resolveStoreContext(pool), request)

      assert.equal(error.code, 'STORE_NOT_FOUND')
      assert.deepEqual(pool.calls[0].values, [
        null,
        null,
        deploymentHost,
        deploymentHost,
      ])
    })

    await t.test('X-Store-Domain differs from VERCEL_URL', async () => {
      const pool = createQueryPool(() => [])
      const request = createRequest({
        hostname: deploymentHost,
        headers: { 'x-store-domain': 'other-preview.vercel.app' },
      })

      const error = await runMiddleware(resolveStoreContext(pool), request)

      assert.equal(error.code, 'STORE_NOT_FOUND')
      assert.deepEqual(pool.calls[0].values, [
        null,
        null,
        'other-preview.vercel.app',
        'other-preview.vercel.app',
      ])
    })

    await t.test('unrelated custom domain keeps verified-domain resolution', async () => {
      const pool = createQueryPool(() => [])
      const request = createRequest({
        hostname: 'shop.example.com',
        headers: { 'x-store-domain': 'shop.example.com' },
      })

      const error = await runMiddleware(resolveStoreContext(pool), request)

      assert.equal(error.code, 'STORE_NOT_FOUND')
      assert.deepEqual(pool.calls[0].values, [
        null,
        null,
        'shop.example.com',
        'shop.example.com',
      ])
      assert.match(pool.calls[0].sql, /custom_domain_verified_at IS NOT NULL/)
    })
  })
})

test('explicit store slugs continue to resolve on a Vercel Preview hostname', async () => {
  const deploymentHost = 'rivelune-preview-branch.vercel.app'

  await withVercelEnvironment({
    VERCEL_ENV: 'preview',
    VERCEL_URL: deploymentHost,
  }, async () => {
    await withStorefrontConfig(
      { defaultCompanySlug: 'preview-default-store' },
      async () => {
        const pool = createQueryPool(() => [{ id: '96' }])
        const request = createRequest({
          hostname: deploymentHost,
          headers: { 'x-store-slug': 'explicit-store' },
        })

        assert.equal(await runMiddleware(resolveStoreContext(pool), request), null)
        assert.equal(request.companyId, '96')
        assert.deepEqual(pool.calls[0].values, [
          'explicit-store',
          'explicit-store',
          null,
          null,
        ])
      },
    )
  })
})

test('Production deployment host does not use the Preview default-company fallback', async () => {
  const deploymentHost = 'rivelune-preview-branch.vercel.app'

  await withVercelEnvironment({
    VERCEL_ENV: 'production',
    VERCEL_URL: deploymentHost,
  }, async () => {
    await withStorefrontConfig(
      { defaultCompanySlug: 'preview-default-store' },
      async () => {
        const pool = createQueryPool(() => [])
        const request = createRequest({
          hostname: deploymentHost,
          headers: { 'x-store-domain': deploymentHost },
        })

        const error = await runMiddleware(resolveStoreContext(pool), request)

        assert.equal(error.code, 'STORE_NOT_FOUND')
        assert.deepEqual(pool.calls[0].values, [
          null,
          null,
          deploymentHost,
          deploymentHost,
        ])
      },
    )
  })
})

test('invalid store slugs are rejected before querying the database', async (t) => {
  for (const slug of ['-starts-with-hyphen', 'ends-with-hyphen-', 'double--hyphen', 'has space']) {
    await t.test(slug, async () => {
      const pool = createQueryPool(() => [{ id: '42' }])
      const request = createRequest({
        headers: { 'x-store-slug': slug },
      })

      const error = await runMiddleware(resolveStoreContext(pool), request)
      assert.equal(error.code, 'INVALID_STORE')
      assert.equal(error.statusCode, 400)
      assert.equal(pool.calls.length, 0)
    })
  }
})

test('custom domains resolve only when verified and active', async (t) => {
  await t.test('verified custom domain', async () => {
    const pool = createQueryPool(() => [{ id: '52' }])
    const request = createRequest({
      headers: { 'x-store-domain': 'Shop.Example.com.' },
    })

    assert.equal(await runMiddleware(resolveStoreContext(pool), request), null)
    assert.equal(request.companyId, '52')
    assert.deepEqual(pool.calls[0].values, [null, null, 'shop.example.com', 'shop.example.com'])
    assert.match(pool.calls[0].sql, /\$3::text IS NOT NULL AND custom_domain = \$4::text/)
    assert.match(pool.calls[0].sql, /custom_domain_verified_at IS NOT NULL/)
    assert.match(pool.calls[0].sql, /is_active = TRUE/)
  })

  await t.test('unverified or inactive domain does not resolve', async () => {
    const pool = createQueryPool(() => [])
    const request = createRequest({
      headers: { 'x-store-domain': 'shop.example.com' },
    })

    const error = await runMiddleware(resolveStoreContext(pool), request)
    assert.equal(error.code, 'STORE_NOT_FOUND')
    assert.equal(error.statusCode, 404)
    assert.match(pool.calls[0].sql, /custom_domain_verified_at IS NOT NULL/)
    assert.match(pool.calls[0].sql, /is_active = TRUE/)
  })

  await t.test('invalid custom domain', async () => {
    const pool = createQueryPool(() => [{ id: '52' }])
    const request = createRequest({
      headers: { 'x-store-domain': '-invalid.example.com' },
    })

    const error = await runMiddleware(resolveStoreContext(pool), request)
    assert.equal(error.code, 'INVALID_STORE')
    assert.equal(error.statusCode, 400)
    assert.equal(pool.calls.length, 0)
  })
})

test('storefront subdomains and root domain select the correct company slug', async (t) => {
  await withStorefrontConfig(
    { storefrontRootDomain: 'stores.example.com', defaultCompanySlug: 'rivelune' },
    async () => {
      await t.test('tenant subdomain', async () => {
        const pool = createQueryPool(() => [{ id: '62' }])
        const request = createRequest({
          hostname: 'north-atelier.stores.example.com',
        })

        assert.equal(await runMiddleware(resolveStoreContext(pool), request), null)
        assert.deepEqual(pool.calls[0].values, [
          'north-atelier',
          'north-atelier',
          'north-atelier.stores.example.com',
          'north-atelier.stores.example.com',
        ])
        assert.equal(request.companyId, '62')
      })

      await t.test('root defaults to configured company slug', async () => {
        const pool = createQueryPool(() => [{ id: '1' }])
        const request = createRequest({ hostname: 'stores.example.com' })

        assert.equal(await runMiddleware(resolveStoreContext(pool), request), null)
        assert.deepEqual(pool.calls[0].values, ['rivelune', 'rivelune', null, null])
        assert.equal(request.companyId, '1')
      })
    },
  )
})

test('missing or inactive slug matches return STORE_NOT_FOUND', async () => {
  const pool = createQueryPool(() => [])
  const request = createRequest({
    headers: { 'x-store-slug': 'missing-store' },
  })

  const error = await runMiddleware(resolveStoreContext(pool), request)
  assert.equal(error.code, 'STORE_NOT_FOUND')
  assert.equal(error.statusCode, 404)
  assert.match(pool.calls[0].sql, /is_active = TRUE/)
})
