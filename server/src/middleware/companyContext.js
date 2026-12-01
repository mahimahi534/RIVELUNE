import { config } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'

const localHosts = new Set(['localhost', '127.0.0.1', '::1'])
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function normalizedHost(host) {
  return String(host ?? '').trim().toLowerCase().replace(/\.$/, '')
}

function isCurrentVercelPreviewHost(host, requestedDomain) {
  const deploymentHost = normalizedHost(process.env.VERCEL_URL)
  return process.env.VERCEL_ENV === 'preview' &&
    deploymentHost !== '' &&
    host === deploymentHost &&
    requestedDomain === deploymentHost
}

function companySlugForHost(host) {
  const root = config.storefrontRootDomain
  if (!root || !host.endsWith(`.${root}`)) return null
  const slug = host.slice(0, -(root.length + 1))
  if (!slugPattern.test(slug) || slug.includes('.')) return null
  return slug
}

export function resolveStoreContext(pool) {
  return async function storeContextMiddleware(request, _response, next) {
    try {
      const host = normalizedHost(request.hostname)
      const requestedSlug = request.get('x-store-slug')?.trim().toLowerCase()
      const requestedDomain = normalizedHost(request.get('x-store-domain'))
      const local = localHosts.has(host)

      if (local && !requestedSlug && !requestedDomain) {
        request.companyId = '1'
        return next()
      }

      let domain = null
      let slug = null
      if (requestedDomain) {
        if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(requestedDomain)) {
          throw new ApiError(400, 'INVALID_STORE', 'The requested store could not be resolved.')
        }
        if (!requestedSlug && isCurrentVercelPreviewHost(host, requestedDomain)) {
          slug = config.defaultCompanySlug
        } else {
          domain = requestedDomain
        }
      } else if (requestedSlug) {
        if (!slugPattern.test(requestedSlug)) {
          throw new ApiError(400, 'INVALID_STORE', 'The requested store could not be resolved.')
        }
        slug = requestedSlug
      } else if (local) {
        slug = config.defaultCompanySlug
      } else {
        domain = host
        slug = companySlugForHost(host)
        if (config.storefrontRootDomain && host === config.storefrontRootDomain) {
          slug = config.defaultCompanySlug
          domain = null
        }
      }

      if (!pool) {
        throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The store is temporarily unavailable.')
      }
      const [rows] = await pool.query(
        `SELECT id
         FROM companies
         WHERE is_active = TRUE
           AND (
             ($1::text IS NOT NULL AND subdomain = $2::text)
             OR ($3::text IS NOT NULL AND custom_domain = $4::text AND custom_domain_verified_at IS NOT NULL)
           )
         LIMIT 1`,
        [slug, slug, domain, domain],
      )
      if (!rows[0]) {
        throw new ApiError(404, 'STORE_NOT_FOUND', 'This store could not be found.')
      }
      request.companyId = String(rows[0].id)
      return next()
    } catch (error) {
      return next(error)
    }
  }
}

export function requireAdminCompanyScope(pool) {
  return async function adminCompanyScopeMiddleware(request, _response, next) {
    try {
      if (!request.admin) {
        throw new ApiError(401, 'ADMIN_AUTH_REQUIRED', 'Administrator authentication is required.')
      }

      if (request.admin.role !== 'platform_admin') {
        if (!request.admin.companyId && config.environment !== 'production') {
          request.admin.companyId = request.companyId ?? '1'
        }
        if (!request.admin.companyId) {
          throw new ApiError(403, 'COMPANY_ACCESS_REQUIRED', 'This account is not associated with a store.')
        }
        request.companyId = request.admin.companyId
        request.admin.companyId = request.companyId
        return next()
      }

      const companyId = request.get('x-company-id')
      if (!/^[1-9]\d{0,19}$/.test(companyId ?? '')) {
        throw new ApiError(400, 'COMPANY_CONTEXT_REQUIRED', 'Select a store before accessing its administration.')
      }
      const [rows] = await pool.query(
        'SELECT id FROM companies WHERE id = $1 AND is_active = TRUE LIMIT 1',
        [companyId],
      )
      if (!rows[0]) {
        throw new ApiError(404, 'STORE_NOT_FOUND', 'The selected store could not be found.')
      }
      request.companyId = String(rows[0].id)
      request.admin.companyId = request.companyId
      return next()
    } catch (error) {
      return next(error)
    }
  }
}
