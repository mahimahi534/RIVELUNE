import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { createAdminAuthController } from '../controllers/adminAuth.controller.js'
import {
  requireAdminCsrf,
  requireAdminSession,
  requireTrustedOrigin,
} from '../middleware/adminAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { adminLoginSchema } from '../validators/admin.schemas.js'

export function createAdminAuthRouter(pool) {
  const router = Router()
  const controller = createAdminAuthController(pool)
  const requireSession = requireAdminSession(pool)
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: {
          code: 'ADMIN_LOGIN_RATE_LIMITED',
          message: 'Too many sign-in attempts. Please try again later.',
        },
      })
    },
    validate: { trustProxy: false },
  })

  router.post(
    '/login',
    requireTrustedOrigin,
    loginLimiter,
    validateRequest(adminLoginSchema),
    controller.login,
  )
  router.post(
    '/logout',
    requireSession,
    requireAdminCsrf,
    controller.logout,
  )
  router.get('/me', requireSession, controller.me)

  return router
}
