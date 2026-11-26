import mysql from 'mysql2/promise'
import { config } from './env.js'

let pool

export function getDatabasePool() {
  if (!config.database.configured) return null
  if (!pool) {
    pool = mysql.createPool({
      host: config.database.host,
      port: config.database.port,
      user: config.database.user,
      password: config.database.password,
      database: config.database.database,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 5000,
      charset: 'utf8mb4',
      supportBigNumbers: true,
      bigNumberStrings: true,
      decimalNumbers: false,
    })
  }
  return pool
}

export async function closeDatabasePool() {
  if (!pool) return
  const currentPool = pool
  pool = undefined
  await currentPool.end()
}

export async function checkDatabaseConnection(
  databasePool = getDatabasePool(),
  logger = console,
) {
  if (!databasePool) return false

  let connection
  try {
    connection = await databasePool.getConnection()
    await connection.ping()
    return true
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'CONNECTION_FAILED'
    logger.error('MySQL connection check failed.', { code })
    return false
  } finally {
    connection?.release()
  }
}
