import { createAdminAuthService } from '../services/adminAuth.service.js'
import {
  clearSessionCookie,
  setSessionCookie,
} from '../utils/adminSession.js'

export function createAdminAuthController(pool) {
  const service = createAdminAuthService(pool)

  return {
    async login(request, response) {
      const { body } = response.locals.validatedRequest
      const session = await service.login(body.email, body.password, request)
      setSessionCookie(response, session.sessionToken)
      response.status(200).json({
        admin: session.admin,
        csrfToken: session.csrfToken,
      })
    },

    async logout(request, response) {
      await service.logout(request)
      clearSessionCookie(response)
      response.status(204).end()
    },

    async me(request, response) {
      const session = await service.getCurrentAdmin(request)
      response.json(session)
    },
  }
}
