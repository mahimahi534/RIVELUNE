import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createApp } from '../src/app.js'
import {
  getProductBySlug,
  listCategories,
  listProducts,
} from '../src/services/catalog.service.js'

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

function createCatalogPool({
  categories = [],
  total = 0,
  products = [],
  product = null,
  images = [],
  variants = [],
  colors = [],
} = {}) {
  const calls = []
  return {
    calls,
    pool: {
      async execute(sql, values = []) {
        calls.push({ sql, values })
        if (sql.includes('FROM categories c')) return [categories, []]
        if (sql.startsWith('SELECT COUNT(*) AS total')) return [[{ total }], []]
        if (sql.includes('p.slug = $2')) return [product ? [product] : [], []]
        if (sql.includes('FROM product_images') && sql.includes('WHERE product_id = $1')) {
          return [images, []]
        }
        if (sql.includes('FROM product_variants variant')) return [variants, []]
        if (sql.includes('FROM product_colors color')) return [colors, []]
        return [products, []]
      },
    },
  }
}

function createCatalogApp(pool) {
  return createApp({
    databaseHealthCheck: async () => true,
    databasePool: pool,
  })
}

test('GET /api/categories returns only the category catalogue shape and product counts', async () => {
  const mock = createCatalogPool({
    categories: [
      {
        id: '2',
        name: 'Development Tops',
        slug: 'development-tops',
        description: null,
        product_count: '3',
      },
    ],
  })

  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/categories`)
    const body = await response.json()

    assert.equal(response.status, 200)
    assert.deepEqual(body, {
      categories: [{
        id: '2',
        name: 'Development Tops',
        slug: 'development-tops',
        description: null,
        productCount: 3,
      }],
    })
  })
})

test('GET /api/products applies parameterized filters, sort, and pagination', async () => {
  const mock = createCatalogPool({
    total: 1,
    products: [{
      id: '7',
      name: 'The Relaxed Tee',
      slug: 'the-relaxed-tee',
      sku: 'RL-WT-001',
      regular_price: '12900.00',
      sale_price: '10900.00',
      current_price: '10900.00',
      currency: 'PKR',
      created_at: '2026-10-12T00:00:00.000Z',
      category_name: 'Development Tops',
      image_url: 'https://images.example/tee.jpg',
      total_stock: '4',
    }],
  })

  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/products?search=relaxed&category=development-tops&minPrice=100.00&maxPrice=20000&size=M&color=Oat&availability=in-stock&sort=price_asc&page=2&limit=5`,
    )
    const body = await response.json()

    assert.equal(response.status, 200)
    assert.deepEqual(body.pagination, { page: 2, limit: 5, total: 1, totalPages: 1 })
    assert.equal(body.items[0].price, '10900.00')
    assert.equal(body.items[0].compareAtPrice, '12900.00')
    assert.equal(body.items[0].availability, 'low-stock')

    const [countQuery, listingQuery] = mock.calls
    assert.deepEqual(countQuery.values, [
      '1',
      'relaxed',
      'relaxed',
      'development-tops',
      '100.00',
      '20000',
      'M',
      'Oat',
    ])
    assert.deepEqual(listingQuery.values.slice(-2), [5, 5])
    assert.match(listingQuery.sql, /COALESCE\(p\.sale_price, p\.price\) ASC/)
    assert.match(listingQuery.sql, /LIMIT \$9 OFFSET \$10/)
    assert.match(listingQuery.sql, /STRPOS\(LOWER\(p\.name\), LOWER\(\$2\)\) > 0/)
    assert.match(listingQuery.sql, /STRPOS\(LOWER\(p\.sku\), LOWER\(\$3\)\) > 0/)
    assert.match(countQuery.sql, /p\.company_id = \$1/)
    assert.match(countQuery.sql, /filter_category\.slug = \$4/)
    assert.match(countQuery.sql, /COALESCE\(p\.sale_price, p\.price\) >= \$5/)
    assert.match(countQuery.sql, /COALESCE\(p\.sale_price, p\.price\) <= \$6/)
    assert.match(countQuery.sql, /size_variant\.size_label = \$7/)
    assert.match(countQuery.sql, /color_variant\.color_name = \$8/)
  })
})

