import { config } from '../config/env.js'
import { ApiError } from '../utils/ApiError.js'
import {
  hashToken,
  readSessionCookie,
  tokensMatch,
} from '../utils/adminSession.js'

const vercelDeploymentHostnamePattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+vercel\.app$/i

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The administrator service is temporarily unavailable.')
  }
  return pool
}

function currentVercelPreviewOrigin() {
  if (process.env.VERCEL_ENV !== 'preview') return null

  const hostname = process.env.VERCEL_URL
  if (
    typeof hostname !== 'string' ||
    !vercelDeploymentHostnamePattern.test(hostname)
  ) {
    return null
  }

  return `https://${hostname.toLowerCase()}`
}

export function isTrustedOrigin(origin) {
  if (!origin) return false
  if (config.frontendOrigins.includes(origin)) return true
  if (origin === currentVercelPreviewOrigin()) return true
  if (!config.storefrontRootDomain) return false
  try {
    const url = new URL(origin)
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
    return url.origin === origin &&
      (hostname === config.storefrontRootDomain ||
        hostname.endsWith(`.${config.storefrontRootDomain}`)) &&
      (config.environment !== 'production' || url.protocol === 'https:')
  } catch {
    return false
  }
}

export function requireTrustedOrigin(request, _response, next) {
  const origin = request.get('origin')
  if (!isTrustedOrigin(origin)) {
    return next(new ApiError(403, 'ORIGIN_DENIED', 'This request origin is not allowed.'))
  }
  return next()
}

export function requireAdminSession(pool) {
  return async function adminSessionMiddleware(request, _response, next) {
    try {
      const database = requirePool(pool)
      const token = readSessionCookie(request.headers.cookie)
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
        throw new ApiError(401, 'ADMIN_AUTH_REQUIRED', 'Administrator authentication is required.')
      }

      const tokenHash = hashToken(token)
      const [rows] = await database.query(
        `SELECT
           session.csrf_token_hash,
           admin.id,
           admin.email,
           admin.full_name,
           admin.role,
           admin.company_id
         FROM admin_sessions session
         JOIN admin_users admin ON admin.id = session.admin_user_id
         WHERE session.token_hash = $1
           AND session.expires_at > CURRENT_TIMESTAMP
           AND admin.is_active = TRUE
         LIMIT 1`,
        [tokenHash],
      )
      if (rows.length === 0) {
        throw new ApiError(401, 'ADMIN_AUTH_REQUIRED', 'Administrator authentication is required.')
      }

      const admin = rows[0]
      request.admin = {
        id: String(admin.id),
        email: admin.email,
        fullName: admin.full_name,
        role: admin.role,
        ...(admin.company_id === undefined
          ? {}
          : { companyId: admin.company_id === null ? null : String(admin.company_id) }),
      }
      request.adminSession = {
        tokenHash,
        csrfTokenHash: admin.csrf_token_hash,
      }
      await database.query(
        'UPDATE admin_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE token_hash = $1',
        [tokenHash],
      )
      return next()
    } catch (error) {
      return next(error)
    }
  }
}

export function requireAdminCsrf(request, _response, next) {
  const origin = request.get('origin')
  if (!isTrustedOrigin(origin)) {
    return next(new ApiError(403, 'ORIGIN_DENIED', 'This request origin is not allowed.'))
  }

  const supplied = request.get('x-csrf-token')
  if (
    !request.adminSession ||
    !supplied ||
    !tokensMatch(supplied, request.adminSession.csrfTokenHash)
  ) {
    return next(new ApiError(403, 'CSRF_VALIDATION_FAILED', 'The request could not be verified.'))
  }
  return next()
}

export function requireAdminRoles(...roles) {
  return function adminRoleMiddleware(request, _response, next) {
    if (!request.admin ||
      (request.admin.role !== 'platform_admin' && !roles.includes(request.admin.role))) {
      return next(new ApiError(403, 'ADMIN_FORBIDDEN', 'You are not allowed to perform this action.'))
    }
    return next()
  }
}
