import { ApiError } from '../utils/ApiError.js'

const productColumns = {
  name: 'name',
  slug: 'slug',
  sku: 'sku',
  description: 'description',
  categoryId: 'category_id',
  price: 'price',
  salePrice: 'sale_price',
}

const attributeColumns = {
  fabric: 'fabric',
  fit: 'fit',
  pattern: 'pattern',
  season: 'season',
  occasion: 'occasion',
  careInstructions: 'care_instructions',
  sizeGuide: 'size_guide',
}

const categoryColumns = {
  name: 'name',
  slug: 'slug',
  description: 'description',
  parentCategoryId: 'parent_category_id',
  isActive: 'is_active',
}

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The administrator service is temporarily unavailable.')
  }
  return pool
}

function safeDatabaseInteger(value, field) {
  let integer
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value
  }
  if (typeof value === 'bigint') {
    integer = value
  } else if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    integer = BigInt(value)
  } else {
    integer = null
  }
  if (
    integer === null ||
    integer < BigInt(Number.MIN_SAFE_INTEGER) ||
    integer > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new ApiError(
      500,
      'NUMERIC_PRECISION_LIMIT',
      `The ${field} value exceeds the supported numeric range.`,
    )
  }
  return Number(integer)
}

function safeIntegerSum(left, right, field) {
  return safeDatabaseInteger(left + right, field)
}

function translateDatabaseError(error) {
  if (error?.code === '23505') {
    return new ApiError(409, 'DUPLICATE_VALUE', 'A product, category, image order, or variant with that value already exists.')
  }
  if (error?.code === '23503') {
    return new ApiError(400, 'RELATED_RECORD_NOT_FOUND', 'A referenced category or product does not exist.')
  }
  return error
}

