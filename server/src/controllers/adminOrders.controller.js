import { createAdminOrdersService } from '../services/adminOrders.service.js'

export function createAdminOrdersController(pool) {
  const service = createAdminOrdersService(pool)
  return {
    async listOrders(request, response) {
      const { query } = response.locals.validatedRequest
      response.json(await service.listOrders(query, request.companyId))
    },

    async getOrder(request, response) {
      const { params } = response.locals.validatedRequest
      response.json({ order: await service.getOrder(params.id, request.companyId) })
    },

    async updateStatus(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        order: await service.updateStatus(params.id, body.status, body.note, request.admin),
      })
    },

    async addInternalNote(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        order: await service.addInternalNote(params.id, body.note, request.admin),
      })
    },
  }
}
