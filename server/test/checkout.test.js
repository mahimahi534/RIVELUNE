import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { createCheckoutService } from '../src/services/checkout.service.js'
import { createOrderTrackingService } from '../src/services/orderTracking.service.js'

const frontendOrigin = 'http://localhost:5173'
const requestBody = {
  items: [{
    productId: '7',
    variantId: '70',
    colorId: '13',
    variantSku: 'RL-TEE-OAT-S',
    quantity: 2,
    notes: 'Gift wrap, please',
  }],
  customer: { name: 'Amina Khan', phone: '03001234567', email: 'amina@example.test' },
  delivery: {
    country: 'PK',
    city: 'Lahore',
    region: 'Punjab',
    address: '12 Example Street, Model Town',
    instructions: 'Call on arrival',
  },
  couponCode: 'WELCOME10',
  paymentMethod: 'cod',
}

async function withServer(pool, callback) {
  const server = createServer(createApp({
    databaseHealthCheck: async () => true,
    databasePool: pool,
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

function commitCompetingCheckout(state, keyHash, requestHash, events) {
  events.push('begin')
  const orderId = '9001'
  const orderNumber = 'RL-20261129-COMPETING-CHECKOUT'
  state.orders.set(orderId, {
    id: orderId,
    company_id: '17',
    order_number: orderNumber,
    status: 'pending',
    currency: 'PKR',
    customer_name: requestBody.customer.name,
    customer_phone: requestBody.customer.phone,
    customer_email: requestBody.customer.email,
    delivery_country: requestBody.delivery.country,
    delivery_city: requestBody.delivery.city,
    delivery_area: requestBody.delivery.region,
    delivery_address: requestBody.delivery.address,
    delivery_instructions: requestBody.delivery.instructions,
    estimated_delivery_minimum_days: null,
    estimated_delivery_maximum_days: null,
    items_subtotal: '200.00',
    shipping_total: '250.00',
    discount_total: '20.00',
    grand_total: '430.00',
    shipping_zone_id: null,
    created_at: '2026-11-29T00:00:00.000Z',
  })
  state.items.push({
    order_id: orderId,
    product_id: '7',
    product_variant_id: '70',
    product_name_snapshot: 'The Relaxed Tee',
    product_sku_snapshot: 'RL-TEE-001',
    variant_sku_snapshot: 'RL-TEE-OAT-S',
    size_snapshot: 'S',
    color_snapshot: 'Oat',
    color_id_snapshot: '13',
    product_image_snapshot: 'https://images.example.test/tee-oat.jpg',
    unit_price: '100.00',
    quantity: '2',
    line_total: '200.00',
  })
  state.stock = 1
  state.adjustments.push(['70', -2, orderId, `Order ${orderNumber}`])
  state.payments.push({
    id: '9002',
    order_id: orderId,
    method: 'cod',
    status: 'pending',
    amount: '430.00',
  })
  state.paymentHistory.push({
    payment_id: '9002',
    previous_status: null,
    new_status: 'pending',
    transaction_reference: null,
    note: 'Payment recorded at order placement.',
  })
  state.history.push({
    order_id: orderId,
    new_status: 'pending',
    created_at: '2026-11-29T00:00:00.000Z',
  })
  state.redemptions.push(['3', orderId, '20.00'])
  state.idempotency.set(keyHash, { request_hash: requestHash, order_id: orderId })
  state.nextId = 9003
  events.push('commit')
}

function createCheckoutPool({
  stock = 3,
  coupon = true,
  paymentSettings = null,
  shippingRate = null,
  cashOnDeliveryEnabled = true,
  failOrderItemInsert = false,
  idempotencyRace = false,
  redemptionCount = 0,
} = {}) {
  const state = {
    stock,
    orders: new Map(),
    items: [],
    payments: [],
    paymentHistory: [],
    adjustments: [],
    history: [],
    redemptions: [],
    idempotency: new Map(),
    queries: [],
    nextId: 1,
  }
  const transactionEvents = []
  const competingTransactionEvents = []
  let queue = Promise.resolve()
  let raceInjected = false

  async function execute(sql, values = [], databaseState = state) {
    state.queries.push({ sql, values })
    if (sql.includes('FROM checkout_idempotency_keys')) {
      const row = databaseState.idempotency.get(values[0])
      return [row ? [{ request_hash: row.request_hash, order_id: row.order_id }] : [], []]
    }
    if (sql.includes('FROM products product')) {
      const rows = []
      for (let index = 1; index < values.length; index += 2) {
        if (
          ['7', 'the-relaxed-tee'].includes(values[index]) &&
          values[index + 1] === 'RL-TEE-OAT-S'
        ) {
          rows.push({
            product_id: '7',
            product_name: 'The Relaxed Tee',
            product_sku: 'RL-TEE-001',
            product_slug: 'the-relaxed-tee',
            currency: 'PKR',
            regular_price: '150.00',
            sale_price: '100.00',
            variant_id: '70',
            color_id: '13',
            variant_sku: 'RL-TEE-OAT-S',
            size_label: 'S',
            color_name: 'Oat',
            quantity: String(databaseState.stock),
            image_url: 'https://images.example.test/tee-oat.jpg',
          })
        }
      }
      return [rows, []]
    }
    if (sql.includes('FROM coupons')) {
      return coupon && values[1] === 'WELCOME10'
        ? [[{
            id: '3',
            code: 'WELCOME10',
            description: 'Ten percent off',
            discount_type: 'percentage',
            discount_value: '10.00',
            maximum_discount: null,
            minimum_order_amount: '0.00',
            usage_limit: '10',
          }], []]
        : [[], []]
    }
    if (sql.includes('SELECT COUNT(*) AS used_count')) {
      return [[{ used_count: String(redemptionCount + databaseState.redemptions.length) }], []]
    }
    if (sql.includes('FROM shipping_settings')) {
      return [[{
        currency: 'PKR',
        default_shipping_fee: '250.00',
        free_shipping_threshold: '1000.00',
        cash_on_delivery_enabled: cashOnDeliveryEnabled,
      }], []]
    }
    if (sql.includes('FROM shipping_rates')) return [shippingRate ? [shippingRate] : [], []]
    if (sql.includes('FROM payment_settings')) {
      return [paymentSettings ? [paymentSettings] : [], []]
    }
    if (sql.startsWith('INSERT INTO orders')) {
      const id = String(databaseState.nextId++)
      const [
        companyId,
        shippingZoneId, orderNumber, customerName, customerPhone, customerEmail,
        deliveryCountry, deliveryAddress, deliveryCity, deliveryArea,
        deliveryInstructions, estimatedMinimumDays, estimatedMaximumDays,
        currency, itemsSubtotal, shippingTotal,
        discountTotal, grandTotal, customerNotes,
      ] = values
      databaseState.orders.set(id, {
        id,
        company_id: companyId,
        order_number: orderNumber,
        status: 'pending',
        currency,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        delivery_country: deliveryCountry,
        delivery_city: deliveryCity,
        delivery_area: deliveryArea,
        delivery_address: deliveryAddress,
        delivery_instructions: deliveryInstructions,
        estimated_delivery_minimum_days: estimatedMinimumDays,
        estimated_delivery_maximum_days: estimatedMaximumDays,
        items_subtotal: itemsSubtotal,
        shipping_total: shippingTotal,
        discount_total: discountTotal,
        grand_total: grandTotal,
        customer_notes: customerNotes,
        shipping_zone_id: shippingZoneId,
        created_at: '2026-11-24 10:00:00',
      })
      return [{ insertId: id, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO order_items')) {
      if (failOrderItemInsert) throw new Error('order item insert failed')
      const [orderId, productId, variantId, name, sku, variantSku, size, color, colorId, image, price, quantity, total] = values
      databaseState.items.push({
        order_id: String(orderId),
        product_id: String(productId),
        product_variant_id: String(variantId),
        product_name_snapshot: name,
        product_sku_snapshot: sku,
        variant_sku_snapshot: variantSku,
        size_snapshot: size,
        color_snapshot: color,
        color_id_snapshot: colorId,
        product_image_snapshot: image,
        unit_price: price,
        quantity,
        line_total: total,
        image_url: 'https://images.example.test/tee-oat.jpg',
      })
      return [{ insertId: databaseState.items.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE inventory')) {
      const [quantity, variantId, minimum] = values
      if (variantId !== '70' || databaseState.stock < minimum) return [{ affectedRows: 0 }, []]
      databaseState.stock -= quantity
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO inventory_adjustments')) {
      databaseState.adjustments.push(values)
      return [{ insertId: databaseState.adjustments.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO payments')) {
      databaseState.payments.push({
        id: String(databaseState.payments.length + 1),
        order_id: String(values[0]),
        method: values[1],
        status: 'pending',
        amount: values[2],
      })
      return [{ insertId: databaseState.payments.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO payment_status_history')) {
      databaseState.paymentHistory.push({
        payment_id: String(values[0]),
        previous_status: sql.includes('VALUES ($1, NULL') ? null : values[1],
        new_status: sql.includes("VALUES ($1, NULL, 'pending'") ? 'pending' : values[2],
        transaction_reference: values.length === 4 ? values[2] : null,
        note: values.at(-1) ?? 'Payment recorded at order placement.',
      })
      return [{ insertId: databaseState.paymentHistory.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO order_status_history')) {
      databaseState.history.push({
        order_id: String(values[0]),
        new_status: 'pending',
        created_at: '2026-11-24 10:00:00',
      })
      return [{ insertId: databaseState.history.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO coupon_redemptions')) {
      databaseState.redemptions.push(values)
      return [{ insertId: databaseState.redemptions.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO checkout_idempotency_keys')) {
      if (idempotencyRace && !raceInjected) {
        raceInjected = true
        commitCompetingCheckout(
          state,
          values[0],
          idempotencyRace === 'mismatch' ? 'different-request-hash' : values[1],
          competingTransactionEvents,
        )
        throw Object.assign(new Error('duplicate key'), { code: '23505' })
      }
      if (databaseState.idempotency.has(values[0]) || state.idempotency.has(values[0])) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' })
      }
      databaseState.idempotency.set(values[0], {
        request_hash: values[1],
        order_id: String(values[2]),
      })
      return [{ affectedRows: 1 }, []]
    }
    if (
      sql.includes('FROM orders order_record') &&
      sql.includes('JOIN payments payment ON payment.order_id = order_record.id') &&
      sql.includes('WHERE order_record.id = $1')
    ) {
      const order = databaseState.orders.get(String(values[0]))
      if (!order) return [[], []]
      const payment = databaseState.payments.find((entry) => entry.order_id === order.id)
      return [[{
        ...order,
        payment_id: payment?.id,
        method: payment?.method,
        payment_status: payment?.status,
      }], []]
    }
    if (sql.includes('WHERE order_record.order_number = $1')) {
      const order = [...databaseState.orders.values()].find(
        (entry) => entry.order_number === values[0] &&
          entry.customer_phone === values[1] &&
          String(entry.company_id) === String(values[2]),
      )
      if (!order) return [[], []]
      const payment = databaseState.payments.find((entry) => entry.order_id === order.id)
      return [[{
        payment_id: payment?.id,
        order_number: order.order_number,
        status: order.status,
        currency: order.currency,
        items_subtotal: order.items_subtotal,
        discount_total: order.discount_total,
        shipping_total: order.shipping_total,
        grand_total: order.grand_total,
        delivery_city: order.delivery_city,
        estimated_delivery_minimum_days: order.estimated_delivery_minimum_days,
        estimated_delivery_maximum_days: order.estimated_delivery_maximum_days,
        created_at: order.created_at,
        method: payment?.method,
        payment_status: payment?.status,
      }], []]
    }
    if (sql.includes('FROM order_status_history')) {
      const order = [...databaseState.orders.values()].find(
        (entry) => entry.order_number === values[0] &&
          entry.customer_phone === values[1] &&
          String(entry.company_id) === String(values[2]),
      )
      return [databaseState.history.filter((entry) => entry.order_id === order?.id), []]
    }
    if (sql.includes('FROM payment_receipts')) return [[], []]
    if (sql.includes('FROM payment_status_history')) {
      return [databaseState.paymentHistory.filter((entry) => entry.payment_id === String(values[0])), []]
    }
    if (sql.includes('FROM order_items') && sql.includes('SELECT id FROM orders')) {
      const order = [...databaseState.orders.values()].find(
        (entry) => entry.order_number === values[0] &&
          entry.customer_phone === values[1] &&
          String(entry.company_id) === String(values[2]),
      )
      return [
        databaseState.items.filter((item) => item.order_id === order?.id).map((item) => ({
          product_name_snapshot: item.product_name_snapshot,
          product_sku_snapshot: item.product_sku_snapshot,
          variant_sku_snapshot: item.variant_sku_snapshot,
          size_snapshot: item.size_snapshot,
          color_snapshot: item.color_snapshot,
          quantity: String(item.quantity),
          unit_price: item.unit_price,
          line_total: item.line_total,
        })),
        [],
      ]
    }
    if (sql.includes('FROM order_items')) {
      const orderId = values[0]
      return [
        databaseState.items.filter((item) => item.order_id === String(orderId)).map((item) => ({
          product_variant_id: item.product_variant_id,
          color_id_snapshot: item.color_id_snapshot,
          product_image_snapshot: item.product_image_snapshot,
          product_name_snapshot: item.product_name_snapshot,
          product_sku_snapshot: item.product_sku_snapshot,
          variant_sku_snapshot: item.variant_sku_snapshot,
          size_snapshot: item.size_snapshot,
          color_snapshot: item.color_snapshot,
          unit_price: item.unit_price,
          quantity: String(item.quantity),
          line_total: item.line_total,
          image_url: item.color_snapshot === 'Oat'
            ? 'https://images.example.test/tee-oat.jpg'
            : 'https://images.example.test/tee.jpg',
        })),
        [],
      ]
    }
    throw new Error(`Unexpected checkout query: ${sql}`)
  }

  const pool = {
    state,
    transactionEvents,
    competingTransactionEvents,
    execute,
    query(sql, values = []) {
      return execute(sql, values)
    },
    async getConnection() {
      let releaseLock = null
      let transactionState = null
      return {
        execute(sql, values = []) {
          return execute(sql, values, transactionState ?? state)
        },
        async beginTransaction() {
          transactionEvents.push('begin')
          const previous = queue
          queue = new Promise((resolve) => { releaseLock = resolve })
          await previous
          transactionState = structuredClone(state)
        },
        async commit() {
          transactionEvents.push('commit')
          for (const key of Object.keys(transactionState ?? {})) {
            if (key !== 'queries') state[key] = transactionState[key]
          }
          transactionState = null
          releaseLock?.()
          releaseLock = null
        },
        async rollback() {
          transactionEvents.push('rollback')
          transactionState = null
          releaseLock?.()
          releaseLock = null
        },
        release() {
          transactionEvents.push('release')
        },
      }
    },
  }
  return pool
}

async function send(baseUrl, path, body, { key } = {}) {
  const headers = {
    Origin: frontendOrigin,
    'Content-Type': 'application/json',
  }
  if (key) headers['Idempotency-Key'] = key
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  return { response, body: await response.json() }
}

test('guest checkout quotes database prices and creates snapshots, payment, history, and stock adjustments', async () => {
  const mock = createCheckoutPool()
  await withServer(mock, async (baseUrl) => {
    const quote = await send(baseUrl, '/api/checkout/quote', {
      items: requestBody.items,
      city: 'Lahore',
      region: 'Punjab',
      couponCode: 'WELCOME10',
    })
    assert.equal(quote.response.status, 200)
    assert.deepEqual(quote.body.quote.totals, {
      subtotal: '200.00',
      discount: '20.00',
      shipping: '250.00',
      total: '430.00',
    })
    assert.equal(quote.body.quote.items[0].unitPrice, '100.00')

    const restoredCartQuote = await send(baseUrl, '/api/checkout/quote', {
      items: [{
        ...requestBody.items[0],
        productId: 'the-relaxed-tee',
        variantId: undefined,
        colorId: undefined,
      }],
      city: 'Lahore',
      region: 'Punjab',
      couponCode: 'WELCOME10',
    })
    assert.equal(restoredCartQuote.response.status, 200)
    assert.equal(restoredCartQuote.body.quote.items[0].productId, '7')

    const placed = await send(baseUrl, '/api/checkout/orders', requestBody, {
      key: '17cb1f34-1803-4f07-9741-c2468e5435c1',
    })
    assert.equal(placed.response.status, 201)
    assert.match(placed.body.order.orderNumber, /^RL-\d{8}-[A-F0-9]{20}$/)
    assert.equal(placed.body.order.customer.phone, '+923001234567')
    assert.equal(placed.body.order.delivery.country, 'PK')
    assert.equal(placed.body.order.items[0].sku, 'RL-TEE-001')
    assert.equal(placed.body.order.items[0].variantSku, 'RL-TEE-OAT-S')
    assert.equal(placed.body.order.items[0].color, 'Oat')
    assert.equal(placed.body.order.items[0].colorId, '13')
    assert.equal(placed.body.order.items[0].variantId, '70')
    assert.equal(placed.body.order.items[0].size, 'S')
    assert.equal(placed.body.order.items[0].image, 'https://images.example.test/tee-oat.jpg')
    assert.equal(placed.body.order.paymentMethod, 'cod')
    assert.equal(placed.body.order.paymentStatus, 'pending')
    assert.deepEqual(placed.body.order.totals, quote.body.quote.totals)
  })

  assert.equal(mock.state.orders.size, 1)
  assert.equal(mock.state.items.length, 1)
  assert.equal(mock.state.items[0].color_snapshot, 'Oat')
  assert.equal(mock.state.items[0].color_id_snapshot, '13')
  assert.equal(mock.state.items[0].product_image_snapshot, 'https://images.example.test/tee-oat.jpg')
  assert.equal(mock.state.items[0].size_snapshot, 'S')
  assert.equal(mock.state.stock, 1)
  assert.equal(mock.state.adjustments[0][1], -2)
  assert.equal(mock.state.payments[0].status, 'pending')
  assert.equal(mock.state.history[0].new_status, 'pending')
  assert.equal(mock.state.redemptions.length, 1)
  assert.ok(mock.state.queries.every(({ sql }) => !sql.includes('RL-TEE-OAT-S')))
  assert.ok(mock.state.queries.some(({ sql }) =>
    sql.includes('image.color_id = variant.color_id'),
  ))
  assert.ok(mock.state.queries.some(({ sql }) =>
    sql.includes('image.color_id = order_item.color_id_snapshot'),
  ))
  const productQuery = mock.state.queries.find(({ sql }) =>
    sql.includes('FROM products product') && sql.includes('FOR UPDATE OF'),
  )
  assert.match(productQuery.sql, /product\.company_id = \$1/)
  assert.match(productQuery.sql, /product\.id = \$2 AND variant\.sku = \$3/)
  assert.match(productQuery.sql, /FOR UPDATE OF product, variant, inventory/)
  assert.match(productQuery.sql, /color\.product_id = variant\.product_id/)
  assert.ok(mock.state.queries.some(({ sql, values }) =>
    sql.includes('UPDATE inventory') &&
    /SET quantity = quantity - \$1/.test(sql) &&
    /quantity >= \$3/.test(sql) &&
    values.length === 3,
  ))
  assert.match(
    mock.state.queries.find(({ sql }) => sql.startsWith('INSERT INTO orders')).sql,
    /RETURNING id/,
  )
  assert.match(
    mock.state.queries.find(({ sql }) => sql.startsWith('INSERT INTO payments')).sql,
    /RETURNING id/,
  )
})

test('checkout supports enabled wallet methods and leaves wallet payments pending', async () => {
  for (const [method, prefix] of [
    ['easypaisa', 'easypaisa'],
    ['jazzcash', 'jazzcash'],
  ]) {
    const mock = createCheckoutPool({
      paymentSettings: {
        [`${prefix}_enabled`]: true,
        [`${prefix}_account_name`]: `${method} test account`,
        [`${prefix}_account_number`]: '03001234567',
        [`${prefix}_instructions`]: 'Transfer the exact order amount.',
      },
    })
    await withServer(mock, async (baseUrl) => {
      const quote = await send(baseUrl, '/api/checkout/quote', {
        items: requestBody.items,
        city: requestBody.delivery.city,
        region: requestBody.delivery.region,
      })
      assert.equal(quote.response.status, 200)
      assert.ok(quote.body.quote.paymentOptions.some((option) => option.method === method))
      assert.equal(quote.body.quote.paymentOptions.find((option) => option.method === method).accountNumber, '03001234567')

      const placed = await send(
        baseUrl,
        '/api/checkout/orders',
        { ...requestBody, paymentMethod: method },
        { key: method === 'easypaisa'
          ? '17cb1f34-1803-4f07-9741-c2468e5435d1'
          : '17cb1f34-1803-4f07-9741-c2468e5435d2' },
      )
      assert.equal(placed.response.status, 201)
      assert.equal(placed.body.order.paymentMethod, method)
      assert.equal(placed.body.order.paymentStatus, 'pending')
      assert.equal(mock.state.payments[0].status, 'pending')
    })
  }
})

test('checkout rejects a disabled wallet method and returns configured delivery estimates', async () => {
  const mock = createCheckoutPool({
    paymentSettings: {
      easypaisa_enabled: false,
      jazzcash_enabled: false,
    },
    cashOnDeliveryEnabled: false,
    shippingRate: {
      shipping_zone_id: '4',
      shipping_fee: '500.00',
      free_shipping_threshold: '1000.00',
      minimum_delivery_days: 2,
      maximum_delivery_days: 4,
    },
  })
  await withServer(mock, async (baseUrl) => {
    const quote = await send(baseUrl, '/api/checkout/quote', {
      items: requestBody.items,
      city: requestBody.delivery.city,
      region: requestBody.delivery.region,
    })
    assert.deepEqual(quote.body.quote.deliveryEstimate, { minimumDays: 2, maximumDays: 4 })
    assert.equal(quote.body.quote.totals.shipping, '500.00')
    assert.equal(quote.body.quote.paymentOptions.some((option) => option.method === 'cod'), false)
    assert.equal(quote.body.quote.paymentOptions.some((option) => option.method === 'easypaisa'), false)

    const rejected = await send(
      baseUrl,
      '/api/checkout/orders',
      { ...requestBody, paymentMethod: 'easypaisa' },
      { key: '17cb1f34-1803-4f07-9741-c2468e5435d3' },
    )
    assert.equal(rejected.response.status, 409)
    assert.equal(rejected.body.error.code, 'PAYMENT_METHOD_UNAVAILABLE')
    assert.equal(mock.state.orders.size, 0)
  })
})

test('guest checkout rejects missing fields, invalid phones, and client-supplied prices', async () => {
  const mock = createCheckoutPool()
  await withServer(mock, async (baseUrl) => {
    const invalidPhone = await send(
      baseUrl,
      '/api/checkout/orders',
      { ...requestBody, customer: { ...requestBody.customer, phone: 'call me maybe' } },
      { key: '17cb1f34-1803-4f07-9741-c2468e5435c2' },
    )
    assert.equal(invalidPhone.response.status, 400)

    const missingAddress = await send(
      baseUrl,
      '/api/checkout/orders',
      { ...requestBody, delivery: { ...requestBody.delivery, address: '' } },
      { key: '17cb1f34-1803-4f07-9741-c2468e5435c3' },
    )
    assert.equal(missingAddress.response.status, 400)

    const forgedPrice = await send(
      baseUrl,
      '/api/checkout/orders',
      { ...requestBody, items: [{ ...requestBody.items[0], unitPrice: 1 }] },
      { key: '17cb1f34-1803-4f07-9741-c2468e5435c4' },
    )
    assert.equal(forgedPrice.response.status, 400)
    assert.equal(mock.state.orders.size, 0)
  })
})

test('checkout rejects a client-selected colour or variant ID that does not match the SKU', async () => {
  const mock = createCheckoutPool()
  await withServer(mock, async (baseUrl) => {
    const mismatch = await send(
      baseUrl,
      '/api/checkout/orders',
      {
        ...requestBody,
        items: [{ ...requestBody.items[0], colorId: '14' }],
      },
      { key: '17cb1f34-1803-4f07-9741-c2468e5436c8' },
    )
    assert.equal(mismatch.response.status, 409)
    assert.equal(mismatch.body.error.code, 'VARIANT_SELECTION_MISMATCH')
    assert.equal(mock.state.orders.size, 0)
    assert.equal(mock.state.stock, 3)
  })
})

test('checkout preserves inventory on insufficient stock and duplicate submission', async () => {
  const mock = createCheckoutPool({ stock: 1 })
  await withServer(mock, async (baseUrl) => {
    const key = '17cb1f34-1803-4f07-9741-c2468e5435c5'
    const first = await send(baseUrl, '/api/checkout/orders', requestBody, { key })
    assert.equal(first.response.status, 409)
    assert.equal(first.body.error.code, 'INSUFFICIENT_STOCK')
    assert.equal(mock.state.stock, 1)
    assert.equal(mock.state.orders.size, 0)
  })

  const duplicateMock = createCheckoutPool()
  await withServer(duplicateMock, async (baseUrl) => {
    const key = '17cb1f34-1803-4f07-9741-c2468e5436c5'
    const first = await send(baseUrl, '/api/checkout/orders', requestBody, { key })
    const duplicate = await send(baseUrl, '/api/checkout/orders', requestBody, { key })
    assert.equal(first.response.status, 201)
    assert.equal(duplicate.response.status, 201)
    assert.equal(duplicate.body.order.orderNumber, first.body.order.orderNumber)
    assert.equal(duplicateMock.state.orders.size, 1)
    assert.equal(duplicateMock.state.stock, 1)
  })
})

test('concurrent guest checkouts cannot oversell the same variant', async () => {
  const mock = createCheckoutPool({ stock: 3 })
  const twoItems = {
    ...requestBody,
    items: [{ ...requestBody.items[0], quantity: 2 }],
    couponCode: undefined,
  }
  await withServer(mock, async (baseUrl) => {
    const [first, second] = await Promise.all([
      send(baseUrl, '/api/checkout/orders', twoItems, {
        key: '17cb1f34-1803-4f07-9741-c2468e5436c6',
      }),
      send(baseUrl, '/api/checkout/orders', twoItems, {
        key: '17cb1f34-1803-4f07-9741-c2468e5436c7',
      }),
    ])
    assert.deepEqual([first.response.status, second.response.status].sort(), [201, 409])
  })
  assert.equal(mock.state.stock, 1)
  assert.equal(mock.state.orders.size, 1)
})

test('concurrent duplicate submissions with one key return the same order', async () => {
  const mock = createCheckoutPool({ stock: 1 })
  const body = {
    ...requestBody,
    items: [{ ...requestBody.items[0], quantity: 1 }],
    couponCode: undefined,
  }
  await withServer(mock, async (baseUrl) => {
    const key = '17cb1f34-1803-4f07-9741-c2468e5436c9'
    const [first, second] = await Promise.all([
      send(baseUrl, '/api/checkout/orders', body, { key }),
      send(baseUrl, '/api/checkout/orders', body, { key }),
    ])
    assert.equal(first.response.status, 201)
    assert.equal(second.response.status, 201)
    assert.equal(first.body.order.orderNumber, second.body.order.orderNumber)
  })
  assert.equal(mock.state.orders.size, 1)
  assert.equal(mock.state.stock, 0)
})

test('order tracking verifies both identifiers and returns no delivery address or phone', async () => {
  const mock = createCheckoutPool()
  await withServer(mock, async (baseUrl) => {
    const placed = await send(baseUrl, '/api/checkout/orders', requestBody, {
      key: '17cb1f34-1803-4f07-9741-c2468e5436c8',
    })
    const orderNumber = placed.body.order.orderNumber
    const storedOrder = [...mock.state.orders.values()][0]
    storedOrder.estimated_delivery_minimum_days = '2'
    storedOrder.estimated_delivery_maximum_days = '4'
    storedOrder.company_id = '18'
    const otherCompany = await send(baseUrl, '/api/orders/track', { orderNumber, phone: '03001234567' })
    assert.equal(otherCompany.response.status, 404)
    storedOrder.company_id = '1'
    const queryStart = mock.state.queries.length
    const tracked = await send(baseUrl, '/api/orders/track', { orderNumber, phone: '03001234567' })
    assert.equal(tracked.response.status, 200)
    assert.equal(tracked.body.order.status, 'pending')
    assert.equal(tracked.body.order.history[0].status, 'pending')
    assert.deepEqual(tracked.body.order.deliveryEstimate, { minimumDays: 2, maximumDays: 4 })
    assert.equal(tracked.body.order.items[0].quantity, 2)
    assert.equal(JSON.stringify(tracked.body).includes('12 Example Street'), false)
    assert.equal(JSON.stringify(tracked.body).includes('+923001234567'), false)

    const trackingQueries = mock.state.queries.slice(queryStart).filter(({ sql }) =>
      /FROM (orders order_record|payment_receipts|payment_status_history|payment_settings|order_status_history|order_items)/.test(sql),
    )
    assert.equal(trackingQueries.length, 6)
    const [orderLookup, receiptLookup, paymentHistoryLookup, settingsLookup, historyLookup, itemLookup] =
      trackingQueries
    assert.match(orderLookup.sql, /order_record\.order_number = \$1/)
    assert.match(orderLookup.sql, /order_record\.customer_phone = \$2/)
    assert.match(orderLookup.sql, /order_record\.company_id = \$3/)
    assert.deepEqual(orderLookup.values, [orderNumber, '+923001234567', '1'])
    assert.deepEqual(receiptLookup.values, ['1'])
    assert.deepEqual(paymentHistoryLookup.values, ['1'])
    assert.deepEqual(settingsLookup.values, ['1'])
    for (const lookup of [historyLookup, itemLookup]) {
      assert.match(lookup.sql, /order_number = \$1 AND customer_phone = \$2 AND company_id = \$3/)
      assert.deepEqual(lookup.values, [orderNumber, '+923001234567', '1'])
    }

    const mismatch = await send(baseUrl, '/api/orders/track', { orderNumber, phone: '03009999999' })
    assert.equal(mismatch.response.status, 404)
    assert.equal(mismatch.body.error.message, 'No order matched those details.')
  })
})

function createOrderTrackingPool({ minimumDays = null, maximumDays = null, quantity = '2' } = {}) {
  const calls = []
  const order = {
    order_number: 'RL-20261129-TRACKING',
    status: 'failed',
    currency: 'PKR',
    items_subtotal: '200.00',
    discount_total: '0.00',
    shipping_total: '250.00',
    grand_total: '450.00',
    delivery_city: 'Lahore',
    estimated_delivery_minimum_days: minimumDays,
    estimated_delivery_maximum_days: maximumDays,
    created_at: '2026-11-29T00:00:00.000Z',
    payment_id: '9007199254740993',
    method: 'easypaisa',
    payment_status: 'failed',
  }
  const pool = {
    calls,
    async query(sql, values) {
      calls.push({ sql, values })
      if (sql.includes('FROM orders order_record')) return [[order], []]
      if (sql.includes('FROM payment_receipts')) return [[{ id: '9007199254740994' }], []]
      if (sql.includes('FROM payment_status_history')) return [[{ note: 'Receipt was unreadable.' }], []]
      if (sql.includes('FROM payment_settings')) {
        return [[{
          easypaisa_enabled: true,
          easypaisa_account_name: 'RIVELUNE',
          easypaisa_account_number: '03001234567',
          easypaisa_instructions: 'Include your order number.',
        }], []]
      }
      if (sql.includes('FROM order_status_history')) {
        return [[{ new_status: 'failed', created_at: '2026-11-29T00:01:00.000Z' }], []]
      }
      if (sql.includes('FROM order_items')) {
        return [[{
          product_name_snapshot: 'The Relaxed Tee',
          product_sku_snapshot: 'RL-TEE-001',
          variant_sku_snapshot: 'RL-TEE-OAT-S',
          size_snapshot: 'S',
          color_snapshot: 'Oat',
          quantity,
          unit_price: '100.00',
          line_total: '200.00',
        }], []]
      }
      throw new Error(`Unexpected order tracking query: ${sql}`)
    },
  }
  return pool
}

test('order tracking binds PostgreSQL parameters and safely maps database integers', async () => {
  const pool = createOrderTrackingPool({ minimumDays: '2', maximumDays: 4, quantity: '2' })
  const service = createOrderTrackingService(pool)
  const order = await service.track({
    orderNumber: 'RL-20261129-TRACKING',
    phone: '+923001234567',
  }, '17')

  assert.equal(order.paymentSubmitted, true)
  assert.equal(order.canSubmitPaymentProof, true)
  assert.equal(order.paymentRejectionReason, 'Receipt was unreadable.')
  assert.deepEqual(order.paymentOption, {
    accountName: 'RIVELUNE',
    accountNumber: '03001234567',
    instructions: 'Include your order number.',
  })
  assert.deepEqual(order.deliveryEstimate, { minimumDays: 2, maximumDays: 4 })
  assert.equal(order.items[0].quantity, 2)
  assert.equal(order.items[0].unitPrice, '100.00')

  assert.equal(pool.calls.length, 6)
  const [orderLookup, receiptLookup, paymentHistoryLookup, settingsLookup, historyLookup, itemLookup] =
    pool.calls
  assert.match(orderLookup.sql, /order_record\.order_number = \$1/)
  assert.match(orderLookup.sql, /order_record\.customer_phone = \$2/)
  assert.match(orderLookup.sql, /order_record\.company_id = \$3/)
  assert.deepEqual(orderLookup.values, [
    'RL-20261129-TRACKING',
    '+923001234567',
    '17',
  ])
  assert.deepEqual(receiptLookup.values, ['9007199254740993'])
  assert.deepEqual(paymentHistoryLookup.values, ['9007199254740993'])
  assert.deepEqual(settingsLookup.values, ['17'])
  for (const lookup of [historyLookup, itemLookup]) {
    assert.match(lookup.sql, /order_number = \$1 AND customer_phone = \$2 AND company_id = \$3/)
    assert.deepEqual(lookup.values, [
      'RL-20261129-TRACKING',
      '+923001234567',
      '17',
    ])
  }
  assert.ok(pool.calls.every(({ sql }) => !sql.includes('?')))
})

test('order tracking rejects unsafe or invalid delivery estimates and item quantities', async (t) => {
  const invalidCases = [
    ['unsafe minimum delivery estimate', { minimumDays: '9007199254740992' }],
    ['fractional delivery estimate', { minimumDays: '1.5' }],
    ['negative delivery estimate', { minimumDays: '-1' }],
    ['unsafe item quantity', { quantity: '9007199254740992' }],
    ['fractional item quantity', { quantity: '1.5' }],
    ['zero item quantity', { quantity: '0' }],
    ['negative item quantity', { quantity: '-1' }],
    ['invalid item quantity', { quantity: 'not-an-integer' }],
  ]

  for (const [label, options] of invalidCases) {
    await t.test(label, async () => {
      const service = createOrderTrackingService(createOrderTrackingPool(options))
      await assert.rejects(
        service.track({
          orderNumber: 'RL-20261129-TRACKING',
          phone: '+923001234567',
        }, '17'),
        { code: 'NUMERIC_PRECISION_LIMIT' },
      )
    })
  }
})

test('order tracking rate limits repeated verification attempts', async () => {
  const mock = createCheckoutPool()
  await withServer(mock, async (baseUrl) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await send(baseUrl, '/api/orders/track', {
        orderNumber: 'RL-20261124-NOTFOUND',
        phone: '03001234567',
      })
      assert.equal(result.response.status, 404)
    }
    const limited = await send(baseUrl, '/api/orders/track', {
      orderNumber: 'RL-20261124-NOTFOUND',
      phone: '03001234567',
    })
    assert.equal(limited.response.status, 429)
    assert.equal(limited.body.error.code, 'TRACKING_RATE_LIMITED')
  })
})

test('checkout lookup numbers ID and slug parameters after tenant scope', async () => {
  const mock = createCheckoutPool()
  const service = createCheckoutService(mock)
  await service.quote({
    ...requestBody,
    items: [
      requestBody.items[0],
      {
        ...requestBody.items[0],
        productId: 'the-relaxed-tee',
        variantId: undefined,
        colorId: undefined,
      },
    ],
  }, '23')

  const lookup = mock.state.queries.find(({ sql }) => sql.includes('FROM products product'))
  assert.match(lookup.sql, /product\.company_id = \$1/)
  assert.match(lookup.sql, /product\.id = \$2 AND variant\.sku = \$3/)
  assert.match(lookup.sql, /product\.slug = \$4 AND variant\.sku = \$5/)
  assert.deepEqual(lookup.values, [
    '23',
    '7',
    'RL-TEE-OAT-S',
    'the-relaxed-tee',
    'RL-TEE-OAT-S',
  ])
})

test('checkout rejects unsafe database quantities and coupon counts without rounding', async () => {
  const unsafeStock = createCheckoutPool({ stock: '9007199254740992' })
  await assert.rejects(
    createCheckoutService(unsafeStock).quote(requestBody, '23'),
    (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
  )

  const unsafeRedemptionCount = createCheckoutPool({ redemptionCount: '9007199254740992' })
  await assert.rejects(
    createCheckoutService(unsafeRedemptionCount).quote(requestBody, '23'),
    (error) => error.code === 'NUMERIC_PRECISION_LIMIT',
  )
})

test('checkout rejects unsupported database boolean values', async () => {
  for (const cashOnDeliveryEnabled of [2, -1, 'yes', 'enabled']) {
    const mock = createCheckoutPool({ cashOnDeliveryEnabled })
    await assert.rejects(
      createCheckoutService(mock).quote(requestBody, '23'),
      (error) => error.code === 'INVALID_DATABASE_BOOLEAN',
      String(cashOnDeliveryEnabled),
    )
  }
})

test('checkout rolls back the complete order when an order item insert fails', async () => {
  const mock = createCheckoutPool({ failOrderItemInsert: true })
  await assert.rejects(
    createCheckoutService(mock).createOrder(
      requestBody,
      '17cb1f34-1803-4f07-9741-c2468e5436d0',
      '23',
    ),
    /order item insert failed/,
  )
  assert.equal(mock.state.orders.size, 0)
  assert.equal(mock.state.stock, 3)
  assert.equal(mock.state.items.length, 0)
  assert.deepEqual(mock.transactionEvents, ['begin', 'rollback', 'release'])
})

test('PostgreSQL unique violation recovers only a matching idempotent order', async () => {
  const matchingRace = createCheckoutPool({ idempotencyRace: true })
  const key = '17cb1f34-1803-4f07-9741-c2468e5436d1'
  const matching = await createCheckoutService(matchingRace).createOrder(requestBody, key, '23')
  assert.equal(matching.orderNumber, 'RL-20261129-COMPETING-CHECKOUT')
  assert.equal(matching.items.length, 1)
  assert.equal(matching.items[0].quantity, 2)
  assertCommittedCompetingCheckout(matchingRace)
  assert.equal(
    [...matchingRace.state.idempotency.values()][0].request_hash,
    matchingRace.state.queries.find(({ sql }) =>
      sql.startsWith('INSERT INTO checkout_idempotency_keys'),
    ).values[1],
  )
  assert.deepEqual(matchingRace.transactionEvents, ['begin', 'rollback', 'release'])
  assert.deepEqual(matchingRace.competingTransactionEvents, ['begin', 'commit'])

  const mismatchRace = createCheckoutPool({ idempotencyRace: 'mismatch' })
  await assert.rejects(
    createCheckoutService(mismatchRace).createOrder({
      ...requestBody,
      customer: { ...requestBody.customer, name: 'Different name' },
    }, key, '23'),
    (error) => error.code === 'IDEMPOTENCY_KEY_REUSED',
  )
  assertCommittedCompetingCheckout(mismatchRace)
  assert.equal(
    [...mismatchRace.state.idempotency.values()][0].request_hash,
    'different-request-hash',
  )
  assert.deepEqual(mismatchRace.transactionEvents, ['begin', 'rollback', 'release'])
  assert.deepEqual(mismatchRace.competingTransactionEvents, ['begin', 'commit'])
})

function assertCommittedCompetingCheckout(mock) {
  const { state } = mock
  assert.deepEqual([...state.orders.keys()], ['9001'])
  assert.equal(state.orders.get('9001').order_number, 'RL-20261129-COMPETING-CHECKOUT')
  assert.equal(state.orders.has('1'), false)
  assert.deepEqual(state.items.map((item) => item.order_id), ['9001'])
  assert.deepEqual(state.payments.map((payment) => payment.order_id), ['9001'])
  assert.equal(state.payments.length, 1)
  assert.equal(state.stock, 1)
  assert.equal(state.adjustments.length, 1)
  assert.equal(state.adjustments[0][1], -2)
  assert.equal(state.adjustments[0][2], '9001')
  assert.equal(state.idempotency.size, 1)
  assert.equal([...state.idempotency.values()][0].order_id, '9001')
  assert.equal(state.redemptions.length, 1)
  assert.equal(state.paymentHistory.length, 1)
  assert.equal(state.paymentHistory[0].payment_id, '9002')
  assert.equal(state.paymentHistory[0].new_status, 'pending')
  assert.equal(state.history.length, 1)
  assert.equal(state.history[0].order_id, '9001')
}

test('sequential idempotency key reuse with a different request remains a conflict', async () => {
  const mock = createCheckoutPool()
  const service = createCheckoutService(mock)
  const key = '17cb1f34-1803-4f07-9741-c2468e5436d2'
  await service.createOrder(requestBody, key, '23')
  await assert.rejects(
    service.createOrder({
      ...requestBody,
      customer: { ...requestBody.customer, name: 'Different name' },
    }, key, '23'),
    (error) => error.code === 'IDEMPOTENCY_KEY_REUSED',
  )
})
