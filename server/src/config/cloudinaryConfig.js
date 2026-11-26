import { z } from 'zod'

const cloudinarySchema = z.object({
  CLOUDINARY_CLOUD_NAME: z.string().trim().min(1).max(255),
  CLOUDINARY_API_KEY: z.string().trim().min(1).max(255),
  CLOUDINARY_API_SECRET: z.string().trim().min(1).max(512),
})

const cloudinaryKeys = [
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
]

export function parseCloudinaryConfig(environment) {
  const isConfigured = cloudinaryKeys.some((key) => environment[key] !== undefined)
  if (!isConfigured) return null

  const result = cloudinarySchema.safeParse(environment)
  if (!result.success) {
    const invalidKeys = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ]
    throw new Error(
      `Invalid Cloudinary configuration. Check these environment variables: ${invalidKeys.join(', ')}.`,
    )
  }

  return {
    cloudName: result.data.CLOUDINARY_CLOUD_NAME,
    apiKey: result.data.CLOUDINARY_API_KEY,
    apiSecret: result.data.CLOUDINARY_API_SECRET,
  }
}
