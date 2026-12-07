import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { Writable } from 'node:stream'
import { ipKeyGenerator } from 'express-rate-limit'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { createAdminController } from '../src/controllers/admin.controller.js'
import { createCloudinaryImageStorage } from '../src/services/cloudinaryImageStorage.js'
import { createAdminCatalogService } from '../src/services/adminCatalog.service.js'
import { createAdminOrdersService } from '../src/services/adminOrders.service.js'
import { apiRateLimiter } from '../src/middleware/apiRateLimiter.js'
import { hashPassword } from '../src/utils/passwordHash.js'

const frontendOrigin = 'http://localhost:5173'
const testPassword = 'Phase10-Test-Password-839!'
const passwordHash = hashPassword(testPassword)

function assertInsertReturnsId(sql, values) {
  assert.match(sql, /RETURNING id\s*$/i)
  assert.deepEqual(
    Array.from(sql.matchAll(/\$(\d+)/g), ([, index]) => Number(index)),
    values.map((_, index) => index + 1),
  )
}

test('dashboard exposes global audit activity only to platform administrators', async () => {
  async function getActivityQuery(role) {
    const queries = []
    const controller = createAdminController({
      async execute(sql) {
        queries.push(sql)
        return [[], []]
      },
    })
    await controller.getDashboard(
      { companyId: '7', admin: { role } },
      { json() {} },
    )
    return queries.find((sql) => sql.includes('FROM admin_audit_logs'))
  }

  const platformQuery = await getActivityQuery('platform_admin')
  const companyQuery = await getActivityQuery('owner')
  assert.match(platformQuery, /WHERE company_id = \$1 OR company_id IS NULL/)
  assert.match(companyQuery, /WHERE company_id = \$1[\r\n]/)
  assert.doesNotMatch(companyQuery, /OR company_id IS NULL/)
})

