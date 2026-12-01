import { z } from 'zod'

const id = z
  .string()
  .regex(/^[1-9]\d{0,19}$/)
  .refine((value) =>
    /^[1-9]\d{0,19}$/.test(value) &&
    BigInt(value) <= 18446744073709551615n,
  )
const productIdentifier = z.union([
  id,
  z.string().trim().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
])

const itemKey = ({ productId, variantSku }) => `${productId}:${variantSku.toUpperCase()}`

export const guestPhoneSchema = z
  .string()
  .trim()
  .min(7)
  .max(32)
  .regex(/^\+?[0-9][0-9\s().-]*$/)
  .transform((value) => {
    const digits = value.replace(/\D/g, '')
    if (digits.length === 11 && digits.startsWith('0')) return `+92${digits.slice(1)}`
    if (digits.length >= 10 && digits.startsWith('92')) return `+${digits}`
    return `+${digits}`
  })
  .refine((value) => {
    const digits = value.replace(/\D/g, '')
    return digits.length >= 7 && digits.length <= 15
  }, 'Enter a valid phone number.')

const items = z.array(z.object({
  productId: productIdentifier,
  variantId: id.optional(),
  colorId: id.nullable().optional(),
  variantSku: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(99),
  notes: z.string().trim().max(500).optional().default(''),
}).strict()).min(1).max(30).refine(
  (lines) => new Set(lines.map(itemKey)).size === lines.length,
  'Each product variant may only appear once.',
)

const couponCode = z.string().trim().min(1).max(60).transform((value) => value.toUpperCase()).optional()
const city = z.string().trim().min(1).max(120)
const region = z.string().trim().min(1).max(160)

export const checkoutQuoteSchema = {
  body: z.object({
    items,
    city,
    region,
    couponCode,
  }).strict(),
}

export const guestOrderSchema = {
  body: z.object({
    items,
    customer: z.object({
      name: z.string().trim().min(2).max(160),
      phone: guestPhoneSchema,
      email: z.union([z.string().trim().email().max(254), z.literal('')]).optional()
        .transform((value) => value || null),
    }).strict(),
    delivery: z.object({
      country: z.literal('PK'),
      city,
      region,
      address: z.string().trim().min(6).max(2000),
      instructions: z.string().trim().max(2000).optional().default(''),
    }).strict(),
    couponCode,
    paymentMethod: z.enum(['cod', 'easypaisa', 'jazzcash']).default('cod'),
  }).strict(),
}

export const trackOrderSchema = {
  body: z.object({
    orderNumber: z.string().trim().min(8).max(50).regex(/^RL-[A-Z0-9-]+$/i),
    phone: guestPhoneSchema,
  }).strict(),
}

export const paymentProofUploadAuthorizationSchema = {
  body: z.object({
    orderNumber: z.string().trim().min(8).max(50).regex(/^RL-[A-Z0-9-]+$/i),
    phone: guestPhoneSchema,
  }).strict(),
}

export const paymentProofSchema = {
  body: z.object({
    orderNumber: z.string().trim().min(8).max(50).regex(/^RL-[A-Z0-9-]+$/i),
    phone: guestPhoneSchema,
    transactionReference: z.string().trim().min(3).max(120)
      .regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, 'Enter a valid transaction reference.'),
    uploadedReceipt: z.object({
      publicId: z.string().max(100).regex(
        /^rivelune\/payment-receipts\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      timestamp: z.number().int(),
      signature: z.string().regex(/^[0-9a-f]{40}$/i),
      context: z.string().max(100),
      originalFilename: z.string().max(1024),
    }).strict(),
  }).strict(),
}

