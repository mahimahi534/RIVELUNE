import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getDatabasePool } from '../config/database.js'

const migrationDirectory = fileURLToPath(new URL('../../migrations/', import.meta.url))
const migrationIdPattern = /^\d+_[a-z0-9_-]+$/i

async function loadMigrations(directory) {
  const filenames = (await readdir(directory))
    .filter((filename) => migrationIdPattern.test(filename.replace(/\.js$/i, '')) && filename.endsWith('.js'))
    .sort((first, second) => first.localeCompare(second))
  const migrations = []

  for (const filename of filenames) {
    const migrationId = filename.slice(0, -3)
    const filePath = path.join(directory, filename)
    const source = await readFile(filePath)
    const checksum = createHash('sha256').update(source).digest('hex')
    const migration = await import(pathToFileURL(filePath).href)
    migrations.push({ id: migrationId, checksum, ...migration })
  }

  return migrations
}

function validateMigration(migration) {
  if (
    !migrationIdPattern.test(migration.id) ||
    !/^[a-f0-9]{64}$/i.test(migration.checksum) ||
    typeof migration.up !== 'function'
  ) {
    throw new Error('A migration has an invalid ID, checksum, or up function.')
  }
}

export async function runMigrations({
  pool = getDatabasePool(),
  directory = migrationDirectory,
  migrations: providedMigrations,
  logger = console,
} = {}) {
  if (!pool) {
    throw new Error('MySQL is not configured. Set the MYSQL_* variables in server/.env first.')
  }

  const migrations = providedMigrations ?? (await loadMigrations(directory))
  const ids = new Set()
  for (const migration of migrations) {
    validateMigration(migration)
    if (ids.has(migration.id)) {
      throw new Error(`Duplicate migration ID: ${migration.id}.`)
    }
    ids.add(migration.id)
  }

  const connection = await pool.getConnection()
  const appliedMigrations = []

  try {
    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_id VARCHAR(128) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (migration_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

    for (const migration of migrations) {
      const [rows] = await connection.execute(
        'SELECT checksum FROM schema_migrations WHERE migration_id = ?',
        [migration.id],
      )
      if (rows.length > 0) {
        if (rows[0].checksum !== migration.checksum) {
          throw new Error(
            `Applied migration "${migration.id}" was changed. Create a new migration instead.`,
          )
        }
        logger.info(`Skipping already applied migration ${migration.id}.`)
        continue
      }

      let transactionStarted = false
      try {
        if (migration.transactional) {
          await connection.beginTransaction()
          transactionStarted = true
        }

        await migration.up(connection)
        await connection.execute(
          'INSERT INTO schema_migrations (migration_id, checksum) VALUES (?, ?)',
          [migration.id, migration.checksum],
        )
        if (transactionStarted) await connection.commit()
        appliedMigrations.push(migration.id)
        logger.info(`Applied migration ${migration.id}.`)
      } catch (error) {
        if (transactionStarted) await connection.rollback()
        throw error
      }
    }
  } finally {
    connection.release()
  }

  return appliedMigrations
}
