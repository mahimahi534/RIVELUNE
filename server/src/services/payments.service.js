import { ApiError } from '../utils/ApiError.js'

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Payment services are temporarily unavailable.')
  }
  return pool
}

function mapPayment(row) {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    orderNumber: row.order_number,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    method: row.method,
    status: row.status,
    amount: row.amount,
    currency: row.currency,
    transactionReference: row.transaction_reference,
    createdAt: row.created_at,
    receipt: row.receipt_id
      ? {
          id: String(row.receipt_id),
          contentType: row.content_type,
          sizeBytes: Number(row.size_bytes),
          uploadedAt: row.uploaded_at,
        }
      : null,
  }
}

async function writeAudit(executor, admin, action, entityId, details) {
  await executor.execute(
    `INSERT INTO admin_audit_logs
       (admin_user_id, company_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, 'payment', ?, ?)`,
    [admin.id, admin.companyId, action, String(entityId), JSON.stringify(details)],
  )
}

export function createPaymentsService(pool, receiptStorage) {
  return {
    async submitProof({ orderNumber, phone, transactionReference, file }, companyId) {
      const database = requirePool(pool)
      if (!file) {
        throw new ApiError(400, 'PAYMENT_RECEIPT_REQUIRED', 'Choose a payment receipt image.')
      }

      const connection = await database.getConnection()
      let savedReceipt = null
      try {
        await connection.beginTransaction()
        const [paymentRows] = await connection.execute(
          `SELECT order_record.id AS order_id, order_record.order_number,
                  payment.id AS payment_id, payment.method, payment.status
           FROM orders order_record
           JOIN payments payment ON payment.order_id = order_record.id
           WHERE order_record.order_number = ?
             AND order_record.customer_phone = ?
             AND order_record.company_id = ?
           ORDER BY payment.id DESC
           LIMIT 1
           FOR UPDATE`,
          [orderNumber, phone, companyId],
        )
        const payment = paymentRows[0]
        if (!payment) {
          throw new ApiError(404, 'ORDER_NOT_FOUND', 'No order matched those details.')
        }
        if (!['easypaisa', 'jazzcash'].includes(payment.method)) {
          throw new ApiError(
            409,
            'PAYMENT_PROOF_NOT_APPLICABLE',
            'This order does not use a wallet transfer payment.',
          )
        }
        if (!['pending', 'failed'].includes(payment.status)) {
          throw new ApiError(409, 'PAYMENT_NOT_PENDING', 'This payment can no longer accept a receipt.')
        }
        const [receiptRows] = await connection.execute(
          `SELECT id
           FROM payment_receipts
           WHERE payment_id = ?
           ORDER BY id DESC
           LIMIT 1
           FOR UPDATE`,
          [payment.payment_id],
        )
        if (payment.status === 'pending' && receiptRows.length > 0) {
          throw new ApiError(
            409,
            'PAYMENT_PROOF_ALREADY_SUBMITTED',
            'A receipt was already submitted for this payment. Track the order for its current status.',
          )
        }

        savedReceipt = await receiptStorage.save(file)
        const [receiptResult] = await connection.execute(
          `INSERT INTO payment_receipts
             (payment_id, storage_provider, storage_key, original_filename,
              content_type, size_bytes, sha256)
           VALUES (?, 'private_local', ?, ?, ?, ?, ?)`,
          [
            payment.payment_id,
            savedReceipt.storageKey,
            savedReceipt.originalFilename,
            savedReceipt.contentType,
            savedReceipt.sizeBytes,
            savedReceipt.sha256,
          ],
        )
        await connection.execute(
          `UPDATE payments
           SET status = 'pending', transaction_reference = ?,
               verified_by_admin_id = NULL, verified_at = NULL
           WHERE id = ?`,
          [transactionReference, payment.payment_id],
        )
        await connection.execute(
          `INSERT INTO payment_status_history
             (payment_id, previous_status, new_status, transaction_reference, note)
           VALUES (?, ?, 'pending', ?, 'Customer submitted a transfer receipt.')`,
          [payment.payment_id, payment.status, transactionReference],
        )
        await connection.commit()
        return {
          paymentStatus: 'pending',
          transactionReference,
          receiptId: String(receiptResult.insertId),
          submitted: true,
        }
      } catch (error) {
        await connection.rollback()
        if (savedReceipt) {
          try {
            await receiptStorage.delete(savedReceipt.storageKey)
          } catch (cleanupError) {
            console.error('Unable to remove an unrecorded private payment receipt.', {
              code: cleanupError?.code ?? 'RECEIPT_CLEANUP_FAILED',
            })
          }
        }
        if (error?.code === 'ER_DUP_ENTRY') {
          throw new ApiError(
            409,
            'PAYMENT_REFERENCE_ALREADY_USED',
            'That transaction reference has already been submitted.',
          )
        }
        throw error
      } finally {
        connection.release()
      }
    },

    async listSubmissions({ status, page, limit }, companyId) {
      const database = requirePool(pool)
      const offset = (page - 1) * limit
      const filter = `payment.status = ?
        AND payment.method IN ('easypaisa', 'jazzcash')
        AND order_record.company_id = ?
        AND EXISTS (SELECT 1 FROM payment_receipts receipt WHERE receipt.payment_id = payment.id)`
      const [countRows] = await database.execute(
        `SELECT COUNT(DISTINCT payment.id) AS total
         FROM payments payment
         JOIN orders order_record ON order_record.id = payment.order_id
         WHERE ${filter}`,
        [status, companyId],
      )
      const [rows] = await database.execute(
        `SELECT payment.id, payment.order_id, order_record.order_number,
                order_record.customer_name, order_record.customer_phone,
                payment.method, payment.status, payment.amount, order_record.currency,
                payment.transaction_reference, payment.created_at,
                receipt.id AS receipt_id, receipt.content_type, receipt.size_bytes,
                receipt.uploaded_at
         FROM payments payment
         JOIN orders order_record ON order_record.id = payment.order_id
         JOIN payment_receipts receipt ON receipt.id = (
           SELECT latest_receipt.id
           FROM payment_receipts latest_receipt
           WHERE latest_receipt.payment_id = payment.id
           ORDER BY latest_receipt.id DESC
           LIMIT 1
         )
         WHERE ${filter}
         ORDER BY payment.updated_at DESC, payment.id DESC
         LIMIT ? OFFSET ?`,
        [status, companyId, limit, offset],
      )
      const total = Number(countRows[0]?.total ?? 0)
      return {
        items: rows.map(mapPayment),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      }
    },

    async readReceipt(paymentId, receiptId, companyId) {
      const database = requirePool(pool)
      const [rows] = await database.execute(
        `SELECT storage_key, content_type
         FROM payment_receipts
         JOIN payments payment ON payment.id = payment_receipts.payment_id
         JOIN orders order_record ON order_record.id = payment.order_id
         WHERE payment_receipts.id = ? AND payment_receipts.payment_id = ?
           AND order_record.company_id = ?
         LIMIT 1`,
        [receiptId, paymentId, companyId],
      )
      const receipt = rows[0]
      if (!receipt) {
        throw new ApiError(404, 'PAYMENT_RECEIPT_NOT_FOUND', 'Payment receipt was not found.')
      }
      return {
        contentType: receipt.content_type,
        data: await receiptStorage.read(receipt.storage_key),
      }
    },

    async approve(paymentId, admin) {
      const database = requirePool(pool)
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.execute(
          `SELECT payment.id, payment.order_id, payment.method, payment.status
           FROM payments payment
           JOIN orders order_record ON order_record.id = payment.order_id
           WHERE payment.id = ?
             AND order_record.company_id = ?
           LIMIT 1
           FOR UPDATE`,
          [paymentId, admin.companyId],
        )
        const payment = rows[0]
        if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment was not found.')
        if (payment.status !== 'pending') {
          throw new ApiError(409, 'PAYMENT_NOT_PENDING', 'Only pending payments can be verified.')
        }
        if (payment.method !== 'cod') {
          const [receiptRows] = await connection.execute(
            'SELECT id FROM payment_receipts WHERE payment_id = ? LIMIT 1',
            [paymentId],
          )
          if (receiptRows.length === 0) {
            throw new ApiError(409, 'PAYMENT_RECEIPT_REQUIRED', 'A receipt is required before approval.')
          }
        }
        await connection.execute(
          `UPDATE payments
           SET status = 'verified', verified_by_admin_id = ?,
               verified_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          [admin.id, paymentId],
        )
        await connection.execute(
          `INSERT INTO payment_status_history
             (payment_id, changed_by_admin_id, previous_status, new_status, note)
           VALUES (?, ?, 'pending', 'verified', ?)`,
          [
            paymentId,
            admin.id,
            payment.method === 'cod' ? 'Cash on delivery collected.' : 'Wallet transfer approved.',
          ],
        )
        await writeAudit(
          connection,
          admin,
          payment.method === 'cod' ? 'payment.cod_collected' : 'payment.approved',
          paymentId,
          { method: payment.method, previousStatus: 'pending', status: 'verified' },
        )
        await connection.commit()
        return { id: String(paymentId), status: 'verified', verifiedBy: admin.id }
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
    },

    async reject(paymentId, reason, admin) {
      const database = requirePool(pool)
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.execute(
          `SELECT payment.id, payment.method, payment.status
           FROM payments payment
           JOIN orders order_record ON order_record.id = payment.order_id
           WHERE payment.id = ?
             AND order_record.company_id = ?
           LIMIT 1
           FOR UPDATE`,
          [paymentId, admin.companyId],
        )
        const payment = rows[0]
        if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment was not found.')
        if (!['easypaisa', 'jazzcash'].includes(payment.method)) {
          throw new ApiError(409, 'PAYMENT_REJECTION_UNAVAILABLE', 'Cash on delivery cannot be rejected.')
        }
        if (payment.status !== 'pending') {
          throw new ApiError(409, 'PAYMENT_NOT_PENDING', 'Only pending payments can be rejected.')
        }
        await connection.execute(
          `UPDATE payments
           SET status = 'failed', verified_by_admin_id = ?,
               verified_at = UTC_TIMESTAMP()
           WHERE id = ?`,
          [admin.id, paymentId],
        )
        await connection.execute(
          `INSERT INTO payment_status_history
             (payment_id, changed_by_admin_id, previous_status, new_status, note)
           VALUES (?, ?, 'pending', 'failed', ?)`,
          [paymentId, admin.id, reason],
        )
        await writeAudit(
          connection,
          admin,
          'payment.rejected',
          paymentId,
          { method: payment.method, previousStatus: 'pending', status: 'failed' },
        )
        await connection.commit()
        return { id: String(paymentId), status: 'failed', verifiedBy: admin.id }
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
    },

    async getSettings(companyId) {
      const database = requirePool(pool)
      const [rows] = await database.execute(
        `SELECT easypaisa_enabled, easypaisa_account_name,
                easypaisa_account_number, easypaisa_instructions,
                jazzcash_enabled, jazzcash_account_name,
                jazzcash_account_number, jazzcash_instructions,
                updated_at
         FROM payment_settings
         WHERE company_id = ?`,
        [companyId],
      )
      const row = rows[0] ?? {}
      return {
        easypaisa: {
          enabled: Boolean(Number(row.easypaisa_enabled ?? 0)),
          accountName: row.easypaisa_account_name ?? '',
          accountNumber: row.easypaisa_account_number ?? '',
          instructions: row.easypaisa_instructions ?? '',
        },
        jazzcash: {
          enabled: Boolean(Number(row.jazzcash_enabled ?? 0)),
          accountName: row.jazzcash_account_name ?? '',
          accountNumber: row.jazzcash_account_number ?? '',
          instructions: row.jazzcash_instructions ?? '',
        },
        updatedAt: row.updated_at ?? null,
      }
    },

    async updateSettings(settings, admin) {
      const database = requirePool(pool)
      const { easypaisa, jazzcash } = settings
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [settingsRows] = await connection.execute(
          'SELECT id FROM payment_settings WHERE company_id = ? LIMIT 1 FOR UPDATE',
          [admin.companyId],
        )
        if (!settingsRows[0]) {
          throw new ApiError(
            503,
            'PAYMENT_SETTINGS_UNAVAILABLE',
            'Payment settings could not be saved.',
          )
        }
        await connection.execute(
          `UPDATE payment_settings
           SET easypaisa_enabled = ?, easypaisa_account_name = ?,
               easypaisa_account_number = ?, easypaisa_instructions = ?,
               jazzcash_enabled = ?, jazzcash_account_name = ?,
               jazzcash_account_number = ?, jazzcash_instructions = ?,
               updated_by_admin_id = ?
           WHERE company_id = ?`,
          [
            easypaisa.enabled, easypaisa.accountName, easypaisa.accountNumber,
            easypaisa.instructions, jazzcash.enabled, jazzcash.accountName,
            jazzcash.accountNumber, jazzcash.instructions, admin.id, admin.companyId,
          ],
        )
        await connection.execute(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES (?, ?, 'payment.settings.updated', 'payment_settings', ?, ?)`,
          [
            admin.id,
            admin.companyId,
            admin.companyId,
            JSON.stringify({
              easypaisaEnabled: easypaisa.enabled,
              jazzcashEnabled: jazzcash.enabled,
            }),
          ],
        )
        await connection.commit()
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
      return this.getSettings(admin.companyId)
    },
  }
}
