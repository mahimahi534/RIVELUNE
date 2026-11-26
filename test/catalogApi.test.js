import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CATALOG_API_BASE_URL,
  CatalogApiError,
  getCatalogCategories,
  getCatalogProduct,
  getCatalogProducts,
  normalizeCatalogProduct,
  PRODUCT_IMAGE_FALLBACK,
} from '../src/services/catalogApi.js'

function jsonResponse(body, { status = 200, ok = status >= 200 && status < 300 } = {}) {
  return {
    ok,
    status,
    async json() {
      return body
    },
  }
}

test('catalog API uses the configured local API base and maps categories', async () => {
  let requestedUrl
  const categories = await getCatalogCategories({
    fetchImpl: async (url) => {
      requestedUrl = url
      return jsonResponse({
        categories: [{
          id: '1',
          name: 'Development Tops',
          slug: 'development-tops',
          description: null,
          productCount: 0,
        }],
      })
    },
  })

  assert.equal(CATALOG_API_BASE_URL, '/api')
  assert.equal(requestedUrl, `${CATALOG_API_BASE_URL}/categories`)
  assert.deepEqual(categories, [{
    id: '1',
    name: 'Development Tops',
    slug: 'development-tops',
    description: '',
    productCount: 0,
  }])
})

test('product listing sends API query parameters and normalizes catalogue rows', async () => {
  let requestedUrl
  const result = await getCatalogProducts(
    { search: 'tee', category: 'tops', page: 2, limit: 5, color: '' },
    {
      fetchImpl: async (url) => {
        requestedUrl = new URL(url, 'http://localhost')
        return jsonResponse({
          items: [{
            id: '7',
            name: 'The Relaxed Tee',
            slug: 'the-relaxed-tee',
            sku: 'RL-WT-001',
            price: '12900.50',
            regularPrice: '12900.50',
            salePrice: null,
            compareAtPrice: null,
            currency: 'PKR',
            image: null,
            stock: 4,
            availability: 'low-stock',
            category: { name: 'Tops' },
            createdAt: '2026-10-12T00:00:00.000Z',
          }],
          pagination: { page: 2, limit: 5, total: 6, totalPages: 2 },
        })
      },
    },
  )

  assert.equal(requestedUrl.pathname, '/api/products')
  assert.equal(requestedUrl.searchParams.get('search'), 'tee')
  assert.equal(requestedUrl.searchParams.get('category'), 'tops')
  assert.equal(requestedUrl.searchParams.get('page'), '2')
  assert.equal(requestedUrl.searchParams.has('color'), false)
  assert.deepEqual(result.pagination, { page: 2, limit: 5, total: 6, totalPages: 2 })
  assert.equal(result.items[0].id, 'the-relaxed-tee')
  assert.equal(result.items[0].databaseId, '7')
  assert.equal(result.items[0].source, 'catalog-api')
  assert.equal(result.items[0].price, 12900.5)
  assert.equal(result.items[0].image, PRODUCT_IMAGE_FALLBACK)
  assert.equal(result.items[0].availability, 'low-stock')
})

test('product details normalize image galleries, attributes, and available variants', async () => {
  let requestedUrl
  const product = await getCatalogProduct('sample tee', {
    fetchImpl: async (url) => {
      requestedUrl = url
      return jsonResponse({
        product: {
          id: '4',
          name: 'Sample Tee',
          slug: 'sample-tee',
          sku: 'DEV-TEE',
          description: 'A sample description.',
          category: { id: '1', name: 'Tops', slug: 'tops' },
          price: '12900.00',
          regularPrice: '13900.00',
          salePrice: '12900.00',
          compareAtPrice: '13900.00',
          currency: 'PKR',
          attributes: {
            fabric: 'Cotton',
            fit: 'Relaxed',
            pattern: null,
            season: 'All season',
            occasion: null,
            careInstructions: 'Follow garment label.',
            sizeGuide: null,
          },
          images: [
            { id: '9', url: 'https://images.example/tee.jpg', altText: 'Cotton tee' },
          ],
          sizes: ['S'],
          colors: [{ name: 'Oat', hex: '#d8cbb7' }],
          variants: [
            {
              id: '12',
              sku: 'DEV-TEE-OAT-S',
              size: 'S',
              color: 'Oat',
              colorHex: '#d8cbb7',
              stock: 3,
              availability: 'low-stock',
              available: true,
            },
            {
              id: '13',
              sku: 'DEV-TEE-INK-M',
              size: 'M',
              color: 'Ink',
              colorHex: '#272a29',
              stock: 0,
              availability: 'out-of-stock',
              available: false,
            },
          ],
        },
      })
    },
  })

  assert.match(requestedUrl, /\/products\/sample%20tee$/)
  assert.equal(product.source, 'catalog-api')
  assert.equal(product.categorySlug, 'tops')
  assert.equal(product.price, 12900)
  assert.equal(product.compareAtPrice, 13900)
  assert.deepEqual(product.images, [{
    src: 'https://images.example/tee.jpg',
    alt: 'Cotton tee',
  }])
  assert.equal(product.fabric, 'Cotton')
  assert.equal(product.fit, 'Relaxed')
  assert.equal(product.care, 'Follow garment label.')
  assert.equal(product.variants[0].available, true)
  assert.equal(product.variants[1].available, false)
  assert.equal(product.fabric, 'Cotton')
})