async function withServer(pool, callback, imageStorage) {
  const server = createServer(createApp({
    databaseHealthCheck: async () => true,
    databasePool: pool,
    ...(imageStorage ? { imageStorage } : {}),
  }))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    await callback(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
}

function createAdminPool({ role = 'owner' } = {}) {
  const state = {
    admin: {
      id: '1',
      email: 'owner@example.test',
      password_hash: null,
      full_name: 'RIVELUNE Owner',
      role,
      company_id: '1',
      is_active: 1,
    },
    sessions: new Map(),
    products: new Map(),
    categories: new Map(),
    productColors: new Map(),
    images: new Map(),
    variants: new Map(),
    inventory: new Map(),
    adjustments: [],
    audits: [],
    calls: [],
    orders: [],
    orderItems: [],
    orderHistory: [],
    internalNotes: [],
    payments: [],
    paymentReceipts: [],
    paymentHistory: [],
    failOrderAudit: false,
    orderCountResult: null,
    nextProductId: 10,
    nextCategoryId: 20,
    nextImageId: 30,
    nextColorId: 35,
    nextVariantId: 40,
  }
  const transactionCalls = { begin: 0, commit: 0, rollback: 0, release: 0 }

  async function execute(sql, values = []) {
    state.calls.push({ sql, values })

    if (
      state.failOrderAudit &&
      sql.includes('INSERT INTO admin_audit_logs') &&
      (sql.includes("'order.status.updated'") || sql.includes("'order.internal_note.added'"))
    ) {
      throw new Error('simulated order audit failure')
    }
    if (sql.includes('FROM admin_users') && sql.includes('WHERE email = $1')) {
      const email = values[0]
      return [[email === state.admin.email && state.admin.is_active ? state.admin : null].filter(Boolean), []]
    }
    if (sql.includes('FROM admin_sessions session')) {
      const session = state.sessions.get(values[0])
      if (!session || !state.admin.is_active) return [[], []]
      return [[{
        csrf_token_hash: session.csrf_token_hash,
        id: state.admin.id,
        email: state.admin.email,
        full_name: state.admin.full_name,
        role: state.admin.role,
        company_id: state.admin.company_id,
      }], []]
    }
    if (sql.startsWith('UPDATE admin_sessions SET last_seen_at')) return [{ affectedRows: 1 }, []]
    if (sql.startsWith('SELECT currency FROM companies')) return [[{ currency: 'PKR' }], []]
    if (sql.startsWith('INSERT INTO admin_sessions')) {
      state.sessions.set(values[0], {
        admin_user_id: values[1],
        csrf_token_hash: values[2],
      })
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('DELETE FROM admin_sessions')) {
      state.sessions.delete(values[0])
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('SELECT COUNT(*) AS total FROM orders order_record')) {
      if (state.orderCountResult !== null) return [[{ total: state.orderCountResult }], []]
      return [[{ total: getMatchingOrders(sql, values).length }], []]
    }
    if (sql.includes('FROM orders order_record')) {
      const orders = getMatchingOrders(sql, values)
      const rows = orders.map((order) => {
        const payments = state.payments
          .filter((payment) => String(payment.order_id) === String(order.id))
          .sort((first, second) => BigInt(second.id) > BigInt(first.id) ? 1 : -1)
        const payment = payments[0]
        return {
          ...order,
          company_id: order.company_id ?? '1',
          payment_method: order.payment_method ?? payment?.method ?? null,
          payment_status: order.payment_status ?? payment?.status ?? null,
          item_count: order.item_count ??
            state.orderItems.filter((item) => String(item.order_id) === String(order.id)).length,
        }
      })
      if (sql.includes('LIMIT $') && !sql.includes('FOR UPDATE')) {
        const offsetIndex = Number(sql.match(/OFFSET \$(\d+)/i)?.[1]) - 1
        const limitIndex = Number(sql.match(/LIMIT \$(\d+)/i)?.[1]) - 1
        return [rows.slice(values[offsetIndex], values[offsetIndex] + values[limitIndex]), []]
      }
      return [rows, []]
    }
    if (sql.includes('FROM order_items')) {
      return [
        state.orderItems.filter((item) => values.map(String).includes(item.order_id)),
        [],
      ]
    }
    if (sql.includes('FROM order_internal_notes')) {
      return [
        state.internalNotes.filter((note) => note.order_id === String(values[0])),
        [],
      ]
    }
    if (sql.includes('FROM payments payment')) {
      return [
        state.payments
          .filter((payment) => payment.order_id === String(values[0]))
          .sort((first, second) => BigInt(second.id) > BigInt(first.id) ? 1 : -1),
        [],
      ]
    }
    if (sql.includes('FROM payment_receipts')) {
      return [
        state.paymentReceipts.filter((receipt) =>
          values.map(String).includes(String(receipt.payment_id)),
        ),
        [],
      ]
    }
    if (sql.includes('FROM payment_status_history')) {
      return [
        state.paymentHistory.filter((entry) =>
          values.map(String).includes(String(entry.payment_id)),
        ),
        [],
      ]
    }
    if (sql.includes('FROM order_status_history')) {
      return [
        state.orderHistory.filter((item) => item.order_id === String(values[0])),
        [],
      ]
    }
    if (sql.startsWith('SELECT id FROM orders WHERE id = $1')) {
      const order = state.orders.find((candidate) =>
        String(candidate.id) === String(values[0]) &&
        String(candidate.company_id ?? '1') === String(values[1]),
      )
      return [order ? [{ id: order.id }] : [], []]
    }
    if (sql.includes('INSERT INTO admin_audit_logs')) {
      state.audits.push({ sql, values })
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE admin_users SET last_login_at')) return [{ affectedRows: 1 }, []]

    if (sql.startsWith('INSERT INTO products')) {
      assertInsertReturnsId(sql, values)
      const match = sql.match(/INSERT INTO products\s*\(([^)]+)\)/i)
      const columns = match[1].split(',').map((column) => column.trim())
      const row = Object.fromEntries(columns.map((column, index) => [column, values[index]]))
      const duplicate = [...state.products.values()].some(
        (product) => product.slug === row.slug || product.sku === row.sku,
      )
      if (duplicate) {
        const error = new Error('duplicate key')
        error.code = '23505'
        throw error
      }
      const id = String(state.nextProductId++)
      row.id = id
      row.currency = 'PKR'
      row.created_at = '2026-11-23 12:00:00'
      row.updated_at = row.created_at
      row.category_name = null
      row.category_slug = null
      state.products.set(id, row)
      state.images.set(id, [])
      state.productColors.set(id, [])
      state.variants.set(id, [])
      return [{ affectedRows: 1, insertId: id }, []]
    }
    if (sql.includes('FROM products p') && sql.includes('LEFT JOIN categories category')) {
      const product = state.products.get(String(values[0]))
      return [
        product && String(product.company_id) === String(values[1]) ? [{ ...product }] : [],
        [],
      ]
    }
    if (sql.includes('FROM products p') && sql.includes('LEFT JOIN categories c')) {
      const product = state.products.get(String(values[0]))
      return [
        product && String(product.company_id) === String(values[1]) ? [{ ...product }] : [],
        [],
      ]
    }
    if (sql.startsWith('UPDATE products SET status')) {
      const product = state.products.get(String(values[1]))
      if (product) product.status = values[0]
      return [{ affectedRows: product ? 1 : 0 }, []]
    }
    if (sql.startsWith('UPDATE products')) {
      const product = state.products.get(String(values.at(-2)))
      if (!product) return [{ affectedRows: 0 }, []]
      const fields = sql.slice(sql.indexOf('SET ') + 4, sql.lastIndexOf('WHERE id ='))
      const columns = fields.split(',').map((field) => field.split('=')[0].trim())
      columns.forEach((column, index) => { product[column] = values[index] })
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('SELECT COALESCE(MAX(sort_order), -1)') && sql.includes('FROM product_colors')) {
      const maxOrder = Math.max(
        -1,
        ...(state.productColors.get(String(values[0])) ?? []).map((color) => color.sort_order),
      )
      return [[{ max_order: maxOrder }], []]
    }
    if (sql.includes('MAX(color_sort_order)') && sql.includes('MAX(sort_order)') && sql.includes('FROM product_images')) {
      const productId = String(values[0])
      const images = state.images.get(productId) ?? []
      const colorId = values[1] == null ? null : String(values[1])
      const colorImages = images.filter((image) =>
        (image.color_id == null ? null : String(image.color_id)) === colorId,
      )
      const maxOrder = Math.max(-1, ...images.map((image) => image.sort_order))
      const maxColorOrder = Math.max(-1, ...colorImages.map((image) => image.color_sort_order))
      return [[{ max_order: maxOrder, max_color_order: maxColorOrder }], []]
    }
    if (sql.startsWith('SELECT COALESCE(MAX(sort_order), -1)') && sql.includes('FROM product_images')) {
      const maxOrder = Math.max(
        -1,
        ...(state.images.get(String(values[0])) ?? []).map((image) => image.sort_order),
      )
      const colorImages = (state.images.get(String(values[0])) ?? []).filter((image) =>
        (image.color_id == null ? null : String(image.color_id)) ===
          (values[1] == null ? null : String(values[1])),
      )
      const maxColorOrder = Math.max(-1, ...colorImages.map((image) => image.color_sort_order))
      return [[{ max_order: maxOrder, max_color_order: maxColorOrder }], []]
    }
    if (sql.includes('FROM product_colors color')) {
      const colors = state.productColors.get(String(values[0])) ?? []
      return [[...colors].map((color) => ({
        ...color,
        stock: (state.variants.get(String(values[0])) ?? [])
          .filter((variant) => String(variant.color_id) === String(color.id))
          .reduce((total, variant) => total + Number(variant.quantity ?? 0), 0),
      })), []]
    }
    if (sql.includes('FROM product_colors') && sql.includes('WHERE product_id = $1 AND name = $2')) {
      const color = (state.productColors.get(String(values[0])) ?? [])
        .find((item) => item.name === values[1])
      return [color ? [{ id: color.id, name: color.name, color_hex: color.color_hex }] : [], []]
    }
    if (sql.includes('FROM product_colors') && sql.includes('WHERE id = $1 AND product_id = $2')) {
      const color = (state.productColors.get(String(values[1])) ?? [])
        .find((item) => item.id === String(values[0]))
      return [color ? [{ ...color }] : [], []]
    }
    if (sql.includes('FROM product_colors') && sql.includes('WHERE product_id = $1 AND id = $2')) {
      const color = (state.productColors.get(String(values[0])) ?? [])
        .find((item) => item.id === String(values[1]))
      return [color ? [{ id: color.id, name: color.name, color_hex: color.color_hex }] : [], []]
    }
    if (sql.startsWith('INSERT INTO product_colors')) {
      assertInsertReturnsId(sql, values)
      const id = String(state.nextColorId++)
      const [productId, name, colorHex, sortOrder] = values
      const color = { id, product_id: String(productId), name, color_hex: colorHex, sort_order: sortOrder, is_active: 1 }
      state.productColors.set(String(productId), [...(state.productColors.get(String(productId)) ?? []), color])
      return [{ affectedRows: 1, insertId: id }, []]
    }
    if (/^\s*UPDATE product_colors\s+SET/.test(sql)) {
      const colorId = String(sql.includes('WHERE id = $4 AND product_id = $5') ? values[3] : values[1])
      const color = [...state.productColors.values()].flat().find((item) => item.id === colorId)
      if (!color) return [{ affectedRows: 0 }, []]
      if (sql.includes('SET name = $1, color_hex = $2')) {
        color.name = values[0]
        color.color_hex = values[1]
        color.is_active = values[2]
      } else {
        color.color_hex = values[0]
      }
      return [{ affectedRows: 1 }, []]
    }
    if (
      sql.startsWith('UPDATE product_variants SET is_active = FALSE WHERE product_id = $1') ||
      sql.startsWith('UPDATE product_variants SET is_active = TRUE WHERE product_id = $1')
    ) {
      const [productId, colorId] = values
      const isActive = sql.includes('is_active = TRUE')
      for (const variant of state.variants.get(String(productId)) ?? []) {
        if (String(variant.color_id) === String(colorId)) variant.is_active = isActive ? 1 : 0
      }
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('SELECT id, sort_order FROM product_images')) {
      return [
        (state.images.get(String(values[0])) ?? []).map(({ id, sort_order }) => ({ id, sort_order })),
        [],
      ]
    }
    if (
      sql.trimStart().startsWith('SELECT') &&
      sql.includes('FROM product_images') &&
      sql.includes('WHERE product_id = $1') &&
      !sql.includes('WHERE id = $1 AND product_id = $2')
    ) {
      let images = state.images.get(String(values[0])) ?? []
      if (sql.includes('color_id IS NOT DISTINCT FROM $2')) {
        const colorId = values[1] == null ? null : String(values[1])
        images = images.filter((image) =>
          (image.color_id == null ? null : String(image.color_id)) === colorId,
        )
      }
      return [images, []]
    }
    if (sql.startsWith('SELECT id, is_primary, is_color_primary, color_id,')) {
      const [imageId, productId] = values
      const image = (state.images.get(String(productId)) ?? [])
        .find((item) => item.id === String(imageId))
      return [image ? [{ ...image }] : [], []]
    }
    if (sql.startsWith('UPDATE product_images SET is_primary = FALSE WHERE product_id = $1')) {
      for (const image of state.images.get(String(values[0])) ?? []) image.is_primary = 0
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE product_images SET sort_order = sort_order +')) {
      const [offset, productId] = values
      for (const image of state.images.get(String(productId)) ?? []) {
        image.sort_order += offset
      }
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE product_images SET sort_order = $1, is_primary = FALSE')) {
      const [sortOrder, imageId, productId] = values
      const image = (state.images.get(String(productId)) ?? [])
        .find((item) => item.id === String(imageId))
      if (image) {
        image.sort_order = sortOrder
        image.is_primary = 0
      }
      return [{ affectedRows: image ? 1 : 0 }, []]
    }
    if (sql.startsWith('UPDATE product_images SET is_primary = TRUE WHERE id = $1')) {
      const [imageId, productId] = values
      const image = (state.images.get(String(productId)) ?? [])
        .find((item) => item.id === String(imageId))
      if (image) image.is_primary = 1
      return [{ affectedRows: image ? 1 : 0 }, []]
    }
    if (/^\s*UPDATE product_images\s+SET is_primary = TRUE/.test(sql)) {
      const [productId] = values
      const image = [...(state.images.get(String(productId)) ?? [])]
        .sort((first, second) => first.sort_order - second.sort_order || Number(first.id) - Number(second.id))[0]
      if (image) image.is_primary = 1
      return [{ affectedRows: image ? 1 : 0 }, []]
    }
    if (/^\s*UPDATE product_images\s+SET is_color_primary = TRUE/.test(sql)) {
      const [productId, colorId] = values
      const image = [...(state.images.get(String(productId)) ?? [])]
        .filter((item) =>
          (item.color_id == null ? null : String(item.color_id)) ===
            (colorId == null ? null : String(colorId)),
        )
        .sort((first, second) =>
          first.color_sort_order - second.color_sort_order || Number(first.id) - Number(second.id),
        )[0]
      if (image) image.is_color_primary = 1
      return [{ affectedRows: image ? 1 : 0 }, []]
    }
    if (sql.includes('SET color_sort_order = $1')) {
      const [sortOrder, isPrimary, imageId, productId, colorId] = values
      const image = (state.images.get(String(productId)) ?? [])
        .find((item) => item.id === String(imageId) &&
          (item.color_id == null ? null : String(item.color_id)) ===
            (colorId == null ? null : String(colorId)))
      if (image) {
        image.color_sort_order = sortOrder
        image.is_color_primary = Number(isPrimary)
      }
      return [{ affectedRows: image ? 1 : 0 }, []]
    }
    if (
      /^\s*UPDATE product_images\s+SET color_name = \$1/.test(sql) &&
      sql.includes('WHERE product_id = $2 AND color_id = $3')
    ) {
      const [colorName, productId, colorId] = values
      for (const image of state.images.get(String(productId)) ?? []) {
        if (String(image.color_id) === String(colorId)) image.color_name = colorName
      }
      return [{ affectedRows: 1 }, []]
    }
    if (sql.includes('JOIN inventory') && sql.includes('FOR UPDATE')) {
      const quantity = state.inventory.get(String(values[0]))
      return [quantity === undefined ? [] : [{ quantity }], []]
    }
    if (sql.includes('FROM product_variants variant') && sql.includes('SUM(inventory.quantity)')) {
      const variants = state.variants.get(String(values[0])) ?? []
      const total = variants.reduce((sum, item) => sum + Number(item.quantity ?? 0), 0)
      return [[{ total_stock: total }], []]
    }
    if (sql.startsWith('SELECT id, color_id, color_name, color_hex FROM product_variants')) {
      const variant = [...state.variants.values()].flat()
        .find((item) => item.id === String(values[0]))
      return [variant ? [{ ...variant }] : [], []]
    }
    if (sql.startsWith('SELECT id FROM product_variants')) {
      if (sql.includes('color_name = $2')) {
        const variant = (state.variants.get(String(values[0])) ?? [])
          .find((item) => item.color_name === values[1])
        return [variant ? [{ id: variant.id }] : [], []]
      }
      const variant = [...state.variants.values()].flat().find((item) => item.id === String(values[0]))
      return [variant ? [{ id: variant.id }] : [], []]
    }
    if (sql.includes('FROM product_variants variant')) {
      return [state.variants.get(String(values[0])) ?? [], []]
    }
    if (sql.startsWith('SELECT id, image_url, alt_text')) return [[], []]
    if (sql.startsWith('INSERT INTO product_variants')) {
      assertInsertReturnsId(sql, values)
      const columns = sql.match(/INSERT INTO product_variants\s*\(([^)]+)\)/i)[1]
        .split(',').map((column) => column.trim())
      const inserted = Object.fromEntries(columns.map((column, index) => [column, values[index]]))
      const { product_id: productId, sku, size_label: size, color_name: color, color_hex: colorHex, color_id: colorId } = inserted
      const duplicate = [...state.variants.values()].flat().some((item) => item.sku === sku)
      if (duplicate) {
        const error = new Error('duplicate key')
        error.code = '23505'
        throw error
      }
      const id = String(state.nextVariantId++)
      const variant = {
        id,
        sku,
        size_label: size,
        color_name: color,
        color_hex: colorHex,
        color_id: colorId,
        is_active: 1,
        quantity: 0,
        low_stock_threshold: 5,
      }
      state.variants.set(String(productId), [...(state.variants.get(String(productId)) ?? []), variant])
      return [{ affectedRows: 1, insertId: id }, []]
    }
    if (sql.startsWith('INSERT INTO inventory (variant_id')) {
      state.inventory.set(String(values[0]), values[1])
      const variant = [...state.variants.values()].flat().find((item) => item.id === String(values[0]))
      if (variant) {
        variant.quantity = values[1]
        variant.low_stock_threshold = values[2]
      }
      return [{ affectedRows: 1 }, []]
    }
    if (/^\s*UPDATE product_variants\s+SET/.test(sql)) {
      if (
        sql.includes('SET is_active = FALSE') || sql.includes('SET is_active = TRUE')
      ) {
        const [productId, colorId] = values
        const isActive = sql.includes('is_active = TRUE')
        for (const variant of state.variants.get(String(productId)) ?? []) {
          if (String(variant.color_id) === String(colorId)) variant.is_active = isActive ? 1 : 0
        }
        return [{ affectedRows: 1 }, []]
      }
      if (
        sql.includes('SET color_hex = $1') &&
        sql.includes('WHERE product_id = $2 AND color_id = $3')
      ) {
        const [colorHex, productId, colorId] = values
        for (const variant of state.variants.get(String(productId)) ?? []) {
          if (String(variant.color_id) === String(colorId)) variant.color_hex = colorHex
        }
        return [{ affectedRows: 1 }, []]
      }
      if (
        sql.includes('SET color_name = $1, color_hex = $2') &&
        sql.includes('WHERE product_id = $3 AND color_id = $4')
      ) {
        const [colorName, colorHex, productId, colorId] = values
        for (const variant of state.variants.get(String(productId)) ?? []) {
          if (String(variant.color_id) === String(colorId)) {
            variant.color_name = colorName
            variant.color_hex = colorHex
          }
        }
        return [{ affectedRows: 1 }, []]
      }
      const variantId = sql.includes('AND product_id = $') ? values.at(-2) : values.at(-1)
      const variant = [...state.variants.values()].flat().find((item) => item.id === String(variantId))
      if (!variant) return [{ affectedRows: 0 }, []]
      const fields = sql.slice(sql.indexOf('SET ') + 4, sql.lastIndexOf('WHERE id ='))
      const columns = fields.split(',').map((field) => field.split('=')[0].trim())
      columns.forEach((column, index) => { variant[column] = values[index] })
      return [{ affectedRows: 1 }, []]
    }

    if (sql.startsWith('INSERT INTO categories')) {
      assertInsertReturnsId(sql, values)
      const match = sql.match(/INSERT INTO categories\s*\(([^)]+)\)/i)
      const columns = match[1].split(',').map((column) => column.trim())
      const row = Object.fromEntries(columns.map((column, index) => [column, values[index]]))
      if ([...state.categories.values()].some((item) => item.slug === row.slug)) {
        const error = new Error('duplicate key')
        error.code = '23505'
        throw error
      }
      const id = String(state.nextCategoryId++)
      state.categories.set(id, {
        id,
        ...row,
        is_active: 1,
        created_at: '2026-11-23 12:00:00',
        updated_at: '2026-11-23 12:00:00',
        parent_name: null,
      })
      return [{ affectedRows: 1, insertId: id }, []]
    }
    if (sql.startsWith('SELECT id FROM categories WHERE id = $1 AND company_id = $2')) {
      const category = state.categories.get(String(values[0]))
      return [
        category && String(category.company_id) === String(values[1])
          ? [{ id: category.id }]
          : [],
        [],
      ]
    }
    if (sql.includes('FROM categories category') && sql.includes('WHERE category.id = $1')) {
      const category = state.categories.get(String(values[0]))
      return [category ? [{ ...category }] : [], []]
    }
    if (sql.startsWith('SELECT parent_category_id FROM categories')) {
      const category = state.categories.get(String(values[0]))
      return [category ? [{ parent_category_id: category.parent_category_id ?? null }] : [], []]
    }
    if (sql.startsWith('UPDATE categories SET')) {
      const category = state.categories.get(String(values.at(-2)))
      if (!category) return [{ affectedRows: 0 }, []]
      const fields = sql.slice(sql.indexOf('SET ') + 4, sql.indexOf(' WHERE id ='))
      const columns = fields.split(',').map((field) => field.split('=')[0].trim())
      columns.forEach((column, index) => { category[column] = values[index] })
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE inventory SET quantity')) {
      if (sql.includes('quantity = quantity + $1')) {
        const [delta, variantId] = values
        const exists = state.inventory.has(String(variantId))
        if (!exists) return [{ affectedRows: 0 }, []]
        state.inventory.set(String(variantId), Number(state.inventory.get(String(variantId))) + Number(delta))
        return [{ affectedRows: 1 }, []]
      }
      state.inventory.set(String(values[1]), values[0])
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO inventory_adjustments')) {
      state.adjustments.push(values)
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE orders SET status = $1')) {
      const [status, id, companyId] = values
      const order = state.orders.find((candidate) =>
        String(candidate.id) === String(id) &&
        String(candidate.company_id ?? '1') === String(companyId),
      )
      if (order) order.status = status
      return [{ affectedRows: order ? 1 : 0 }, []]
    }
    if (sql.startsWith('INSERT INTO order_status_history')) {
      const [orderId, adminId, previousStatus, newStatus, note] = values
      state.orderHistory.push({
        order_id: String(orderId),
        changed_by_admin_id: String(adminId),
        previous_status: previousStatus,
        new_status: newStatus,
        note,
      })
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO order_internal_notes')) {
      const [orderId, adminId, note] = values
      state.internalNotes.push({
        order_id: String(orderId),
        admin_user_id: String(adminId),
        note,
      })
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO product_images')) {
      assertInsertReturnsId(sql, values)
      const id = String(state.nextImageId++)
      const [
        productId,
        imageUrl,
        storageProvider,
        storagePublicId,
        format,
        bytes,
        width,
        height,
        altText,
        colorName,
        colorId,
        sortOrder,
        colorSortOrder,
        isPrimary,
        isColorPrimary,
      ] = values
      const images = state.images.get(String(productId)) ?? []
      if (isPrimary) images.forEach((image) => { image.is_primary = 0 })
      images.push({
        id,
        image_url: imageUrl,
        storage_provider: storageProvider,
        storage_public_id: storagePublicId,
        image_format: format,
        file_size_bytes: bytes,
        image_width: width,
        image_height: height,
        alt_text: altText,
        color_name: colorName,
        color_id: colorId,
        sort_order: sortOrder,
        color_sort_order: colorSortOrder,
        is_primary: Number(isPrimary),
        is_color_primary: Number(isColorPrimary),
      })
      state.images.set(String(productId), images)
      return [{ affectedRows: 1, insertId: id }, []]
    }
    if (sql.startsWith('DELETE FROM product_images WHERE id = $1 AND product_id = $2')) {
      const [imageId, productId] = values
      const images = state.images.get(String(productId)) ?? []
      const retained = images.filter((image) => image.id !== String(imageId))
      state.images.set(String(productId), retained)
      return [{ affectedRows: images.length - retained.length }, []]
    }

    return [{ affectedRows: 1 }, []]
  }

  function getMatchingOrders(sql, values) {
    const idParameter = sql.match(/order_record\.id = \$(\d+)/)
    const companyParameter = sql.match(/order_record\.company_id = \$(\d+)/)
    let rows = state.orders.filter((order) =>
      !companyParameter ||
      String(order.company_id ?? '1') === String(values[Number(companyParameter[1]) - 1]),
    )
    if (idParameter) {
      rows = rows.filter((order) =>
        String(order.id) === String(values[Number(idParameter[1]) - 1]),
      )
    }
    const statusParameter = sql.match(/order_record\.status = \$(\d+)/)
    if (statusParameter) {
      rows = rows.filter((order) =>
        order.status === values[Number(statusParameter[1]) - 1],
      )
    }
    const paymentStatusParameter = sql.match(/payment_filter\.status = \$(\d+)/)
    if (paymentStatusParameter) {
      const paymentStatus = values[Number(paymentStatusParameter[1]) - 1]
      rows = rows.filter((order) =>
        (order.payment_status === paymentStatus) ||
        state.payments.some((payment) =>
          String(payment.order_id) === String(order.id) && payment.status === paymentStatus,
        ),
      )
    }
    const searchParameters = Array.from(
      sql.matchAll(/order_record\.(order_number|customer_phone) ILIKE \$(\d+)/g),
      ([, column, index]) => ({ column, pattern: String(values[Number(index) - 1]) }),
    )
    if (searchParameters.length > 0) {
      rows = rows.filter((order) => searchParameters.some(({ column, pattern }) => {
        const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          .replace(/%/g, '.*')
          .replace(/_/g, '.')
        return new RegExp(`^${escaped}$`, 'i').test(String(order[column] ?? ''))
      }))
    }
    if (!idParameter) {
      rows.sort((first, second) => {
        const byDate = String(second.created_at ?? '').localeCompare(String(first.created_at ?? ''))
        return byDate || (BigInt(second.id) > BigInt(first.id) ? 1 : -1)
      })
    }
    return rows
  }

  return {
    state,
    pool: {
      execute,
      query: execute,
      async getConnection() {
        let snapshot
        return {
          execute,
          query: execute,
          async beginTransaction() {
            transactionCalls.begin += 1
            snapshot = structuredClone(state)
          },
          async commit() {
            transactionCalls.commit += 1
            snapshot = null
          },
          async rollback() {
            transactionCalls.rollback += 1
            if (!snapshot) return
            for (const [key, value] of Object.entries(snapshot)) {
              if (key !== 'calls') state[key] = value
            }
            snapshot = null
          },
          release() {
            transactionCalls.release += 1
          },
        }
      },
    },
    transactionCalls,
  }
}

