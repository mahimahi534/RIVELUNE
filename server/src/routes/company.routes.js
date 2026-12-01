import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { createCompanyController } from '../controllers/company.controller.js'
import {
  requireAdminCsrf,
  requireAdminRoles,
  requireAdminSession,
  requireTrustedOrigin,
} from '../middleware/adminAuth.js'
import { receiveProductImage } from '../middleware/productImageUpload.js'
import { validateRequest } from '../middleware/validateRequest.js'
import {
  companyDomainSchema,
  companyInvitationSchema,
  companyUpdateSchema,
  companyUploadSchema,
  companyUploadCompleteSchema,
  invitationAcceptSchema,
  companyRegistrationSchema,
  platformCompanyCreateSchema,
  platformCompanyUpdateSchema,
  companyAdminUpdateSchema,
} from '../validators/company.schemas.js'

export function createCompanyAdminRouter(pool, imageStorage) {
  const router = Router()
  const controller = createCompanyController(pool, imageStorage)
  const writeRole = requireAdminRoles('owner', 'admin')
  const ownerOnly = requireAdminRoles('owner')

  router.get('/', controller.getCompany)
  router.patch('/', requireAdminCsrf, writeRole, validateRequest(companyUpdateSchema), controller.updateCompany)
  router.post('/setup-complete', requireAdminCsrf, writeRole, controller.completeSetup)
  router.post(
    '/domain',
    requireAdminCsrf,
    writeRole,
    validateRequest(companyDomainSchema),
    controller.requestDomain,
  )
  router.post('/domain/verify', requireAdminCsrf, writeRole, controller.verifyDomain)
  router.post(
    '/invitations',
    requireAdminCsrf,
    ownerOnly,
    validateRequest(companyInvitationSchema),
    controller.inviteAdmin,
  )
  router.get('/team', controller.listCompanyAdmins)
  router.patch(
    '/team/:id',
    requireAdminCsrf,
    ownerOnly,
    validateRequest(companyAdminUpdateSchema),
    controller.updateCompanyAdmin,
  )
  router.post(
    '/brand-image',
    requireAdminCsrf,
    writeRole,
    receiveProductImage,
    validateRequest(companyUploadSchema),
    controller.uploadBrandImage,
  )
  router.post(
    '/brand-image/upload-authorization',
    requireAdminCsrf,
    writeRole,
    validateRequest(companyUploadSchema),
    controller.createBrandImageUploadAuthorization,
  )
  router.post(
    '/brand-image/upload-complete',
    requireAdminCsrf,
    writeRole,
    validateRequest(companyUploadCompleteSchema),
    controller.completeBrandImageUpload,
  )
  return router
}

export function createPlatformCompanyRouter(pool) {
  const router = Router()
  const controller = createCompanyController(pool)
  router.use(requireAdminSession(pool), requireAdminRoles('platform_admin'))
  router.get('/companies', controller.listCompanies)
  router.patch(
    '/companies/:id',
    requireAdminCsrf,
    validateRequest(platformCompanyUpdateSchema),
    controller.updatePlatformCompany,
  )
  router.post(
    '/companies',
    requireAdminCsrf,
    validateRequest(platformCompanyCreateSchema),
    controller.createCompany,
  )
  return router
}

export function createCompanyRegistrationRouter(pool) {
  const router = Router()
  const controller = createCompanyController(pool)
  const registrationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  })
  router.post(
    '/',
    registrationLimiter,
    requireTrustedOrigin,
    validateRequest(companyRegistrationSchema),
    controller.registerCompany,
  )
  return router
}

export function createInvitationAcceptRouter(pool) {
  const router = Router()
  const controller = createCompanyController(pool)
  router.post(
    '/accept-invitation',
    validateRequest(invitationAcceptSchema),
    controller.acceptInvitation,
  )
  return router
}
