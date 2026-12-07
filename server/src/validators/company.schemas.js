import { z } from 'zod'

const id = z.string().regex(/^[1-9]\d{0,19}$/)
const subdomain = z.string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/)
  .refine((value) => !['www', 'api', 'admin', 'mail', 'ftp'].includes(value))
const publicUrl = z.string().url().max(2048).refine((value) => {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
})
const domain = z.string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
  .refine((value) => !value.endsWith('.rivelune.com'))

const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase())
const companyFields = {
  companyName: z.string().trim().min(1).max(180),
  storeName: z.string().trim().min(1).max(120),
  subdomain,
  logoUrl: publicUrl.nullable(),
  faviconUrl: publicUrl.nullable(),
  stampUrl: publicUrl.nullable(),
  tagline: z.string().trim().max(180).nullable(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  theme: z.enum(['light', 'dark', 'system']),
  description: z.string().max(5000).nullable(),
  contactEmail: email.nullable(),
  contactPhone: z.string().trim().max(32).nullable(),
  address: z.string().trim().max(2000).nullable(),
  city: z.string().trim().max(120).nullable(),
  country: z.string().trim().min(1).max(120),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  timezone: z.string().trim().min(1).max(64),
}

export const companyUpdateSchema = {
  body: z.object(companyFields).partial().strict().refine((value) => Object.keys(value).length > 0),
}

export const companyDomainSchema = {
  body: z.object({ domain }).strict(),
}

export const companyInvitationSchema = {
  body: z.object({
    email,
    fullName: z.string().trim().min(1).max(160),
    role: z.enum(['admin', 'staff']),
  }).strict(),
}

export const platformCompanyCreateSchema = {
  body: z.object({
    companyName: companyFields.companyName,
    storeName: companyFields.storeName,
    subdomain,
    ownerEmail: email,
    ownerName: z.string().trim().min(1).max(160),
    country: z.string().trim().min(1).max(120).default('Pakistan'),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('PKR'),
    timezone: z.string().trim().min(1).max(64).default('Asia/Karachi'),
  }).strict(),
}

export const companyRegistrationSchema = {
  body: z.object({
    companyName: companyFields.companyName,
    storeName: companyFields.storeName,
    subdomain,
    ownerName: z.string().trim().min(1).max(160),
    ownerEmail: email,
    password: z.string().min(12).max(72).refine((value) => Buffer.byteLength(value) <= 72),
    country: z.string().trim().min(1).max(120).default('Pakistan'),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('PKR'),
    timezone: z.string().trim().min(1).max(64).default('Asia/Karachi'),
  }).strict(),
}

export const invitationAcceptSchema = {
  body: z.object({
    token: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/),
    password: z.string().min(12).max(72).refine((value) => Buffer.byteLength(value) <= 72),
  }).strict(),
}

export const companyUploadSchema = {
  body: z.object({
    brandType: z.enum(['logo', 'favicon', 'stamp']),
  }).strict(),
}

export const companyUploadCompleteSchema = {
  body: z.object({
    brandType: z.enum(['logo', 'favicon', 'stamp']),
    uploadedImage: z.object({
      publicId: z.string().max(240).regex(
        /^rivelune\/(?:products|companies)\/[1-9]\d{0,19}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      timestamp: z.number().int(),
      signature: z.string().regex(/^[0-9a-f]{40}$/i),
      context: z.string().max(180),
    }).strict(),
  }).strict(),
}

export const platformCompanyIdSchema = {
  params: z.object({ id }).strict(),
}

export const platformCompanyUpdateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    isActive: z.boolean().optional(),
    planKey: z.enum(['starter', 'growth', 'scale']).optional(),
    subscriptionStatus: z.enum(['trialing', 'active', 'past_due', 'canceled', 'suspended']).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0),
}

export const companyAdminUpdateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    role: z.enum(['admin', 'staff']).optional(),
    isActive: z.boolean().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0),
}
