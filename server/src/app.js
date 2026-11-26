import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { config } from './config/env.js'
import { apiRateLimiter } from './middleware/apiRateLimiter.js'
import { errorHandler } from './middleware/errorHandler.js'
import { isTrustedOrigin } from './middleware/adminAuth.js'
import { notFound } from './middleware/notFound.js'
import { ApiError } from './utils/ApiError.js'
import { createApiRouter } from './routes/api.routes.js'
import { checkDatabaseConnection, getDatabasePool } from './config/database.js'
import { createCloudinaryImageStorage } from './services/cloudinaryImageStorage.js'
import { createPrivatePaymentReceiptStorage } from './services/privatePaymentReceiptStorage.js'

export function createApp({
  databaseHealthCheck = checkDatabaseConnection,
  databasePool = getDatabasePool(),
  imageStorage = createCloudinaryImageStorage(),
  paymentReceiptStorage = createPrivatePaymentReceiptStorage(),
} = {}) {
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)
  app.use(helmet())
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || isTrustedOrigin(origin)) {
          return callback(null, true)
        }
        return callback(new ApiError(403, 'CORS_ORIGIN_DENIED', 'This origin is not allowed.'))
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'Idempotency-Key',
        'X-Store-Slug',
        'X-Store-Domain',
        'X-Company-ID',
      ],
      credentials: true,
      maxAge: 600,
    }),
  )
  app.use(express.json({ limit: '32kb' }))
  app.use('/api', apiRateLimiter)
  app.use('/api', createApiRouter({
    databaseHealthCheck,
    databasePool,
    imageStorage,
    paymentReceiptStorage,
  }))
  app.use(notFound)
  app.use(errorHandler)

  return app
}

const app = createApp()
export default app