test('Cloudinary product image URLs remain available to storefront cards and galleries', () => {
  const imageUrl = 'https://res.cloudinary.com/rivelune/image/upload/products/sample.webp'
  const product = normalizeCatalogProduct({
    id: '18',
    name: 'Cloudinary Sample',
    slug: 'cloudinary-sample',
    sku: 'RL-IMG-018',
    description: 'A catalogue image test.',
    price: '12000.00',
    image: imageUrl,
    images: [{ id: '31', url: imageUrl, altText: 'Sample garment' }],
    stock: 1,
  })

  assert.equal(product.image, imageUrl)
  assert.deepEqual(product.images, [{ src: imageUrl, alt: 'Sample garment' }])
})

test('catalog normalizer preserves colour associations on product images', () => {
  const product = normalizeCatalogProduct({
    id: '18',
    name: 'Colour Sample',
    slug: 'colour-sample',
    sku: 'RL-IMG-018',
    description: 'A catalogue image test.',
    price: '12000.00',
    images: [
      {
        url: 'https://images.example/oat.webp',
        altText: 'Oat garment',
        colorId: '4',
        colorName: 'Oat',
        colorSortOrder: 0,
        isColorPrimary: true,
      },
      { url: 'https://images.example/general.webp', altText: 'General view' },
    ],
    colors: [{ id: '4', name: 'Oat', hex: '#d8cbb7', stock: 3, available: true }],
    variants: [{
      id: '11',
      sku: 'RL-IMG-018-OAT-S',
      size: 'S',
      colorId: '4',
      color: 'Oat',
      stock: 3,
    }],
  })

  assert.equal(product.images[0].colorId, '4')
  assert.equal(product.images[0].colorName, 'Oat')
  assert.equal(product.images[0].isColorPrimary, true)
  assert.equal('colorName' in product.images[1], false)
  assert.deepEqual(product.colors, [{
    id: '4',
    name: 'Oat',
    hex: '#d8cbb7',
    available: true,
    stock: 3,
  }])
  assert.equal(product.variants[0].colorId, '4')
  assert.equal(product.variants[0].variantId, '11')
})

test('catalog service reports API, network, invalid JSON, and invalid schema errors', async () => {
  await assert.rejects(
    getCatalogProduct('missing-product', {
      fetchImpl: async () => jsonResponse(
        { error: { code: 'PRODUCT_NOT_FOUND', message: 'Product was not found.' } },
        { status: 404 },
      ),
    }),
    (error) =>
      error instanceof CatalogApiError &&
      error.status === 404 &&
      error.code === 'PRODUCT_NOT_FOUND',
  )

  await assert.rejects(
    getCatalogCategories({ fetchImpl: async () => { throw new Error('private network details') } }),
    (error) => error instanceof CatalogApiError && error.code === 'NETWORK_ERROR',
  )

  await assert.rejects(
    getCatalogCategories({
      fetchImpl: async () => ({ ok: true, status: 200, async json() { throw new Error('bad json') } }),
    }),
    (error) => error instanceof CatalogApiError && error.code === 'INVALID_RESPONSE',
  )

  assert.throws(
    () => normalizeCatalogProduct({ slug: 'bad-product', name: 'Bad Product', sku: 'BAD', price: 'bad' }),
    CatalogApiError,
  )
})

test('abort errors are propagated so components can ignore stale catalogue requests', async () => {
  const abortError = new Error('aborted')
  abortError.name = 'AbortError'

  await assert.rejects(
    getCatalogCategories({ fetchImpl: async () => { throw abortError } }),
    (error) => error === abortError,
  )
})
