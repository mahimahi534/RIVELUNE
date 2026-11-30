import { z } from 'zod'

const databaseEnvironmentSchema = z.object({
  DATABASE_URL: z.string().trim().url(),
})

export function parseDatabaseConfig(environment) {
  if (environment.DATABASE_URL === undefined) {
    return { configured: false }
  }

  const result = databaseEnvironmentSchema.safeParse(environment)
  if (!result.success) {
    throw new Error(
      'Invalid PostgreSQL configuration. Check the DATABASE_URL environment variable.',
    )
  }

  const parsedUrl = new URL(result.data.DATABASE_URL)
  if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// scheme.')
  }

  return {
    configured: true,
    connectionString: result.data.DATABASE_URL,
  }
}
