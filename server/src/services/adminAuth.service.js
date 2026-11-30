import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { ApiError } from '../utils/ApiError.js'
import { verifyPassword } from '../utils/passwordHash.js'
import { ADMIN_SESSION_TTL_SECONDS, hashToken } from '../utils/adminSession.js'

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The administrator service is temporarily unavailable.')
  }
  return pool
}

function ipAddressToBuffer(ipAddress) {
  const version = typeof ipAddress === 'string' ? isIP(ipAddress) : 0
  if (version === 0) return null
  if (version === 4) {
    return Buffer.from(ipAddress.split('.').map((octet) => Number(octet)))
  }

  let address = ipAddress.toLowerCase()
  if (address.includes('.')) {
    const lastColon = address.lastIndexOf(':')
    const ipv4 = address.slice(lastColon + 1)
    if (isIP(ipv4) !== 4) return null
    const octets = ipv4.split('.').map((octet) => Number(octet))
    address = `${address.slice(0, lastColon)}:${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`
  }

  const [left, right] = address.split('::')
  const leftGroups = left ? left.split(':') : []
  const rightGroups = right ? right.split(':') : []
  const missingGroups = 8 - leftGroups.length - rightGroups.length
  if ((address.includes('::') && missingGroups < 1) ||
    (!address.includes('::') && missingGroups !== 0)) {
    return null
  }
  const groups = [
    ...leftGroups,
    ...Array(Math.max(0, missingGroups)).fill('0'),
    ...rightGroups,
  ]
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
    return null
  }
  const bytes = Buffer.alloc(16)
  groups.forEach((group, index) => bytes.writeUInt16BE(Number.parseInt(group, 16), index * 2))
  return bytes
}

function publicAdmin(admin) {
  return {
    id: String(admin.id),
    email: admin.email,
    fullName: admin.full_name,
    role: admin.role,
    ...(admin.company_id === undefined
      ? {}
      : { companyId: admin.company_id === null ? null : String(admin.company_id) }),
  }
}

export function createAdminAuthService(pool) {
  return {
    async login(email, password, request) {
      const database = requirePool(pool)
      const [rows] = await database.query(
        `SELECT id, email, password_hash, full_name, role, company_id
         FROM admin_users
         WHERE email = $1 AND is_active = TRUE
         LIMIT 1`,
        [email],
      )
      const admin = rows[0]
      const passwordIsValid = admin
        ? await verifyPassword(password, admin.password_hash)
        : false

      if (!admin || !passwordIsValid ||
        (admin.role !== 'platform_admin' && admin.company_id !== undefined &&
          admin.company_id !== null &&
          String(admin.company_id) !== String(request.companyId))) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
      }

      const sessionToken = randomBytes(32).toString('base64url')
      const csrfToken = hashToken(randomBytes(32).toString('base64url'))
      const tokenHash = hashToken(sessionToken)
      const connection = await database.getConnection()

      try {
        await connection.beginTransaction()
        await connection.query(
          'DELETE FROM admin_sessions WHERE expires_at <= CURRENT_TIMESTAMP',
        )
        await connection.query(
          'UPDATE admin_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1',
          [admin.id],
        )
        await connection.query(
          `INSERT INTO admin_sessions
             (token_hash, admin_user_id, csrf_token_hash, expires_at)
           VALUES ($1, $2, $3, CURRENT_TIMESTAMP + INTERVAL '8 hours')`,
          [tokenHash, admin.id, csrfToken],
        )
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details, ip_address)
           VALUES ($1, $2, 'admin.login.success', 'admin_user', $3, $4, $5)`,
          [
            admin.id,
            admin.company_id,
            String(admin.id),
            JSON.stringify({ role: admin.role }),
            ipAddressToBuffer(request.ipAddress),
          ],
        )
        await connection.commit()
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }

      return {
        admin: publicAdmin(admin),
        sessionToken,
        csrfToken,
        expiresIn: ADMIN_SESSION_TTL_SECONDS,
      }
    },

    async logout(request) {
      const database = requirePool(pool)
      await database.query(
        'DELETE FROM admin_sessions WHERE token_hash = $1',
        [request.adminSession.tokenHash],
      )
      await database.query(
        `INSERT INTO admin_audit_logs
           (admin_user_id, company_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'admin.logout', 'admin_user', $3, '{}'::jsonb)`,
        [request.admin.id, request.admin.companyId, request.admin.id],
      )
    },

    async getCurrentAdmin(request) {
      if (!request.admin || !request.adminSession) {
        throw new ApiError(401, 'ADMIN_AUTH_REQUIRED', 'Administrator authentication is required.')
      }
      return {
        admin: request.admin,
        csrfToken: request.adminSession.csrfTokenHash,
      }
    },
  }
}
