import { createNewsletterService } from '../services/newsletter.service.js'

export function createNewsletterController(pool) {
  const service = createNewsletterService(pool)

  return {
    async subscribe(request, response) {
      const { body } = response.locals.validatedRequest
      const result = await service.subscribe(body.email, request.companyId)
      response.status(result.alreadySubscribed ? 200 : 201).json({
        subscription: {
          subscribed: true,
          alreadySubscribed: result.alreadySubscribed,
        },
      })
    },
  }
}
