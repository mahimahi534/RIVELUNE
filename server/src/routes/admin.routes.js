import { Router } from 'express'
import { createAdminController } from '../controllers/admin.controller.js'
import { createAdminOrdersController } from '../controllers/adminOrders.controller.js'
import { createPaymentsController } from '../controllers/payments.controller.js'
import { createAdminShippingController } from '../controllers/adminShipping.controller.js'
import {
  requireAdminCsrf,
  requireAdminRoles,
  requireAdminSession,
} from '../middleware/adminAuth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import {
  adminCategoryCreateSchema,
  adminCategoryListSchema,
  adminCategoryUpdateSchema,
  adminImageCreateSchema,
  adminImageDeleteSchema,
  adminImageOrderSchema,
  adminImageColorOrderSchema,
  adminImageUploadSchema,
  adminImageUploadCompleteSchema,
  adminProductColorCreateSchema,
  adminProductColorUpdateSchema,
  adminInventoryListSchema,
  adminInventoryUpdateSchema,
  adminProductCreateSchema,
  adminProductIdSchema,
  adminProductListSchema,
  adminProductStatusSchema,
  adminProductUpdateSchema,
  adminVariantCreateSchema,
  adminVariantUpdateSchema,
  adminOrderIdSchema,
  adminOrderListSchema,
  adminOrderStatusSchema,
  adminOrderNoteSchema,
  adminPaymentListSchema,
  adminPaymentIdSchema,
  adminPaymentReceiptSchema,
  adminPaymentRejectSchema,
  adminPaymentSettingsSchema,
  adminShippingSettingsSchema,
  adminShippingZoneCreateSchema,
  adminShippingZoneUpdateSchema,
  adminShippingRateCreateSchema,
  adminShippingRateUpdateSchema,
} from '../validators/admin.schemas.js'
import { receiveProductImage } from '../middleware/productImageUpload.js'
import { requireAdminCompanyScope } from '../middleware/companyContext.js'
import { createCompanyAdminRouter } from './company.routes.js'

export function createAdminRouter(pool, imageStorage, receiptStorage) {
  const router = Router()
  const controller = createAdminController(pool, imageStorage)
  const ordersController = createAdminOrdersController(pool)
  const paymentsController = createPaymentsController(pool, receiptStorage)
  const shippingController = createAdminShippingController(pool)
  const requireSession = requireAdminSession(pool)
  const requireWriteRole = requireAdminRoles('owner', 'admin')

  router.use(requireSession, requireAdminCompanyScope(pool))
  router.use('/company', createCompanyAdminRouter(pool, imageStorage))
  router.get(
    '/diagnostics/cloudinary',
    requireAdminRoles('owner', 'admin'),
    controller.getCloudinaryDiagnostics,
  )
  router.post(
    '/diagnostics/cloudinary/authentication-check',
    requireAdminCsrf,
    requireAdminRoles('owner'),
    controller.checkCloudinaryAuthentication,
  )
  router.get('/dashboard', controller.getDashboard)
  router.get('/orders', validateRequest(adminOrderListSchema), ordersController.listOrders)
  router.patch(
    '/orders/:id/status',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminOrderStatusSchema),
    ordersController.updateStatus,
  )
  router.post(
    '/orders/:id/notes',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminOrderNoteSchema),
    ordersController.addInternalNote,
  )
  router.get('/orders/:id', validateRequest(adminOrderIdSchema), ordersController.getOrder)

  router.get('/payments', validateRequest(adminPaymentListSchema), paymentsController.listSubmissions)
  router.get(
    '/payments/:paymentId/receipts/:receiptId',
    validateRequest(adminPaymentReceiptSchema),
    paymentsController.readReceipt,
  )
  router.post(
    '/payments/:paymentId/approve',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminPaymentIdSchema),
    paymentsController.approve,
  )
  router.post(
    '/payments/:paymentId/reject',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminPaymentRejectSchema),
    paymentsController.reject,
  )
  router.get('/payment-settings', paymentsController.getSettings)
  router.patch(
    '/payment-settings',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminPaymentSettingsSchema),
    paymentsController.updateSettings,
  )

  router.get('/shipping', shippingController.getConfiguration)
  router.patch(
    '/shipping/settings',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminShippingSettingsSchema),
    shippingController.updateSettings,
  )
  router.post(
    '/shipping/zones',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminShippingZoneCreateSchema),
    shippingController.createZone,
  )
  router.patch(
    '/shipping/zones/:id',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminShippingZoneUpdateSchema),
    shippingController.updateZone,
  )
  router.post(
    '/shipping/rates',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminShippingRateCreateSchema),
    shippingController.createRate,
  )
  router.patch(
    '/shipping/rates/:id',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminShippingRateUpdateSchema),
    shippingController.updateRate,
  )

  router.get('/products', validateRequest(adminProductListSchema), controller.listProducts)
  router.post(
    '/products',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminProductCreateSchema),
    controller.createProduct,
  )
  router.get('/products/:id', validateRequest(adminProductIdSchema), controller.getProduct)
  router.patch(
    '/products/:id',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminProductUpdateSchema),
    controller.updateProduct,
  )
  router.patch(
    '/products/:id/status',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminProductStatusSchema),
    controller.updateProductStatus,
  )

  router.post(
    '/products/:id/images/upload',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest({ params: adminImageUploadSchema.params }),
    receiveProductImage,
    validateRequest(adminImageUploadSchema),
    controller.uploadProductImage,
  )
  router.post(
    '/products/:id/images/upload-authorization',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminImageUploadSchema),
    controller.createProductImageUploadAuthorization,
  )
  router.post(
    '/products/:id/images/upload-complete',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminImageUploadCompleteSchema),
    controller.completeProductImageUpload,
  )
  router.post(
    '/products/:id/images',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminImageCreateSchema),
    controller.addProductImage,
  )
  router.patch(
    '/products/:id/images/order',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminImageOrderSchema),
    controller.orderProductImages,
  )
  router.patch(
    '/products/:id/images/color-order',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminImageColorOrderSchema),
    controller.orderProductColorImages,
  )
  router.delete(
    '/products/:id/images/:imageId',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminImageDeleteSchema),
    controller.removeProductImage,
  )

  router.post(
    '/products/:id/variants',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminVariantCreateSchema),
    controller.createVariant,
  )
  router.post(
    '/products/:id/colors',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminProductColorCreateSchema),
    controller.createProductColor,
  )
  router.patch(
    '/products/:id/colors/:colorId',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminProductColorUpdateSchema),
    controller.updateProductColor,
  )
  router.patch(
    '/products/:id/variants/:variantId',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminVariantUpdateSchema),
    controller.updateVariant,
  )
  router.patch(
    '/products/:id/variants/:variantId/inventory',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminInventoryUpdateSchema),
    controller.updateInventory,
  )

  router.get('/categories', validateRequest(adminCategoryListSchema), controller.listCategories)
  router.post(
    '/categories',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminCategoryCreateSchema),
    controller.createCategory,
  )
  router.patch(
    '/categories/:id',
    requireAdminCsrf,
    requireWriteRole,
    validateRequest(adminCategoryUpdateSchema),
    controller.updateCategory,
  )

  router.get('/inventory', validateRequest(adminInventoryListSchema), controller.listInventory)

  return router
}