async function send(baseUrl, path, { method = 'GET', body, formData, cookie, csrfToken } = {}) {
  const headers = { Origin: frontendOrigin }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers.Cookie = cookie
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: formData ?? (body === undefined ? undefined : JSON.stringify(body)),
  })
}

const imageFixtures = {
  jpeg: {
    mime: 'image/jpeg',
    bytes: Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex'),
  },
  png: {
    mime: 'image/png',
    bytes: Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'),
  },
  webp: {
    mime: 'image/webp',
    bytes: Buffer.from('52494646120000005745425056503820', 'hex'),
  },
}

function createMockImageStorage() {
  const uploads = []
  const deletes = []
  const directAssets = new Map()
  const client = {
    config() {},
    api: {
      async ping() {
        return { status: 'ok' }
      },
      async resource(publicId) {
        const resource = directAssets.get(publicId)
        if (!resource) throw Object.assign(new Error('missing test asset'), { http_code: 404 })
        return resource.metadata
      },
    },
    uploader: {
      upload_stream(options, callback) {
        const chunks = []
        const stream = new Writable({
          write(chunk, _encoding, done) {
            chunks.push(Buffer.from(chunk))
            done()
          },
          final(done) {
            const buffer = Buffer.concat(chunks)
            const extension = options.allowed_formats.includes('webp') && buffer.includes('WEBP')
              ? 'webp'
              : buffer[0] === 0xff
                ? 'jpg'
                : 'png'
            const publicId = `${options.folder}/${options.public_id}`
            uploads.push({ options, buffer, publicId })
            callback(null, {
              secure_url: `https://res.cloudinary.com/test/image/upload/${publicId}.${extension}`,
              public_id: publicId,
              format: extension,
              bytes: buffer.length,
              width: 1,
              height: 1,
            })
            done()
          },
        })
        return stream
      },
      async destroy(publicId) {
        deletes.push(publicId)
        directAssets.delete(publicId)
        return { result: 'ok' }
      },
    },
    utils: {
      api_sign_request(params, secret) {
        return createHash('sha1').update(JSON.stringify(params) + secret).digest('hex')
      },
    },
  }
  return {
    uploads,
    deletes,
    directAssets,
    client,
    storage: createCloudinaryImageStorage({
      client,
      credentials: { cloudName: 'test', apiKey: 'test-key', apiSecret: 'test-secret' },
      fetchRequest: async (url) => {
        const asset = [...directAssets.values()].find((item) => item.metadata.secure_url === url)
        return asset
          ? new Response(asset.bytes, { status: 200 })
          : new Response('missing asset', { status: 404 })
      },
    }),
  }
}

