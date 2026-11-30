import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import reactPlugin from '@vitejs/plugin-react'
import { createServer } from 'vite'

test('clicking a product picture opens its detail page with store context', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/',
  })
  const globalNames = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'MouseEvent',
    'Event',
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
      IS_REACT_ACT_ENVIRONMENT: true,
      fetch: async (input) => {
        const pathname = new URL(String(input), 'http://localhost').pathname
        if (pathname === '/api/storefront') {
          return new Response(JSON.stringify({
            store: {
              storeName: 'Test Store',
              subdomain: 'test-store',
              currency: 'USD',
              theme: 'light',
              primaryColor: '#171717',
              secondaryColor: '#e9e4dc',
            },
          }), { status: 200 })
        }
        if (pathname === '/api/products/the-relaxed-tee') {
          return new Response(JSON.stringify({
            error: { code: 'PRODUCT_NOT_FOUND', message: 'Not found.' },
          }), { status: 404 })
        }
        throw new Error(`Unexpected test request: ${pathname}`)
      },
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
    const { MemoryRouter, Route, Routes } = await import('react-router-dom')
    vite = await createServer({
      configFile: false,
      root: process.cwd(),
      plugins: [reactPlugin()],
      server: { middlewareMode: true },
      appType: 'custom',
    })

    const [
      { default: ProductCard },
      { default: ProductDetailPage },
      { StoreProvider },
      { ShoppingProvider },
      { allProducts },
    ] = await Promise.all([
      vite.ssrLoadModule('/src/components/ProductCard.jsx'),
      vite.ssrLoadModule('/src/components/ProductDetailPage.jsx'),
      vite.ssrLoadModule('/src/context/StoreContext.jsx'),
      vite.ssrLoadModule('/src/context/ShoppingContext.jsx'),
      vite.ssrLoadModule('/src/data/demoProducts.js'),
    ])
    const product = allProducts.find((item) => item.slug === 'the-relaxed-tee')
    const container = dom.window.document.getElementById('root')
    root = createRoot(container)

    await reactAct(async () => {
      root.render(
        React.createElement(MemoryRouter, { initialEntries: ['/shop'] },
          React.createElement(StoreProvider, null,
            React.createElement(ShoppingProvider, null,
              React.createElement(Routes, null,
                React.createElement(Route, {
                  path: '/shop',
                  element: React.createElement(ProductCard, { product }),
                }),
                React.createElement(Route, {
                  path: '/products/:slug',
                  element: React.createElement(ProductDetailPage),
                }),
              ),
            ),
          ),
        ),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    const productImage = container.querySelector('.product-card__image')
    assert.ok(productImage)
    assert.equal(
      container.querySelector('.product-card__link').getAttribute('href'),
      `/products/${product.slug}`,
    )

    await reactAct(async () => {
      productImage.dispatchEvent(new dom.window.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    assert.equal(container.querySelector('#product-name')?.textContent, product.name)
    assert.ok(container.querySelector('.product-detail__price')?.textContent)
    assert.ok(container.querySelector('.product-gallery__main img'))
  } finally {
    if (root) {
      await reactAct(async () => root.unmount())
    }
    if (vite) await vite.close()
    dom.window.close()
    for (const [name, descriptor] of originalGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  }
})
