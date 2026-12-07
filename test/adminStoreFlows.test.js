import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import reactPlugin from '@vitejs/plugin-react'
import { createServer } from 'vite'

const company = {
  id: '42',
  companyName: 'North Atelier Ltd',
  storeName: 'North Atelier',
  subdomain: 'north-atelier',
  customDomain: null,
  customDomainVerified: false,
  logoUrl: null,
  faviconUrl: null,
  stampUrl: null,
  tagline: '',
  primaryColor: '#292621',
  secondaryColor: '#d6d1c6',
  theme: 'system',
  description: '',
  contactEmail: 'owner@example.test',
  contactPhone: '',
  address: '',
  city: '',
  country: 'Pakistan',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  setupComplete: false,
  isActive: true,
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function withAdminPage({ componentPath, role, fetch, XMLHttpRequest }, callback) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/admin',
  })
  const globalNames = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'MouseEvent',
    'Event',
    'File',
    'FormData',
    'XMLHttpRequest',
    'IS_REACT_ACT_ENVIRONMENT',
    'fetch',
  ]
  const originalGlobals = new Map(
    globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  )
  let vite
  let root
  let reactAct

  try {
    const globals = {
      window: dom.window,
      document: dom.window.document,
      navigator: dom.window.navigator,
      HTMLElement: dom.window.HTMLElement,
      MouseEvent: dom.window.MouseEvent,
      Event: dom.window.Event,
      File: dom.window.File,
      FormData: dom.window.FormData,
      XMLHttpRequest,
      IS_REACT_ACT_ENVIRONMENT: true,
      fetch: async (input, options) => fetch(
        new URL(String(input), 'http://localhost').pathname,
        options,
      ),
    }
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value,
      })
    }

    const React = await import('react')
    reactAct = React.act
    const { createRoot } = await import('react-dom/client')
    const { MemoryRouter } = await import('react-router-dom')
    vite = await createServer({
      configFile: false,
      root: process.cwd(),
      plugins: [reactPlugin()],
      define: {
        'import.meta.env.VITE_STOREFRONT_ROOT_DOMAIN': JSON.stringify('stores.example.test'),
      },
      server: { middlewareMode: true },
      appType: 'custom',
    })

    const [{ default: Component }, { AdminAuthContext }] = await Promise.all([
      vite.ssrLoadModule(componentPath),
      vite.ssrLoadModule('/src/context/adminAuthContext.js'),
    ])
    const container = dom.window.document.getElementById('root')
    root = createRoot(container)

    await reactAct(async () => {
      root.render(
        React.createElement(MemoryRouter, null,
          React.createElement(AdminAuthContext.Provider, {
            value: { admin: { id: '7', role }, csrfToken: 'csrf-token' },
          }, React.createElement(Component)),
        ),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    const waitFor = async (predicate) => {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (predicate()) return
        await reactAct(async () => new Promise((resolve) => setTimeout(resolve, 0)))
      }
      assert.fail('Timed out waiting for the store management view to update.')
    }

    await callback({ container, dom, React, waitFor })
  } finally {
    if (root) await reactAct(async () => root.unmount())
    if (vite) await vite.close()
    dom.window.close()
    for (const [name, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  }
}

function changeInput(dom, input, value) {
  const setter = Object.getOwnPropertyDescriptor(input.constructor.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
}

test('store setup handles null company data while loading and recovers on retry', async () => {
  let companyRequests = 0
  let resolveNullCompanyResponse
  await withAdminPage({
    componentPath: '/src/components/admin/AdminCompanySetupPage.jsx',
    role: 'admin',
    async fetch(path) {
      assert.equal(path, '/api/admin/company')
      companyRequests += 1
      if (companyRequests === 1) {
        return new Promise((resolve) => {
          resolveNullCompanyResponse = resolve
        })
      }
      return jsonResponse({ company })
    },
  }, async ({ container, dom, React, waitFor }) => {
    assert.match(container.querySelector('[role="status"]')?.textContent, /Loading company settings/)

    assert.equal(typeof resolveNullCompanyResponse, 'function')
    await React.act(async () => {
      resolveNullCompanyResponse(jsonResponse({ company: null }))
    })
    await waitFor(() => container.querySelector('h2'))
    assert.equal(container.querySelector('h2')?.textContent, 'Company settings could not be loaded.')
    assert.equal(container.querySelector('a[href*="undefined"]'), null)

    await React.act(async () => {
      container.querySelector('button').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })
    await waitFor(() => container.querySelector('input[name="subdomain"]'))

    assert.equal(companyRequests, 2)
    assert.equal(container.querySelector('input[name="subdomain"]').value, 'north-atelier')
    assert.equal(
      container.querySelector('a[href^="https://north-atelier."]')?.getAttribute('href'),
      'https://north-atelier.stores.example.test',
    )
  })
})

test('store setup reports failed API requests and can retry', async () => {
  let companyRequests = 0
  await withAdminPage({
    componentPath: '/src/components/admin/AdminCompanySetupPage.jsx',
    role: 'admin',
    async fetch() {
      companyRequests += 1
      if (companyRequests === 1) throw new Error('Store service unavailable.')
      return jsonResponse({ company })
    },
  }, async ({ container, dom, React, waitFor }) => {
    await waitFor(() => container.querySelector('h2'))
    assert.equal(container.querySelector('h2')?.textContent, 'Company settings could not be loaded.')
    assert.match(container.textContent, /administration service could not be reached/i)

    await React.act(async () => {
      container.querySelector('button').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })
    await waitFor(() => container.querySelector('input[name="subdomain"]'))
    assert.equal(companyRequests, 2)
  })
})

test('store setup edits existing settings and uploads logo and favicon branding', async () => {
  let savedCompany = { ...company }
  const patchBodies = []
  const authorizedBrandTypes = []
  const brandUploads = []
  const upload = {
    cloudName: 'rivelune-test',
    apiKey: 'public-api-key',
    publicId: 'rivelune/companies/42/123e4567-e89b-42d3-a456-426614174000',
    folder: 'rivelune/companies/42',
    timestamp: 1800000000,
    signature: 'a'.repeat(40),
    context: 'company_id=42|target=brand:logo|upload_token=123e4567-e89b-42d3-a456-426614174000',
    type: 'upload',
    allowedFormats: ['jpg', 'png', 'webp'],
  }
  class UploadXhr {
    constructor() {
      this.upload = { addEventListener() {} }
      this.listeners = {}
    }
    addEventListener(name, callback) { this.listeners[name] = callback }
    open(method, url) { this.method = method; this.url = url }
    setRequestHeader() {}
    send(body) {
      this.body = body
      this.status = 200
      this.listeners.load()
    }
  }

  await withAdminPage({
    componentPath: '/src/components/admin/AdminCompanySetupPage.jsx',
    role: 'admin',
    XMLHttpRequest: UploadXhr,
    async fetch(path, options = {}) {
      if (path === '/api/admin/company' && (!options.method || options.method === 'GET')) {
        return jsonResponse({ company: savedCompany })
      }
      if (path === '/api/admin/company' && options.method === 'PATCH') {
        const body = JSON.parse(options.body)
        patchBodies.push(body)
        savedCompany = { ...savedCompany, ...body }
        return jsonResponse({ company: savedCompany })
      }
      if (path.endsWith('/brand-image/upload-authorization')) {
        authorizedBrandTypes.push(JSON.parse(options.body).brandType)
        return jsonResponse({ upload })
      }
      if (path.endsWith('/brand-image/upload-complete')) {
        const body = JSON.parse(options.body)
        brandUploads.push(body.brandType)
        const fields = { logo: 'logoUrl', favicon: 'faviconUrl', stamp: 'stampUrl' }
        const field = fields[body.brandType]
        const replacement = brandUploads.filter((type) => type === body.brandType).length
        savedCompany = {
          ...savedCompany,
          [field]: `https://images.example.test/${body.brandType}-${replacement}.png`,
        }
        return jsonResponse({ company: savedCompany })
      }
      throw new Error(`Unexpected request: ${options.method ?? 'GET'} ${path}`)
    },
  }, async ({ container, dom, React, waitFor }) => {
    await waitFor(() => container.querySelector('input[name="subdomain"]'))
    const subdomain = container.querySelector('input[name="subdomain"]')
    await React.act(async () => {
      changeInput(dom, subdomain, 'north-atelier-updated')
      container.querySelector('form.admin-company-form').dispatchEvent(
        new dom.window.Event('submit', { bubbles: true, cancelable: true }),
      )
    })
    await waitFor(() => patchBodies.length > 0)
    assert.equal(patchBodies[0].subdomain, 'north-atelier-updated')

    for (const [index, brandType] of ['logo', 'favicon', 'stamp'].entries()) {
      const input = container.querySelectorAll('input[type="file"]')[index]
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new dom.window.File(['image'], `${brandType}.png`, { type: 'image/png' })],
      })
      await React.act(async () => {
        input.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
      })
      await waitFor(() => brandUploads.includes(brandType))
    }

    const stampInput = container.querySelectorAll('input[type="file"]')[2]
    Object.defineProperty(stampInput, 'files', {
      configurable: true,
      value: [new dom.window.File(['replacement'], 'stamp-replacement.png', { type: 'image/png' })],
    })
    await React.act(async () => {
      stampInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
    await waitFor(() => brandUploads.filter((type) => type === 'stamp').length === 2)

    assert.deepEqual(authorizedBrandTypes, ['logo', 'favicon', 'stamp', 'stamp'])
    assert.deepEqual(brandUploads, ['logo', 'favicon', 'stamp', 'stamp'])
    assert.equal(container.querySelector('img[alt="North Atelier logo preview"]')?.getAttribute('src'), 'https://images.example.test/logo-1.png')
    assert.equal(container.querySelector('img[alt="Favicon preview"]')?.getAttribute('src'), 'https://images.example.test/favicon-1.png')
    assert.equal(container.querySelector('img[alt="Store stamp preview"]')?.getAttribute('src'), 'https://images.example.test/stamp-2.png')
  })
})

test('platform store management handles an empty list and creates a store with its owner invite', async () => {
  await withAdminPage({
    componentPath: '/src/components/admin/PlatformCompaniesPage.jsx',
    role: 'platform_admin',
    async fetch(path) {
      assert.equal(path, '/api/platform/companies')
      return jsonResponse({ companies: [] })
    },
  }, async ({ container, waitFor }) => {
    await waitFor(() => container.textContent.includes('No company stores are configured yet'))
    assert.match(container.textContent, /No company stores are configured yet/)
  })

  let creationBody
  let listRequests = 0
  await withAdminPage({
    componentPath: '/src/components/admin/PlatformCompaniesPage.jsx',
    role: 'platform_admin',
    async fetch(path, options = {}) {
      if (path !== '/api/platform/companies') throw new Error(`Unexpected request: ${path}`)
      if (options.method === 'POST') {
        creationBody = JSON.parse(options.body)
        return jsonResponse({
          company: { ...company, ownerName: 'Amina Khan', ownerEmail: 'owner@example.test' },
          invitationToken: 'secure-invitation-token',
        }, 201)
      }
      listRequests += 1
      return listRequests === 1
        ? jsonResponse({ companies: [] })
        : jsonResponse({ error: { message: 'Store created, but the list could not be refreshed.' } }, 503)
    },
  }, async ({ container, dom, React, waitFor }) => {
    await waitFor(() => container.querySelectorAll('form input').length > 0)
    const inputs = container.querySelectorAll('form input')
    const values = [
      'North Atelier Ltd',
      'North Atelier',
      'north-atelier',
      'Amina Khan',
      'owner@example.test',
      'Pakistan',
      'PKR',
      'Asia/Karachi',
    ]
    await React.act(async () => {
      inputs.forEach((input, index) => changeInput(dom, input, values[index]))
      container.querySelector('form').dispatchEvent(
        new dom.window.Event('submit', { bubbles: true, cancelable: true }),
      )
    })
    await waitFor(() => creationBody !== undefined)
    await waitFor(() =>
      container.querySelector('code.admin-invitation-link') &&
      container.querySelector('[role="alert"] button'))

    assert.equal(creationBody.subdomain, 'north-atelier')
    assert.match(container.querySelector('code.admin-invitation-link')?.textContent ?? '', /store=north-atelier/)
    assert.match(container.textContent, /Store created, but the list could not be refreshed/)
    assert.equal(container.querySelector('code.admin-invitation-link') !== null, true)
  })
})

test('platform store list retries after the initial request fails', async () => {
  let listRequests = 0
  await withAdminPage({
    componentPath: '/src/components/admin/PlatformCompaniesPage.jsx',
    role: 'platform_admin',
    async fetch() {
      listRequests += 1
      return listRequests === 1
        ? jsonResponse({ error: { message: 'Company directory unavailable.' } }, 503)
        : jsonResponse({ companies: [company] })
    },
  }, async ({ container, dom, React, waitFor }) => {
    await waitFor(() => container.querySelector('[role="alert"] button'))
    assert.match(container.querySelector('[role="alert"]')?.textContent, /Company directory unavailable/)
    assert.equal(container.querySelector('button[type="submit"]').disabled, false)

    await React.act(async () => {
      container.querySelector('[role="alert"] button').dispatchEvent(
        new dom.window.MouseEvent('click', { bubbles: true }),
      )
    })
    await waitFor(() => container.querySelector('.admin-company-list__item'))

    assert.equal(listRequests, 2)
    assert.equal(container.querySelector('[role="alert"]'), null)
    assert.match(container.querySelector('.admin-company-list__item')?.textContent, /North Atelier/)
  })
})

test('platform store updates keep the existing list visible during refresh', async () => {
  let listRequests = 0
  let resolveRefresh
  await withAdminPage({
    componentPath: '/src/components/admin/PlatformCompaniesPage.jsx',
    role: 'platform_admin',
    async fetch(path, options = {}) {
      if (path.startsWith('/api/platform/companies/') && options.method === 'PATCH') {
        return jsonResponse({ company })
      }
      if (path === '/api/platform/companies') {
        listRequests += 1
        if (listRequests === 1) return jsonResponse({ companies: [company] })
        return new Promise((resolve) => {
          resolveRefresh = resolve
        })
      }
      throw new Error(`Unexpected request: ${options.method} ${path}`)
    },
  }, async ({ container, dom, React, waitFor }) => {
    await waitFor(() => container.querySelector('.admin-company-list__item'))
    const suspendButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Suspend store')

    await React.act(async () => {
      suspendButton.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })
    await waitFor(() => resolveRefresh)

    assert.match(container.textContent, /Refreshing stores/)
    assert.ok(container.querySelector('.admin-company-list__item'))
    assert.equal(container.querySelector('.admin-loading'), null)
    assert.equal(container.querySelector('button[type="submit"]').disabled, true)
    assert.equal(suspendButton.disabled, true)

    await React.act(async () => {
      resolveRefresh(jsonResponse({ companies: [{ ...company, isActive: false }] }))
    })
    await waitFor(() => container.textContent.includes('Store suspended'))

    assert.match(container.querySelector('.admin-company-list__item')?.textContent, /North Atelier/)
    assert.equal(container.querySelector('button[type="submit"]').disabled, false)
  })
})
