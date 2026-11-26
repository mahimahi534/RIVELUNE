import { randomBytes } from 'node:crypto'
import { ApiError } from '../utils/ApiError.js'
import { verifyPassword } from '../utils/passwordHash.js'
import { ADMIN_SESSION_TTL_SECONDS, hashToken } from '../utils/adminSession.js'

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'The administrator service is temporarily unavailable.')
  }
  return pool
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
      const [rows] = await database.execute(
        `SELECT id, email, password_hash, full_name, role, company_id
         FROM admin_users
         WHERE email = ? AND is_active = TRUE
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
        await connection.execute(
          'DELETE FROM admin_sessions WHERE expires_at <= UTC_TIMESTAMP()',
        )
        await connection.execute(
          'UPDATE admin_users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?',
          [admin.id],
        )
        await connection.execute(
          `INSERT INTO admin_sessions
             (token_hash, admin_user_id, csrf_token_hash, expires_at)
           VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR))`,
          [tokenHash, admin.id, csrfToken],
        )
        await connection.execute(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details, ip_address)
           VALUES (?, ?, 'admin.login.success', 'admin_user', ?, ?, ?)`,
          [
            admin.id,
            admin.company_id,
            String(admin.id),
            JSON.stringify({ role: admin.role }),
            request.ipAddress ?? null,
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
      await database.execute(
        'DELETE FROM admin_sessions WHERE token_hash = ?',
        [request.adminSession.tokenHash],
      )
      await database.execute(
        `INSERT INTO admin_audit_logs
           (admin_user_id, company_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'admin.logout', 'admin_user', ?, JSON_OBJECT())`,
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
