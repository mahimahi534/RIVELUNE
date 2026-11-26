import { z } from 'zod'

const databaseEnvironmentSchema = z.object({
  MYSQL_HOST: z.string().trim().min(1),
  MYSQL_PORT: z.coerce.number().int().min(1).max(65535),
  MYSQL_USER: z.string().trim().min(1),
  MYSQL_PASSWORD: z.string(),
  MYSQL_DATABASE: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers, and underscores only.'),
})

const databaseKeys = [
  'MYSQL_HOST',
  'MYSQL_PORT',
  'MYSQL_USER',
  'MYSQL_PASSWORD',
  'MYSQL_DATABASE',
]

export function parseDatabaseConfig(environment) {
  const isConfigured = databaseKeys.some((key) => environment[key] !== undefined)
  if (!isConfigured) {
    return {
      configured: false,
    }
  }

  const result = databaseEnvironmentSchema.safeParse(environment)
  if (!result.success) {
    const invalidKeys = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ]
    throw new Error(
      `Invalid MySQL configuration. Check these environment variables: ${invalidKeys.join(', ')}.`,
    )
  }

  return {
    configured: true,
    host: result.data.MYSQL_HOST,
    port: result.data.MYSQL_PORT,
    user: result.data.MYSQL_USER,
    password: result.data.MYSQL_PASSWORD,
    database: result.data.MYSQL_DATABASE,
  }
}
