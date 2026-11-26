import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import { createCheckoutController } from '../controllers/checkout.controller.js'
import { requireTrustedOrigin } from '../middleware/adminAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { checkoutQuoteSchema, guestOrderSchema } from '../validators/checkout.schemas.js'

const idempotencyHeaders = z.object({
  'idempotency-key': z.string().uuid(),
}).passthrough()

export function createCheckoutRouter(pool) {
  const router = Router()
  const controller = createCheckoutController(pool)
  const checkoutRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: { code: 'CHECKOUT_RATE_LIMITED', message: 'Too many checkout attempts. Try again later.' },
      })
    },
  })

  router.post('/quote', validateRequest(checkoutQuoteSchema), controller.quote)
  router.post(
    '/orders',
    requireTrustedOrigin,
    checkoutRateLimiter,
    validateRequest({ ...guestOrderSchema, headers: idempotencyHeaders }),
    controller.createOrder,
  )

  return router
}
