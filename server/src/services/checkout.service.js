import { createHash, randomBytes } from 'node:crypto'
import { ApiError } from '../utils/ApiError.js'

const MAX_MONEY_CENTS = 999999999999n

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Checkout is temporarily unavailable.')
  }
  return pool
}

function safeDatabaseInteger(value, field, { minimum = 0 } = {}) {
  let integer
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    integer = value
  } else if (typeof value === 'bigint') {
    integer = value
  } else if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    integer = BigInt(value)
  } else {
    integer = null
  }
  if (
    integer === null ||
    integer < BigInt(minimum) ||
    integer < BigInt(Number.MIN_SAFE_INTEGER) ||
    integer > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new ApiError(
      500,
      'NUMERIC_PRECISION_LIMIT',
      `The ${field} value exceeds the supported numeric range.`,
    )
  }
  return typeof integer === 'number' ? integer : Number(integer)
}

function safeBoolean(value) {
  if (typeof value === 'boolean') return value
  if (value === 1) return true
  if (value === 0) return false
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === '1' || normalized === 'true' || normalized === 't') return true
    if (normalized === '0' || normalized === 'false' || normalized === 'f') return false
  }
  throw new ApiError(500, 'INVALID_DATABASE_BOOLEAN', 'The database returned an invalid boolean value.')
}

