import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminCatalogService } from '../src/services/adminCatalog.service.js'

test('product listing uses numbered PostgreSQL parameters in filter and pagination order', async () => {
  const queries = []
  const service = createAdminCatalogService({
    async execute(sql, values) {
      queries.push({ sql, values })
      if (sql.includes('COUNT(*) AS total')) return [[{ total: 0 }], []]
      return [[], []]
    },
  })

  const filters = {
    status: 'draft',
    categoryId: '27',
    search: 'cotton',
    sort: 'newest',
    page: 3,
    limit: 10,
  }
  const result = await service.listProducts(filters, '8')

  const countQuery = queries.find(({ sql }) => sql.includes('COUNT(*) AS total'))
  const listQuery = queries.find(({ sql }) => sql.includes('SELECT p.id, p.name'))

  assert.match(countQuery.sql, /p\.company_id = \$1 AND p\.status = \$2 AND p\.category_id = \$3/)
  assert.match(countQuery.sql, /STRPOS\(LOWER\(p\.name\), LOWER\(\$4\)\) > 0/)
  assert.match(countQuery.sql, /STRPOS\(LOWER\(p\.sku\), LOWER\(\$5\)\) > 0/)
  assert.deepEqual(countQuery.values, ['8', 'draft', '27', 'cotton', 'cotton'])
  assert.match(listQuery.sql, /LIMIT \$6 OFFSET \$7/)
  assert.match(listQuery.sql, /c\.id = p\.category_id AND c\.company_id = p\.company_id/)
  assert.deepEqual(listQuery.values, ['8', 'draft', '27', 'cotton', 'cotton', 10, 20])
  assert.deepEqual(result, {
    items: [],
    pagination: { page: 3, limit: 10, total: 0, totalPages: 0 },
  })
})

test('inventory search keeps company and search values in PostgreSQL parameter order', async () => {
  let query
  const service = createAdminCatalogService({
    async execute(sql, values) {
      query = { sql, values }
      return [[], []]
    },
  })

  const result = await service.listInventory({
    lowStock: 'true',
    search: 'linen',
  }, '12')

  assert.match(query.sql, /product\.company_id = \$1/)
  assert.match(query.sql, /inventory\.quantity <= inventory\.low_stock_threshold/)
  assert.match(query.sql, /STRPOS\(LOWER\(product\.name\), LOWER\(\$2\)\) > 0/)
  assert.match(query.sql, /STRPOS\(LOWER\(product\.sku\), LOWER\(\$3\)\) > 0/)
  assert.match(query.sql, /STRPOS\(LOWER\(variant\.sku\), LOWER\(\$4\)\) > 0/)
  assert.deepEqual(query.values, ['12', 'linen', 'linen', 'linen'])
  assert.deepEqual(result, [])
})

test('catalog stock and counts preserve safe PostgreSQL BIGINT values as API numbers', async () => {
  const service = createAdminCatalogService({
    async execute(sql) {
      if (sql.includes('COUNT(*) AS total')) return [[{ total: '9007199254740991' }], []]
      return [[{
        id: '9007199254740993',
        category_id: null,
        total_stock: '9007199254740991',
      }], []]
    },
  })

  const result = await service.listProducts({ sort: 'newest', page: 1, limit: 10 }, '8')

  assert.equal(result.items[0].id, '9007199254740993')
  assert.equal(result.items[0].stock, Number.MAX_SAFE_INTEGER)
  assert.equal(result.pagination.total, Number.MAX_SAFE_INTEGER)
})

test('catalog rejects imprecise aggregate and count values', async () => {
  for (const [label, count, stock] of [
    ['stock aggregate', '1', '9007199254740992'],
    ['product count', '9007199254740992', '1'],
    ['fractional numeric', '1', '9007199254740991.1'],
  ]) {
    const service = createAdminCatalogService({
      async execute(sql) {
        if (sql.includes('COUNT(*) AS total')) return [[{ total: count }], []]
        return [[{ id: '1', category_id: null, total_stock: stock }], []]
      },
    })

    await assert.rejects(
      service.listProducts({ sort: 'newest', page: 1, limit: 10 }, '8'),
      (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
      label,
    )
  }
})

test('product details preserve safe image metadata numbers and reject imprecise dimensions', async () => {
  const createDetailsService = (imageWidth) => createAdminCatalogService({
    async execute(sql) {
      if (sql.includes('SELECT p.*')) {
        return [[{ id: '9007199254740993', category_id: null }], []]
      }
      if (sql.includes('SELECT color.id')) return [[], []]
      if (sql.includes('SELECT id, image_url')) {
        return [[{
          id: '4',
          image_url: 'https://images.example/item.jpg',
          sort_order: '3',
          color_sort_order: null,
          is_primary: false,
          is_color_primary: false,
          file_size_bytes: '5242880',
          image_width: imageWidth,
          image_height: '1600',
        }], []]
      }
      if (sql.includes('SELECT variant.id')) return [[], []]
      if (sql.includes('SELECT COALESCE(SUM(inventory.quantity)')) {
        return [[{ total_stock: '9007199254740991' }], []]
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  })

  const result = await createDetailsService('2500').getProduct('1', '8')
  assert.equal(result.id, '9007199254740993')
  assert.equal(result.stock, Number.MAX_SAFE_INTEGER)
  assert.deepEqual(result.images[0], {
    id: '4',
    url: 'https://images.example/item.jpg',
    altText: undefined,
    colorName: undefined,
    colorId: null,
    colorSortOrder: 3,
    isColorPrimary: false,
    sortOrder: 3,
    isPrimary: false,
    storageProvider: undefined,
    storagePublicId: undefined,
    format: undefined,
    bytes: 5242880,
    width: 2500,
    height: 1600,
  })

  await assert.rejects(
    createDetailsService('9007199254740992').getProduct('1', '8'),
    (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
  )
})

test('sort-order increments reject values that would exceed safe integer precision', async () => {
  let inserted = false
  let released = false
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {
      released = true
    },
    async execute(sql) {
      if (sql.includes('FROM products p')) return [[{ id: '10' }], []]
      if (sql.includes('MAX(sort_order)')) {
        return [[{ max_order: String(Number.MAX_SAFE_INTEGER) }], []]
      }
      if (sql.includes('SELECT id, sort_order FROM product_images')) {
        return [[{ id: '4', sort_order: String(Number.MAX_SAFE_INTEGER) }], []]
      }
      if (sql.includes('INSERT INTO product_colors')) inserted = true
      return [[], []]
    },
  }
  const service = createAdminCatalogService({
    async getConnection() {
      return connection
    },
  })

  await assert.rejects(
    service.createProductColor('10', { name: 'Blue' }, { id: '2', companyId: '8' }),
    (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
  )
  assert.equal(inserted, false)
  assert.equal(released, true)

  released = false
  await assert.rejects(
    service.orderProductImages(
      '10',
      { imageIds: ['4'], primaryImageId: '4' },
      { id: '2', companyId: '8' },
    ),
    (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
  )
  assert.equal(released, true)
})
