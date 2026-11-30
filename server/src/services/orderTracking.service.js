import { ApiError } from '../utils/ApiError.js'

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

export function createOrderTrackingService(pool) {
  return {
    async track({ orderNumber, phone }, companyId) {
      if (!pool) {
        throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Order tracking is temporarily unavailable.')
      }

      const [orderRows] = await pool.query(
        `SELECT order_record.order_number, order_record.status,
                order_record.currency, order_record.items_subtotal,
                order_record.discount_total, order_record.shipping_total,
                order_record.grand_total, order_record.delivery_city,
                order_record.estimated_delivery_minimum_days,
                order_record.estimated_delivery_maximum_days,
                order_record.created_at, payment.id AS payment_id, payment.method,
                payment.status AS payment_status
         FROM orders order_record
         LEFT JOIN payments payment ON payment.order_id = order_record.id
         WHERE order_record.order_number = $1
           AND order_record.customer_phone = $2
           AND order_record.company_id = $3
         ORDER BY payment.id DESC
         LIMIT 1`,
        [orderNumber, phone, companyId],
      )
      const order = orderRows[0]
      if (!order) {
        throw new ApiError(404, 'ORDER_NOT_FOUND', 'No order matched those details.')
      }

      const [receiptRows] = await pool.query(
        `SELECT id
         FROM payment_receipts
         WHERE payment_id = $1
         ORDER BY id DESC
         LIMIT 1`,
        [order.payment_id],
      )
      const [paymentHistoryRows] = await pool.query(
        `SELECT note
         FROM payment_status_history
         WHERE payment_id = $1 AND new_status = 'failed'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [order.payment_id],
      )
      const [paymentSettingsRows] = await pool.query(
        `SELECT easypaisa_enabled, easypaisa_account_name,
                easypaisa_account_number, easypaisa_instructions,
                jazzcash_enabled, jazzcash_account_name,
                jazzcash_account_number, jazzcash_instructions
         FROM payment_settings
         WHERE company_id = $1`,
        [companyId],
      )
      const walletPrefix = order.method === 'easypaisa'
        ? 'easypaisa'
        : order.method === 'jazzcash'
          ? 'jazzcash'
          : null
      const paymentSettings = paymentSettingsRows[0] ?? {}
      const paymentOption = walletPrefix &&
        Boolean(Number(paymentSettings[`${walletPrefix}_enabled`]))
        ? {
            accountName: paymentSettings[`${walletPrefix}_account_name`],
            accountNumber: paymentSettings[`${walletPrefix}_account_number`],
            instructions: paymentSettings[`${walletPrefix}_instructions`],
          }
        : null

      const [historyRows] = await pool.query(
        `SELECT new_status, created_at
         FROM order_status_history
         WHERE order_id = (
           SELECT id FROM orders
           WHERE order_number = $1 AND customer_phone = $2 AND company_id = $3
           LIMIT 1
         )
         ORDER BY created_at ASC, id ASC`,
        [orderNumber, phone, companyId],
      )
      const [itemRows] = await pool.query(
        `SELECT product_name_snapshot, product_sku_snapshot,
                variant_sku_snapshot, size_snapshot, color_snapshot,
                quantity, unit_price, line_total
         FROM order_items
         WHERE order_id = (
           SELECT id FROM orders
           WHERE order_number = $1 AND customer_phone = $2 AND company_id = $3
           LIMIT 1
         )
         ORDER BY id ASC`,
        [orderNumber, phone, companyId],
      )

      return {
        orderNumber: order.order_number,
        status: order.status,
        paymentMethod: order.method,
        paymentStatus: order.payment_status,
        paymentSubmitted: receiptRows.length > 0,
        canSubmitPaymentProof: Boolean(walletPrefix) &&
          ['pending', 'failed'].includes(order.payment_status) &&
          (order.payment_status === 'failed' || receiptRows.length === 0),
        paymentRejectionReason: order.payment_status === 'failed'
          ? paymentHistoryRows[0]?.note ?? null
          : null,
        paymentOption,
        currency: order.currency,
        city: order.delivery_city,
        createdAt: order.created_at,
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
        totals: {
          subtotal: order.items_subtotal,
          discount: order.discount_total,
          shipping: order.shipping_total,
          total: order.grand_total,
        },
        history: historyRows.map((entry) => ({
          status: entry.new_status,
          createdAt: entry.created_at,
        })),
        items: itemRows.map((item) => ({
          name: item.product_name_snapshot,
          sku: item.product_sku_snapshot,
          variantSku: item.variant_sku_snapshot,
          size: item.size_snapshot,
          color: item.color_snapshot,
          quantity: safeDatabaseInteger(item.quantity, 'order item quantity', 1),
          unitPrice: item.unit_price,
          lineTotal: item.line_total,
        })),
      }
    },
  }
}
