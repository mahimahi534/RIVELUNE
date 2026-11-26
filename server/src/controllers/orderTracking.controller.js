import { createOrderTrackingService } from '../services/orderTracking.service.js'

export function createOrderTrackingController(pool) {
  const service = createOrderTrackingService(pool)
  return {
    async track(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({ order: await service.track(body, request.companyId) })
    },
  }
}
