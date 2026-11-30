import { config as loadDotEnv } from 'dotenv'
import { fileURLToPath } from 'node:url'

const serverEnvPath = fileURLToPath(new URL('../../.env', import.meta.url))
const envLoad = loadDotEnv({
  path: serverEnvPath,
  override: true,
  quiet: true,
})
const databaseUrl = envLoad.parsed?.DATABASE_URL?.trim()

if (envLoad.error || !databaseUrl) {
  console.error('Neon connection check requires DATABASE_URL in server/.env.')
  process.exitCode = 1
} else {
  let parsedUrl
  try {
    parsedUrl = new URL(databaseUrl)
  } catch {
    parsedUrl = null
  }

  if (
    !parsedUrl ||
    !['postgres:', 'postgresql:'].includes(parsedUrl.protocol) ||
    !parsedUrl.hostname.toLowerCase().endsWith('.neon.tech')
  ) {
    console.error('Refusing to connect: server/.env must contain a Neon PostgreSQL DATABASE_URL.')
    process.exitCode = 1
  } else {
    process.env.DATABASE_URL = databaseUrl

    let closeDatabasePool
    try {
      const { config } = await import('../config/env.js')
      if (!config.database.configured || config.database.connectionString !== databaseUrl) {
        throw new Error('Database configuration does not match server/.env.')
      }

      const database = await import('../config/database.js')
      closeDatabasePool = database.closeDatabasePool
      if (await database.checkDatabaseConnection()) {
        console.log('Neon PostgreSQL connection check succeeded (SELECT 1).')
      } else {
        process.exitCode = 1
      }
    } catch {
      console.error('Neon PostgreSQL connection check could not be completed.')
      process.exitCode = 1
    } finally {
      if (closeDatabasePool) {
        try {
          await closeDatabasePool()
        } catch {
          console.error('Neon PostgreSQL connection pool cleanup failed.')
          process.exitCode = 1
        }
      }
    }
  }
}
