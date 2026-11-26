import { ApiError } from '../utils/ApiError.js'

const sortExpressions = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'COALESCE(p.sale_price, p.price) ASC, p.id ASC',
  price_desc: 'COALESCE(p.sale_price, p.price) DESC, p.id DESC',
}

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(
      503,
      'DATABASE_UNAVAILABLE',
      'The product catalogue is temporarily unavailable.',
    )
  }
  return pool
}

function createProductFilters(filters) {
  const conditions = [
    "p.status = 'active'",
    '(p.category_id IS NULL OR EXISTS (SELECT 1 FROM categories visible_category WHERE visible_category.id = p.category_id AND visible_category.company_id = p.company_id AND visible_category.is_active = TRUE))',
  ]
  const values = []

  if (filters.search !== undefined) {
    conditions.push(
      '(LOCATE(LOWER(?), LOWER(p.name)) > 0 OR LOCATE(LOWER(?), LOWER(p.sku)) > 0)',
    )
    values.push(filters.search, filters.search)
  }

  if (filters.category !== undefined) {
    conditions.push(
      'EXISTS (SELECT 1 FROM categories filter_category WHERE filter_category.id = p.category_id AND filter_category.company_id = p.company_id AND filter_category.slug = ? AND filter_category.is_active = TRUE)',
    )
    values.push(filters.category)
  }

  if (filters.minPrice !== undefined) {
    conditions.push('COALESCE(p.sale_price, p.price) >= ?')
    values.push(filters.minPrice)
  }

  if (filters.maxPrice !== undefined) {
    conditions.push('COALESCE(p.sale_price, p.price) <= ?')
    values.push(filters.maxPrice)
  }

  if (filters.size !== undefined) {
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM product_variants size_variant
        JOIN inventory size_inventory ON size_inventory.variant_id = size_variant.id
        WHERE size_variant.product_id = p.id
          AND size_variant.is_active = TRUE
          AND size_variant.size_label = ?
          AND size_inventory.quantity > 0
      )`,
    )
    values.push(filters.size)
  }

  if (filters.color !== undefined) {
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM product_variants color_variant
        JOIN inventory color_inventory ON color_inventory.variant_id = color_variant.id
        WHERE color_variant.product_id = p.id
          AND color_variant.is_active = TRUE
          AND color_variant.color_name = ?
          AND color_inventory.quantity > 0
      )`,
    )
    values.push(filters.color)
  }

  if (filters.availability === 'in-stock') {
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM product_variants available_variant
        JOIN inventory available_inventory ON available_inventory.variant_id = available_variant.id
        WHERE available_variant.product_id = p.id
          AND available_variant.is_active = TRUE
          AND available_inventory.quantity > 0
      )`,
    )
  } else if (filters.availability === 'low-stock') {
    conditions.push(
      `COALESCE((
        SELECT SUM(low_stock_inventory.quantity)
        FROM product_variants low_stock_variant
        JOIN inventory low_stock_inventory ON low_stock_inventory.variant_id = low_stock_variant.id
        WHERE low_stock_variant.product_id = p.id
          AND low_stock_variant.is_active = TRUE
      ), 0) BETWEEN 1 AND 6`,
    )
  } else if (filters.availability === 'out-of-stock') {
    conditions.push(
      `NOT EXISTS (
        SELECT 1
        FROM product_variants available_variant
        JOIN inventory available_inventory ON available_inventory.variant_id = available_variant.id
        WHERE available_variant.product_id = p.id
          AND available_variant.is_active = TRUE
          AND available_inventory.quantity > 0
      )`,
    )
  }

  return { conditions, values }
}

function productAvailability(totalStock) {
  if (totalStock === 0) return 'out-of-stock'
  if (totalStock <= 6) return 'low-stock'
  return 'in-stock'
}

function variantAvailability(stock, threshold) {
  if (stock === 0) return 'out-of-stock'
  if (stock <= threshold) return 'low-stock'
  return 'in-stock'
}

export async function listCategories(pool, companyId) {
  const database = requirePool(pool)
  const [rows] = await database.execute(
    `SELECT
       c.id,
       c.name,
       c.slug,
       c.description,
       COUNT(DISTINCT p.id) AS product_count
     FROM categories c
     LEFT JOIN products p
       ON p.category_id = c.id
       AND p.status = 'active'
       AND p.company_id = c.company_id
     WHERE c.is_active = TRUE
       AND c.company_id = ?
     GROUP BY c.id, c.name, c.slug, c.description
     ORDER BY c.name ASC, c.id ASC`,
    [companyId],
  )

  return rows.map((row) => ({
    id: String(row.id),
    name: row.name,
    slug: row.slug,
    description: row.description,
    productCount: Number(row.product_count),
  }))
}

export async function listProducts(pool, filters, companyId) {
  const database = requirePool(pool)
  const { conditions, values } = createProductFilters(filters)
  conditions.unshift('p.company_id = ?')
  values.unshift(companyId)
  const whereClause = conditions.join('\n       AND ')
  const [countRows] = await database.execute(
    `SELECT COUNT(*) AS total
     FROM products p
     WHERE ${whereClause}`,
    values,
  )

  const offset = (filters.page - 1) * filters.limit
  const [rows] = await database.execute(
    `SELECT
       p.id,
       p.name,
       p.slug,
       p.sku,
       p.price AS regular_price,
       p.sale_price,
       COALESCE(p.sale_price, p.price) AS current_price,
       p.currency,
       p.created_at,
       c.name AS category_name,
       (
         SELECT image.image_url
         FROM product_images image
         WHERE image.product_id = p.id
         ORDER BY image.is_primary DESC, image.sort_order ASC, image.id ASC
         LIMIT 1
       ) AS image_url,
       COALESCE((
         SELECT SUM(stock_inventory.quantity)
         FROM product_variants stock_variant
         JOIN inventory stock_inventory ON stock_inventory.variant_id = stock_variant.id
         WHERE stock_variant.product_id = p.id
           AND stock_variant.is_active = TRUE
       ), 0) AS total_stock
     FROM products p
     LEFT JOIN categories c
       ON c.id = p.category_id
       AND c.company_id = p.company_id
       AND c.is_active = TRUE
     WHERE ${whereClause}
     ORDER BY ${sortExpressions[filters.sort]}
     LIMIT ? OFFSET ?`,
    [...values, filters.limit, offset],
  )

  const total = Number(countRows[0]?.total ?? 0)
  return {
    items: rows.map((row) => {
      const totalStock = Number(row.total_stock)
      return {
        id: String(row.id),
        name: row.name,
        slug: row.slug,
        sku: row.sku,
        category: row.category_name
          ? { name: row.category_name }
          : null,
        price: row.current_price,
        regularPrice: row.regular_price,
        salePrice: row.sale_price,
        compareAtPrice: row.sale_price === null ? null : row.regular_price,
        currency: row.currency,
        image: row.image_url,
        stock: totalStock,
        availability: productAvailability(totalStock),
        createdAt: row.created_at,
      }
    }),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  }
}

export async function getProductBySlug(pool, slug, companyId) {
  const database = requirePool(pool)
  const [productRows] = await database.execute(
    `SELECT
       p.id,
       p.name,
       p.slug,
       p.sku,
       p.description,
       p.fabric,
       p.fit,
       p.pattern,
       p.season,
       p.occasion,
       p.care_instructions,
       p.size_guide,
       p.price AS regular_price,
       p.sale_price,
       COALESCE(p.sale_price, p.price) AS current_price,
       p.currency,
       p.created_at,
       c.id AS category_id,
       c.name AS category_name,
       c.slug AS category_slug
     FROM products p
     LEFT JOIN categories c
       ON c.id = p.category_id
       AND c.company_id = p.company_id
       AND c.is_active = TRUE
     WHERE p.status = 'active'
       AND p.company_id = ?
       AND (p.category_id IS NULL OR c.id IS NOT NULL)
       AND p.slug = ?
     LIMIT 1`,
    [companyId, slug],
  )

  const product = productRows[0]
  if (!product) {
    throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.')
  }

  const productId = product.id
  const [imageRows] = await database.execute(
    `SELECT id, image_url, alt_text, sort_order, is_primary, color_id, color_name,
            color_sort_order, is_color_primary
     FROM product_images
     WHERE product_id = ?
     ORDER BY is_primary DESC, sort_order ASC, id ASC`,
    [productId],
  )
  const [variantRows] = await database.execute(
    `SELECT
       variant.id,
       variant.sku,
       variant.size_label,
       variant.color_id,
       COALESCE(color.name, variant.color_name) AS color_name,
       COALESCE(color.color_hex, variant.color_hex) AS color_hex,
       COALESCE(inventory.quantity, 0) AS stock,
       COALESCE(inventory.low_stock_threshold, 5) AS low_stock_threshold
     FROM product_variants variant
     LEFT JOIN product_colors color ON color.id = variant.color_id
     LEFT JOIN inventory ON inventory.variant_id = variant.id
     WHERE variant.product_id = ?
       AND variant.is_active = TRUE
     ORDER BY variant.id ASC`,
    [productId],
  )
  const [colorRows] = await database.execute(
    `SELECT color.id, color.name, color.color_hex, color.sort_order,
            COALESCE(SUM(inventory.quantity), 0) AS stock
     FROM product_colors color
     LEFT JOIN product_variants variant
       ON variant.color_id = color.id AND variant.is_active = TRUE
     LEFT JOIN inventory ON inventory.variant_id = variant.id
     WHERE color.product_id = ? AND color.is_active = TRUE
     GROUP BY color.id
     ORDER BY color.sort_order ASC, color.id ASC`,
    [productId],
  )

  const variants = variantRows.map((row) => {
    const stock = Number(row.stock)
    const lowStockThreshold = Number(row.low_stock_threshold)
    return {
      id: String(row.id),
      variantId: String(row.id),
      colorId: row.color_id == null ? null : String(row.color_id),
      sku: row.sku,
      size: row.size_label,
      color: row.color_name,
      colorHex: row.color_hex,
      stock,
      lowStockThreshold,
      availability: variantAvailability(stock, lowStockThreshold),
      available: stock > 0,
    }
  })

  const availableSizes = [...new Set(
    variants.filter((variant) => variant.available).map((variant) => variant.size),
  )]
  const availableColors = [
    ...colorRows.map((color) => ({
      id: String(color.id),
      name: color.name,
      hex: color.color_hex,
      sortOrder: Number(color.sort_order),
      stock: Number(color.stock ?? 0),
      available: Number(color.stock ?? 0) > 0,
    })),
  ]

  return {
    id: String(product.id),
    name: product.name,
    slug: product.slug,
    sku: product.sku,
    description: product.description,
    category: product.category_id === null
      ? null
      : {
          id: String(product.category_id),
          name: product.category_name,
          slug: product.category_slug,
        },
    price: product.current_price,
    regularPrice: product.regular_price,
    salePrice: product.sale_price,
    compareAtPrice: product.sale_price === null ? null : product.regular_price,
    currency: product.currency,
    attributes: {
      fabric: product.fabric,
      fit: product.fit,
      pattern: product.pattern,
      season: product.season,
      occasion: product.occasion,
      careInstructions: product.care_instructions,
      sizeGuide: product.size_guide,
    },
    images: imageRows.map((image) => ({
      id: String(image.id),
      url: image.image_url,
      altText: image.alt_text,
      colorId: image.color_id == null ? null : String(image.color_id),
      colorName: image.color_name,
      colorSortOrder: Number(image.color_sort_order ?? image.sort_order),
      isColorPrimary: Boolean(Number(image.is_color_primary)),
      sortOrder: image.sort_order,
      isPrimary: Boolean(Number(image.is_primary)),
    })),
    sizes: availableSizes,
    colors: availableColors,
    variants,
    createdAt: product.created_at,
  }
}