test('GET /api/products/:slug returns ordered images and variant-level availability', async () => {
  const mock = createCatalogPool({
    product: {
      id: '4',
      name: 'Development Sample Tee',
      slug: 'development-sample-tee',
      sku: 'DEV-RL-WT-001',
      description: 'Sample description',
      fabric: 'Cotton',
      fit: 'Relaxed',
      pattern: null,
      season: 'All season',
      occasion: null,
      care_instructions: 'Care label',
      size_guide: null,
      regular_price: '12900.00',
      sale_price: null,
      current_price: '12900.00',
      currency: 'PKR',
      created_at: '2026-10-12T00:00:00.000Z',
      category_id: '2',
      category_name: 'Development Tops',
      category_slug: 'development-tops',
    },
    images: [
      {
        id: '11',
        image_url: 'https://images.example/primary.jpg',
        alt_text: 'Primary image',
        color_name: 'Oat',
        color_id: '31',
        sort_order: 2,
        color_sort_order: 0,
        is_color_primary: 1,
        is_primary: 1,
      },
      {
        id: '12',
        image_url: 'https://images.example/side.jpg',
        alt_text: 'Side view',
        color_id: null,
        sort_order: 3,
        is_primary: '0',
      },
    ],
    variants: [
      {
        id: '21',
        sku: 'DEV-RL-WT-001-OAT-S',
        size_label: 'S',
        color_name: 'Oat',
        color_hex: '#d8cbb7',
        stock: 8,
        low_stock_threshold: 5,
      },
      {
        id: '22',
        sku: 'DEV-RL-WT-001-INK-M',
        size_label: 'M',
        color_name: 'Ink',
        color_id: '32',
        color_hex: '#272a29',
        stock: 0,
        low_stock_threshold: 5,
      },
    ],
    colors: [{
      id: '31',
      name: 'Oat',
      color_hex: '#d8cbb7',
      sort_order: 0,
      stock: '8',
    }],
  })

  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products/development-sample-tee`)
    const body = await response.json()

    assert.equal(response.status, 200)
    assert.equal(body.product.name, 'Development Sample Tee')
    assert.equal(body.product.attributes.fabric, 'Cotton')
    assert.deepEqual(body.product.images.map((image) => image.id), ['11', '12'])
    assert.equal(body.product.images[1].isPrimary, false)
    assert.equal(body.product.images[0].colorName, 'Oat')
    assert.deepEqual(body.product.sizes, ['S'])
    assert.deepEqual(body.product.colors, [{
      id: '31',
      name: 'Oat',
      hex: '#d8cbb7',
      sortOrder: 0,
      stock: 8,
      available: true,
    }])
    assert.deepEqual(
      body.product.variants.map(({ id, stock, availability, available }) => ({
        id,
        stock,
        availability,
        available,
      })),
      [
        { id: '21', stock: 8, availability: 'in-stock', available: true },
        { id: '22', stock: 0, availability: 'out-of-stock', available: false },
      ],
    )
  })
})

test('invalid filters and pagination are rejected before database access', async () => {
  const mock = createCatalogPool()
  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    for (const query of [
      '?page=0',
      '?page=1.5',
      '?limit=101',
      '?minPrice=-1',
      '?minPrice=20&maxPrice=10',
      '?availability=maybe',
      '?category=unknown%27%20OR%201%3D1',
      '?unexpected=value',
    ]) {
      const response = await fetch(`${baseUrl}/api/products${query}`)
      const body = await response.json()

      assert.equal(response.status, 400, query)
      assert.equal(body.error.code, 'VALIDATION_ERROR', query)
    }
  })
  assert.equal(mock.calls.length, 0)
})

test('unknown products return a safe 404', async () => {
  const mock = createCatalogPool()
  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products/not-in-catalogue`)
    const body = await response.json()

    assert.equal(response.status, 404)
    assert.deepEqual(body.error, {
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product was not found.',
    })
  })
})

test('unknown category filters and empty search results return empty pages', async () => {
  const mock = createCatalogPool()
  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    for (const query of ['?category=not-a-category', '?search=no-matching-product']) {
      const response = await fetch(`${baseUrl}/api/products${query}`)
      const body = await response.json()

      assert.equal(response.status, 200)
      assert.deepEqual(body.items, [])
      assert.deepEqual(body.pagination, { page: 1, limit: 12, total: 0, totalPages: 0 })
    }
  })
  assert.ok(mock.calls.some(({ values }) => values.includes('not-a-category')))
  assert.ok(mock.calls.some(({ values }) => values.includes('no-matching-product')))
})

