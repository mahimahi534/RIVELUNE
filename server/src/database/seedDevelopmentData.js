import { config } from '../config/env.js'
import { getDatabasePool } from '../config/database.js'

const categories = [
  { name: 'Development Tops', slug: 'development-tops' },
  { name: 'Development Dresses', slug: 'development-dresses' },
  { name: 'Development Outerwear', slug: 'development-outerwear' },
  { name: 'Development Bottoms', slug: 'development-bottoms' },
  { name: 'Development Knitwear', slug: 'development-knitwear' },
  { name: 'Development Sets', slug: 'development-sets' },
]

const products = [
  {
    name: 'Development Sample Cotton Tee',
    slug: 'development-sample-cotton-tee',
    sku: 'DEV-RL-TEE-001',
    categorySlug: 'development-tops',
    description: 'A relaxed cotton jersey tee for everyday layering. Development sample only.',
    price: '12900.00',
    colors: [{ name: 'Oat', hex: '#d8cbb7' }, { name: 'Ink', hex: '#272a29' }],
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Poplin Shirt',
    slug: 'development-sample-poplin-shirt',
    sku: 'DEV-RL-SHT-002',
    categorySlug: 'development-tops',
    description: 'A crisp cotton poplin shirt with an easy, slightly oversized fit. Development sample only.',
    price: '18900.00',
    colors: [{ name: 'Chalk', hex: '#f1f0eb' }, { name: 'Navy', hex: '#293d50' }],
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Linen Tunic',
    slug: 'development-sample-linen-tunic',
    sku: 'DEV-RL-TUN-003',
    categorySlug: 'development-tops',
    description: 'A breathable linen-blend tunic with a clean neckline. Development sample only.',
    price: '22400.00',
    colors: [{ name: 'Terracotta', hex: '#b85f48' }, { name: 'Sand', hex: '#c9baa5' }],
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Wrap Dress',
    slug: 'development-sample-wrap-dress',
    sku: 'DEV-RL-DRS-004',
    categorySlug: 'development-dresses',
    description: 'A midi wrap dress with a softly gathered waist. Development sample only.',
    price: '34900.00',
    colors: [{ name: 'Rose', hex: '#c98791' }, { name: 'Midnight', hex: '#242b3a' }],
    sizes: ['XS', 'S', 'M', 'L'],
  },
  {
    name: 'Development Sample Column Dress',
    slug: 'development-sample-column-dress',
    sku: 'DEV-RL-DRS-005',
    categorySlug: 'development-dresses',
    description: 'A simple column silhouette cut from a fluid woven fabric. Development sample only.',
    price: '37900.00',
    colors: [{ name: 'Moss', hex: '#69735d' }, { name: 'Black', hex: '#222222' }],
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Utility Jacket',
    slug: 'development-sample-utility-jacket',
    sku: 'DEV-RL-JKT-006',
    categorySlug: 'development-outerwear',
    description: 'A lightweight utility jacket with practical patch pockets. Development sample only.',
    price: '42900.00',
    colors: [{ name: 'Olive', hex: '#65705a' }, { name: 'Stone', hex: '#aaa69c' }],
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Tailored Blazer',
    slug: 'development-sample-tailored-blazer',
    sku: 'DEV-RL-BLZ-007',
    categorySlug: 'development-outerwear',
    description: 'A softly structured blazer designed for work and weekends. Development sample only.',
    price: '58900.00',
    colors: [{ name: 'Camel', hex: '#b78c62' }, { name: 'Charcoal', hex: '#454545' }],
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Straight Trousers',
    slug: 'development-sample-straight-trousers',
    sku: 'DEV-RL-TRS-008',
    categorySlug: 'development-bottoms',
    description: 'Straight-leg trousers with a comfortable mid-rise waist. Development sample only.',
    price: '27900.00',
    colors: [{ name: 'Black', hex: '#222222' }, { name: 'Taupe', hex: '#9b8978' }],
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Wide-Leg Pants',
    slug: 'development-sample-wide-leg-pants',
    sku: 'DEV-RL-PNT-009',
    categorySlug: 'development-bottoms',
    description: 'Easy wide-leg pants with a fluid drape and side pockets. Development sample only.',
    price: '29900.00',
    colors: [{ name: 'Cocoa', hex: '#765b4a' }, { name: 'Cream', hex: '#eee8d8' }],
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
  },
  {
    name: 'Development Sample Ribbed Cardigan',
    slug: 'development-sample-ribbed-cardigan',
    sku: 'DEV-RL-KNT-010',
    categorySlug: 'development-knitwear',
    description: 'A soft ribbed cardigan for comfortable transitional layering. Development sample only.',
    price: '31900.00',
    colors: [{ name: 'Lilac', hex: '#aa97bd' }, { name: 'Oat', hex: '#d8cbb7' }],
    sizes: ['XS', 'S', 'M', 'L'],
  },
  {
    name: 'Development Sample Textured Sweater',
    slug: 'development-sample-textured-sweater',
    sku: 'DEV-RL-SWE-011',
    categorySlug: 'development-knitwear',
    description: 'A textured crew-neck sweater with a relaxed shoulder. Development sample only.',
    price: '36900.00',
    colors: [{ name: 'Rust', hex: '#ad5d3c' }, { name: 'Forest', hex: '#354f43' }],
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    name: 'Development Sample Coordinated Set',
    slug: 'development-sample-coordinated-set',
    sku: 'DEV-RL-SET-012',
    categorySlug: 'development-sets',
    description: 'A coordinated top and relaxed trouser set for effortless dressing. Development sample only.',
    price: '49800.00',
    colors: [{ name: 'Cobalt', hex: '#315b9a' }, { name: 'Butter', hex: '#e5cc74' }],
    sizes: ['S', 'M', 'L', 'XL'],
  },
]