function toCents(value) {
  const [whole, fraction = ''] = String(value).split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

function toMoney(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function itemKey(productId, variantSku) {
  return `${productId}:${variantSku.toUpperCase()}`
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex')
}

function amountWithinDatabaseRange(value) {
  if (value < 0n || value > MAX_MONEY_CENTS) {
    throw new ApiError(400, 'ORDER_TOTAL_OUT_OF_RANGE', 'The order total is outside the supported range.')
  }
}

function itemLookup(items) {
  let parameterIndex = 2
  return {
    conditions: items.map((item) => {
      const productColumn = /^[1-9]\d*$/.test(item.productId) ? 'product.id' : 'product.slug'
      const productIndex = parameterIndex
      const skuIndex = parameterIndex + 1
      parameterIndex += 2
      return `(${productColumn} = $${productIndex} AND variant.sku = $${skuIndex})`
    }).join(' OR '),
    values: items.flatMap((item) => [item.productId, item.variantSku]),
  }
}

async function loadCurrentItems(executor, requestedItems, { lock = false, companyId } = {}) {
  const lookup = itemLookup(requestedItems)
  const [rows] = await executor.execute(
    `SELECT product.id AS product_id, product.name AS product_name,
            product.sku AS product_sku, product.slug AS product_slug, product.currency,
            product.price AS regular_price,
            product.sale_price, variant.id AS variant_id,
            variant.sku AS variant_sku, variant.size_label, variant.color_id,
            COALESCE(color.name, variant.color_name) AS color_name,
            inventory.quantity,
            (SELECT image.image_url
             FROM product_images image
             WHERE image.product_id = product.id
               AND (image.color_id = variant.color_id OR image.color_id IS NULL)
             ORDER BY (image.color_id = variant.color_id) DESC,
                      image.is_color_primary DESC,
                      image.color_sort_order ASC,
                      image.is_primary DESC, image.sort_order ASC, image.id ASC
             LIMIT 1) AS image_url
     FROM products product
     JOIN product_variants variant ON variant.product_id = product.id
     LEFT JOIN product_colors color
       ON color.id = variant.color_id
      AND color.product_id = variant.product_id
     JOIN inventory ON inventory.variant_id = variant.id
     LEFT JOIN categories category
       ON category.id = product.category_id
      AND category.company_id = product.company_id
     WHERE product.status = 'active'
       AND product.company_id = $1
       AND (product.category_id IS NULL OR category.is_active = TRUE)
       AND variant.is_active = TRUE
       AND (${lookup.conditions})
     ORDER BY variant.id ASC${lock ? ' FOR UPDATE OF product, variant, inventory' : ''}`,
    [companyId, ...lookup.values],
  )

  const byKey = new Map(rows.map((row) => [
    itemKey(row.product_id, row.variant_sku),
    row,
  ]))
  for (const row of rows) {
    byKey.set(itemKey(row.product_slug, row.variant_sku), row)
  }
  const result = []
  for (const requested of requestedItems) {
    const row = byKey.get(itemKey(requested.productId, requested.variantSku))
    if (!row) {
      throw new ApiError(
        409,
        'ITEM_UNAVAILABLE',
        'One or more products are no longer available. Review your cart and try again.',
      )
    }
    if (
      (requested.variantId && String(requested.variantId) !== String(row.variant_id)) ||
      (requested.colorId !== undefined &&
        String(requested.colorId ?? '') !== String(row.color_id ?? ''))
    ) {
      throw new ApiError(
        409,
        'VARIANT_SELECTION_MISMATCH',
        'The selected product colour or variant changed. Refresh the product and try again.',
      )
    }

    const available = safeDatabaseInteger(row.quantity, 'inventory quantity')
    if (requested.quantity > available) {
      throw new ApiError(
        409,
        'INSUFFICIENT_STOCK',
        `${row.product_name} (${row.color_name}, ${row.size_label}) has only ${available} available.`,
      )
    }

    const unitPrice = row.sale_price === null ? row.regular_price : row.sale_price
    result.push({
      productId: String(row.product_id),
      variantId: String(row.variant_id),
      colorId: row.color_id === null ? null : String(row.color_id),
      name: row.product_name,
      sku: row.product_sku,
      currency: row.currency,
      variantSku: row.variant_sku,
      size: row.size_label,
      color: row.color_name,
      image: row.image_url,
      stock: available,
      quantity: requested.quantity,
      notes: requested.notes,
      unitPrice: String(unitPrice),
      lineTotalCents: toCents(unitPrice) * BigInt(requested.quantity),
    })
  }
  return result
}

async function loadCoupon(executor, code, subtotalCents, { lock = false, companyId } = {}) {
  if (!code) return { coupon: null, discountCents: 0n }

  const [rows] = await executor.execute(
    `SELECT id, code, description, discount_type, discount_value,
            maximum_discount, minimum_order_amount, usage_limit
     FROM coupons
     WHERE company_id = $1 AND code = $2
       AND is_active = TRUE
       AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
       AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
     LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [companyId, code],
  )
  const coupon = rows[0]
  if (!coupon) {
    throw new ApiError(400, 'INVALID_COUPON', 'That coupon is invalid or no longer active.')
  }

  if (subtotalCents < toCents(coupon.minimum_order_amount)) {
    throw new ApiError(400, 'COUPON_MINIMUM_NOT_MET', 'Your order does not meet this coupon’s minimum spend.')
  }

  if (coupon.usage_limit !== null) {
    const [[usage]] = await executor.execute(
      'SELECT COUNT(*) AS used_count FROM coupon_redemptions WHERE coupon_id = $1',
      [coupon.id],
    )
    const usedCount = safeDatabaseInteger(usage?.used_count ?? 0, 'coupon redemption count')
    const usageLimit = safeDatabaseInteger(coupon.usage_limit, 'coupon usage limit')
    if (usedCount >= usageLimit) {
      throw new ApiError(400, 'COUPON_LIMIT_REACHED', 'That coupon has reached its usage limit.')
    }
  }

  let discountCents
  if (coupon.discount_type === 'percentage') {
    const percentageBasisPoints = toCents(coupon.discount_value)
    discountCents = (subtotalCents * percentageBasisPoints + 5000n) / 10000n
    if (coupon.maximum_discount !== null) {
      discountCents = discountCents < toCents(coupon.maximum_discount)
        ? discountCents
        : toCents(coupon.maximum_discount)
    }
  } else {
    discountCents = toCents(coupon.discount_value)
  }
  if (discountCents > subtotalCents) discountCents = subtotalCents
  return { coupon, discountCents }
}

async function loadShipping(executor, { city, region }, subtotalAfterDiscountCents, { lock = false, companyId } = {}) {
  const [settingsRows] = await executor.execute(
    `SELECT currency, default_shipping_fee, free_shipping_threshold,
            cash_on_delivery_enabled
     FROM shipping_settings
     WHERE company_id = $1${lock ? ' FOR UPDATE' : ''}`,
    [companyId],
  )
  let companyCurrency = 'PKR'
  if (!settingsRows[0]) {
    const [companyRows] = await executor.execute(
      'SELECT currency FROM companies WHERE id = $1 LIMIT 1',
      [companyId],
    )
    companyCurrency = companyRows[0]?.currency ?? companyCurrency
  }
  const settings = settingsRows[0] ?? {
    currency: companyCurrency,
    default_shipping_fee: '0.00',
    free_shipping_threshold: null,
    cash_on_delivery_enabled: 1,
  }
  const [rateRows] = await executor.execute(
    `SELECT rate.shipping_zone_id, rate.shipping_fee,
            rate.free_shipping_threshold, rate.minimum_delivery_days,
            rate.maximum_delivery_days
     FROM shipping_rates rate
     JOIN shipping_zones zone ON zone.id = rate.shipping_zone_id
     WHERE rate.is_active = TRUE
       AND zone.is_active = TRUE
       AND rate.company_id = $1
       AND zone.company_id = $2
       AND LOWER(TRIM(rate.city)) = LOWER(TRIM($3))
       AND (rate.area IS NULL OR LOWER(TRIM(rate.area)) = LOWER(TRIM($4)))
     ORDER BY CASE WHEN rate.area IS NULL THEN 1 ELSE 0 END, rate.id ASC
     LIMIT 1`,
    [companyId, companyId, city, region],
  )
  const rate = rateRows[0] ?? null
  const [paymentRows] = await executor.execute(
    `SELECT easypaisa_enabled, easypaisa_account_name,
            easypaisa_account_number, easypaisa_instructions,
            jazzcash_enabled, jazzcash_account_name,
            jazzcash_account_number, jazzcash_instructions
     FROM payment_settings
     WHERE company_id = $1${lock ? ' FOR UPDATE' : ''}`,
    [companyId],
  )
  const paymentSettings = paymentRows[0] ?? {}
  const fee = toCents(rate?.shipping_fee ?? settings.default_shipping_fee)
  const freeThreshold = rate?.free_shipping_threshold ?? settings.free_shipping_threshold
  const shippingCents = freeThreshold !== null &&
    subtotalAfterDiscountCents >= toCents(freeThreshold)
    ? 0n
    : fee

  return {
    currency: settings.currency,
    shippingZoneId: rate ? String(rate.shipping_zone_id) : null,
    shippingCents,
    cashOnDeliveryEnabled: safeBoolean(settings.cash_on_delivery_enabled),
    deliveryEstimate: rate && (
      rate.minimum_delivery_days !== null || rate.maximum_delivery_days !== null
    )
      ? {
          minimumDays: rate.minimum_delivery_days === null
            ? null
            : safeDatabaseInteger(rate.minimum_delivery_days, 'minimum delivery days'),
          maximumDays: rate.maximum_delivery_days === null
            ? null
            : safeDatabaseInteger(rate.maximum_delivery_days, 'maximum delivery days'),
        }
      : null,
    paymentOptions: [
      ...(safeBoolean(settings.cash_on_delivery_enabled)
        ? [{ method: 'cod', label: 'Cash on delivery' }]
        : []),
      ...['easypaisa', 'jazzcash'].flatMap((method) => {
        const prefix = method === 'easypaisa' ? 'easypaisa' : 'jazzcash'
        if (
          !safeBoolean(paymentSettings[`${prefix}_enabled`] ?? false) ||
          !paymentSettings[`${prefix}_account_name`] ||
          !paymentSettings[`${prefix}_account_number`]
        ) return []
        return [{
          method,
          label: method === 'easypaisa' ? 'Easypaisa' : 'JazzCash',
          accountName: paymentSettings[`${prefix}_account_name`],
          accountNumber: paymentSettings[`${prefix}_account_number`],
          instructions: paymentSettings[`${prefix}_instructions`],
        }]
      }),
    ],
  }
}

async function buildQuote(executor, request, { lock = false, companyId } = {}) {
  const items = await loadCurrentItems(executor, request.items, { lock, companyId })
  const subtotalCents = items.reduce((total, item) => total + item.lineTotalCents, 0n)
  amountWithinDatabaseRange(subtotalCents)

  const { coupon, discountCents } = await loadCoupon(
    executor,
    request.couponCode,
    subtotalCents,
    { lock, companyId },
  )
  const shipping = await loadShipping(
    executor,
    { city: request.delivery?.city ?? request.city, region: request.delivery?.region ?? request.region },
    subtotalCents - discountCents,
    { lock, companyId },
  )
  if (items.some((item) => item.currency !== shipping.currency)) {
    throw new ApiError(
      409,
      'ITEM_CURRENCY_UNSUPPORTED',
      'One or more products are not priced in this store’s currency.',
    )
  }
  const grandTotalCents = subtotalCents - discountCents + shipping.shippingCents
  amountWithinDatabaseRange(grandTotalCents)

  return {
    items,
    coupon,
    currency: shipping.currency,
    shippingZoneId: shipping.shippingZoneId,
    cashOnDeliveryEnabled: shipping.cashOnDeliveryEnabled,
    deliveryEstimate: shipping.deliveryEstimate,
    paymentOptions: shipping.paymentOptions,
    totals: {
      subtotal: toMoney(subtotalCents),
      discount: toMoney(discountCents),
      shipping: toMoney(shipping.shippingCents),
      total: toMoney(grandTotalCents),
    },
  }
}

function publicQuote(quote) {
  return {
    items: quote.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId,
      colorId: item.colorId,
      name: item.name,
      sku: item.sku,
      variantSku: item.variantSku,
      size: item.size,
      color: item.color,
      image: item.image,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: toMoney(item.lineTotalCents),
      available: item.stock >= item.quantity,
    })),
    coupon: quote.coupon
      ? { code: quote.coupon.code, description: quote.coupon.description }
      : null,
    currency: quote.currency,
    totals: quote.totals,
    deliveryEstimate: quote.deliveryEstimate,
    paymentOptions: quote.paymentOptions,
  }
}

async function findIdempotentOrder(executor, keyHash, requestHash, companyId) {
  const [rows] = await executor.execute(
    `SELECT checkout.request_hash, checkout.order_id
     FROM checkout_idempotency_keys checkout
     JOIN orders order_record ON order_record.id = checkout.order_id
     WHERE checkout.key_hash = $1 AND order_record.company_id = $2
     LIMIT 1`,
    [keyHash, companyId],
  )
  const previous = rows[0]
  if (!previous) return null
  if (previous.request_hash !== requestHash) {
    throw new ApiError(
      409,
      'IDEMPOTENCY_KEY_REUSED',
      'This checkout request was already submitted with different details. Track the existing order before retrying.',
    )
  }
  return String(previous.order_id)
}

async function readConfirmation(executor, orderId, companyId) {
  const [orderRows] = await executor.execute(
    `SELECT order_record.order_number, order_record.status, order_record.currency,
            order_record.customer_name, order_record.customer_phone,
            order_record.customer_email, order_record.delivery_country,
            order_record.delivery_city, order_record.delivery_area,
            order_record.delivery_address, order_record.delivery_instructions,
            order_record.estimated_delivery_minimum_days,
            order_record.estimated_delivery_maximum_days,
            order_record.items_subtotal, order_record.discount_total,
            order_record.shipping_total, order_record.grand_total,
            order_record.created_at, payment.method, payment.status AS payment_status
     FROM orders order_record
     JOIN payments payment ON payment.order_id = order_record.id
     WHERE order_record.id = $1 AND order_record.company_id = $2
     ORDER BY payment.id DESC
     LIMIT 1`,
    [orderId, companyId],
  )
  const order = orderRows[0]
  if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order was not found.')

  const [itemRows] = await executor.execute(
    `SELECT product_variant_id, color_id_snapshot,
            product_name_snapshot, product_sku_snapshot,
            variant_sku_snapshot, size_snapshot, color_snapshot,
            unit_price, quantity, line_total,
            COALESCE(order_item.product_image_snapshot, (SELECT image.image_url
             FROM product_images image
             WHERE image.product_id = order_item.product_id
               AND (image.color_id = order_item.color_id_snapshot OR image.color_id IS NULL)
             ORDER BY (image.color_id = order_item.color_id_snapshot) DESC,
                      image.is_color_primary DESC,
                      image.color_sort_order ASC,
                      image.is_primary DESC, image.sort_order ASC, image.id ASC
             LIMIT 1)) AS image_url
     FROM order_items order_item
     WHERE order_id = $1
     ORDER BY id ASC`,
    [orderId],
  )
  return {
    orderNumber: order.order_number,
    status: order.status,
    paymentMethod: order.method,
    paymentStatus: order.payment_status,
    currency: order.currency,
    totals: {
      subtotal: order.items_subtotal,
      discount: order.discount_total,
      shipping: order.shipping_total,
      total: order.grand_total,
    },
    customer: {
      name: order.customer_name,
      phone: order.customer_phone,
      email: order.customer_email,
    },
    delivery: {
      country: order.delivery_country,
      city: order.delivery_city,
      region: order.delivery_area,
      address: order.delivery_address,
      instructions: order.delivery_instructions,
    },
    deliveryEstimate: order.estimated_delivery_minimum_days === null &&
      order.estimated_delivery_maximum_days === null
      ? null
      : {
          minimumDays: order.estimated_delivery_minimum_days === null
            ? null
            : safeDatabaseInteger(
              order.estimated_delivery_minimum_days,
              'minimum delivery days',
            ),
          maximumDays: order.estimated_delivery_maximum_days === null
            ? null
            : safeDatabaseInteger(
              order.estimated_delivery_maximum_days,
              'maximum delivery days',
            ),
        },
    items: itemRows.map((item) => ({
      variantId: item.product_variant_id === null ? null : String(item.product_variant_id),
      colorId: item.color_id_snapshot === null ? null : String(item.color_id_snapshot),
      name: item.product_name_snapshot,
      sku: item.product_sku_snapshot,
      variantSku: item.variant_sku_snapshot,
      size: item.size_snapshot,
      color: item.color_snapshot,
      image: item.image_url,
      quantity: safeDatabaseInteger(item.quantity, 'order item quantity', { minimum: 1 }),
      unitPrice: item.unit_price,
      lineTotal: item.line_total,
    })),
    createdAt: order.created_at,
  }
}

function makeOrderNumber() {
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  return `RL-${day}-${randomBytes(10).toString('hex').toUpperCase()}`
}

export function createCheckoutService(pool) {
  return {
    async quote(request, companyId) {
      const database = requirePool(pool)
      return publicQuote(await buildQuote(database, request, { companyId }))
    },

    async createOrder(request, idempotencyKey, companyId) {
      const database = requirePool(pool)
      const keyHash = hash(`${companyId}:${idempotencyKey}`)
      const requestHash = hash(JSON.stringify({ request, companyId }))
      const existingOrderId = await findIdempotentOrder(database, keyHash, requestHash, companyId)
      if (existingOrderId) return readConfirmation(database, existingOrderId, companyId)

      const connection = await database.getConnection()
      let orderId
      try {
        await connection.beginTransaction()
        const replayOrderId = await findIdempotentOrder(connection, keyHash, requestHash, companyId)
        if (replayOrderId) {
          const confirmation = await readConfirmation(connection, replayOrderId, companyId)
          await connection.commit()
          return confirmation
        }
        const quote = await buildQuote(connection, request, { lock: true, companyId })
        if (!quote.paymentOptions.some((option) => option.method === request.paymentMethod)) {
          throw new ApiError(
            409,
            'PAYMENT_METHOD_UNAVAILABLE',
            'The selected payment method is not currently available.',
          )
        }

        const orderNumber = makeOrderNumber()
        const customerNotes = quote.items
          .filter((item) => item.notes)
          .map((item) => `${item.sku} (${item.color}, ${item.size}): ${item.notes}`)
          .join('\n') || null
        const [orderResult] = await connection.execute(
          `INSERT INTO orders
             (company_id, shipping_zone_id, order_number, customer_name, customer_phone,
              customer_email, delivery_country, delivery_address, delivery_city,
              delivery_area, delivery_instructions, estimated_delivery_minimum_days,
              estimated_delivery_maximum_days, status, currency,
              items_subtotal, shipping_total, discount_total, grand_total,
              customer_notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending', $14, $15, $16, $17, $18, $19)
           RETURNING id`,
          [
            companyId,
            quote.shippingZoneId,
            orderNumber,
            request.customer.name,
            request.customer.phone,
            request.customer.email,
            request.delivery.country,
            request.delivery.address,
            request.delivery.city,
            request.delivery.region,
            request.delivery.instructions || null,
            quote.deliveryEstimate?.minimumDays ?? null,
            quote.deliveryEstimate?.maximumDays ?? null,
            quote.currency,
            quote.totals.subtotal,
            quote.totals.shipping,
            quote.totals.discount,
            quote.totals.total,
            customerNotes,
          ],
        )
        orderId = String(orderResult.insertId)

        for (const item of quote.items) {
          await connection.execute(
            `INSERT INTO order_items
               (order_id, product_id, product_variant_id, product_name_snapshot,
                product_sku_snapshot, variant_sku_snapshot, size_snapshot,
                  color_snapshot, color_id_snapshot, product_image_snapshot,
                  unit_price, quantity, line_total)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              orderId,
              item.productId,
              item.variantId,
              item.name,
              item.sku,
              item.variantSku,
              item.size,
              item.color,
              item.colorId,
              item.image,
              item.unitPrice,
              item.quantity,
              toMoney(item.lineTotalCents),
            ],
          )
          const [stockResult] = await connection.execute(
            `UPDATE inventory
             SET quantity = quantity - $1
             WHERE variant_id = $2 AND quantity >= $3`,
            [item.quantity, item.variantId, item.quantity],
          )
          if (stockResult.affectedRows !== 1) {
            throw new ApiError(
              409,
              'INSUFFICIENT_STOCK',
              `${item.name} is no longer available in the requested quantity.`,
            )
          }
          await connection.execute(
            `INSERT INTO inventory_adjustments
               (variant_id, quantity_delta, reason, reference_type, reference_id, notes)
             VALUES ($1, $2, 'sale', 'order', $3, $4)`,
            [
              item.variantId,
              -item.quantity,
              orderId,
              `Order ${orderNumber}`,
            ],
          )
        }

        const [paymentResult] = await connection.execute(
          `INSERT INTO payments (order_id, method, status, amount)
           VALUES ($1, $2, 'pending', $3)
           RETURNING id`,
          [orderId, request.paymentMethod, quote.totals.total],
        )
        const paymentId = String(paymentResult.insertId)
        await connection.execute(
          `INSERT INTO payment_status_history
             (payment_id, previous_status, new_status, note)
           VALUES ($1, NULL, 'pending', 'Payment recorded at order placement.')`,
          [paymentId],
        )
        await connection.execute(
          `INSERT INTO order_status_history
             (order_id, previous_status, new_status, note)
           VALUES ($1, NULL, 'pending', 'Guest checkout order received.')`,
          [orderId],
        )
        if (quote.coupon) {
          await connection.execute(
            `INSERT INTO coupon_redemptions (coupon_id, order_id, discount_amount)
             VALUES ($1, $2, $3)`,
            [quote.coupon.id, orderId, quote.totals.discount],
          )
        }
        await connection.execute(
          `INSERT INTO checkout_idempotency_keys (key_hash, request_hash, order_id)
           VALUES ($1, $2, $3)`,
          [keyHash, requestHash, orderId],
        )

        const confirmation = await readConfirmation(connection, orderId, companyId)
        await connection.commit()
        return confirmation
      } catch (error) {
        await connection.rollback()
        if (['23505', 'INSUFFICIENT_STOCK', 'ITEM_UNAVAILABLE', 'COUPON_LIMIT_REACHED'].includes(error?.code)) {
          const duplicateOrderId = await findIdempotentOrder(
            database,
            keyHash,
            requestHash,
            companyId,
          )
          if (duplicateOrderId) return readConfirmation(database, duplicateOrderId, companyId)
        }
        throw error
      } finally {
        connection.release()
      }
    },
  }
}
