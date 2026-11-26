import { createCompanyService } from '../services/company.service.js'

export function createCompanyController(pool, imageStorage) {
  const service = createCompanyService(pool)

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
      try {
        const field = body.brandType === 'logo' ? 'logoUrl' : 'faviconUrl'
        const company = await service.updateCompany(
          request.companyId,
          { [field]: metadata.url },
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