test('low-stock availability uses the same aggregate threshold as product labels', async () => {
  const mock = createCatalogPool()
  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products?availability=low-stock`)
    assert.equal(response.status, 200)
  })

  assert.ok(mock.calls[0].sql.includes('BETWEEN 1 AND 6'))
})

test('search input resembling SQL injection remains a bound literal parameter', async () => {
  const injection = "' OR 1=1 --"
  const mock = createCatalogPool()
  await withServer(createCatalogApp(mock.pool), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products?search=${encodeURIComponent(injection)}`)
    const body = await response.json()

    assert.equal(response.status, 200)
    assert.deepEqual(body.items, [])
  })

  const searchQuery = mock.calls.find(({ sql }) =>
    sql.includes('STRPOS(LOWER(p.name)') && sql.includes('LOWER(p.sku)'),
  )
  assert.ok(searchQuery)
  assert.ok(searchQuery.values.includes(injection))
  assert.equal(searchQuery.sql.includes(injection), false)
  assert.equal(searchQuery.sql.includes('OR 1=1'), false)
})

test('catalogue requests return a sanitized unavailable response without a database pool', async () => {
  await withServer(createCatalogApp(null), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products`)
    const body = await response.json()

    assert.equal(response.status, 503)
    assert.deepEqual(body.error, {
      code: 'DATABASE_UNAVAILABLE',
      message: 'The product catalogue is temporarily unavailable.',
    })
  })
})

test('catalog service rejects unsafe aggregate and count values instead of rounding', async () => {
    await assert.rejects(
      listProducts({
        async execute(sql) {
          if (sql.startsWith('SELECT COUNT(*) AS total')) {
            return [[{ total: '9007199254740992' }], []]
          }
          return [[], []]
        },
      }, { sort: 'newest', page: 1, limit: 12 }, '1'),
      (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
    )

    await assert.rejects(
      listProducts({
        async execute(sql) {
          if (sql.startsWith('SELECT COUNT(*) AS total')) return [[{ total: '1' }], []]
          return [[{
            id: '7',
            total_stock: '9007199254740992',
          }], []]
        },
      }, { sort: 'newest', page: 1, limit: 12 }, '1'),
      (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
    )

    await assert.rejects(
      listCategories({
        async execute() {
          return [[{ id: '2', product_count: '-1' }], []]
        },
      }, '1'),
      (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
    )
})

test('catalog detail validates integer fields and handles PostgreSQL booleans', async () => {
    const booleanPool = {
      async execute(sql) {
        if (sql.includes('p.slug = $2')) {
          return [[{
            id: '4',
            category_id: null,
            regular_price: '12900.00',
            sale_price: null,
            current_price: '12900.00',
          }], []]
        }
        if (sql.includes('FROM product_images')) {
          return [[{
            id: '11',
            image_url: 'https://images.example/primary.jpg',
            sort_order: '2',
            color_sort_order: '1',
            is_primary: true,
            is_color_primary: false,
          }], []]
        }
        if (sql.includes('FROM product_variants variant')) {
          return [[{
            id: '21',
            stock: '8',
            low_stock_threshold: '5',
            size_label: 'S',
          }], []]
        }
        if (sql.includes('FROM product_colors color')) {
          return [[{
            id: '31',
            name: 'Oat',
            sort_order: '0',
            stock: '8',
          }], []]
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      },
    }

    const product = await getProductBySlug(booleanPool, 'tee', '1')
    assert.equal(product.images[0].isPrimary, true)
    assert.equal(product.images[0].isColorPrimary, false)
    assert.equal(product.images[0].sortOrder, 2)
    assert.equal(product.variants[0].stock, 8)

    const unsafePool = {
      async execute(sql) {
        if (sql.includes('p.slug = $2')) return [[{ id: '4', category_id: null }], []]
        if (sql.includes('FROM product_images')) return [[], []]
        if (sql.includes('FROM product_variants variant')) {
          return [[{ id: '21', stock: '9007199254740992', low_stock_threshold: '5' }], []]
        }
        if (sql.includes('FROM product_colors color')) return [[], []]
        throw new Error(`Unexpected SQL: ${sql}`)
      },
    }
    await assert.rejects(
      getProductBySlug(unsafePool, 'tee', '1'),
      (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
    )
})
