import { getDatabasePool, closeDatabasePool } from '../config/database.js'

async function promotePlatformAdmin() {
  const email = process.argv[2]?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Provide the existing administrator email: npm run admin:promote-platform -- admin@example.com')
  }
  const pool = getDatabasePool()
  if (!pool) throw new Error('MySQL is not configured. Set MYSQL_* variables in server/.env first.')
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute(
      'SELECT id, company_id, role FROM admin_users WHERE email = ? AND is_active = TRUE LIMIT 1 FOR UPDATE',
      [email],
    )
    const admin = rows[0]
    if (!admin) throw new Error('No active administrator account matched that email.')
    await connection.execute(
      `UPDATE admin_users SET role = 'platform_admin', company_id = NULL WHERE id = ?`,
      [admin.id],
    )
    await connection.execute(
      `INSERT INTO admin_audit_logs
         (admin_user_id, company_id, action, entity_type, entity_id, details)
       VALUES (?, ?, 'admin.promoted.platform', 'admin_user', ?, JSON_OBJECT())`,
      [admin.id, admin.company_id, String(admin.id)],
    )
    await connection.commit()
    console.log(`Promoted the existing administrator account ${email} to platform administrator.`)
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
    await closeDatabasePool()
  }
}

promotePlatformAdmin().catch((error) => {
  console.error(error.message || 'Platform administrator promotion failed.')
  process.exitCode = 1
})