function multipartImage(bytes, mime, filename = 'product.jpg', altText = 'Product photo', colorId = '') {
  const formData = new FormData()
  formData.append('image', new Blob([bytes], { type: mime }), filename)
  if (altText) formData.append('altText', altText)
  if (colorId) formData.append('colorId', colorId)
  return formData
}

async function login(baseUrl, password = testPassword) {
  const response = await send(baseUrl, '/api/admin/auth/login', {
    method: 'POST',
    body: { email: 'owner@example.test', password },
  })
  const body = await response.json()
  return {
    response,
    body,
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  }
}

function productBody(overrides = {}) {
  return {
    name: 'Test Linen Shirt',
    slug: 'test-linen-shirt',
    sku: 'TEST-LN-001',
    description: 'A test-only product description.',
    categoryId: null,
    price: '12900.50',
    salePrice: '11900.25',
    attributes: { fabric: 'Linen', fit: 'Relaxed' },
    ...overrides,
  }
}

test('admin login creates an HttpOnly session and /me returns no credential data', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const result = await login(baseUrl)
    assert.equal(result.response.status, 200)
    assert.match(result.response.headers.get('set-cookie'), /HttpOnly/i)
    assert.match(result.response.headers.get('set-cookie'), /Path=\//i)
    assert.match(result.response.headers.get('set-cookie'), /SameSite=Lax/i)
    assert.doesNotMatch(result.response.headers.get('set-cookie'), /Domain=/i)
    assert.equal('password_hash' in result.body, false)
    assert.equal(JSON.stringify(result.body).includes(testPassword), false)
    assert.equal(mock.state.sessions.size, 1)

    const me = await send(baseUrl, '/api/admin/auth/me', { cookie: result.cookie })
    const session = await me.json()
    assert.equal(me.status, 200)
    assert.deepEqual(session.admin, {
      id: '1',
      email: 'owner@example.test',
      fullName: 'RIVELUNE Owner',
      role: 'owner',
      companyId: '1',
    })
    assert.equal(typeof session.csrfToken, 'string')
    assert.ok(mock.state.audits.some(({ sql }) => sql.includes('admin.login.success')))
  })
})

test('login rejects invalid and missing credentials with safe responses', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const wrongPassword = await login(baseUrl, 'not-the-password')
    assert.equal(wrongPassword.response.status, 401)
    assert.equal(wrongPassword.body.error.message, 'Email or password is incorrect.')

    const missing = await send(baseUrl, '/api/admin/auth/login', {
      method: 'POST',
      body: { email: 'owner@example.test' },
    })
    assert.equal(missing.status, 400)
    assert.equal((await missing.json()).error.code, 'VALIDATION_ERROR')
  })
})

test('logout invalidates the server session and clears the cookie', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const logout = await send(baseUrl, '/api/admin/auth/logout', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
    })
    assert.equal(logout.status, 204)
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/)
    assert.equal(mock.state.sessions.size, 0)

    const me = await send(baseUrl, '/api/admin/auth/me', { cookie: session.cookie })
    assert.equal(me.status, 401)
    assert.ok(mock.state.audits.some(({ sql }) => sql.includes('admin.logout')))
  })
})

test('administrator routes reject anonymous and read-only staff write requests', async () => {
  const anonymousMock = createAdminPool()
  await withServer(anonymousMock.pool, async (baseUrl) => {
    const response = await send(baseUrl, '/api/admin/products')
    assert.equal(response.status, 401)
  })

  const staffMock = createAdminPool({ role: 'staff' })
  staffMock.state.admin.password_hash = await passwordHash
  await withServer(staffMock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const response = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error.code, 'ADMIN_FORBIDDEN')

    const storeSettings = await send(baseUrl, '/api/admin/company', {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { subdomain: 'staff-store' },
    })
    assert.equal(storeSettings.status, 403)
    assert.equal((await storeSettings.json()).error.code, 'ADMIN_FORBIDDEN')

    const brandUpload = await send(baseUrl, '/api/admin/company/brand-image/upload-authorization', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { brandType: 'logo' },
    })
    assert.equal(brandUpload.status, 403)
    assert.equal((await brandUpload.json()).error.code, 'ADMIN_FORBIDDEN')

    const stampUpload = await send(baseUrl, '/api/admin/company/brand-image/upload-authorization', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { brandType: 'stamp' },
    })
    assert.equal(stampUpload.status, 403)
    assert.equal((await stampUpload.json()).error.code, 'ADMIN_FORBIDDEN')

    const createStore = await send(baseUrl, '/api/platform/companies', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: {
        companyName: 'North Atelier Ltd',
        storeName: 'North Atelier',
        subdomain: 'north-atelier',
        ownerName: 'Amina Khan',
        ownerEmail: 'owner@example.test',
      },
    })
    assert.equal(createStore.status, 403)
    assert.equal((await createStore.json()).error.code, 'ADMIN_FORBIDDEN')
  })
})

test('product creation keeps draft status and audits publishing and updates', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const response = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    const created = await response.json()
    assert.equal(response.status, 201)
    assert.equal(created.product.price, '12900.50')
    assert.equal(created.product.salePrice, '11900.25')
    assert.equal(created.product.status, 'draft')

    const id = created.product.id
    const invalidUpdate = await send(baseUrl, `/api/admin/products/${id}`, {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { price: '100.00', salePrice: '101.00' },
    })
    assert.equal(invalidUpdate.status, 400)

    const update = await send(baseUrl, `/api/admin/products/${id}`, {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { name: 'Updated Linen Shirt', attributes: { fabric: 'Cotton linen' } },
    })
    assert.equal(update.status, 200)
    assert.equal((await update.json()).product.name, 'Updated Linen Shirt')

    for (const status of ['active', 'draft']) {
      const update = await send(baseUrl, `/api/admin/products/${id}/status`, {
        method: 'PATCH',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
        body: { status },
      })
      assert.equal(update.status, 200)
      assert.equal((await update.json()).product.status, status)
    }
    assert.ok(mock.state.audits.some(({ values }) => values.includes('product.created')))
    assert.ok(mock.state.audits.some(({ values }) => values.includes('product.published')))
    assert.ok(mock.state.audits.some(({ values }) => values.includes('product.unpublished')))
  })
})

test('product validation blocks invalid prices and duplicate slug or SKU values', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const invalidPrice = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody({ price: '12.345' }),
    })
    assert.equal(invalidPrice.status, 400)

    const first = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    assert.equal(first.status, 201)

    const duplicateSku = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody({ slug: 'another-shirt' }),
    })
    assert.equal(duplicateSku.status, 409)
    assert.equal((await duplicateSku.json()).error.code, 'DUPLICATE_VALUE')

    const duplicateSlug = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody({ sku: 'ANOTHER-SKU' }),
    })
    assert.equal(duplicateSlug.status, 409)
  })
})

test('category creation and image-reference validation use the authenticated API', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const categoryResponse = await send(baseUrl, '/api/admin/categories', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { name: 'Women', slug: 'women', isActive: true },
    })

    assert.equal(categoryResponse.status, 201)
    const category = (await categoryResponse.json()).category
    assert.equal(category.slug, 'women')
    assert.equal(category.isActive, true)
    assert.ok(mock.state.audits.some(({ values }) => values.includes('category.created')))

    const productResponse = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody({ categoryId: category.id }),
    })

    const { product } = await productResponse.json()
    const colorResponse = await send(baseUrl, `/api/admin/products/${product.id}/colors`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { name: 'Oat', colorHex: '#d8cbb7' },
    })
    const { color } = await colorResponse.json()
    assert.equal(mock.state.products.get(product.id).category_id, category.id)
    assert.deepEqual(mock.state.productColors.get(product.id).map(({ name }) => name), ['Oat'])

    const categoryUpdate = await send(baseUrl, `/api/admin/categories/${category.id}`, {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { isActive: false },
    })
    assert.equal(categoryUpdate.status, 200)
    assert.equal((await categoryUpdate.json()).category.isActive, false)

    mock.state.variants.set(product.id, [{
      id: '40',
      sku: 'TEST-LN-001-OAT-S',
      size_label: 'S',
      color_name: 'Oat',
      color_hex: '#d8cbb7',
      color_id: color.id,
      is_active: 1,
      quantity: 1,
    }])
    const invalidImage = await send(baseUrl, `/api/admin/products/${product.id}/images`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { url: 'data:text/html,<script>alert(1)</script>' },
    })
    assert.equal(invalidImage.status, 400)
    const privateImage = await send(baseUrl, `/api/admin/products/${product.id}/images`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { url: 'https://127.0.0.1/image.jpg' },
    })
    assert.equal(privateImage.status, 400)
    const arbitraryImage = await send(baseUrl, `/api/admin/products/${product.id}/images`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { url: 'https://images.example.com/outside.jpg' },
    })
    assert.equal(arbitraryImage.status, 400)
    assert.equal((await arbitraryImage.json()).error.code, 'INVALID_IMAGE_REFERENCE')

    const imageResponse = await send(baseUrl, `/api/admin/products/${product.id}/images`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: {
        url: `https://res.cloudinary.com/test/image/upload/rivelune/products/${product.id}/00000000-0000-0000-0000-000000000001.jpg`,
        altText: 'Linen shirt',
        colorId: color.id,
      },
    })
    assert.equal(imageResponse.status, 201)
    const savedImage = (await imageResponse.json()).image
    assert.equal(savedImage.isPrimary, true)
    assert.equal(savedImage.colorName, 'Oat')
    assert.equal(mock.state.images.get(product.id)[0].color_name, 'Oat')
    const invalidColor = await send(baseUrl, `/api/admin/products/${product.id}/images`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: {
        url: `https://res.cloudinary.com/test/image/upload/rivelune/products/${product.id}/00000000-0000-0000-0000-000000000002.jpg`,
        colorId: '999',
      },
    })
    assert.equal(invalidColor.status, 400)
    assert.equal((await invalidColor.json()).error.code, 'INVALID_PRODUCT_COLOR')
  }, imageStorage.storage)
})