const developmentCompanyId = '1'

export async function seedDevelopmentData({
  pool = getDatabasePool(),
  environment = config.environment,
} = {}) {
  if (environment !== 'development') {
    throw new Error('Development seed data is available only in development.')
  }
  if (!pool) {
    throw new Error('PostgreSQL is not configured. Set DATABASE_URL in server/.env first.')
  }

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const categoryIds = new Map()
    for (const category of categories) {
      const [insertedRows] = await connection.query(
        `INSERT INTO categories (company_id, name, slug)
         VALUES ($1, $2, $3)
         ON CONFLICT (company_id, slug) DO NOTHING
         RETURNING id`,
        [developmentCompanyId, category.name, category.slug],
      )
      let categoryId = insertedRows[0]?.id
      if (categoryId === undefined) {
        const [rows] = await connection.query(
          'SELECT id FROM categories WHERE company_id = $1 AND slug = $2',
          [developmentCompanyId, category.slug],
        )
        categoryId = rows[0]?.id
      }
      if (categoryId === undefined) {
        throw new Error(`Development category "${category.slug}" was not found.`)
      }
      categoryIds.set(category.slug, categoryId)
    }

    for (const [productIndex, product] of products.entries()) {
      const categoryId = categoryIds.get(product.categorySlug)
      if (categoryId === undefined) {
        throw new Error(`Development category "${product.categorySlug}" was not found.`)
      }

      const [insertedProductRows] = await connection.query(
        `INSERT INTO products
           (company_id, category_id, name, slug, sku, description, price, currency, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'PKR', 'draft')
         ON CONFLICT (company_id, slug) DO NOTHING
         RETURNING id`,
        [
          developmentCompanyId,
          categoryId,
          product.name,
          product.slug,
          product.sku,
          product.description,
          product.price,
        ],
      )
      let productId = insertedProductRows[0]?.id
      if (productId === undefined) {
        const [rows] = await connection.query(
          'SELECT id FROM products WHERE company_id = $1 AND slug = $2',
          [developmentCompanyId, product.slug],
        )
        productId = rows[0]?.id
      }
      if (productId === undefined) {
        throw new Error(`Development product "${product.slug}" could not be resolved.`)
      }

      for (const [colorIndex, color] of product.colors.entries()) {
        const [insertedColorRows] = await connection.query(
          `INSERT INTO product_colors (product_id, name, color_hex, sort_order)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (product_id, name) DO NOTHING
           RETURNING id`,
          [productId, color.name, color.hex, colorIndex],
        )
        let colorId = insertedColorRows[0]?.id
        if (colorId === undefined) {
          const [rows] = await connection.query(
            'SELECT id FROM product_colors WHERE product_id = $1 AND name = $2',
            [productId, color.name],
          )
          colorId = rows[0]?.id
        }
        if (colorId === undefined) {
          throw new Error(`Development colour "${color.name}" for "${product.slug}" could not be resolved.`)
        }

        for (const [sizeIndex, size] of product.sizes.entries()) {
          const variant = {
            sku: `${product.sku}-${colorIndex + 1}-${sizeIndex + 1}`,
            size,
            color: color.name,
            hex: color.hex,
            colorId,
            stock: 3 + ((productIndex + colorIndex + sizeIndex) % 12),
          }
          const [insertedVariantRows] = await connection.query(
            `INSERT INTO product_variants
               (product_id, sku, size_label, color_name, color_hex, color_id)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (product_id, size_label, color_name) DO NOTHING
             RETURNING id`,
            [
              productId,
              variant.sku,
              variant.size,
              variant.color,
              variant.hex,
              variant.colorId,
            ],
          )
          let variantId = insertedVariantRows[0]?.id
          if (variantId === undefined) {
            const [rows] = await connection.query(
              `SELECT id FROM product_variants
               WHERE product_id = $1 AND size_label = $2 AND color_name = $3`,
              [productId, variant.size, variant.color],
            )
            variantId = rows[0]?.id
          }
          if (variantId === undefined) {
            throw new Error(`Development variant "${variant.sku}" could not be resolved.`)
          }

          await connection.query(
            `INSERT INTO inventory (variant_id, quantity)
             VALUES ($1, $2)
             ON CONFLICT (variant_id) DO NOTHING`,
            [variantId, variant.stock],
          )
        }
      }
    }

    await connection.commit()
    return {
      categories: categories.length,
      products: products.length,
      variants: products.reduce(
        (total, product) => total + product.colors.length * product.sizes.length,
        0,
      ),
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
