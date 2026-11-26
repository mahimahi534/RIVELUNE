import { createCheckoutService } from '../services/checkout.service.js'

export function createCheckoutController(pool) {
  const service = createCheckoutService(pool)

  return {
    async quote(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({ quote: await service.quote(body, request.companyId) })
    },

    async createOrder(request, response) {
      const { body, headers } = response.locals.validatedRequest
      const order = await service.createOrder(body, headers['idempotency-key'], request.companyId)
      response.status(201).json({ order })
    },
  }
}