test('authenticated image uploads accept JPEG, PNG, and WebP, persist metadata, and support ordering', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const productResponse = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    const { product } = await productResponse.json()
    const colorResponse = await send(baseUrl, `/api/admin/products/${product.id}/colors`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { name: 'Oat', colorHex: '#d8cbb7' },
    })
    const { color } = await colorResponse.json()
    mock.state.variants.set(product.id, [{
      id: '40',
      sku: 'TEST-LN-001-OAT-S',
      size_label: 'S',
      color_name: 'Oat',
      color_hex: '#d8cbb7',
      color_id: color.id,
      is_active: 1,
      quantity: 1,
    }])
    const uploaded = []

    for (const [format, fixture] of Object.entries(imageFixtures)) {
      const response = await send(baseUrl, `/api/admin/products/${product.id}/images/upload`, {
        method: 'POST',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
        formData: multipartImage(fixture.bytes, fixture.mime, `untrusted-${format}.exe`, 'Test image', color.id),
      })
      assert.equal(response.status, 201, await response.clone().text())
      const { image } = await response.json()
      assert.match(image.url, /^https:\/\/res\.cloudinary\.com\//)
      assert.equal(image.storageProvider, 'cloudinary')
      assert.equal(image.format, format === 'jpeg' ? 'jpg' : format)
      assert.equal(image.bytes, fixture.bytes.length)
      assert.equal(image.width, 1)
      assert.equal(image.height, 1)
      assert.equal(image.colorName, 'Oat')
      uploaded.push(image)
    }

    assert.equal(uploaded[0].isPrimary, true)
    assert.ok(uploaded.slice(1).every((image) => image.isPrimary === false))
    assert.equal(imageStorage.uploads.length, 3)
    assert.ok(imageStorage.uploads.every(({ options }) =>
      options.folder === `rivelune/products/${product.id}` &&
      /^[0-9a-f-]{36}$/i.test(options.public_id) &&
      options.overwrite === false,
    ))
    const persistedImages = mock.state.images.get(product.id)
    assert.equal(persistedImages.length, 3)
    assert.deepEqual(
      persistedImages.map((image) => image.storage_provider),
      ['cloudinary', 'cloudinary', 'cloudinary'],
    )
    assert.deepEqual(persistedImages.map((image) => image.color_name), ['Oat', 'Oat', 'Oat'])

    const orderResponse = await send(baseUrl, `/api/admin/products/${product.id}/images/order`, {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: {
        imageIds: uploaded.map((image) => image.id).reverse(),
        primaryImageId: uploaded[1].id,
      },
    })
    assert.equal(orderResponse.status, 200)
    assert.deepEqual(
      persistedImages
        .sort((first, second) => first.sort_order - second.sort_order)
        .map((image) => [image.id, image.sort_order, image.is_primary]),
      [
        [uploaded[2].id, 0, 0],
        [uploaded[1].id, 1, 1],
        [uploaded[0].id, 2, 0],
      ],
    )
  }, imageStorage.storage)
})

test('direct product image uploads are bound to the tenant and keep Cloudinary public-image metadata', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()
  const rateLimitKey = ipKeyGenerator('::ffff:127.0.0.1')
  await apiRateLimiter.resetKey(rateLimitKey)

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const productResponse = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    const { product } = await productResponse.json()
    const authorizationResponse = await send(
      baseUrl,
      `/api/admin/products/${product.id}/images/upload-authorization`,
      {
        method: 'POST',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
        body: { altText: 'Direct upload image' },
      },
    )
    assert.equal(authorizationResponse.status, 200)
    const { upload } = await authorizationResponse.json()
    assert.equal(upload.type, 'upload')
    assert.equal(upload.resourceType, 'image')
    assert.equal(upload.apiKey, 'test-key')
    assert.equal(JSON.stringify(upload).includes('test-secret'), false)
    assert.ok(upload.publicId.startsWith(`rivelune/products/${product.id}/`))
    assert.match(upload.signature, /^[0-9a-f]{40}$/)

    const secureUrl =
      `https://res.cloudinary.com/test/image/upload/${upload.publicId}.png`
    imageStorage.directAssets.set(upload.publicId, {
      bytes: imageFixtures.png.bytes,
      metadata: {
        public_id: upload.publicId,
        resource_type: 'image',
        type: 'upload',
        format: 'png',
        bytes: imageFixtures.png.bytes.length,
        width: 1,
        height: 1,
        secure_url: secureUrl,
      },
    })
    const completionResponse = await send(
      baseUrl,
      `/api/admin/products/${product.id}/images/upload-complete`,
      {
        method: 'POST',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
        body: {
          altText: 'Direct upload image',
          uploadedImage: {
            publicId: upload.publicId,
            timestamp: upload.timestamp,
            signature: upload.signature,
            context: upload.context,
          },
        },
      },
    )
    assert.equal(completionResponse.status, 201, await completionResponse.clone().text())
    const { image } = await completionResponse.json()
    assert.equal(image.url, secureUrl)
    assert.equal(image.storageProvider, 'cloudinary')
    assert.equal(image.altText, 'Direct upload image')
    assert.equal(mock.state.images.get(product.id).length, 1)
    assert.equal(mock.state.images.get(product.id)[0].storage_public_id, upload.publicId)
  }, imageStorage.storage)
  await apiRateLimiter.resetKey(rateLimitKey)
})

test('Cloudinary diagnostics require an image-management role and never expose credentials', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()

  await withServer(mock.pool, async (baseUrl) => {
    const anonymous = await send(baseUrl, '/api/admin/diagnostics/cloudinary')
    assert.equal(anonymous.status, 401)

    const session = await login(baseUrl)
    const response = await send(baseUrl, '/api/admin/diagnostics/cloudinary', {
      cookie: session.cookie,
    })
    assert.equal(response.status, 200)
    const { diagnostic } = await response.json()
    assert.equal(diagnostic.cloudNamePresent, true)
    assert.equal(diagnostic.apiKeyPresent, true)
    assert.equal(diagnostic.apiSecretPresent, true)
    assert.equal(diagnostic.sdkInitialized, true)
    assert.equal(diagnostic.authenticationVerified, false)
    assert.equal(diagnostic.liveAuthenticationCheck.status, 'not_performed')
    assert.equal(diagnostic.authenticationErrorCode, null)
    assert.doesNotMatch(JSON.stringify(diagnostic), /test-secret|test-key/)

    mock.state.admin.role = 'admin'
    const adminResponse = await send(baseUrl, '/api/admin/diagnostics/cloudinary', {
      cookie: session.cookie,
    })
    assert.equal(adminResponse.status, 200)

    mock.state.admin.role = 'staff'
    const staffResponse = await send(baseUrl, '/api/admin/diagnostics/cloudinary', {
      cookie: session.cookie,
    })
    assert.equal(staffResponse.status, 403)
  }, imageStorage.storage)
})

test('Cloudinary live authentication check requires an owner session and valid CSRF token', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()
  let pingCalls = 0
  const originalPing = imageStorage.client.api.ping.bind(imageStorage.client.api)
  imageStorage.client.api.ping = async () => {
    pingCalls += 1
    return originalPing()
  }

  await withServer(mock.pool, async (baseUrl) => {
    const path = '/api/admin/diagnostics/cloudinary/authentication-check'
    const anonymous = await send(baseUrl, path, { method: 'POST' })
    assert.equal(anonymous.status, 401)

    const session = await login(baseUrl)
    const missingCsrf = await send(baseUrl, path, {
      method: 'POST',
      cookie: session.cookie,
    })
    assert.equal(missingCsrf.status, 403)
    assert.equal(pingCalls, 0)

    mock.state.admin.role = 'admin'
    const adminResponse = await send(baseUrl, path, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
    })
    assert.equal(adminResponse.status, 403)
    assert.equal(pingCalls, 0)

    mock.state.admin.role = 'owner'
    const response = await send(baseUrl, path, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
    })
    assert.equal(response.status, 200)
    const { check, diagnostic } = await response.json()
    assert.equal(check.status, 'success')
    assert.equal(diagnostic.authenticationVerified, true)
    assert.equal(pingCalls, 1)
  }, imageStorage.storage)
})

