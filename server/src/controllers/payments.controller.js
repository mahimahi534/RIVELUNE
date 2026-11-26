import { createPaymentsService } from '../services/payments.service.js'

export function createPaymentsController(pool, receiptStorage) {
  const service = createPaymentsService(pool, receiptStorage)

  return {
    async submitProof(request, response) {
      const { body } = response.locals.validatedRequest
      const result = await service.submitProof(
        { ...body, file: request.file },
        request.companyId,
      )
      response.status(201).json({ payment: result })
    },

    async listSubmissions(request, response) {
      const { query } = response.locals.validatedRequest
      response.json(await service.listSubmissions(query, request.companyId))
    },

    async readReceipt(request, response) {
      const { params } = response.locals.validatedRequest
      const receipt = await service.readReceipt(
        params.paymentId,
        params.receiptId,
        request.companyId,
      )
      const extension = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
      }[receipt.contentType]
      if (!extension) {
        response.status(404).json({
          error: { code: 'PAYMENT_RECEIPT_NOT_FOUND', message: 'Payment receipt was not found.' },
        })
        return
      }
      response.set({
        'Content-Type': receipt.contentType,
        'Content-Disposition': `inline; filename="payment-receipt.${extension}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-site',
      })
      response.status(200).send(receipt.data)
    },

    async approve(request, response) {
      const { params } = response.locals.validatedRequest
      response.json({ payment: await service.approve(params.paymentId, request.admin) })
    },

    async reject(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        payment: await service.reject(params.paymentId, body.reason, request.admin),
      })
    },

    async getSettings(request, response) {
      response.json({ settings: await service.getSettings(request.companyId) })
    },

    async updateSettings(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({ settings: await service.updateSettings(body, request.admin) })
    },
  }
}
