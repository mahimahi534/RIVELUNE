import { createCompanyService } from '../services/company.service.js'
import { ApiError } from '../utils/ApiError.js'

export function createCompanyController(pool, imageStorage) {
  const service = createCompanyService(pool)
  const brandFields = {
    logo: 'logoUrl',
    favicon: 'faviconUrl',
    stamp: 'stampUrl',
  }

  async function saveBrandImage(request, response, metadata) {
    const { body } = response.locals.validatedRequest
    try {
      const company = await service.updateCompany(
        request.companyId,
        { [brandFields[body.brandType]]: metadata.url },
        request.admin,
      )
      response.json({ company, image: { url: metadata.url } })
    } catch (error) {
      try {
        await imageStorage.delete(metadata.storagePublicId)
      } catch (cleanupError) {
        console.error('Unable to clean up an unrecorded company brand image.', {
          code: cleanupError?.code ?? 'IMAGE_CLEANUP_FAILED',
        })
      }
      throw error
    }
  }

  return {
    async storefront(request, response) {
      response.json({ store: await service.getPublicCompany(request.companyId) })
    },

    async getCompany(request, response) {
      response.json({ company: await service.getCompany(request.companyId) })
    },

    async updateCompany(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({
        company: await service.updateCompany(request.companyId, body, request.admin),
      })
    },

    async completeSetup(request, response) {
      response.json({
        company: await service.markSetupComplete(request.companyId, request.admin),
      })
    },

    async requestDomain(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({
        domain: await service.requestCustomDomain(request.companyId, body.domain, request.admin),
      })
    },

    async verifyDomain(request, response) {
      response.json({
        domain: await service.verifyCustomDomain(request.companyId, request.admin),
      })
    },

    async inviteAdmin(request, response) {
      const { body } = response.locals.validatedRequest
      response.status(201).json({
        invitation: await service.inviteAdmin(request.companyId, body, request.admin),
      })
    },

    async listCompanyAdmins(request, response) {
      response.json({ admins: await service.listCompanyAdmins(request.companyId) })
    },

    async updateCompanyAdmin(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({
        admin: await service.updateCompanyAdmin(
          request.companyId,
          request.params.id,
          body,
          request.admin,
        ),
      })
    },

    async uploadBrandImage(request, response) {
      const { body } = response.locals.validatedRequest
      const metadata = await imageStorage.uploadBrandImage(
        request.file,
        request.companyId,
        body.brandType,
      )
      await saveBrandImage(request, response, metadata)
    },

    async createBrandImageUploadAuthorization(request, response) {
      if (typeof imageStorage?.createBrandUploadAuthorization !== 'function') {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Product image uploads are not configured on this server.',
        )
      }
      const { body } = response.locals.validatedRequest
      const upload = imageStorage.createBrandUploadAuthorization(
        request.companyId,
        body.brandType,
      )
      response.set('Cache-Control', 'private, no-store, max-age=0')
      response.json({ upload })
    },

    async completeBrandImageUpload(request, response) {
      if (typeof imageStorage?.saveUploadedBrandImage !== 'function') {
        throw new ApiError(
          503,
          'IMAGE_STORAGE_UNAVAILABLE',
          'Product image uploads are not configured on this server.',
        )
      }
      const { body } = response.locals.validatedRequest
      const metadata = await imageStorage.saveUploadedBrandImage(
        body.uploadedImage,
        request.companyId,
        body.brandType,
      )
      await saveBrandImage(request, response, metadata)
    },

    async listCompanies(_request, response) {
      response.json({ companies: await service.listCompanies() })
    },

    async updatePlatformCompany(request, response) {
      const { body } = response.locals.validatedRequest
      response.json({
        company: await service.updatePlatformCompany(request.params.id, body, request.admin),
      })
    },

    async createCompany(request, response) {
      const { body } = response.locals.validatedRequest
      response.status(201).json(await service.createCompany(body, request.admin))
    },

    async registerCompany(request, response) {
      const { body } = response.locals.validatedRequest
      response.status(201).json(await service.registerCompany(body))
    },

    async acceptInvitation(request, response) {
      const { body } = response.locals.validatedRequest
      response.status(201).json(await service.acceptInvitation(body))
    },
  }
}