test('four uploaded colour galleries persist after reload and remain isolated to their store', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const otherProductId = '999'
    mock.state.products.set(otherProductId, {
      id: otherProductId,
      company_id: '1',
      category_id: null,
      name: 'Another Test Product',
      slug: 'another-test-product',
      sku: 'TEST-LN-002',
      description: 'A separate product for color isolation testing.',
      price: '12900.50',
      sale_price: null,
      currency: 'PKR',
      status: 'draft',
      fabric: null,
      fit: null,
      pattern: null,
      season: null,
      occasion: null,
      care_instructions: null,
      size_guide: null,
      created_at: '2026-11-23 12:00:00',
      updated_at: '2026-11-23 12:00:00',
      category_name: null,
      category_slug: null,
    })
    mock.state.productColors.set(otherProductId, [])
    mock.state.images.set(otherProductId, [])
    mock.state.variants.set(otherProductId, [])
    const productResponse = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    const { product } = await productResponse.json()
    const colors = []

    for (const [name, colorHex] of [
      ['Burgundy', '#7d2637'],
      ['Black', '#171717'],
      ['Cream', '#e9dfca'],
      ['Pink', '#d99aaa'],
    ]) {
      const response = await send(baseUrl, `/api/admin/products/${product.id}/colors`, {
        method: 'POST',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
        body: { name, colorHex },
      })
      assert.equal(response.status, 201)
      colors.push((await response.json()).color)
    }

    const otherProductDetailResponse = await send(
      baseUrl,
      `/api/admin/products/${otherProductId}`,
      { cookie: session.cookie },
    )
    assert.equal(otherProductDetailResponse.status, 200)
    assert.deepEqual((await otherProductDetailResponse.json()).product.colors, [])
    assert.equal(
      mock.state.productColors.get(otherProductId).some((color) => color.name === 'Burgundy'),
      false,
    )

    const missingCsrf = await send(baseUrl, `/api/admin/products/${product.id}/images/upload`, {
      method: 'POST',
      cookie: session.cookie,
      formData: multipartImage(
        imageFixtures.jpeg.bytes,
        imageFixtures.jpeg.mime,
        'missing-csrf.jpg',
        'Must not upload',
        colors[0].id,
      ),
    })
    assert.equal(missingCsrf.status, 403)
    assert.equal((await missingCsrf.json()).error.code, 'CSRF_VALIDATION_FAILED')

    const invalidColor = await send(baseUrl, `/api/admin/products/${product.id}/images/upload`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      formData: multipartImage(
        imageFixtures.jpeg.bytes,
        imageFixtures.jpeg.mime,
        'wrong-colour.jpg',
        'Must not upload',
        '999',
      ),
    })
    assert.equal(invalidColor.status, 400)
    assert.equal((await invalidColor.json()).error.code, 'INVALID_PRODUCT_COLOR')
    assert.equal(imageStorage.uploads.length, 0)

    const imageUploads = []
    for (const [index, color] of colors.entries()) {
      const filename = `${color.name.toLowerCase()}-front.jpg`
      const response = await send(baseUrl, `/api/admin/products/${product.id}/images/upload`, {
        method: 'POST',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
        formData: multipartImage(
          imageFixtures.jpeg.bytes,
          imageFixtures.jpeg.mime,
          filename,
          `${color.name} front`,
          color.id,
        ),
      })
      assert.equal(response.status, 201, await response.clone().text())
      imageUploads.push((await response.json()).image)
      assert.equal(imageUploads[index].colorId, color.id)
    }

    assert.equal(imageStorage.uploads.length, 4)
    assert.equal(new Set(imageUploads.map((image) => image.url)).size, 4)
    assert.deepEqual(
      imageUploads.map((image) => [image.colorName, image.isColorPrimary, image.isPrimary]),
      [
        ['Burgundy', true, true],
        ['Black', true, false],
        ['Cream', true, false],
        ['Pink', true, false],
      ],
    )
    assert.deepEqual(
      mock.state.images.get(product.id).map((image) => image.sort_order),
      [0, 1, 2, 3],
    )

    const refreshedResponse = await send(baseUrl, `/api/admin/products/${product.id}`, {
      cookie: session.cookie,
    })
    const refreshed = (await refreshedResponse.json()).product
    assert.deepEqual(
      refreshed.images.map((image) => [image.colorName, image.colorId, image.url]),
      imageUploads.map((image) => [image.colorName, image.colorId, image.url]),
    )

    const blackImage = imageUploads[1]
    const blackImageStorageId = imageStorage.uploads[1].publicId
    const replacementResponse = await send(baseUrl, `/api/admin/products/${product.id}/images/upload`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      formData: multipartImage(
        imageFixtures.png.bytes,
        imageFixtures.png.mime,
        'black-replacement.png',
        'Black replacement',
        colors[1].id,
      ),
    })
    assert.equal(replacementResponse.status, 201)
    const replacement = (await replacementResponse.json()).image
    const removeResponse = await send(
      baseUrl,
      `/api/admin/products/${product.id}/images/${blackImage.id}`,
      {
        method: 'DELETE',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
      },
    )
    assert.equal(removeResponse.status, 200)
    assert.ok(imageStorage.deletes.includes(blackImageStorageId))

    const afterReplacementResponse = await send(baseUrl, `/api/admin/products/${product.id}`, {
      cookie: session.cookie,
    })
    const afterReplacement = (await afterReplacementResponse.json()).product
    const blackGallery = afterReplacement.images.filter((image) => image.colorId === colors[1].id)
    assert.deepEqual(blackGallery.map((image) => image.id), [replacement.id])
    assert.equal(blackGallery[0].isColorPrimary, true)

    mock.state.admin.company_id = '2'
    const foreignProductResponse = await send(baseUrl, `/api/admin/products/${product.id}`, {
      cookie: session.cookie,
    })
    assert.equal(foreignProductResponse.status, 404)

    const foreignUploadResponse = await send(baseUrl, `/api/admin/products/${product.id}/images/upload`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      formData: multipartImage(
        imageFixtures.jpeg.bytes,
        imageFixtures.jpeg.mime,
        'foreign.jpg',
        'Foreign upload',
        colors[0].id,
      ),
    })
    assert.equal(foreignUploadResponse.status, 404)
    assert.equal(imageStorage.uploads.length, 5)

    const foreignDeleteResponse = await send(
      baseUrl,
      `/api/admin/products/${product.id}/images/${imageUploads[0].id}`,
      {
        method: 'DELETE',
        cookie: session.cookie,
        csrfToken: session.body.csrfToken,
      },
    )
    assert.equal(foreignDeleteResponse.status, 404)
    assert.equal(mock.state.images.get(product.id).length, 4)
    assert.equal(imageStorage.deletes.length, 1)
  }, imageStorage.storage)
})

test('image uploads reject invalid signatures and files larger than 5 MB', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  const imageStorage = createMockImageStorage()

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })
    const invalid = await send(baseUrl, '/api/admin/products/10/images/upload', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      formData: multipartImage(Buffer.from('not an image'), 'image/jpeg'),
    })
    assert.equal(invalid.status, 400)
    assert.equal((await invalid.json()).error.code, 'INVALID_IMAGE_FILE')

    const oversizedBytes = Buffer.alloc(5 * 1024 * 1024 + 1)
    imageFixtures.jpeg.bytes.copy(oversizedBytes)
    const oversized = await send(baseUrl, '/api/admin/products/10/images/upload', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      formData: multipartImage(oversizedBytes, 'image/jpeg'),
    })
    assert.equal(oversized.status, 413)
    assert.equal((await oversized.json()).error.code, 'IMAGE_TOO_LARGE')
    assert.equal(imageStorage.uploads.length, 0)
  }, imageStorage.storage)
})

test('unauthorized image uploads are rejected before reaching image storage', async () => {
  const mock = createAdminPool()
  const imageStorage = createMockImageStorage()

  await withServer(mock.pool, async (baseUrl) => {
    const response = await send(baseUrl, '/api/admin/products/10/images/upload', {
      method: 'POST',
      formData: multipartImage(imageFixtures.png.bytes, 'image/png'),
    })
    assert.equal(response.status, 401)
    assert.equal(imageStorage.uploads.length, 0)
  }, imageStorage.storage)
})

test('variant creation and activation are audited and retain stock values', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const productResponse = await send(baseUrl, '/api/admin/products', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: productBody(),
    })

    test('product colours own variants and ordered images through the admin API', async () => {
      const mock = createAdminPool()
      mock.state.admin.password_hash = await passwordHash
      const imageStorage = createMockImageStorage()

      await withServer(mock.pool, async (baseUrl) => {
        const anonymous = await send(baseUrl, '/api/admin/products/10/colors', {
          method: 'POST',
          body: { name: 'Black', colorHex: '#111111' },
        })
        assert.equal(anonymous.status, 401)

        const session = await login(baseUrl)
        const productResponse = await send(baseUrl, '/api/admin/products', {
          method: 'POST',
          cookie: session.cookie,
          csrfToken: session.body.csrfToken,
          body: productBody(),
        })
        const { product } = await productResponse.json()

        async function addColor(name, colorHex) {
          const response = await send(baseUrl, `/api/admin/products/${product.id}/colors`, {
            method: 'POST',
            cookie: session.cookie,
            csrfToken: session.body.csrfToken,
            body: { name, colorHex },
          })
          assert.equal(response.status, 201)
          return (await response.json()).color
        }

        const black = await addColor('Black', '#111111')
        const white = await addColor('White', '#ffffff')
        for (const [color, size, sku, quantity] of [
          [black, 'S', 'TEST-BLACK-S', 4],
          [white, 'M', 'TEST-WHITE-M', 6],
        ]) {
          const response = await send(baseUrl, `/api/admin/products/${product.id}/variants`, {
            method: 'POST',
            cookie: session.cookie,
            csrfToken: session.body.csrfToken,
            body: {
              sku,
              size,
              colorId: color.id,
              quantity,
              lowStockThreshold: 2,
            },
          })
          assert.equal(response.status, 201)
          assert.equal((await response.json()).variant.colorId, color.id)
        }

        const addedImages = []
        const imageRecords = [
          [black, 'black-front.jpg'],
          [black, 'black-back.jpg'],
          [white, 'white-front.jpg'],
        ]
        const imageUrls = imageRecords.map((_, index) =>
          `https://res.cloudinary.com/test/image/upload/rivelune/products/${product.id}/123e4567-e89b-12d3-a456-42661417400${index}.jpg`,
        )
        for (const [index, [color, filename]] of imageRecords.entries()) {
          const response = await send(baseUrl, `/api/admin/products/${product.id}/images`, {
            method: 'POST',
            cookie: session.cookie,
            csrfToken: session.body.csrfToken,
            body: {
              url: imageUrls[index],
              altText: filename,
              colorId: color.id,
            },
          })
          assert.equal(response.status, 201)
          addedImages.push((await response.json()).image)
        }

        mock.state.variants.set('999', [{
          id: '9991',
          product_id: '999',
          color_id: black.id,
          color_name: 'Black',
          color_hex: '#000000',
        }])
        mock.state.images.set('999', [{
          id: '9992',
          product_id: '999',
          color_id: black.id,
          color_name: 'Black',
        }])

        const detailResponse = await send(baseUrl, `/api/admin/products/${product.id}`, {
          cookie: session.cookie,
        })
        const detail = (await detailResponse.json()).product
        assert.deepEqual(detail.colors.map(({ name }) => name), ['Black', 'White'])
        assert.deepEqual(detail.variants.map(({ colorId, size, stock }) => [colorId, size, stock]), [
          [black.id, 'S', 4],
          [white.id, 'M', 6],
        ])
        assert.deepEqual(detail.images.map(({ colorId }) => colorId), [black.id, black.id, white.id])
        assert.deepEqual(detail.images.map(({ isColorPrimary }) => isColorPrimary), [true, false, true])

        const renameResponse = await send(baseUrl, `/api/admin/products/${product.id}/colors/${black.id}`, {
          method: 'PATCH',
          cookie: session.cookie,
          csrfToken: session.body.csrfToken,
          body: { name: 'Coal', colorHex: '#222222' },
        })
        assert.equal(renameResponse.status, 200)
        const renamed = (await renameResponse.json()).color
        assert.equal(renamed.name, 'Coal')

        const catalogService = createAdminCatalogService(mock.pool)
        const admin = { id: mock.state.admin.id, companyId: mock.state.admin.company_id }
        await catalogService.updateProductColor(product.id, black.id, { isActive: false }, admin)
        assert.equal(
          mock.state.productColors.get(product.id).find((color) => color.id === black.id).is_active,
          false,
        )
        assert.ok(mock.state.variants.get(product.id).every((variant) =>
          variant.color_id !== black.id || variant.is_active === 0,
        ))

        await catalogService.updateProductColor(product.id, black.id, { isActive: true }, admin)
        assert.ok(mock.state.calls.some(({ sql }) =>
          sql.startsWith('UPDATE product_variants SET is_active = TRUE WHERE product_id = $1'),
        ))
        assert.equal(
          mock.state.productColors.get(product.id).find((color) => color.id === black.id).is_active,
          true,
        )
        assert.ok(mock.state.variants.get(product.id).every((variant) =>
          variant.color_id !== black.id || variant.is_active === 1,
        ))

        const orderResponse = await send(baseUrl, `/api/admin/products/${product.id}/images/color-order`, {
          method: 'PATCH',
          cookie: session.cookie,
          csrfToken: session.body.csrfToken,
          body: {
            colorId: black.id,
            imageIds: [addedImages[1].id, addedImages[0].id],
            primaryImageId: addedImages[1].id,
          },
        })
        assert.equal(orderResponse.status, 200)
        const blackImages = mock.state.images.get(product.id)
          .filter((image) => image.color_id === black.id)
          .sort((first, second) => first.color_sort_order - second.color_sort_order)
        assert.deepEqual(blackImages.map(({ image_url, is_color_primary }) => [
          image_url,
          is_color_primary,
        ]), [
          [imageUrls[1], 1],
          [imageUrls[0], 0],
        ])
        assert.ok(mock.state.variants.get(product.id).every((variant) =>
          variant.color_id !== black.id || (variant.color_name === 'Coal' && variant.color_hex === '#222222'),
        ))
        assert.ok(mock.state.images.get(product.id).filter((image) => image.color_id === black.id)
          .every((image) => image.color_name === 'Coal'))
        assert.equal(mock.state.variants.get('999')[0].color_name, 'Black')
        assert.equal(mock.state.variants.get('999')[0].color_hex, '#000000')
        assert.equal(mock.state.images.get('999')[0].color_name, 'Black')
        assert.ok(mock.state.calls.some(({ sql, values }) =>
          sql.includes('UPDATE product_variants') &&
          sql.includes('WHERE product_id = $3 AND color_id = $4') &&
          values[2] === product.id &&
          values[3] === black.id,
        ))
        assert.ok(mock.state.calls.some(({ sql }) =>
          sql.includes('FROM products p') && sql.includes('FOR UPDATE OF p'),
        ))
        const aggregateLocks = mock.state.calls.filter(({ sql }) =>
          sql.includes('MAX(sort_order)') || sql.includes('MAX(color_sort_order)'),
        )
        assert.ok(aggregateLocks.length > 0)
        assert.ok(aggregateLocks.every(({ sql }) => !sql.includes('FOR UPDATE')))
        assert.ok(mock.state.audits.some(({ values }) => values.includes('product.color.created')))
        assert.ok(mock.state.audits.some(({ values }) => values.includes('product.color.updated')))
      }, imageStorage.storage)
    })
    const { product } = await productResponse.json()
    const variantResponse = await send(baseUrl, `/api/admin/products/${product.id}/variants`, {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: {
        sku: 'TEST-LN-001-OAT-S',
        size: 'S',
        color: 'Oat',
        colorHex: '#d8cbb7',
        quantity: 3,
        lowStockThreshold: 2,
      },
    })
    assert.equal(variantResponse.status, 201)
    const variant = (await variantResponse.json()).variant
    assert.equal(variant.stock, 3)
    assert.equal(mock.state.adjustments[0][2], 3)

    const update = await send(baseUrl, `/api/admin/products/${product.id}/variants/${variant.id}`, {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { size: 'Custom XL', isActive: false },
    })
    assert.equal(update.status, 200)
    assert.deepEqual(
      ((await update.json()).variant),
      { id: variant.id, size: 'Custom XL', isActive: false },
    )
    assert.ok(mock.state.audits.some(({ values }) => values.includes('product.variant.created')))
  })
})

