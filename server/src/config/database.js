import pg from 'pg'
import { config } from './env.js'

const { Pool } = pg
let pool

const supportedPostgresSslModes = new Set([
  'disable',
  'allow',
  'prefer',
  'require',
  'verify-ca',
  'verify-full',
])

const fatalConnectionCodes = new Set([
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETRESET',
  'ENETUNREACH',
  'EPIPE',
  'ETIMEDOUT',
  '57P01',
  '57P02',
  '57P03',
])

function isConnectionFatalError(error) {
  const code = typeof error?.code === 'string' ? error.code.toUpperCase() : ''
  const severity = typeof error?.severity === 'string' ? error.severity.toUpperCase() : ''
  return code.startsWith('08') ||
    fatalConnectionCodes.has(code) ||
    severity === 'FATAL' ||
    severity === 'PANIC'
}

export function createPostgresConnection(client) {
  let released = false
  let connectionError

  const captureConnectionError = (error) => {
    connectionError ??= error
  }
  client.on?.('error', captureConnectionError)

  async function runQuery(sql, values = []) {
    try {
      return await client.query(sql, values)
    } catch (error) {
      if (isConnectionFatalError(error)) connectionError ??= error
      throw error
    }
  }

  async function query(sql, values = []) {
    const result = await runQuery(sql, values)
    if (result.command === 'SELECT') {
      return [result.rows, result.fields]
    }

    const commandResult = { affectedRows: result.rowCount ?? 0 }
    if (result.rows[0] && 'id' in result.rows[0]) {
      commandResult.insertId = result.rows[0].id
    }
    return [commandResult, result.fields]
  }

  return {
    query,
    execute: query,
    async beginTransaction() {
      await runQuery('BEGIN')
    },
    async commit() {
      await runQuery('COMMIT')
    },
    async rollback() {
      await runQuery('ROLLBACK')
    },
    async ping() {
      await runQuery('SELECT 1')
    },
    release(error) {
      if (released) return
      released = true
      client.removeListener?.('error', captureConnectionError)
      client.release(error ?? connectionError)
    },
  }
}

export function createPostgresPoolAdapter(postgresPool) {
  async function withConnection(operation) {
    const connection = createPostgresConnection(await postgresPool.connect())
    try {
      return await operation(connection)
    } finally {
      connection.release()
    }
  }

  return {
    async getConnection() {
      return createPostgresConnection(await postgresPool.connect())
    },
    execute(sql, values = []) {
      return withConnection((connection) => connection.execute(sql, values))
    },
    query(sql, values = []) {
      return withConnection((connection) => connection.query(sql, values))
    },
    end() {
      return postgresPool.end()
    },
  }
}

export function createPostgresPoolOptions(database, environment) {
  const parsedUrl = new URL(database.connectionString)
  const neonHost = parsedUrl.hostname.toLowerCase().endsWith('.neon.tech')
  const sslModes = parsedUrl.searchParams.getAll('sslmode')
  if (sslModes.length > 1) {
    throw new Error('DATABASE_URL must specify at most one PostgreSQL sslmode.')
  }

  const sslMode = sslModes.length === 1 ? sslModes[0].trim().toLowerCase() : null
  if (sslMode !== null && !supportedPostgresSslModes.has(sslMode)) {
    throw new Error('DATABASE_URL contains an unsupported PostgreSQL sslmode.')
  }

  const mandatoryTls = environment === 'production' || neonHost
  const useTls = mandatoryTls || (sslMode !== null && sslMode !== 'disable')
  let connectionString = database.connectionString

  if (useTls || sslMode === 'disable') {
    for (const parameter of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) {
      parsedUrl.searchParams.delete(parameter)
    }
    connectionString = parsedUrl.toString()
  }

  return {
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ...(useTls
      ? { ssl: { rejectUnauthorized: true } }
      : sslMode === 'disable'
        ? { ssl: false }
        : {}),
  }
}

export function getDatabasePool() {
  if (!config.database.configured) return null
  if (!pool) {
    pool = createPostgresPoolAdapter(new Pool(
      createPostgresPoolOptions(config.database, config.environment),
    ))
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
  let releaseError
  try {
    connection = await databasePool.getConnection()
    await connection.ping()
    return true
  } catch (error) {
    if (isConnectionFatalError(error)) releaseError = error
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code)
      ? error.code
      : 'CONNECTION_FAILED'
    logger.error('PostgreSQL connection check failed.', { code })
    return false
  } finally {
    connection?.release(releaseError)
  }
}