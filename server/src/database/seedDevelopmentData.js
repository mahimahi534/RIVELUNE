import { config } from '../config/env.js'
import { getDatabasePool } from '../config/database.js'

const categories = [
  { name: 'Development Tops', slug: 'development-tops' },
  { name: 'Development Outerwear', slug: 'development-outerwear' },
]

const products = [
  {
    name: 'Development Sample Tee',
    slug: 'development-sample-tee',
    sku: 'DEV-RL-WT-001',
    categorySlug: 'development-tops',
    description: 'Development seed sample only; not a live product listing.',
    price: '12900.00',
    variants: [
      { sku: 'DEV-RL-WT-001-OAT-S', size: 'S', color: 'Oat', hex: '#d8cbb7', stock: 8 },
      { sku: 'DEV-RL-WT-001-INK-M', size: 'M', color: 'Ink', hex: '#272a29', stock: 5 },
    ],
  },
  {
    name: 'Development Sample Shirt',
    slug: 'development-sample-shirt',
    sku: 'DEV-RL-MS-002',
    categorySlug: 'development-tops',
    description: 'Development seed sample only; not a live product listing.',
    price: '18900.00',
    variants: [
      { sku: 'DEV-RL-MS-002-WHITE-M', size: 'M', color: 'White', hex: '#f1f0eb', stock: 6 },
      { sku: 'DEV-RL-MS-002-NAVY-L', size: 'L', color: 'Navy', hex: '#293d50', stock: 3 },
    ],
  },
  {
    name: 'Development Sample Layer',
    slug: 'development-sample-layer',
    sku: 'DEV-RL-WO-004',
    categorySlug: 'development-outerwear',
    description: 'Development seed sample only; not a live product listing.',
    price: '32900.00',
    variants: [
      { sku: 'DEV-RL-WO-004-SAND-S', size: 'S', color: 'Sand', hex: '#c9baa5', stock: 2 },
    ],
  },
]

export async function seedDevelopmentData({
  pool = getDatabasePool(),
  environment = config.environment,
} = {}) {
  if (environment === 'production') {
    throw new Error('Development seed data is disabled in production.')
  }
  if (!pool) {
    throw new Error('MySQL is not configured. Set the MYSQL_* variables in server/.env first.')
  }

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    for (const category of categories) {
      await connection.execute(
        `INSERT INTO categories (name, slug)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [category.name, category.slug],
      )
    }

    for (const product of products) {
      const [categoryRows] = await connection.execute(
        'SELECT id FROM categories WHERE slug = ?',
        [product.categorySlug],
      )
      if (!categoryRows[0]) {
        throw new Error(`Development category "${product.categorySlug}" was not found.`)
      }

      await connection.execute(
        `INSERT INTO products
           (category_id, name, slug, sku, description, price, currency, status)
         VALUES (?, ?, ?, ?, ?, ?, 'PKR', 'draft')
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [
          categoryRows[0].id,
          product.name,
          product.slug,
          product.sku,
          product.description,
          product.price,
        ],
      )

      const [productRows] = await connection.execute(
        'SELECT id FROM products WHERE slug = ?',
        [product.slug],
      )
      if (!productRows[0]) {
        throw new Error(`Development product "${product.slug}" could not be resolved.`)
      }

      for (const variant of product.variants) {
        await connection.execute(
          `INSERT INTO product_variants
             (product_id, sku, size_label, color_name, color_hex)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
          [
            productRows[0].id,
            variant.sku,
            variant.size,
            variant.color,
            variant.hex,
          ],
        )

        const [variantRows] = await connection.execute(
          `SELECT id FROM product_variants
           WHERE product_id = ? AND size_label = ? AND color_name = ?`,
          [productRows[0].id, variant.size, variant.color],
        )
        if (!variantRows[0]) {
          throw new Error(`Development variant "${variant.sku}" could not be resolved.`)
        }

        await connection.execute(
          'INSERT IGNORE INTO inventory (variant_id, quantity) VALUES (?, ?)',
          [variantRows[0].id, variant.stock],
        )
      }
    }

    await connection.commit()
    return {
      categories: categories.length,
      products: products.length,
      variants: products.reduce((total, product) => total + product.variants.length, 0),
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