test('inventory quantity changes are non-negative, transactional, and audited', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash
  mock.state.inventory.set('40', 3)

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const invalid = await send(baseUrl, '/api/admin/products/10/variants/40/inventory', {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { quantity: -1, reason: 'correction' },
    })
    assert.equal(invalid.status, 400)

    const response = await send(baseUrl, '/api/admin/products/10/variants/40/inventory', {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { quantity: 0, reason: 'correction', notes: 'Counted at the shelf.' },
    })
    assert.equal(response.status, 200, await response.clone().text())
    assert.deepEqual(await response.json(), {
      inventory: { variantId: '40', quantity: 0, quantityDelta: -3 },
    })
    assert.deepEqual(mock.state.adjustments[0].slice(0, 4), ['40', '1', -3, 'correction'])
    assert.ok(mock.state.audits.some(({ values }) => values.includes('inventory.adjusted')))

    const mismatchedReason = await send(baseUrl, '/api/admin/products/10/variants/40/inventory', {
      method: 'PATCH',
      cookie: session.cookie,
      csrfToken: session.body.csrfToken,
      body: { quantity: 5, reason: 'sale' },
    })
    assert.equal(mismatchedReason.status, 400)
  })
})

test('admin cookie mutations require the CSRF token and trusted origin', async () => {
  const mock = createAdminPool()
  mock.state.admin.password_hash = await passwordHash

  await withServer(mock.pool, async (baseUrl) => {
    const session = await login(baseUrl)
    const missingCsrf = await send(baseUrl, '/api/admin/categories', {
      method: 'POST',
      cookie: session.cookie,
      body: { name: 'Men', slug: 'men' },
    })

    test('authenticated administrators can list guest orders and open their protected detail', async () => {
      const mock = createAdminPool()
      mock.state.admin.password_hash = await passwordHash
      mock.state.orders.push({
        id: '90',
        order_number: 'RL-20261124-ABCDEF0123456789ABCD',
        customer_name: 'Amina Khan',
        customer_phone: '+923001234567',
        customer_email: 'amina@example.test',
        delivery_country: 'PK',
        delivery_city: 'Lahore',
        delivery_area: 'Punjab',
        delivery_address: '12 Example Street',
        delivery_instructions: null,
        customer_notes: null,
        status: 'pending',
        payment_method: 'cod',
        payment_status: 'pending',
        currency: 'PKR',
        items_subtotal: '200.00',
        discount_total: '0.00',
        shipping_total: '250.00',
        grand_total: '450.00',
        item_count: 1,
        created_at: '2026-11-24 10:00:00',
        updated_at: '2026-11-24 10:00:00',
      })
      mock.state.orderItems.push({
        order_id: '90',
        product_name_snapshot: 'The Relaxed Tee',
        product_sku_snapshot: 'RL-TEE-001',
        variant_sku_snapshot: 'RL-TEE-OAT-S',
        size_snapshot: 'S',
        color_snapshot: 'Oat',
        unit_price: '100.00',
        quantity: 2,
        line_total: '200.00',
      })
      mock.state.orderHistory.push({
        order_id: '90',
        previous_status: null,
        new_status: 'pending',
        note: 'Guest checkout order received.',
        created_at: '2026-11-24 10:00:00',
      })

      await withServer(mock.pool, async (baseUrl) => {
        const anonymous = await send(baseUrl, '/api/admin/orders')
        assert.equal(anonymous.status, 401)

        const session = await login(baseUrl)
        const listResponse = await send(baseUrl, '/api/admin/orders', { cookie: session.cookie })
        const list = await listResponse.json()
        assert.equal(listResponse.status, 200)
        assert.equal(list.items[0].orderNumber, 'RL-20261124-ABCDEF0123456789ABCD')
        assert.equal(list.items[0].customerPhone, '+923001234567')
        assert.equal(list.items[0].items[0].variantSku, 'RL-TEE-OAT-S')
        assert.equal(list.items[0].totals.total, '450.00')

        const detailResponse = await send(baseUrl, '/api/admin/orders/90', { cookie: session.cookie })
        const detail = await detailResponse.json()
        assert.equal(detailResponse.status, 200)
        assert.equal(detail.order.address, '12 Example Street')
        assert.equal(detail.order.history[0].status, 'pending')
        assert.equal(detail.order.paymentStatus, 'pending')
      })
    })
    assert.equal(missingCsrf.status, 403)
    assert.equal((await missingCsrf.json()).error.code, 'CSRF_VALIDATION_FAILED')
  })
})

function orderFixture(id, overrides = {}) {
  return {
    id: String(id),
    company_id: '1',
    order_number: `RL-${id}`,
    customer_name: 'Amina Khan',
    customer_phone: '+923001234567',
    customer_email: 'amina@example.test',
    delivery_country: 'PK',
    delivery_city: 'Lahore',
    delivery_area: 'Punjab',
    delivery_address: '12 Example Street',
    delivery_instructions: null,
    estimated_delivery_minimum_days: null,
    estimated_delivery_maximum_days: null,
    customer_notes: null,
    status: 'pending',
    payment_method: 'cod',
    payment_status: 'pending',
    currency: 'PKR',
    items_subtotal: '200.00',
    discount_total: '0.00',
    shipping_total: '250.00',
    grand_total: '450.00',
    item_count: 0,
    created_at: '2026-11-24 10:00:00',
    updated_at: '2026-11-24 10:00:00',
    ...overrides,
  }
}

test('admin order listing binds optional filters and pagination in PostgreSQL order and isolates companies', async () => {
  const mock = createAdminPool()
  mock.state.orders.push(
    orderFixture('101', { created_at: '2026-11-25 10:00:00', item_count: '0' }),
    orderFixture('102', { created_at: '2026-11-24 10:00:00', item_count: '0' }),
    orderFixture('103', { company_id: '2', created_at: '2026-11-26 10:00:00' }),
    orderFixture('104', { status: 'confirmed', created_at: '2026-11-27 10:00:00' }),
  )
  const service = createAdminOrdersService(mock.pool)
  const result = await service.listOrders({
    status: 'pending',
    paymentStatus: 'pending',
    search: '03001234567',
    page: 2,
    limit: 1,
  }, '1')

  assert.deepEqual(result.items.map((order) => order.id), ['102'])
  assert.deepEqual(result.pagination, { page: 2, limit: 1, total: 2, totalPages: 2 })
  const [countCall, pageCall, itemsCall] = mock.state.calls.filter(({ sql }) =>
    sql.includes('FROM orders order_record') ||
    sql.includes('FROM order_items'),
  )
  assert.deepEqual(countCall.values, [
    '1',
    'pending',
    'pending',
    '%03001234567%',
    '%03001234567%',
    '%+923001234567%',
  ])
  assert.match(countCall.sql, /company_id = \$1/)
  assert.match(countCall.sql, /status = \$2/)
  assert.match(countCall.sql, /payment_filter\.status = \$3/)
  assert.match(countCall.sql, /order_number ILIKE \$4/)
  assert.match(pageCall.sql, /LIMIT \$7 OFFSET \$8/)
  assert.deepEqual(pageCall.values, [...countCall.values, 1, 1])
  assert.match(itemsCall.sql, /order_id IN \(\$1\)/)
  assert.deepEqual(itemsCall.values, ['102'])
  await assert.rejects(
    createAdminOrdersService(mock.pool).getOrder('103', '1'),
    { code: 'ORDER_NOT_FOUND' },
  )
})

