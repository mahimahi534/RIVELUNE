import { config as loadDotEnv } from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { parseDatabaseConfig } from './databaseConfig.js'
import { parseCloudinaryConfig } from './cloudinaryConfig.js'

const cloudinaryEnvironmentKeys = [
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
]
const cloudinaryEnvironmentBeforeDotEnv = Object.fromEntries(
  cloudinaryEnvironmentKeys.map((key) => [key, process.env[key]]),
)
const serverEnvironmentPath = fileURLToPath(new URL('../../.env', import.meta.url))
const serverEnvironmentLoad = loadDotEnv({
  path: serverEnvironmentPath,
  quiet: true,
})
const serverEnvironmentValues = serverEnvironmentLoad.parsed ?? {}
const normalizeCredential = (value) => typeof value === 'string' ? value.trim() : value

export const cloudinaryEnvironmentDiagnostics = {
  serverEnvFileLoaded: !serverEnvironmentLoad.error,
  serverEnvVariablesPresent: Object.fromEntries(
    cloudinaryEnvironmentKeys.map((key) => [
      key,
      typeof serverEnvironmentValues[key] === 'string' && serverEnvironmentValues[key].length > 0,
    ]),
  ),
  processEnvironmentOverrides: cloudinaryEnvironmentKeys.filter((key) => {
    const processValue = cloudinaryEnvironmentBeforeDotEnv[key]
    return processValue !== undefined &&
      normalizeCredential(processValue) !== normalizeCredential(serverEnvironmentValues[key])
  }),
}

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  FRONTEND_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://127.0.0.1:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(100),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  STOREFRONT_ROOT_DOMAIN: z.string().trim().toLowerCase().optional(),
  DEFAULT_COMPANY_SLUG: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .default('rivelune'),
  PRIVATE_PAYMENT_RECEIPT_DIR: z.string().trim().min(1).optional(),
})

const parsedEnvironment = environmentSchema.safeParse(process.env)
if (!parsedEnvironment.success) {
  const issues = parsedEnvironment.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ')
  throw new Error(`Invalid server environment configuration: ${issues}`)
}

const parsed = parsedEnvironment.data
if (parsed.NODE_ENV === 'production' && !process.env.FRONTEND_ORIGINS) {
  throw new Error('FRONTEND_ORIGINS must be configured before running in production.')
}

const frontendOrigins = parsed.FRONTEND_ORIGINS.split(',').map((origin) => origin.trim())
if (
  frontendOrigins.length === 0 ||
  frontendOrigins.some((origin) => {
    try {
      const url = new URL(origin)
      return !['http:', 'https:'].includes(url.protocol) || url.origin !== origin
    } catch {
      return true
    }
  })
) {
  throw new Error('FRONTEND_ORIGINS must contain comma-separated HTTP(S) origins only.')
}

if (parsed.NODE_ENV === 'production' && frontendOrigins.some((origin) => origin.startsWith('http://'))) {
  throw new Error('FRONTEND_ORIGINS must use HTTPS origins in production.')
}

if (
  parsed.STOREFRONT_ROOT_DOMAIN &&
  (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(parsed.STOREFRONT_ROOT_DOMAIN) ||
    parsed.STOREFRONT_ROOT_DOMAIN.includes('..'))
) {
  throw new Error('STOREFRONT_ROOT_DOMAIN must be a valid DNS hostname.')
}

if (parsed.NODE_ENV === 'production' && !parsed.PRIVATE_PAYMENT_RECEIPT_DIR) {
  throw new Error(
    'PRIVATE_PAYMENT_RECEIPT_DIR must be an absolute private directory in production.',
  )
}

if (parsed.NODE_ENV === 'production' && parsed.PRIVATE_PAYMENT_RECEIPT_DIR &&
  !path.isAbsolute(parsed.PRIVATE_PAYMENT_RECEIPT_DIR)) {
  throw new Error('PRIVATE_PAYMENT_RECEIPT_DIR must be absolute in production.')
}

export const config = {
  environment: parsed.NODE_ENV,
  host: parsed.HOST,
  port: parsed.PORT,
  frontendOrigins,
  rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
  rateLimitMax: parsed.RATE_LIMIT_MAX,
  trustProxy: parsed.TRUST_PROXY,
  storefrontRootDomain: parsed.STOREFRONT_ROOT_DOMAIN ?? null,
  defaultCompanySlug: parsed.DEFAULT_COMPANY_SLUG,
  database: parseDatabaseConfig(process.env),
  cloudinary: parseCloudinaryConfig(process.env),
  paymentReceiptDirectory: path.resolve(
    parsed.PRIVATE_PAYMENT_RECEIPT_DIR ??
      fileURLToPath(new URL('../../private-data/payment-receipts/', import.meta.url)),
  ),
}
