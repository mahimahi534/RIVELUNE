import { Router } from 'express'
import { createCatalogRouter } from './catalog.routes.js'
import { createHealthRouter } from './health.routes.js'
import { createAdminRouter } from './admin.routes.js'
import { createAdminAuthRouter } from './adminAuth.routes.js'
import { createCheckoutRouter } from './checkout.routes.js'
import { createOrderTrackingRouter } from './orderTracking.routes.js'
import { createNewsletterRouter } from './newsletter.routes.js'
import { resolveStoreContext } from '../middleware/companyContext.js'
import { createCompanyController } from '../controllers/company.controller.js'
import {
  createInvitationAcceptRouter,
  createPlatformCompanyRouter,
  createCompanyRegistrationRouter,
} from './company.routes.js'

export function createApiRouter({
  databaseHealthCheck,
  databasePool,
  imageStorage,
  paymentReceiptStorage,
}) {
  const apiRouter = Router()
  const resolveStore = resolveStoreContext(databasePool)

  apiRouter.use(createHealthRouter(databaseHealthCheck))
  apiRouter.use('/register', createCompanyRegistrationRouter(databasePool))
  apiRouter.use('/admin/auth/invitations', createInvitationAcceptRouter(databasePool))
  apiRouter.use('/admin/auth', resolveStore, createAdminAuthRouter(databasePool))
  apiRouter.use('/platform', createPlatformCompanyRouter(databasePool))
  apiRouter.use('/admin', createAdminRouter(databasePool, imageStorage, paymentReceiptStorage))
  apiRouter.get(
    '/storefront',
    resolveStore,
    createCompanyController(databasePool).storefront,
  )
  apiRouter.use('/checkout', resolveStore, createCheckoutRouter(databasePool))
  apiRouter.use('/newsletter', resolveStore, createNewsletterRouter(databasePool))
  apiRouter.use('/orders', resolveStore, createOrderTrackingRouter(databasePool, paymentReceiptStorage))
  apiRouter.use(createCatalogRouter(databasePool, resolveStore))
  return apiRouter
}
