import { ApiError } from '../utils/ApiError.js'

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The order service is temporarily unavailable.')
  }
  return pool
}

function safeDatabaseInteger(value, field, minimum = 0) {
  let integer
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    integer = BigInt(value)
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

function mapOrder(row, items = []) {
  const minimumDeliveryDays = row.estimated_delivery_minimum_days ?? null
  const maximumDeliveryDays = row.estimated_delivery_maximum_days ?? null
  return {
    id: String(row.id),
    orderNumber: row.order_number,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerEmail: row.customer_email,
    country: row.delivery_country,
    city: row.delivery_city,
    region: row.delivery_area,
    address: row.delivery_address,
    instructions: row.delivery_instructions,
    notes: row.customer_notes,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    currency: row.currency,
    totals: {
      subtotal: row.items_subtotal,
      discount: row.discount_total,
      shipping: row.shipping_total,
      total: row.grand_total,
    },
    itemCount: safeDatabaseInteger(row.item_count ?? items.length, 'order item count'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deliveryEstimate: minimumDeliveryDays === null && maximumDeliveryDays === null
      ? null
      : {
          minimumDays: minimumDeliveryDays === null
            ? null
            : safeDatabaseInteger(minimumDeliveryDays, 'minimum delivery days'),
          maximumDays: maximumDeliveryDays === null
            ? null
            : safeDatabaseInteger(maximumDeliveryDays, 'maximum delivery days'),
        },
    items,
  }
}

async function loadItems(database, orderIds) {
  if (orderIds.length === 0) return new Map()
  const placeholders = orderIds.map((_, index) => `$${index + 1}`).join(', ')
  const [rows] = await database.execute(
    `SELECT order_id, product_name_snapshot, product_sku_snapshot,
            variant_sku_snapshot, size_snapshot, color_snapshot,
            unit_price, quantity, line_total
     FROM order_items
     WHERE order_id IN (${placeholders})
     ORDER BY order_id ASC, id ASC`,
    orderIds,
  )
  const byOrder = new Map(orderIds.map((id) => [String(id), []]))
  for (const row of rows) {
    byOrder.get(String(row.order_id))?.push({
      name: row.product_name_snapshot,
      sku: row.product_sku_snapshot,
      variantSku: row.variant_sku_snapshot,
      size: row.size_snapshot,
      color: row.color_snapshot,
      unitPrice: row.unit_price,
      quantity: safeDatabaseInteger(row.quantity, 'order item quantity', 1),
      lineTotal: row.line_total,
    })
  }
  return byOrder
}

async function loadPaymentDetails(database, paymentRows, paymentIds) {
  if (paymentIds.length === 0) return []
  const placeholders = paymentIds.map((_, index) => `$${index + 1}`).join(', ')
  const [receiptRows] = await database.execute(
    `SELECT id, payment_id, content_type, size_bytes, uploaded_at
     FROM payment_receipts
     WHERE payment_id IN (${placeholders})
     ORDER BY id DESC`,
    paymentIds,
  )
  const [historyRows] = await database.execute(
    `SELECT history.id, history.payment_id, history.previous_status,
            history.new_status, history.transaction_reference, history.note,
            history.created_at, admin.full_name AS changed_by
     FROM payment_status_history history
     LEFT JOIN admin_users admin ON admin.id = history.changed_by_admin_id
     WHERE history.payment_id IN (${placeholders})
     ORDER BY history.created_at ASC, history.id ASC`,
    paymentIds,
  )
  return paymentRows.map((payment) => ({
    id: String(payment.id),
    method: payment.method,
    status: payment.status,
    amount: payment.amount,
    transactionReference: payment.transaction_reference,
    verifiedAt: payment.verified_at,
    verifiedBy: payment.verified_by,
    createdAt: payment.created_at,
    receipts: receiptRows
      .filter((receipt) => String(receipt.payment_id) === String(payment.id))
      .map((receipt) => ({
        id: String(receipt.id),
        contentType: receipt.content_type,
        sizeBytes: safeDatabaseInteger(receipt.size_bytes, 'receipt file size'),
        uploadedAt: receipt.uploaded_at,
      })),
    history: historyRows
      .filter((entry) => String(entry.payment_id) === String(payment.id))
      .map((entry) => ({
        previousStatus: entry.previous_status,
        status: entry.new_status,
        transactionReference: entry.transaction_reference,
        note: entry.note,
        changedBy: entry.changed_by,
        createdAt: entry.created_at,
      })),
  }))
}

export function createAdminOrdersService(pool) {
  return {
    async listOrders({ status, paymentStatus, search, page, limit }, companyId) {
      const database = requirePool(pool)
      const filters = ['order_record.company_id = $1']
      const values = [companyId]
      if (status) {
        filters.push(`order_record.status = $${values.length + 1}`)
        values.push(status)
      }
      if (paymentStatus) {
        filters.push(`EXISTS (
          SELECT 1 FROM payments payment_filter
          WHERE payment_filter.order_id = order_record.id
            AND payment_filter.status = $${values.length + 1}
        )`)
        values.push(paymentStatus)
      }
      if (search) {
        const digits = search.replace(/\D/g, '')
        const normalizedPhone = digits.length === 11 && digits.startsWith('0')
          ? `+92${digits.slice(1)}`
          : digits.length >= 10 && digits.startsWith('92')
            ? `+${digits}`
            : search
        const searchStart = values.length + 1
        filters.push(`(order_record.order_number ILIKE $${searchStart} OR
          order_record.customer_phone ILIKE $${searchStart + 1} OR
          order_record.customer_phone ILIKE $${searchStart + 2})`)
        values.push(`%${search}%`, `%${search}%`, `%${normalizedPhone}%`)
      }
      const where = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : ''
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total FROM orders order_record ${where}`,
        values,
      )
      const offset = (page - 1) * limit
      const [rows] = await database.execute(
        `SELECT order_record.id, order_record.order_number,
                order_record.customer_name, order_record.customer_phone,
                order_record.customer_email, order_record.delivery_country,
                order_record.delivery_city, order_record.delivery_area,
                order_record.delivery_address, order_record.delivery_instructions,
                order_record.estimated_delivery_minimum_days,
                order_record.estimated_delivery_maximum_days,
                order_record.customer_notes, order_record.status,
                order_record.currency, order_record.items_subtotal,
                order_record.discount_total, order_record.shipping_total,
                order_record.grand_total, order_record.created_at,
                order_record.updated_at,
                (SELECT payment.method FROM payments payment
                 WHERE payment.order_id = order_record.id
                 ORDER BY payment.id DESC LIMIT 1) AS payment_method,
                (SELECT payment.status FROM payments payment
                 WHERE payment.order_id = order_record.id
                 ORDER BY payment.id DESC LIMIT 1) AS payment_status,
                (SELECT COUNT(*) FROM order_items item
                 WHERE item.order_id = order_record.id) AS item_count
         FROM orders order_record
         ${where}
         ORDER BY order_record.created_at DESC, order_record.id DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      )
      const itemsByOrder = await loadItems(database, rows.map((row) => row.id))
      const total = safeDatabaseInteger(countRows[0]?.total ?? 0, 'order count')
      return {
        items: rows.map((row) => mapOrder(row, itemsByOrder.get(String(row.id)) ?? [])),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      }
    },

    async getOrder(id, companyId) {
      const database = requirePool(pool)
      const [rows] = await database.execute(
        `SELECT order_record.id, order_record.order_number,
                order_record.customer_name, order_record.customer_phone,
                order_record.customer_email, order_record.delivery_country,
                order_record.delivery_city, order_record.delivery_area,
                order_record.delivery_address, order_record.delivery_instructions,
                order_record.estimated_delivery_minimum_days,
                order_record.estimated_delivery_maximum_days,
                order_record.customer_notes, order_record.status,
                order_record.currency, order_record.items_subtotal,
                order_record.discount_total, order_record.shipping_total,
                order_record.grand_total, order_record.created_at,
                order_record.updated_at,
                (SELECT payment.method FROM payments payment
                 WHERE payment.order_id = order_record.id
                 ORDER BY payment.id DESC LIMIT 1) AS payment_method,
                (SELECT payment.status FROM payments payment
                 WHERE payment.order_id = order_record.id
                 ORDER BY payment.id DESC LIMIT 1) AS payment_status
         FROM orders order_record
         WHERE order_record.id = $1 AND order_record.company_id = $2
         LIMIT 1`,
        [id, companyId],
      )
      if (!rows[0]) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
      const [historyRows] = await database.execute(
        `SELECT history.previous_status, history.new_status, history.note,
                history.created_at, admin.full_name AS changed_by
         FROM order_status_history history
         LEFT JOIN admin_users admin ON admin.id = history.changed_by_admin_id
         WHERE history.order_id = $1
         ORDER BY history.created_at ASC, history.id ASC`,
        [id],
      )
      const itemsByOrder = await loadItems(database, [id])
      const [internalNoteRows] = await database.execute(
        `SELECT note.note, note.created_at, admin.full_name AS author
         FROM order_internal_notes note
         LEFT JOIN admin_users admin ON admin.id = note.admin_user_id
         WHERE note.order_id = $1
         ORDER BY note.created_at ASC, note.id ASC`,
        [id],
      )
      const [paymentRows] = await database.execute(
        `SELECT payment.id, payment.method, payment.status, payment.amount,
                payment.transaction_reference, payment.verified_at,
                payment.created_at, verifier.full_name AS verified_by
         FROM payments payment
         LEFT JOIN admin_users verifier ON verifier.id = payment.verified_by_admin_id
         WHERE payment.order_id = $1
         ORDER BY payment.id DESC`,
        [id],
      )
      const payments = await loadPaymentDetails(
        database,
        paymentRows,
        paymentRows.map((payment) => String(payment.id)),
      )
      return {
        ...mapOrder(rows[0], itemsByOrder.get(String(id)) ?? []),
        history: historyRows.map((entry) => ({
          previousStatus: entry.previous_status,
          status: entry.new_status,
          note: entry.note,
          changedBy: entry.changed_by,
          createdAt: entry.created_at,
        })),
        internalNotes: internalNoteRows.map((entry) => ({
          note: entry.note,
          author: entry.author,
          createdAt: entry.created_at,
        })),
        payments,
      }
    },

    async updateStatus(id, nextStatus, note, admin) {
      const database = requirePool(pool)
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.execute(
          `SELECT order_record.id, order_record.order_number, order_record.status,
                  payment.method AS payment_method, payment.status AS payment_status
           FROM orders order_record
           LEFT JOIN payments payment ON payment.order_id = order_record.id
           WHERE order_record.id = $1 AND order_record.company_id = $2
           ORDER BY payment.id DESC
           LIMIT 1
           FOR UPDATE OF order_record`,
          [id, admin.companyId],
        )
        const order = rows[0]
        if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
        const transitions = {
          pending: ['confirmed', 'cancelled'],
          confirmed: ['processing', 'cancelled'],
          processing: ['shipped', 'cancelled'],
          shipped: ['delivered'],
          delivered: ['returned'],
          cancelled: [],
          returned: [],
        }
        if (!transitions[order.status]?.includes(nextStatus)) {
          throw new ApiError(
            409,
            'ORDER_STATUS_TRANSITION_INVALID',
            `An order cannot move from ${order.status} to ${nextStatus}.`,
          )
        }
        if (
          ['processing', 'shipped', 'delivered'].includes(nextStatus) &&
          ['easypaisa', 'jazzcash'].includes(order.payment_method) &&
          order.payment_status !== 'verified'
        ) {
          throw new ApiError(
            409,
            'PAYMENT_VERIFICATION_REQUIRED',
            'Verify the wallet payment before processing this order.',
          )
        }

        if (nextStatus === 'cancelled') {
          const [items] = await connection.execute(
            `SELECT product_variant_id, quantity
             FROM order_items
             WHERE order_id = $1
             FOR UPDATE`,
            [id],
          )
          for (const item of items) {
            const quantity = safeDatabaseInteger(item.quantity, 'order item quantity', 1)
            if (item.product_variant_id === null) continue
            const [inventoryResult] = await connection.execute(
              'UPDATE inventory SET quantity = quantity + $1 WHERE variant_id = $2',
              [quantity, item.product_variant_id],
            )
            if (inventoryResult.affectedRows !== 1) {
              throw new ApiError(
                409,
                'ORDER_INVENTORY_RESTORE_FAILED',
                'Inventory could not be restored while cancelling the order.',
              )
            }
            await connection.execute(
              `INSERT INTO inventory_adjustments
                 (variant_id, quantity_delta, reason, reference_type, reference_id, notes)
               VALUES ($1, $2, 'release', 'order', $3, $4)`,
              [
                item.product_variant_id,
                quantity,
                id,
                `Cancelled order ${order.order_number}`,
              ],
            )
          }
        }

        await connection.execute(
          'UPDATE orders SET status = $1 WHERE id = $2 AND company_id = $3',
          [nextStatus, id, admin.companyId],
        )
        await connection.execute(
          `INSERT INTO order_status_history
             (order_id, changed_by_admin_id, previous_status, new_status, note)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            id,
            admin.id,
            order.status,
            nextStatus,
            note || `Order status changed to ${nextStatus}.`,
          ],
        )
        await connection.execute(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'order.status.updated', 'order', $3, $4)`,
          [
            admin.id,
            admin.companyId,
            String(id),
            JSON.stringify({ previousStatus: order.status, status: nextStatus }),
          ],
        )
        await connection.commit()
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
      return this.getOrder(id, admin.companyId)
    },

    async addInternalNote(id, note, admin) {
      const database = requirePool(pool)
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [orders] = await connection.execute(
          'SELECT id FROM orders WHERE id = $1 AND company_id = $2 LIMIT 1 FOR UPDATE',
          [id, admin.companyId],
        )
        if (!orders[0]) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
        await connection.execute(
          'INSERT INTO order_internal_notes (order_id, admin_user_id, note) VALUES ($1, $2, $3)',
          [id, admin.id, note],
        )
        await connection.execute(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'order.internal_note.added', 'order', $3, $4)`,
          [admin.id, admin.companyId, String(id), JSON.stringify({ length: note.length })],
        )
        await connection.commit()
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
      return this.getOrder(id, admin.companyId)
    },
  }
}
