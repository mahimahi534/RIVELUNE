import { closeDatabasePool } from '../config/database.js'
import { runMigrations } from './migrations.js'

try {
  const applied = await runMigrations()
  console.log(`Migration run complete. Newly applied migrations: ${applied.length}.`)
} catch (error) {
  const code = typeof error?.code === 'string' ? error.code : 'MIGRATION_FAILED'
  console.error('Migration run failed. Check the database configuration and migration files.', {
    code,
  })
  process.exitCode = 1
} finally {
  await closeDatabasePool()
}
