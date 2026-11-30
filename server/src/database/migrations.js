import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getDatabasePool } from '../config/database.js'

const migrationDirectory = fileURLToPath(new URL('../../migrations/', import.meta.url))
const migrationIdPattern = /^\d+_[a-z0-9_-]+$/i
const migrationLockKeys = [0x52495645, 0x4c554e45] // ASCII "RIVE" and "LUNE".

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
    migrations.push({ ...migration, id: migrationId, checksum })
  }

  return migrations
}

function validateMigration(migration) {
  if (
    !migrationIdPattern.test(migration.id) ||
    !/^[a-f0-9]{64}$/i.test(migration.checksum) ||
    typeof migration.up !== 'function' ||
    migration.transactional !== true
  ) {
    throw new Error('A migration must have a valid ID, checksum, up function, and transactional execution.')
  }
}

export async function runMigrations({
  pool = getDatabasePool(),
  directory = migrationDirectory,
  migrations: providedMigrations,
  logger = console,
} = {}) {
  if (!pool) {
    throw new Error('PostgreSQL is not configured. Set DATABASE_URL in server/.env first.')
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
  let runError
  let releaseError
  let transactionStarted = false

  try {
    await connection.beginTransaction()
    transactionStarted = true
    await connection.execute(
      'SELECT pg_advisory_xact_lock($1, $2)',
      migrationLockKeys,
    )

    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_id VARCHAR(128) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (migration_id)
    )`)

    for (const migration of migrations) {
      const [rows] = await connection.execute(
        'SELECT checksum FROM schema_migrations WHERE migration_id = $1',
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

      await migration.up(connection)
      await connection.execute(
        'INSERT INTO schema_migrations (migration_id, checksum) VALUES ($1, $2)',
        [migration.id, migration.checksum],
      )
      appliedMigrations.push(migration.id)
    }
    await connection.commit()
    transactionStarted = false
  } catch (error) {
    runError = error
    if (transactionStarted) {
      try {
        await connection.rollback()
        transactionStarted = false
      } catch (rollbackError) {
        releaseError = rollbackError
        runError = new AggregateError(
          [error, rollbackError],
          'The migration run failed and its transaction could not be rolled back.',
        )
      }
    } else {
      releaseError = error
    }
    throw runError
  } finally {
    connection.release(releaseError)
  }

  for (const migrationId of appliedMigrations) {
    logger.info(`Applied migration ${migrationId}.`)
  }
  return appliedMigrations
}
