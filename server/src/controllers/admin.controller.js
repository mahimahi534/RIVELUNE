import { createAdminCatalogService } from '../services/adminCatalog.service.js'
import { ApiError } from '../utils/ApiError.js'

function validateProductImageColor(product, body) {
  if (body.colorId && !product.colors.some((color) =>
    color.id === body.colorId && color.isActive,
  )) {
    throw new ApiError(400, 'INVALID_PRODUCT_COLOR', 'Choose a colour configured for this product.')
  }
  if (body.colorName && !product.colors.some((color) =>
    color.name === body.colorName && color.isActive,
  )) {
    throw new ApiError(400, 'INVALID_PRODUCT_COLOR', 'Choose a colour configured for this product.')
  }
}

export function createAdminController(pool, imageStorage) {
  const service = createAdminCatalogService(pool)

  async function saveUploadedProductImage(request, response, metadata, product) {
    const { body, params } = response.locals.validatedRequest
    try {
      const image = await service.addUploadedProductImage(
        params.id,
        {
          url: metadata.url,
          altText: body.altText || `${product.name} product image`,
          colorId: body.colorId ?? null,
          colorName: body.colorName || null,
        },
        metadata,
        request.admin,
      )
      response.status(201).json({ image })
    } catch (error) {
      try {
        await imageStorage.delete(metadata.storagePublicId)
      } catch (cleanupError) {
        console.error('Unable to clean up an unrecorded product image.', {
          code: cleanupError?.code ?? 'IMAGE_CLEANUP_FAILED',
        })
      }
      throw error
    }
  }

  return {
    async getDashboard(request, response) {
      response.json({
        dashboard: await service.getDashboard(
          request.companyId,
          request.admin.role === 'platform_admin',
        ),
      })
    },

    async getCloudinaryDiagnostics(_request, response) {
      response.json({
        diagnostic: imageStorage?.getConfigurationDiagnostic?.() ?? {
          cloudNamePresent: false,
          apiKeyPresent: false,
          apiSecretPresent: false,
          sdkInitialized: false,
          authenticationErrorCode: null,
          authenticationFailure: null,
          authenticationVerified: false,
        },
      })
    },

    async checkCloudinaryAuthentication(_request, response) {
      const check = imageStorage?.checkAuthentication
        ? await imageStorage.checkAuthentication()
        : {
            status: 'configuration_error',
            checkedAt: new Date().toISOString(),
            message: 'Cloudinary image storage is not configured on this server.',
          }
      response.json({
        check,
        diagnostic: imageStorage?.getConfigurationDiagnostic?.() ?? null,
      })
    },

    async listProducts(request, response) {
      const { query } = response.locals.validatedRequest
      response.json(await service.listProducts(query, request.companyId))
    },

    async getProduct(request, response) {
      const { params } = response.locals.validatedRequest
      response.json({ product: await service.getProduct(params.id, request.companyId) })
    },

    async createProduct(request, response) {
      const { body } = response.locals.validatedRequest
      const product = await service.createProduct(body, request.admin)
      response.status(201).json({ product })
    },

    async updateProduct(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({ product: await service.updateProduct(params.id, body, request.admin) })
    },

    async updateProductStatus(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        product: await service.updateProductStatus(params.id, body.status, request.admin),
      })
    },

    async listCategories(request, response) {
      response.json({ categories: await service.listCategories(request.companyId) })
    },

    async createCategory(request, response) {
      const { body } = response.locals.validatedRequest
      const category = await service.createCategory(body, request.admin)
      response.status(201).json({ category })
    },

    async updateCategory(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({ category: await service.updateCategory(params.id, body, request.admin) })
    },

    async addProductImage(request, response) {
      const { body, params } = response.locals.validatedRequest
      const product = await service.getProduct(params.id, request.companyId)
      if (body.colorId && !product.colors.some((color) =>
        color.id === body.colorId && color.isActive,
      )) {
        throw new ApiError(400, 'INVALID_PRODUCT_COLOR', 'Choose a colour configured for this product.')
      }
      if (!imageStorage?.isProductImageReference) {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Cloudinary image storage is not configured on this server.',
        )
      }
      if (!imageStorage.isProductImageReference(body.url, params.id)) {
        throw new ApiError(
          400,
          'INVALID_IMAGE_REFERENCE',
          'Use a Cloudinary image already stored for this product.',
        )
      }
      const image = await service.addProductImage(params.id, body, request.admin)
      response.status(201).json({ image })
    },

    async uploadProductImage(request, response) {
      const { body, params } = response.locals.validatedRequest
      const product = await service.getProduct(params.id, request.companyId)
      validateProductImageColor(product, body)
      const metadata = await imageStorage.upload(request.file, params.id)
      await saveUploadedProductImage(request, response, metadata, product)
    },

    async createProductImageUploadAuthorization(request, response) {
      const { body, params } = response.locals.validatedRequest
      const product = await service.getProduct(params.id, request.companyId)
      validateProductImageColor(product, body)
      if (typeof imageStorage?.createProductUploadAuthorization !== 'function') {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Product image uploads are not configured on this server.',
        )
      }
      const upload = imageStorage.createProductUploadAuthorization(
        request.companyId,
        params.id,
      )
      response.set('Cache-Control', 'private, no-store, max-age=0')
      response.json({ upload })
    },

    async completeProductImageUpload(request, response) {
      const { body, params } = response.locals.validatedRequest
      const product = await service.getProduct(params.id, request.companyId)
      validateProductImageColor(product, body)
      if (typeof imageStorage?.saveUploadedProductImage !== 'function') {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Product image uploads are not configured on this server.',
        )
      }
      const metadata = await imageStorage.saveUploadedProductImage(
        body.uploadedImage,
        request.companyId,
        params.id,
      )
      await saveUploadedProductImage(request, response, metadata, product)
    },

    async orderProductImages(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({ images: await service.orderProductImages(params.id, body, request.admin) })
    },

    async orderProductColorImages(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        images: await service.orderProductColorImages(params.id, body, request.admin),
      })
    },

    async removeProductImage(request, response) {
      const { params } = response.locals.validatedRequest
      const removedImage = await service.removeProductImage(params.id, params.imageId, request.admin)
      if (removedImage.storageProvider === 'cloudinary' && removedImage.storagePublicId) {
        try {
          await imageStorage.delete(removedImage.storagePublicId)
        } catch (error) {
          console.error('Cloudinary cleanup failed after product image removal.', {
            code: error?.code ?? 'IMAGE_CLEANUP_FAILED',
          })
          throw new ApiError(
            502,
            'IMAGE_CLEANUP_FAILED',
            'The image was removed from the product, but its Cloudinary file could not be deleted.',
          )
        }
      }
      response.json({ image: { id: removedImage.id, removed: true } })
    },

    async createVariant(request, response) {
      const { body, params } = response.locals.validatedRequest
      const variant = await service.createVariant(params.id, body, request.admin)
      response.status(201).json({ variant })
    },

    async createProductColor(request, response) {
      const { body, params } = response.locals.validatedRequest
      const color = await service.createProductColor(params.id, body, request.admin)
      response.status(201).json({ color })
    },

    async updateProductColor(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        color: await service.updateProductColor(params.id, params.colorId, body, request.admin),
      })
    },

    async updateVariant(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        variant: await service.updateVariant(params.id, params.variantId, body, request.admin),
      })
    },

    async listInventory(request, response) {
      const { query } = response.locals.validatedRequest
      response.json({ inventory: await service.listInventory(query, request.companyId) })
    },

    async updateInventory(request, response) {
      const { body, params } = response.locals.validatedRequest
      response.json({
        inventory: await service.updateInventory(
          params.id,
          params.variantId,
          body,
          request.admin,
        ),
      })
    },
  }
}
