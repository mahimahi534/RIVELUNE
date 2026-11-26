import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { createNewsletterController } from '../controllers/newsletter.controller.js'
import { requireTrustedOrigin } from '../middleware/adminAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { newsletterSubscriptionSchema } from '../validators/newsletter.schemas.js'

export function createNewsletterRouter(pool) {
  const router = Router()
  const controller = createNewsletterController(pool)
  const subscriptionRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: {
          code: 'NEWSLETTER_RATE_LIMITED',
          message: 'Too many subscription attempts. Please try again later.',
        },
      })
    },
  })

  router.post(
    '/subscriptions',
    requireTrustedOrigin,
    subscriptionRateLimiter,
    validateRequest(newsletterSubscriptionSchema),
    controller.subscribe,
  )

  return router
}
