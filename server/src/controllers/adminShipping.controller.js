import { createAdminShippingService } from '../services/adminShipping.service.js'

export function createAdminShippingController(pool) {
  const service = createAdminShippingService(pool)

  return {
    async getConfiguration(request, response) {
      response.json(await service.getConfiguration(request.companyId))
    },

    async updateSettings(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({ settings: await service.updateSettings(body, request.admin) })
    },

    async createZone(request, response) {
      const { body } = response.locals.validatedRequest
      response.status(201).json({ zone: await service.createZone(body, request.admin) })
    },

    async updateZone(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({ zone: await service.updateZone(params.id, body, request.admin) })
    },

    async createRate(request, response) {
      const { body } = response.locals.validatedRequest
      response.status(201).json({ rate: await service.createRate(body, request.admin) })
    },

    async updateRate(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({ rate: await service.updateRate(params.id, body, request.admin) })
    },
  }
}