test('admin order details preserve string IDs and number dynamic item, receipt, and history parameters', async () => {
  const mock = createAdminPool()
  const orderId = '9007199254740993'
  mock.state.orders.push(orderFixture(orderId, {
    item_count: '2',
    estimated_delivery_minimum_days: '2',
    estimated_delivery_maximum_days: 5,
  }))
  mock.state.orderItems.push(
    {
      order_id: orderId,
      product_name_snapshot: 'The Relaxed Tee',
      product_sku_snapshot: 'RL-TEE-001',
      variant_sku_snapshot: 'RL-TEE-OAT-S',
      size_snapshot: 'S',
      color_snapshot: 'Oat',
      unit_price: '100.00',
      quantity: '2',
      line_total: '200.00',
    },
    {
      order_id: orderId,
      product_name_snapshot: 'The Relaxed Tee',
      product_sku_snapshot: 'RL-TEE-001',
      variant_sku_snapshot: 'RL-TEE-OAT-M',
      size_snapshot: 'M',
      color_snapshot: 'Oat',
      unit_price: '100.00',
      quantity: '1',
      line_total: '100.00',
    },
  )
  mock.state.payments.push(
    {
      id: '9007199254740994',
      order_id: orderId,
      method: 'easypaisa',
      status: 'pending',
      amount: '450.00',
      transaction_reference: null,
      verified_at: null,
      created_at: '2026-11-24 10:01:00',
    },
    {
      id: '9007199254740995',
      order_id: orderId,
      method: 'cod',
      status: 'pending',
      amount: '450.00',
      transaction_reference: null,
      verified_at: null,
      created_at: '2026-11-24 10:02:00',
    },
  )
  mock.state.paymentReceipts.push({
    id: '9007199254740996',
    payment_id: '9007199254740994',
    content_type: 'image/jpeg',
    size_bytes: '5242880',
    uploaded_at: '2026-11-24 10:03:00',
  })
  mock.state.paymentHistory.push({
    id: '1',
    payment_id: '9007199254740994',
    previous_status: null,
    new_status: 'pending',
    transaction_reference: null,
    note: 'Awaiting payment.',
    created_at: '2026-11-24 10:01:00',
  })

  const service = createAdminOrdersService(mock.pool)
  const order = await service.getOrder(orderId, '1')
  assert.equal(order.id, orderId)
  assert.equal(order.itemCount, 2)
  assert.deepEqual(order.deliveryEstimate, { minimumDays: 2, maximumDays: 5 })
  assert.equal(order.items[0].quantity, 2)
  assert.equal(order.payments[0].id, '9007199254740995')
  assert.equal(order.payments[1].id, '9007199254740994')
  assert.equal(order.payments[1].receipts[0].id, '9007199254740996')
  assert.equal(order.payments[1].receipts[0].sizeBytes, 5242880)

  const itemCall = mock.state.calls.find(({ sql }) => sql.includes('FROM order_items'))
  const receiptCall = mock.state.calls.find(({ sql }) => sql.includes('FROM payment_receipts'))
  const paymentHistoryCall = mock.state.calls.find(({ sql }) => sql.includes('FROM payment_status_history'))
  assert.match(itemCall.sql, /order_id IN \(\$1\)/)
  assert.deepEqual(itemCall.values, [orderId])
  assert.match(receiptCall.sql, /payment_id IN \(\$1, \$2\)/)
  assert.deepEqual(receiptCall.values, ['9007199254740995', '9007199254740994'])
  assert.match(paymentHistoryCall.sql, /payment_id IN \(\$1, \$2\)/)
  assert.deepEqual(paymentHistoryCall.values, receiptCall.values)
})

test('admin order rejects unsafe database counts, quantities, delivery days, and receipt sizes', async (t) => {
  await t.test('order count', async () => {
    const mock = createAdminPool()
    mock.state.orderCountResult = '9007199254740992'
    const service = createAdminOrdersService(mock.pool)
    await assert.rejects(
      service.listOrders({ page: 1, limit: 20 }, '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })

  await t.test('item quantity', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('201'))
    mock.state.orderItems.push({
      order_id: '201',
      quantity: '9007199254740992',
    })
    const service = createAdminOrdersService(mock.pool)
    await assert.rejects(
      service.listOrders({ page: 1, limit: 20 }, '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })

  await t.test('correlated item count', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('205', { item_count: '9007199254740992' }))
    const service = createAdminOrdersService(mock.pool)
    await assert.rejects(
      service.listOrders({ page: 1, limit: 20 }, '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })

  await t.test('delivery estimate', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('202', {
      estimated_delivery_minimum_days: '9007199254740992',
    }))
    const service = createAdminOrdersService(mock.pool)
    await assert.rejects(
      service.getOrder('202', '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })

  await t.test('receipt size', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('203'))
    mock.state.payments.push({
      id: '301',
      order_id: '203',
      method: 'easypaisa',
      status: 'pending',
      amount: '450.00',
    })
    mock.state.paymentReceipts.push({
      id: '401',
      payment_id: '301',
      content_type: 'image/jpeg',
      size_bytes: '9007199254740992',
    })
    const service = createAdminOrdersService(mock.pool)
    await assert.rejects(
      service.getOrder('203', '1'),
      { code: 'NUMERIC_PRECISION_LIMIT' },
    )
  })
})

test('admin order status, cancellation inventory, wallet verification, notes, and rollback stay transactional', async (t) => {
  const admin = { id: '1', companyId: '1' }

  await t.test('cancellation restores inventory and records status, adjustment, and audit', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('301'))
    mock.state.orderItems.push({
      order_id: '301',
      product_variant_id: '501',
      quantity: '2',
      product_name_snapshot: 'The Relaxed Tee',
      product_sku_snapshot: 'RL-TEE-001',
      variant_sku_snapshot: 'RL-TEE-OAT-S',
      size_snapshot: 'S',
      color_snapshot: 'Oat',
      unit_price: '100.00',
      line_total: '200.00',
    })
    mock.state.inventory.set('501', 3)
    const service = createAdminOrdersService(mock.pool)
    const order = await service.updateStatus('301', 'cancelled', 'Customer request.', admin)

    assert.equal(order.status, 'cancelled')
    assert.equal(mock.state.inventory.get('501'), 5)
    assert.deepEqual(mock.state.adjustments[0], ['501', 2, '301', 'Cancelled order RL-301'])
    assert.equal(mock.state.orderHistory.length, 1)
    assert.equal(mock.state.orderHistory[0].new_status, 'cancelled')
    assert.equal(mock.state.audits.length, 1)
    assert.equal(mock.transactionCalls.commit, 1)
    assert.equal(mock.transactionCalls.rollback, 0)
    assert.equal(mock.transactionCalls.release, 1)
    const lockCall = mock.state.calls.find(({ sql }) => sql.includes('FOR UPDATE OF order_record'))
    assert.match(lockCall.sql, /order_record\.id = \$1 AND order_record\.company_id = \$2/)
  })

  await t.test('cancellation rejects unsafe and nonpositive item quantities and rolls back', async (t) => {
    const invalidQuantities = [
      ['above safe integer range', '9007199254740992'],
      ['zero', 0],
      ['negative', '-1'],
    ]

    for (const [label, quantity] of invalidQuantities) {
      await t.test(label, async () => {
        const mock = createAdminPool()
        const orderId = '310'
        const variantId = '510'
        mock.state.orders.push(orderFixture(orderId))
        mock.state.orderItems.push({
          order_id: orderId,
          product_variant_id: variantId,
          quantity,
        })
        mock.state.inventory.set(variantId, 7)
        const service = createAdminOrdersService(mock.pool)

        await assert.rejects(
          service.updateStatus(orderId, 'cancelled', null, admin),
          { code: 'NUMERIC_PRECISION_LIMIT' },
        )

        assert.equal(mock.state.orders[0].status, 'pending')
        assert.equal(mock.state.inventory.get(variantId), 7)
        assert.equal(mock.state.adjustments.length, 0)
        assert.equal(mock.state.orderHistory.length, 0)
        assert.equal(mock.transactionCalls.rollback, 1)
        assert.equal(mock.transactionCalls.commit, 0)
        assert.equal(mock.transactionCalls.release, 1)
        assert.equal(
          mock.state.calls.some(({ sql }) => sql.includes('UPDATE inventory SET quantity = quantity +')),
          false,
        )
      })
    }
  })

  await t.test('wallet orders require verified payment before processing', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('302', {
      status: 'confirmed',
      payment_method: 'easypaisa',
      payment_status: 'pending',
    }))
    const service = createAdminOrdersService(mock.pool)
    await assert.rejects(
      service.updateStatus('302', 'processing', null, admin),
      { code: 'PAYMENT_VERIFICATION_REQUIRED' },
    )
    assert.equal(mock.state.orders[0].status, 'confirmed')
    assert.equal(mock.transactionCalls.rollback, 1)
    assert.equal(mock.transactionCalls.release, 1)
  })

  await t.test('internal notes are audited and audit failures roll back every status write', async () => {
    const mock = createAdminPool()
    mock.state.orders.push(orderFixture('303'), orderFixture('304'))
    mock.state.orderItems.push({
      order_id: '304',
      product_variant_id: '504',
      quantity: '2',
    })
    mock.state.inventory.set('504', 3)
    const service = createAdminOrdersService(mock.pool)
    const notedOrder = await service.addInternalNote('303', 'Call before delivery.', admin)
    assert.equal(notedOrder.internalNotes[0].note, 'Call before delivery.')
    assert.match(mock.state.audits[0].sql, /'order\.internal_note\.added'/)
    assert.deepEqual(JSON.parse(mock.state.audits[0].values[3]), { length: 21 })

    mock.state.failOrderAudit = true
    await assert.rejects(
      service.updateStatus('304', 'cancelled', null, admin),
      /simulated order audit failure/,
    )
    assert.equal(mock.state.orders.find(({ id }) => id === '304').status, 'pending')
    assert.equal(mock.state.inventory.get('504'), 3)
    assert.equal(mock.state.adjustments.length, 0)
    assert.equal(mock.state.orderHistory.length, 0)
    assert.equal(mock.state.audits.length, 1)
    assert.equal(mock.transactionCalls.rollback, 1)
    assert.equal(mock.transactionCalls.release, 2)
  })
})
