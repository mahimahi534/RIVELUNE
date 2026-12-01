import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { createOrderTrackingController } from '../controllers/orderTracking.controller.js'
import { createPaymentsController } from '../controllers/payments.controller.js'
import { requireTrustedOrigin } from '../middleware/adminAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import {
  paymentProofSchema,
  paymentProofUploadAuthorizationSchema,
  trackOrderSchema,
} from '../validators/checkout.schemas.js'

export function createOrderTrackingRouter(pool, receiptStorage) {
  const router = Router()
  const controller = createOrderTrackingController(pool)
  const paymentsController = createPaymentsController(pool, receiptStorage)
  const trackingRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: { code: 'TRACKING_RATE_LIMITED', message: 'Too many tracking attempts. Try again later.' },
      })
    },
  })
  router.post('/track', trackingRateLimiter, validateRequest(trackOrderSchema), controller.track)
  const proofUploadRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: { code: 'PAYMENT_PROOF_RATE_LIMITED', message: 'Too many receipt upload attempts. Try again later.' },
      })
    },
  })
  const proofRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(_request, response) {
      response.status(429).json({
        error: { code: 'PAYMENT_PROOF_RATE_LIMITED', message: 'Too many receipt submissions. Try again later.' },
      })
    },
  })
  router.post(
    '/payment-proof/upload-authorization',
    requireTrustedOrigin,
    proofUploadRateLimiter,
    validateRequest(paymentProofUploadAuthorizationSchema),
    paymentsController.createProofUploadAuthorization,
  )
  router.post(
    '/payment-proof',
    requireTrustedOrigin,
    proofRateLimiter,
    validateRequest(paymentProofSchema),
    paymentsController.submitProof,
  )
  return router
}
