import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createApp } from '../src/app.js'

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

function createCheckoutPool({
  stock = 3,
  coupon = true,
  paymentSettings = null,
  shippingRate = null,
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
  let queue = Promise.resolve()

  async function execute(sql, values = []) {
    state.queries.push({ sql, values })
    if (sql.includes('FROM checkout_idempotency_keys')) {
      const row = state.idempotency.get(values[0])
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
            quantity: state.stock,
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
            usage_limit: 10,
          }], []]
        : [[], []]
    }
    if (sql.includes('SELECT COUNT(*) AS used_count')) {
      return [[{ used_count: state.redemptions.length }], []]
    }
    if (sql.includes('FROM shipping_settings')) {
      return [[{
        currency: 'PKR',
        default_shipping_fee: '250.00',
        free_shipping_threshold: '1000.00',
        cash_on_delivery_enabled: 1,
      }], []]
    }
    if (sql.includes('FROM shipping_rates')) return [shippingRate ? [shippingRate] : [], []]
    if (sql.includes('FROM payment_settings')) {
      return [paymentSettings ? [paymentSettings] : [], []]
    }
    if (sql.startsWith('INSERT INTO orders')) {
      const id = String(state.nextId++)
      const [
        _companyId,
        shippingZoneId, orderNumber, customerName, customerPhone, customerEmail,
        deliveryCountry, deliveryAddress, deliveryCity, deliveryArea,
        deliveryInstructions, estimatedMinimumDays, estimatedMaximumDays,
        currency, itemsSubtotal, shippingTotal,
        discountTotal, grandTotal, customerNotes,
      ] = values
      state.orders.set(id, {
        id,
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
      const [orderId, productId, variantId, name, sku, variantSku, size, color, colorId, image, price, quantity, total] = values
      state.items.push({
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
      return [{ insertId: state.items.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE inventory')) {
      const [quantity, variantId, minimum] = values
      if (variantId !== '70' || state.stock < minimum) return [{ affectedRows: 0 }, []]
      state.stock -= quantity
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO inventory_adjustments')) {
      state.adjustments.push(values)
      return [{ insertId: state.adjustments.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO payments')) {
      state.payments.push({
        id: String(state.payments.length + 1),
        order_id: String(values[0]),
        method: values[1],
        status: 'pending',
        amount: values[2],
      })
      return [{ insertId: state.payments.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO payment_status_history')) {
      state.paymentHistory.push({
        payment_id: String(values[0]),
        previous_status: sql.includes('VALUES (?, NULL') ? null : values[1],
        new_status: sql.includes("VALUES (?, NULL, 'pending'") ? 'pending' : values[2],
        transaction_reference: values.length === 4 ? values[2] : null,
        note: values.at(-1) ?? 'Payment recorded at order placement.',
      })
      return [{ insertId: state.paymentHistory.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO order_status_history')) {
      state.history.push({
        order_id: String(values[0]),
        new_status: 'pending',
        created_at: '2026-11-24 10:00:00',
      })
      return [{ insertId: state.history.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO coupon_redemptions')) {
      state.redemptions.push(values)
      return [{ insertId: state.redemptions.length, affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO checkout_idempotency_keys')) {
      if (state.idempotency.has(values[0])) {
        throw Object.assign(new Error('duplicate key'), { code: 'ER_DUP_ENTRY' })
      }
      state.idempotency.set(values[0], {
        request_hash: values[1],
        order_id: String(values[2]),
      })
      return [{ affectedRows: 1 }, []]
    }
    if (
      sql.includes('FROM orders order_record') &&
      sql.includes('JOIN payments payment ON payment.order_id = order_record.id') &&
      sql.includes('WHERE order_record.id = ?')
    ) {
      const order = state.orders.get(String(values[0]))
      if (!order) return [[], []]
      const payment = state.payments.find((entry) => entry.order_id === order.id)
      return [[{
        ...order,
        payment_id: payment?.id,
        method: payment?.method,
        payment_status: payment?.status,
      }], []]
    }
    if (sql.includes('WHERE order_record.order_number = ?')) {
      const order = [...state.orders.values()].find(
        (entry) => entry.order_number === values[0] && entry.customer_phone === values[1],
      )
      if (!order) return [[], []]
      const payment = state.payments.find((entry) => entry.order_id === order.id)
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
        created_at: order.created_at,
        method: payment?.method,
        payment_status: payment?.status,
      }], []]
    }
    if (sql.includes('FROM order_status_history')) {
      const order = [...state.orders.values()].find(
        (entry) => entry.order_number === values[0] && entry.customer_phone === values[1],
      )
      return [state.history.filter((entry) => entry.order_id === order?.id), []]
    }
    if (sql.includes('FROM payment_receipts')) return [[], []]
    if (sql.includes('FROM payment_status_history')) {
      return [state.paymentHistory.filter((entry) => entry.payment_id === String(values[0])), []]
    }
    if (sql.includes('FROM order_items')) {
      const orderId = values[0]
      return [
        state.items.filter((item) => item.order_id === String(orderId)).map((item) => ({
          product_variant_id: item.product_variant_id,
          color_id_snapshot: item.color_id_snapshot,
          product_image_snapshot: item.product_image_snapshot,
          product_name_snapshot: item.product_name_snapshot,
          product_sku_snapshot: item.product_sku_snapshot,
          variant_sku_snapshot: item.variant_sku_snapshot,
          size_snapshot: item.size_snapshot,
          color_snapshot: item.color_snapshot,
          unit_price: item.unit_price,
          quantity: item.quantity,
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
    execute,
    async getConnection() {
      let releaseLock = null
      let snapshot = null
      return {
        execute,
        async beginTransaction() {
          const previous = queue
          queue = new Promise((resolve) => { releaseLock = resolve })
          await previous
          snapshot = structuredClone(state)
        },
        async commit() {
          snapshot = null
          releaseLock?.()
          releaseLock = null
        },
        async rollback() {
          if (snapshot) {
            for (const key of Object.keys(state)) {
              if (key !== 'queries') state[key] = snapshot[key]
            }
          }
          releaseLock?.()
          releaseLock = null
        },
        release() {},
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
})

test('checkout supports enabled wallet methods and leaves wallet payments pending', async () => {
  for (const [method, prefix] of [
    ['easypaisa', 'easypaisa'],
    ['jazzcash', 'jazzcash'],
  ]) {
    const mock = createCheckoutPool({
      paymentSettings: {
        [`${prefix}_enabled`]: 1,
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
      easypaisa_enabled: 0,
      jazzcash_enabled: 0,
    },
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
    const tracked = await send(baseUrl, '/api/orders/track', { orderNumber, phone: '03001234567' })
    assert.equal(tracked.response.status, 200)
    assert.equal(tracked.body.order.status, 'pending')
    assert.equal(tracked.body.order.history[0].status, 'pending')
    assert.equal(JSON.stringify(tracked.body).includes('12 Example Street'), false)
    assert.equal(JSON.stringify(tracked.body).includes('+923001234567'), false)

    const mismatch = await send(baseUrl, '/api/orders/track', { orderNumber, phone: '03009999999' })
    assert.equal(mismatch.response.status, 404)
    assert.equal(mismatch.body.error.message, 'No order matched those details.')
  })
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
