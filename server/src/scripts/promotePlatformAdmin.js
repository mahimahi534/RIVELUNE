import { pathToFileURL } from 'node:url'
import { getDatabasePool, closeDatabasePool } from '../config/database.js'

function logCleanupErrors(logger, errors) {
  for (const error of errors) {
    try {
      logger.error('Platform administrator promotion cleanup failed.', error)
    } catch {
      // Cleanup reporting must not replace the original promotion error.
    }
  }
}

export async function promotePlatformAdmin(emailInput = process.argv[2], options = {}) {
  const email = emailInput?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Provide the existing administrator email: npm run admin:promote-platform -- admin@example.com')
  }
  const pool = options.pool === undefined ? getDatabasePool() : options.pool
  if (!pool) {
    throw new Error('PostgreSQL is not configured. Set DATABASE_URL in server/.env first.')
  }
  const closePool = options.closePool ?? closeDatabasePool
  const logger = options.logger ?? console
  let connection
  let transactionStarted = false
  let setupFailed = false
  const cleanupErrors = []
  try {
    connection = await pool.getConnection()
    await connection.beginTransaction()
    transactionStarted = true
    const [rows] = await connection.query(
      'SELECT id, company_id, role FROM admin_users WHERE email = $1 AND is_active = TRUE LIMIT 1 FOR UPDATE',
      [email],
    )
    const admin = rows[0]
    if (!admin) throw new Error('No active administrator account matched that email.')
    await connection.query(
      `UPDATE admin_users SET role = 'platform_admin', company_id = NULL WHERE id = $1`,
      [admin.id],
    )
    await connection.query(
      `INSERT INTO admin_audit_logs
         (admin_user_id, company_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, 'admin.promoted.platform', 'admin_user', $3, '{}'::jsonb)`,
      [admin.id, admin.company_id, String(admin.id)],
    )
    await connection.commit()
    transactionStarted = false
    logger.log(`Promoted the existing administrator account ${email} to platform administrator.`)
  } catch (error) {
    setupFailed = true
    if (connection && transactionStarted) {
      try {
        await connection.rollback()
      } catch (rollbackError) {
        cleanupErrors.push(rollbackError)
      }
      transactionStarted = false
    }
    throw error
  } finally {
    try {
      await connection?.release()
    } catch (error) {
      cleanupErrors.push(error)
    }
    try {
      await closePool()
    } catch (error) {
      cleanupErrors.push(error)
    }
    if (cleanupErrors.length > 0) {
      if (setupFailed) logCleanupErrors(logger, cleanupErrors)
      else throw cleanupErrors[0]
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  promotePlatformAdmin().catch((error) => {
    console.error(error.message || 'Platform administrator promotion failed.')
    process.exitCode = 1
  })
}