function cents(value) {
  const [whole, fraction = ''] = String(value).split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

function publicProduct(row) {
  return {
    id: String(row.id),
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    description: row.description,
    category: row.category_id === null
      ? null
      : {
          id: String(row.category_id),
          name: row.category_name,
          slug: row.category_slug,
        },
    price: row.price,
    salePrice: row.sale_price,
    currency: row.currency,
    status: row.status,
    attributes: {
      fabric: row.fabric,
      fit: row.fit,
      pattern: row.pattern,
      season: row.season,
      occasion: row.occasion,
      careInstructions: row.care_instructions,
      sizeGuide: row.size_guide,
    },
    images: row.images ?? [],
    colors: row.colors ?? [],
    variants: row.variants ?? [],
    stock: safeDatabaseInteger(row.total_stock ?? 0, 'product stock total'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function writeAudit(connection, admin, action, entityType, entityId, details = {}) {
  await connection.execute(
    `INSERT INTO admin_audit_logs
       (admin_user_id, company_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      admin.id,
      admin.companyId,
      action,
      entityType,
      entityId === null ? null : String(entityId),
      JSON.stringify(details),
    ],
  )
}

async function inTransaction(pool, operation) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await operation(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw translateDatabaseError(error)
  } finally {
    connection.release()
  }
}

async function getProductRow(connection, id, companyId, lock = false) {
  const [rows] = await connection.execute(
    `SELECT p.id, p.name, p.slug, p.sku, p.description, p.category_id, p.price,
            p.sale_price, p.currency, p.status, p.fabric, p.fit, p.pattern,
            p.season, p.occasion, p.care_instructions, p.size_guide,
            p.created_at, p.updated_at, category.name AS category_name,
            category.slug AS category_slug
     FROM products p
     LEFT JOIN categories category
       ON category.id = p.category_id AND category.company_id = p.company_id
     WHERE p.id = $1 AND p.company_id = $2
     LIMIT 1${lock ? ' FOR UPDATE OF p' : ''}`,
    [id, companyId],
  )
  if (rows.length === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.')
  return rows[0]
}

async function getCategoryRow(connection, id, companyId, lock = false) {
  const [rows] = await connection.execute(
    `SELECT category.id, category.name, category.slug, category.description,
            category.parent_category_id, category.is_active, category.created_at,
            category.updated_at, parent.name AS parent_name
     FROM categories category
     LEFT JOIN categories parent
       ON parent.id = category.parent_category_id
      AND parent.company_id = category.company_id
     WHERE category.id = $1 AND category.company_id = $2
     LIMIT 1${lock ? ' FOR UPDATE OF category' : ''}`,
    [id, companyId],
  )
  if (rows.length === 0) throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'Category was not found.')
  const row = rows[0]
  return {
    id: String(row.id),
    name: row.name,
    slug: row.slug,
    description: row.description,
    parentCategoryId: row.parent_category_id === null ? null : String(row.parent_category_id),
    parentCategory: row.parent_category_id === null
      ? null
      : { id: String(row.parent_category_id), name: row.parent_name },
    isActive: Boolean(Number(row.is_active)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function getProductDetails(connection, product, lock = false) {
  const imageLockClause = lock ? ' FOR UPDATE' : ''
  const variantLockClause = lock ? ' FOR UPDATE OF variant' : ''
  const [colorRows] = await connection.execute(
    `SELECT color.id, color.name, color.color_hex, color.sort_order, color.is_active,
            COALESCE(SUM(inventory.quantity), 0) AS stock
     FROM product_colors color
     LEFT JOIN product_variants variant
       ON variant.color_id = color.id
       AND variant.product_id = color.product_id
       AND variant.is_active = TRUE
     LEFT JOIN inventory ON inventory.variant_id = variant.id
     WHERE color.product_id = $1
     GROUP BY color.id
     ORDER BY color.sort_order ASC, color.id ASC`,
    [product.id],
  )
  const [imageRows] = await connection.execute(
    `SELECT id, image_url, alt_text, sort_order, is_primary, color_id, color_name,
            color_sort_order, is_color_primary, storage_provider,
            storage_public_id, image_format, file_size_bytes, image_width, image_height
     FROM product_images
     WHERE product_id = $1
     ORDER BY sort_order ASC, id ASC${imageLockClause}`,
    [product.id],
  )
  const [variantRows] = await connection.execute(
    `SELECT variant.id, variant.sku, variant.size_label, variant.color_id,
            COALESCE(color.name, variant.color_name) AS color_name,
            COALESCE(color.color_hex, variant.color_hex) AS color_hex,
            variant.is_active, inventory.quantity,
            inventory.low_stock_threshold
     FROM product_variants variant
     LEFT JOIN product_colors color
       ON color.id = variant.color_id AND color.product_id = variant.product_id
     LEFT JOIN inventory ON inventory.variant_id = variant.id
     WHERE variant.product_id = $1
     ORDER BY variant.id ASC${variantLockClause}`,
    [product.id],
  )
  const [stockRows] = await connection.execute(
    `SELECT COALESCE(SUM(inventory.quantity), 0) AS total_stock
     FROM product_variants variant
     LEFT JOIN inventory ON inventory.variant_id = variant.id
     WHERE variant.product_id = $1 AND variant.is_active = TRUE`,
    [product.id],
  )
  return publicProduct({
    ...product,
    colors: colorRows.map((color) => ({
      id: String(color.id),
      name: color.name,
      hex: color.color_hex,
      sortOrder: safeDatabaseInteger(color.sort_order, 'product colour sort order'),
      isActive: Boolean(Number(color.is_active)),
      stock: safeDatabaseInteger(color.stock ?? 0, 'product colour stock total'),
    })),
    images: imageRows.map((image) => ({
      id: String(image.id),
      url: image.image_url,
      altText: image.alt_text,
      colorName: image.color_name,
      colorId: image.color_id == null ? null : String(image.color_id),
      colorSortOrder: safeDatabaseInteger(
        image.color_sort_order ?? image.sort_order,
        'image colour sort order',
      ),
      isColorPrimary: Boolean(Number(image.is_color_primary)),
      sortOrder: safeDatabaseInteger(image.sort_order, 'image sort order'),
      isPrimary: Boolean(Number(image.is_primary)),
      storageProvider: image.storage_provider,
      storagePublicId: image.storage_public_id,
      format: image.image_format,
      bytes: image.file_size_bytes === null
        ? null
        : safeDatabaseInteger(image.file_size_bytes, 'image file size'),
      width: image.image_width === null
        ? null
        : safeDatabaseInteger(image.image_width, 'image width'),
      height: image.image_height === null
        ? null
        : safeDatabaseInteger(image.image_height, 'image height'),
    })),
    variants: variantRows.map((variant) => ({
      id: String(variant.id),
      sku: variant.sku,
      size: variant.size_label,
      colorId: variant.color_id == null ? null : String(variant.color_id),
      color: variant.color_name,
      colorHex: variant.color_hex,
      isActive: Boolean(Number(variant.is_active)),
      stock: safeDatabaseInteger(variant.quantity ?? 0, 'variant quantity'),
      lowStockThreshold: safeDatabaseInteger(
        variant.low_stock_threshold ?? 5,
        'variant low-stock threshold',
      ),
    })),
    total_stock: stockRows[0]?.total_stock ?? 0,
  })
}

function productWriteValues(body) {
  const columns = []
  const values = []
  for (const [field, column] of Object.entries(productColumns)) {
    if (Object.hasOwn(body, field)) {
      columns.push(column)
      values.push(body[field] ?? null)
    }
  }
  for (const [field, column] of Object.entries(attributeColumns)) {
    if (Object.hasOwn(body.attributes ?? {}, field)) {
      columns.push(column)
      values.push(body.attributes[field] ?? null)
    }
  }
  return { columns, values }
}

function categoryWriteValues(body) {
  const columns = []
  const values = []
  for (const [field, column] of Object.entries(categoryColumns)) {
    if (Object.hasOwn(body, field)) {
      columns.push(column)
      values.push(body[field] ?? null)
    }
  }
  return { columns, values }
}

async function assertCategoryParentAllowed(connection, categoryId, parentId, companyId) {
  if (parentId === null || parentId === undefined) return
  if (categoryId !== undefined && String(parentId) === String(categoryId)) {
    throw new ApiError(400, 'INVALID_CATEGORY_PARENT', 'A category cannot be its own parent.')
  }
  let currentId = parentId
  const visited = new Set()
  while (currentId !== null && currentId !== undefined) {
    const normalized = String(currentId)
    if (visited.has(normalized) || (categoryId !== undefined && normalized === String(categoryId))) {
      throw new ApiError(400, 'INVALID_CATEGORY_PARENT', 'This parent would create a category cycle.')
    }
    visited.add(normalized)
    const [rows] = await connection.execute(
      'SELECT parent_category_id FROM categories WHERE id = $1 AND company_id = $2 LIMIT 1',
      [currentId, companyId],
    )
    if (rows.length === 0) {
      throw new ApiError(400, 'RELATED_RECORD_NOT_FOUND', 'The parent category was not found.')
    }
    currentId = rows[0].parent_category_id
  }
}

async function assertCategoryOwned(connection, categoryId, companyId) {
  if (categoryId === null || categoryId === undefined) return
  const [rows] = await connection.execute(
    'SELECT id FROM categories WHERE id = $1 AND company_id = $2 LIMIT 1',
    [categoryId, companyId],
  )
  if (!rows[0]) {
    throw new ApiError(400, 'RELATED_RECORD_NOT_FOUND', 'The selected category was not found.')
  }
}

async function findProductColor(connection, productId, { colorId, colorName }) {
  if (!colorId && !colorName) return null
  const [rows] = await connection.execute(
    `SELECT id, name, color_hex
     FROM product_colors
     WHERE product_id = $1 AND ${colorId ? 'id = $2' : 'name = $2'} AND is_active = TRUE
     LIMIT 1 FOR UPDATE`,
    [productId, colorId ?? colorName],
  )
  const color = rows[0]
  if (!color) {
    throw new ApiError(400, 'INVALID_PRODUCT_COLOR', 'Choose a colour configured for this product.')
  }
  return {
    id: String(color.id),
    name: color.name,
    hex: color.color_hex,
  }
}

async function insertProductImage(pool, productId, body, admin, storageMetadata = null) {
  return inTransaction(pool, async (connection) => {
    await getProductRow(connection, productId, admin.companyId, true)
    const color = await findProductColor(connection, productId, body)
    const [rows] = await connection.execute(
      `SELECT COALESCE(
                (SELECT MAX(sort_order)
                 FROM product_images
                 WHERE product_id = $1),
                -1
              ) AS max_order,
              COALESCE(MAX(color_sort_order), -1) AS max_color_order
       FROM product_images
       WHERE product_id = $1 AND color_id IS NOT DISTINCT FROM $2`,
      [productId, color?.id ?? null],
    )
    const maxOrder = safeDatabaseInteger(rows[0]?.max_order ?? -1, 'image sort order')
    const maxColorOrder = safeDatabaseInteger(
      rows[0]?.max_color_order ?? -1,
      'image colour sort order',
    )
    const sortOrder = safeIntegerSum(maxOrder, 1, 'image sort order')
    const colorSortOrder = safeIntegerSum(maxColorOrder, 1, 'image colour sort order')
    const isPrimary = Boolean(body.isPrimary || maxOrder < 0)
    const isColorPrimary = Boolean(body.isColorPrimary || colorSortOrder === 0)
    if (isPrimary) {
      await connection.execute(
        'UPDATE product_images SET is_primary = FALSE WHERE product_id = $1',
        [productId],
      )
    }
    const [result] = await connection.execute(
      `INSERT INTO product_images
         (product_id, image_url, storage_provider, storage_public_id, image_format,
          file_size_bytes, image_width, image_height, alt_text, color_name, color_id,
          sort_order, color_sort_order, is_primary, is_color_primary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id`,
      [
        productId,
        body.url,
        storageMetadata?.storageProvider ?? null,
        storageMetadata?.storagePublicId ?? null,
        storageMetadata?.format ?? null,
        storageMetadata?.bytes ?? null,
        storageMetadata?.width ?? null,
        storageMetadata?.height ?? null,
        body.altText ?? null,
        color?.name ?? null,
        color?.id ?? null,
        sortOrder,
        colorSortOrder,
        isPrimary,
        isColorPrimary,
      ],
    )
    await writeAudit(
      connection,
      admin,
      storageMetadata ? 'product.image.uploaded' : 'product.image.added',
      'product',
      productId,
      {
        imageId: String(result.insertId),
        sortOrder,
        colorId: color?.id ?? null,
        ...(storageMetadata ? {
          storageProvider: storageMetadata.storageProvider,
          format: storageMetadata.format,
          bytes: storageMetadata.bytes,
        } : {}),
      },
    )
    return {
      id: String(result.insertId),
      url: body.url,
      altText: body.altText ?? null,
      colorId: color?.id ?? null,
      colorName: color?.name ?? null,
      sortOrder,
      colorSortOrder,
      isPrimary,
      isColorPrimary,
      storageProvider: storageMetadata?.storageProvider ?? null,
      format: storageMetadata?.format ?? null,
      bytes: storageMetadata?.bytes ?? null,
      width: storageMetadata?.width ?? null,
      height: storageMetadata?.height ?? null,
    }
  })
}

export function createAdminCatalogService(pool) {
  const database = {
    execute(...arguments_) {
      return requirePool(pool).execute(...arguments_)
    },
    getConnection() {
      return requirePool(pool).getConnection()
    },
  }

  return {
    async getDashboard(companyId, includeGlobalActivity = false) {
      const [[productRows], [categoryRows], [orderRows], [inventoryRows], [activityRows]] =
        await Promise.all([
          database.execute(
            `SELECT status, COUNT(*) AS count
             FROM products WHERE company_id = $1 GROUP BY status`,
            [companyId],
          ),
          database.execute(
            'SELECT COUNT(*) AS count FROM categories WHERE company_id = $1 AND is_active = TRUE',
            [companyId],
          ),
          database.execute(
            `SELECT status, COUNT(*) AS count
             FROM orders WHERE company_id = $1 GROUP BY status`,
            [companyId],
          ),
          database.execute(
            `SELECT COUNT(*) AS count
             FROM inventory
             JOIN product_variants variant ON variant.id = inventory.variant_id
             JOIN products product ON product.id = variant.product_id
             WHERE product.company_id = $1
               AND inventory.quantity <= inventory.low_stock_threshold`,
            [companyId],
          ),
          database.execute(
            `SELECT id, action, entity_type, entity_id, created_at
             FROM admin_audit_logs
             WHERE company_id = $1${includeGlobalActivity ? ' OR company_id IS NULL' : ''}
             ORDER BY created_at DESC, id DESC
             LIMIT 8`,
            [companyId],
          ),
        ])
      const countByStatus = (rows) => Object.fromEntries(
        rows.map((row) => [row.status, safeDatabaseInteger(row.count, 'dashboard count')]),
      )
      return {
        products: countByStatus(productRows),
        activeCategories: safeDatabaseInteger(categoryRows[0]?.count ?? 0, 'category count'),
        orders: countByStatus(orderRows),
        lowStockVariants: safeDatabaseInteger(inventoryRows[0]?.count ?? 0, 'low-stock variant count'),
        recentActivity: activityRows.map((row) => ({
          id: String(row.id),
          action: row.action,
          entityType: row.entity_type,
          entityId: row.entity_id,
          createdAt: row.created_at,
        })),
      }
    },

    async listProducts(filters, companyId) {
      const conditions = ['p.company_id = $1']
      const values = [companyId]
      if (filters.status) {
        conditions.push(`p.status = $${values.length + 1}`)
        values.push(filters.status)
      }
      if (filters.categoryId) {
        conditions.push(`p.category_id = $${values.length + 1}`)
        values.push(filters.categoryId)
      }
      if (filters.search) {
        const searchIndex = values.length + 1
        conditions.push(
          `(STRPOS(LOWER(p.name), LOWER($${searchIndex})) > 0 OR ` +
          `STRPOS(LOWER(p.sku), LOWER($${searchIndex + 1})) > 0)`,
        )
        values.push(filters.search, filters.search)
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
      const orderBy = {
        newest: 'p.created_at DESC, p.id DESC',
        oldest: 'p.created_at ASC, p.id ASC',
        name: 'p.name ASC, p.id ASC',
      }[filters.sort]
      const offset = (filters.page - 1) * filters.limit
      const [[countRows], [rows]] = await Promise.all([
        database.execute(`SELECT COUNT(*) AS total FROM products p ${where}`, values),
        database.execute(
          `SELECT p.id, p.name, p.slug, p.sku, p.price, p.sale_price, p.currency,
                  p.status, p.created_at, p.updated_at, p.category_id,
                  c.name AS category_name, c.slug AS category_slug,
                  COALESCE((
                    SELECT SUM(inventory.quantity)
                    FROM product_variants variant
                    JOIN inventory ON inventory.variant_id = variant.id
                    WHERE variant.product_id = p.id AND variant.is_active = TRUE
                  ), 0) AS total_stock
           FROM products p
           LEFT JOIN categories c
             ON c.id = p.category_id AND c.company_id = p.company_id
           ${where}
           ORDER BY ${orderBy}
           LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
          [...values, filters.limit, offset],
        ),
      ])
      const total = safeDatabaseInteger(countRows[0]?.total ?? 0, 'product count')
      return {
        items: rows.map((row) => ({
          id: String(row.id),
          name: row.name,
          slug: row.slug,
          sku: row.sku,
          price: row.price,
          salePrice: row.sale_price,
          currency: row.currency,
          status: row.status,
          category: row.category_id === null
            ? null
            : { id: String(row.category_id), name: row.category_name, slug: row.category_slug },
          stock: safeDatabaseInteger(row.total_stock, 'product stock total'),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.ceil(total / filters.limit),
        },
      }
    },

    async getProduct(id, companyId) {
      const [rows] = await database.execute(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug
         FROM products p
         LEFT JOIN categories c
           ON c.id = p.category_id AND c.company_id = p.company_id
         WHERE p.id = $1 AND p.company_id = $2
         LIMIT 1`,
        [id, companyId],
      )
      if (rows.length === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.')
      return getProductDetails(database, rows[0])
    },

    async createProduct(body, admin) {
      return inTransaction(database, async (connection) => {
        const { columns, values } = productWriteValues(body)
        await assertCategoryOwned(connection, body.categoryId, admin.companyId)
        const [companyRows] = await connection.execute(
          'SELECT currency FROM companies WHERE id = $1 LIMIT 1',
          [admin.companyId],
        )
        if (!companyRows[0]) throw new ApiError(404, 'STORE_NOT_FOUND', 'This store could not be found.')
        const [result] = await connection.execute(
          `INSERT INTO products
             (${['company_id', 'currency', ...columns, 'status'].join(', ')})
           VALUES (${[admin.companyId, companyRows[0].currency, ...values, body.status]
             .map((_, index) => `$${index + 1}`).join(', ')})
           RETURNING id`,
          [admin.companyId, companyRows[0].currency, ...values, body.status],
        )
        await writeAudit(connection, admin, 'product.created', 'product', result.insertId, {
          status: body.status,
        })
        const product = await getProductRow(connection, result.insertId, admin.companyId)
        return getProductDetails(connection, product)
      })
    },

    async updateProduct(id, body, admin) {
      return inTransaction(database, async (connection) => {
        const current = await getProductRow(connection, id, admin.companyId, true)
        const { columns, values } = productWriteValues(body)
        if (Object.hasOwn(body, 'categoryId')) {
          await assertCategoryOwned(connection, body.categoryId, admin.companyId)
        }
        const nextPrice = body.price ?? String(current.price)
        const nextSalePrice = Object.hasOwn(body, 'salePrice')
          ? body.salePrice
          : current.sale_price
        if (nextSalePrice !== null && cents(nextSalePrice) > cents(nextPrice)) {
          throw new ApiError(400, 'INVALID_PRICE', 'Sale price cannot exceed the regular price.')
        }
        if (columns.length > 0) {
          await connection.execute(
            `UPDATE products
             SET ${columns.map((column, index) => `${column} = $${index + 1}`).join(', ')}
             WHERE id = $${values.length + 1} AND company_id = $${values.length + 2}`,
            [...values, id, admin.companyId],
          )
        }
        await writeAudit(connection, admin, 'product.updated', 'product', id, {
          fields: Object.keys(body),
        })
        const product = await getProductRow(connection, id, admin.companyId)
        return getProductDetails(connection, product)
      })
    },

    async updateProductStatus(id, status, admin) {
      return inTransaction(database, async (connection) => {
        const product = await getProductRow(connection, id, admin.companyId, true)
        await connection.execute(
          'UPDATE products SET status = $1 WHERE id = $2 AND company_id = $3',
          [status, id, admin.companyId],
        )
        const action = status === 'active'
          ? 'product.published'
          : status === 'draft'
            ? 'product.unpublished'
            : 'product.archived'
        await writeAudit(connection, admin, action, 'product', id, {
          previousStatus: product.status,
          status,
        })
        return { id: String(id), status }
      })
    },

    async listCategories(companyId) {
      const [rows] = await database.execute(
        `SELECT category.id, category.name, category.slug, category.description,
                category.parent_category_id, category.is_active, category.created_at,
                category.updated_at, parent.name AS parent_name,
                COUNT(DISTINCT product.id) AS product_count
         FROM categories category
         LEFT JOIN categories parent
           ON parent.id = category.parent_category_id
          AND parent.company_id = category.company_id
         LEFT JOIN products product
           ON product.category_id = category.id
          AND product.company_id = category.company_id
         WHERE category.company_id = $1
         GROUP BY category.id, category.name, category.slug, category.description,
                  category.parent_category_id, category.is_active, category.created_at,
                  category.updated_at, parent.name
         ORDER BY category.name ASC, category.id ASC`,
        [companyId],
      )
      return rows.map((row) => ({
        id: String(row.id),
        name: row.name,
        slug: row.slug,
        description: row.description,
        parentCategory: row.parent_category_id === null
          ? null
          : { id: String(row.parent_category_id), name: row.parent_name },
        parentCategoryId: row.parent_category_id === null ? null : String(row.parent_category_id),
        isActive: Boolean(Number(row.is_active)),
        productCount: safeDatabaseInteger(row.product_count, 'category product count'),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }))
    },

    async createCategory(body, admin) {
      return inTransaction(database, async (connection) => {
        await assertCategoryParentAllowed(
          connection,
          undefined,
          body.parentCategoryId,
          admin.companyId,
        )
        const { columns, values } = categoryWriteValues(body)
        const [result] = await connection.execute(
          `INSERT INTO categories (${['company_id', ...columns].join(', ')})
           VALUES (${['company_id', ...columns].map((_, index) => `$${index + 1}`).join(', ')})
           RETURNING id`,
          [admin.companyId, ...values],
        )
        await writeAudit(connection, admin, 'category.created', 'category', result.insertId, {
          slug: body.slug,
        })
        return getCategoryRow(connection, result.insertId, admin.companyId)
      })
    },

    async updateCategory(id, body, admin) {
      return inTransaction(database, async (connection) => {
        await getCategoryRow(connection, id, admin.companyId, true)
        if (Object.hasOwn(body, 'parentCategoryId')) {
          await assertCategoryParentAllowed(
            connection,
            id,
            body.parentCategoryId,
            admin.companyId,
          )
        }
        const { columns, values } = categoryWriteValues(body)
        await connection.execute(
          `UPDATE categories SET ${columns.map((column, index) => `${column} = $${index + 1}`).join(', ')}
           WHERE id = $${values.length + 1} AND company_id = $${values.length + 2}`,
          [...values, id, admin.companyId],
        )
        await writeAudit(connection, admin, 'category.updated', 'category', id, {
          fields: Object.keys(body),
        })
        return getCategoryRow(connection, id, admin.companyId)
      })
    },

    async createProductColor(productId, body, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        const [orderRows] = await connection.execute(
          'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM product_colors WHERE product_id = $1',
          [productId],
        )
        const sortOrder = safeIntegerSum(
          safeDatabaseInteger(orderRows[0]?.max_order ?? -1, 'product colour sort order'),
          1,
          'product colour sort order',
        )
        const [result] = await connection.execute(
          `INSERT INTO product_colors (product_id, name, color_hex, sort_order)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [productId, body.name, body.colorHex ?? null, sortOrder],
        )
        await writeAudit(connection, admin, 'product.color.created', 'product', productId, {
          colorId: String(result.insertId),
          name: body.name,
        })
        return {
          id: String(result.insertId),
          name: body.name,
          hex: body.colorHex ?? null,
          sortOrder,
          isActive: true,
          stock: 0,
        }
      })
    },

    async updateProductColor(productId, colorId, body, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        const [colorRows] = await connection.execute(
          `SELECT id, name, color_hex, sort_order, is_active
           FROM product_colors
           WHERE id = $1 AND product_id = $2
           LIMIT 1 FOR UPDATE`,
          [colorId, productId],
        )
        const current = colorRows[0]
        if (!current) throw new ApiError(404, 'COLOR_NOT_FOUND', 'Product colour was not found.')
        const wasActive = Boolean(current.is_active)
        const name = body.name ?? current.name
        const colorHex = Object.hasOwn(body, 'colorHex') ? body.colorHex : current.color_hex
        const isActive = Object.hasOwn(body, 'isActive') ? body.isActive : current.is_active
        await connection.execute(
          `UPDATE product_colors
           SET name = $1, color_hex = $2, is_active = $3
           WHERE id = $4 AND product_id = $5`,
          [name, colorHex, isActive, colorId, productId],
        )
        await connection.execute(
          `UPDATE product_variants
           SET color_name = $1, color_hex = $2
           WHERE product_id = $3 AND color_id = $4`,
          [name, colorHex, productId, colorId],
        )
        if (wasActive && !isActive) {
          await connection.execute(
            'UPDATE product_variants SET is_active = FALSE WHERE product_id = $1 AND color_id = $2',
            [productId, colorId],
          )
        } else if (!wasActive && isActive) {
          await connection.execute(
            'UPDATE product_variants SET is_active = TRUE WHERE product_id = $1 AND color_id = $2',
            [productId, colorId],
          )
        }
        await connection.execute(
          `UPDATE product_images
           SET color_name = $1
           WHERE product_id = $2 AND color_id = $3`,
          [name, productId, colorId],
        )
        await writeAudit(connection, admin, 'product.color.updated', 'product', productId, {
          colorId: String(colorId),
          fields: Object.keys(body),
        })
        return {
          id: String(colorId),
          name,
          hex: colorHex,
          sortOrder: safeDatabaseInteger(current.sort_order, 'product colour sort order'),
          isActive: Boolean(isActive),
        }
      })
    },

    async addProductImage(productId, body, admin) {
      return insertProductImage(database, productId, body, admin)
    },

    async addUploadedProductImage(productId, body, metadata, admin) {
      return insertProductImage(database, productId, body, admin, metadata)
    },

    async orderProductImages(productId, body, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        const [rows] = await connection.execute(
          'SELECT id, sort_order FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC FOR UPDATE',
          [productId],
        )
        const existingIds = rows.map((row) => String(row.id))
        if (
          existingIds.length !== body.imageIds.length ||
          body.imageIds.some((imageId) => !existingIds.includes(imageId))
        ) {
          throw new ApiError(400, 'INVALID_IMAGE_ORDER', 'Provide every image belonging to the product exactly once.')
        }
        const maxOrder = Math.max(
          -1,
          ...rows.map((row) => safeDatabaseInteger(row.sort_order, 'image sort order')),
        )
        const offset = safeIntegerSum(
          safeIntegerSum(maxOrder, body.imageIds.length, 'image sort order'),
          1,
          'image sort order',
        )
        const finalOrderLimit = safeIntegerSum(offset, body.imageIds.length, 'image sort order')
        if (finalOrderLimit > 4294967295) {
          throw new ApiError(409, 'IMAGE_ORDER_LIMIT', 'The image order cannot be updated.')
        }
        await connection.execute(
          'UPDATE product_images SET sort_order = sort_order + $1 WHERE product_id = $2',
          [offset, productId],
        )
        for (let index = 0; index < body.imageIds.length; index += 1) {
          await connection.execute(
            'UPDATE product_images SET sort_order = $1, is_primary = FALSE WHERE id = $2 AND product_id = $3',
            [index, body.imageIds[index], productId],
          )
        }
        await connection.execute(
          'UPDATE product_images SET is_primary = TRUE WHERE id = $1 AND product_id = $2',
          [body.primaryImageId, productId],
        )
        await writeAudit(connection, admin, 'product.images.reordered', 'product', productId, {
          imageIds: body.imageIds,
          primaryImageId: body.primaryImageId,
        })
        return { imageIds: body.imageIds, primaryImageId: body.primaryImageId }
      })
    },

    async orderProductColorImages(productId, body, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        if (body.colorId !== null) {
          await findProductColor(connection, productId, { colorId: body.colorId })
        }
        const [rows] = await connection.execute(
          `SELECT id
           FROM product_images
          WHERE product_id = $1 AND color_id IS NOT DISTINCT FROM $2
           ORDER BY color_sort_order ASC, id ASC
           FOR UPDATE`,
          [productId, body.colorId],
        )
        const existingIds = rows.map((row) => String(row.id))
        if (
          existingIds.length !== body.imageIds.length ||
          body.imageIds.some((imageId) => !existingIds.includes(imageId))
        ) {
          throw new ApiError(400, 'INVALID_COLOR_IMAGE_ORDER', 'Provide every image in this colour group exactly once.')
        }
        for (let index = 0; index < body.imageIds.length; index += 1) {
          const imageId = body.imageIds[index]
          await connection.execute(
            `UPDATE product_images
             SET color_sort_order = $1, is_color_primary = $2
             WHERE id = $3 AND product_id = $4
               AND color_id IS NOT DISTINCT FROM $5`,
            [index, imageId === body.primaryImageId, imageId, productId, body.colorId],
          )
        }
        await writeAudit(connection, admin, 'product.color_images.reordered', 'product', productId, {
          colorId: body.colorId,
          imageIds: body.imageIds,
          primaryImageId: body.primaryImageId,
        })
        return {
          colorId: body.colorId,
          imageIds: body.imageIds,
          primaryImageId: body.primaryImageId,
        }
      })
    },

    async removeProductImage(productId, imageId, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        const [rows] = await connection.execute(
          `SELECT id, is_primary, is_color_primary, color_id,
                  storage_provider, storage_public_id
          FROM product_images WHERE id = $1 AND product_id = $2 FOR UPDATE`,
          [imageId, productId],
        )
        if (rows.length === 0) throw new ApiError(404, 'IMAGE_NOT_FOUND', 'Product image was not found.')
        await connection.execute(
          'DELETE FROM product_images WHERE id = $1 AND product_id = $2',
          [imageId, productId],
        )
        if (Number(rows[0].is_primary)) {
          await connection.execute(
            `UPDATE product_images
             SET is_primary = TRUE
             WHERE product_id = $1
               AND id = (
                 SELECT id FROM product_images
                 WHERE product_id = $1
                 ORDER BY sort_order ASC, id ASC
                 LIMIT 1
               )`,
            [productId],
          )
        }
        if (Number(rows[0].is_color_primary)) {
          await connection.execute(
            `UPDATE product_images
             SET is_color_primary = TRUE
             WHERE product_id = $1
               AND color_id IS NOT DISTINCT FROM $2
               AND id = (
                 SELECT id FROM product_images
                 WHERE product_id = $1 AND color_id IS NOT DISTINCT FROM $2
                 ORDER BY color_sort_order ASC, id ASC
                 LIMIT 1
               )`,
            [productId, rows[0].color_id],
          )
        }
        await writeAudit(connection, admin, 'product.image.removed', 'product', productId, {
          imageId: String(imageId),
        })
        return {
          id: String(imageId),
          removed: true,
          storageProvider: rows[0].storage_provider,
          storagePublicId: rows[0].storage_public_id,
        }
      })
    },

    async createVariant(productId, body, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        let color = await findProductColor(connection, productId, body)
        if (!color && body.color) {
          const [colorRows] = await connection.execute(
            `SELECT id, name, color_hex
            FROM product_colors WHERE product_id = $1 AND name = $2
             LIMIT 1 FOR UPDATE`,
            [productId, body.color],
          )
          color = colorRows[0]
            ? {
                id: String(colorRows[0].id),
                name: colorRows[0].name,
                hex: colorRows[0].color_hex,
              }
            : null
          if (!color) {
            const [orderRows] = await connection.execute(
              'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM product_colors WHERE product_id = $1',
              [productId],
            )
            const [colorResult] = await connection.execute(
              `INSERT INTO product_colors (product_id, name, color_hex, sort_order)
               VALUES ($1, $2, $3, $4)
               RETURNING id`,
              [
                productId,
                body.color,
                body.colorHex ?? null,
                safeIntegerSum(
                  safeDatabaseInteger(
                    orderRows[0]?.max_order ?? -1,
                    'product colour sort order',
                  ),
                  1,
                  'product colour sort order',
                ),
              ],
            )
            color = {
              id: String(colorResult.insertId),
              name: body.color,
              hex: body.colorHex ?? null,
            }
          }
        }
        if (!color) {
          throw new ApiError(400, 'INVALID_PRODUCT_COLOR', 'Choose a colour configured for this product.')
        }
        const [variantResult] = await connection.execute(
          `INSERT INTO product_variants
             (product_id, sku, size_label, color_name, color_hex, color_id)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
          [productId, body.sku, body.size, color.name, color.hex, color.id],
        )
        await connection.execute(
          'INSERT INTO inventory (variant_id, quantity, low_stock_threshold) VALUES ($1, $2, $3)',
          [variantResult.insertId, body.quantity, body.lowStockThreshold],
        )
        if (body.quantity > 0) {
          await connection.execute(
            `INSERT INTO inventory_adjustments
               (variant_id, admin_user_id, quantity_delta, reason, notes)
             VALUES ($1, $2, $3, 'correction', 'Initial variant stock')`,
            [variantResult.insertId, admin.id, body.quantity],
          )
        }
        await writeAudit(connection, admin, 'product.variant.created', 'product', productId, {
          variantId: String(variantResult.insertId),
          colorId: color.id,
        })
        return {
          id: String(variantResult.insertId),
          sku: body.sku,
          size: body.size,
          colorId: color.id,
          color: color.name,
          colorHex: color.hex,
          isActive: true,
          stock: body.quantity,
          lowStockThreshold: body.lowStockThreshold,
        }
      })
    },

    async updateVariant(productId, variantId, body, admin) {
      return inTransaction(database, async (connection) => {
        await getProductRow(connection, productId, admin.companyId, true)
        const [rows] = await connection.execute(
          `SELECT id, color_id, color_name, color_hex FROM product_variants
          WHERE id = $1 AND product_id = $2 FOR UPDATE`,
          [variantId, productId],
        )
        if (rows.length === 0) throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Product variant was not found.')
        const fields = {
          sku: 'sku',
          size: 'size_label',
          isActive: 'is_active',
        }
        const columns = []
        const values = []
        for (const [field, column] of Object.entries(fields)) {
          if (Object.hasOwn(body, field)) {
            columns.push(column)
            values.push(body[field] ?? null)
          }
        }
        let color = null
        if (body.colorId || body.color || Object.hasOwn(body, 'colorHex')) {
          if (body.colorId || body.color) {
            color = await findProductColor(connection, productId, {
              colorId: body.colorId,
              colorName: body.color,
            })
          } else if (rows[0].color_id) {
            color = await findProductColor(connection, productId, {
              colorId: String(rows[0].color_id),
            })
          }
          if (!color && body.color) {
            throw new ApiError(400, 'INVALID_PRODUCT_COLOR', 'Choose a colour configured for this product.')
          }
          if (color) {
            const colorHex = Object.hasOwn(body, 'colorHex') ? body.colorHex : color.hex
            await connection.execute(
              'UPDATE product_colors SET color_hex = $1 WHERE id = $2 AND product_id = $3',
              [colorHex ?? null, color.id, productId],
            )
            await connection.execute(
              `UPDATE product_variants
               SET color_hex = $1
               WHERE product_id = $2 AND color_id = $3`,
              [colorHex ?? null, productId, color.id],
            )
            columns.push('color_id', 'color_name', 'color_hex')
            values.push(color.id, color.name, colorHex ?? null)
          }
        }
        await connection.execute(
          `UPDATE product_variants
           SET ${columns.map((column, index) => `${column} = $${index + 1}`).join(', ')}
           WHERE id = $${values.length + 1} AND product_id = $${values.length + 2}`,
          [...values, variantId, productId],
        )
        await writeAudit(connection, admin, 'product.variant.updated', 'product', productId, {
          variantId: String(variantId),
          fields: Object.keys(body),
        })
        return {
          id: String(variantId),
          ...body,
          ...(color ? { colorId: color.id, color: color.name } : {}),
        }
      })
    },

    async listInventory(filters, companyId) {
      const conditions = ['product.company_id = $1']
      const values = [companyId]
      if (filters.lowStock === 'true') {
        conditions.push('inventory.quantity <= inventory.low_stock_threshold')
      }
      if (filters.lowStock === 'false') {
        conditions.push('inventory.quantity > inventory.low_stock_threshold')
      }
      if (filters.search) {
        const searchIndex = values.length + 1
        conditions.push(`(
          STRPOS(LOWER(product.name), LOWER($${searchIndex})) > 0 OR
          STRPOS(LOWER(product.sku), LOWER($${searchIndex + 1})) > 0 OR
          STRPOS(LOWER(variant.sku), LOWER($${searchIndex + 2})) > 0
        )`)
        values.push(filters.search, filters.search, filters.search)
      }
      const where = `WHERE ${conditions.join(' AND ')}`
      const [rows] = await database.execute(
        `SELECT variant.id, variant.product_id, variant.sku, variant.size_label,
                variant.color_name, variant.is_active, product.name AS product_name,
                product.sku AS product_sku, inventory.quantity,
                inventory.low_stock_threshold, inventory.updated_at
         FROM product_variants variant
         JOIN products product ON product.id = variant.product_id
         JOIN inventory ON inventory.variant_id = variant.id
         ${where}
         ORDER BY (inventory.quantity <= inventory.low_stock_threshold) DESC,
                  product.name ASC, variant.size_label ASC, variant.color_name ASC`,
        values,
      )
      return rows.map((row) => ({
        variantId: String(row.id),
        productId: String(row.product_id),
        productName: row.product_name,
        productSku: row.product_sku,
        variantSku: row.sku,
        size: row.size_label,
        color: row.color_name,
        isActive: Boolean(Number(row.is_active)),
        quantity: safeDatabaseInteger(row.quantity, 'inventory quantity'),
        lowStockThreshold: safeDatabaseInteger(
          row.low_stock_threshold,
          'inventory low-stock threshold',
        ),
        updatedAt: row.updated_at,
      }))
    },

    async updateInventory(productId, variantId, body, admin) {
      return inTransaction(database, async (connection) => {
        const [rows] = await connection.execute(
          `SELECT inventory.quantity
           FROM product_variants variant
           JOIN inventory ON inventory.variant_id = variant.id
           JOIN products product ON product.id = variant.product_id
           WHERE variant.id = $1 AND variant.product_id = $2 AND product.company_id = $3
           FOR UPDATE OF variant, inventory, product`,
          [variantId, productId, admin.companyId],
        )
        if (rows.length === 0) throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Product variant was not found.')
        const previousQuantity = safeDatabaseInteger(rows[0].quantity, 'inventory quantity')
        const quantityDelta = body.quantity - previousQuantity
        const validReasons = quantityDelta > 0
          ? ['restock', 'return', 'release', 'correction']
          : ['sale', 'reservation', 'correction']
        if (quantityDelta !== 0 && !validReasons.includes(body.reason)) {
          throw new ApiError(400, 'INVALID_ADJUSTMENT_REASON', 'The adjustment reason does not match the stock change.')
        }
        await connection.execute(
          'UPDATE inventory SET quantity = $1 WHERE variant_id = $2',
          [body.quantity, variantId],
        )
        if (quantityDelta !== 0) {
          await connection.execute(
            `INSERT INTO inventory_adjustments
               (variant_id, admin_user_id, quantity_delta, reason, notes)
               VALUES ($1, $2, $3, $4, $5)`,
            [variantId, admin.id, quantityDelta, body.reason, body.notes ?? null],
          )
          await writeAudit(connection, admin, 'inventory.adjusted', 'product_variant', variantId, {
            productId: String(productId),
            previousQuantity,
            quantity: body.quantity,
            quantityDelta,
            reason: body.reason,
          })
        }
        return { variantId: String(variantId), quantity: body.quantity, quantityDelta }
      })
    },
  }
}
