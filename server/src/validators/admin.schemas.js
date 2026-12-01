import { isIP } from 'node:net'
import { z } from 'zod'

const id = z
  .string()
  .regex(/^[1-9]\d{0,19}$/, 'Expected a positive ID.')
  .refine((value) => BigInt(value) <= 18446744073709551615n, 'ID exceeds the supported range.')
const slug = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and hyphens.')
const money = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/, 'Enter a price with up to two decimals.')
const status = z.enum(['draft', 'active', 'archived'])
const attributes = z.object({
  fabric: z.string().trim().max(160).nullable().optional(),
  fit: z.string().trim().max(160).nullable().optional(),
  pattern: z.string().trim().max(120).nullable().optional(),
  season: z.string().trim().max(120).nullable().optional(),
  occasion: z.string().trim().max(160).nullable().optional(),
  careInstructions: z.string().trim().max(5000).nullable().optional(),
  sizeGuide: z.string().trim().max(5000).nullable().optional(),
}).strict()

const productFields = {
  name: z.string().trim().min(1).max(180),
  slug,
  sku: z.string().trim().min(1).max(80),
  description: z.string().max(20000),
  categoryId: id.nullable(),
  price: money,
  salePrice: money.nullable(),
  attributes,
}

function isValidPriceRelation(value) {
  if (!value.price || !value.salePrice) return true
  const toCents = (price) => {
    const [whole, fraction = ''] = price.split('.')
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  }
  return toCents(value.salePrice) <= toCents(value.price)
}

function hasUpdates(value) {
  return Object.keys(value).length > 0
}

const decimalPriceQuery = z
  .string()
  .regex(/^\d{1,10}(?:\.\d{1,2})?$/)
  .optional()

const categoryFields = {
  name: z.string().trim().min(1).max(120),
  slug: slug.max(150),
  description: z.string().max(5000).nullable(),
  parentCategoryId: id.nullable(),
  isActive: z.boolean(),
}

const imageUrl = z.string().url().max(2048).refine((value) => {
  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      hostname.includes('.') &&
      isIP(hostname) === 0 &&
      !['localhost', 'home.arpa'].includes(hostname) &&
      !['.localhost', '.local', '.internal', '.home.arpa'].some((suffix) =>
        hostname.endsWith(suffix),
      )
  } catch {
    return false
  }
}, 'Use a public HTTPS image URL.')

const colorHex = z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable()

export const adminLoginSchema = {
  body: z.object({
    email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
    password: z.string().min(1).max(72).refine(
      (value) => Buffer.byteLength(value) <= 72,
      'Password must be no more than 72 bytes.',
    ),
  }).strict(),
}

export const adminProductListSchema = {
  query: z.object({
    search: z.string().trim().max(100).optional(),
    status: status.optional(),
    categoryId: id.optional(),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sort: z.enum(['newest', 'oldest', 'name']).default('newest'),
  }).strict(),
}

export const adminProductIdSchema = {
  params: z.object({ id }).strict(),
}

export const adminProductCreateSchema = {
  body: z.object({
    ...productFields,
    categoryId: productFields.categoryId.optional(),
    salePrice: productFields.salePrice.optional(),
    status: z.enum(['draft', 'active']).default('draft'),
  }).strict().refine(isValidPriceRelation, {
    path: ['salePrice'],
    message: 'Sale price cannot exceed the regular price.',
  }),
}

export const adminProductUpdateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    name: productFields.name.optional(),
    slug: productFields.slug.optional(),
    sku: productFields.sku.optional(),
    description: productFields.description.optional(),
    categoryId: productFields.categoryId.optional(),
    price: productFields.price.optional(),
    salePrice: productFields.salePrice.optional(),
    attributes: productFields.attributes.optional(),
  }).strict().refine(hasUpdates, 'Provide at least one product field to update.'),
}

export const adminProductStatusSchema = {
  params: z.object({ id }).strict(),
  body: z.object({ status }).strict(),
}

export const adminCategoryListSchema = {
  query: z.object({}).strict(),
}

export const adminCategoryCreateSchema = {
  body: z.object({
    name: categoryFields.name,
    slug: categoryFields.slug,
    description: categoryFields.description.optional(),
    parentCategoryId: categoryFields.parentCategoryId.optional(),
    isActive: categoryFields.isActive.default(true),
  }).strict(),
}

export const adminCategoryUpdateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    name: categoryFields.name.optional(),
    slug: categoryFields.slug.optional(),
    description: categoryFields.description.optional(),
    parentCategoryId: categoryFields.parentCategoryId.optional(),
    isActive: categoryFields.isActive.optional(),
  }).strict().refine(hasUpdates, 'Provide at least one category field to update.'),
}

export const adminImageCreateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    url: imageUrl,
    altText: z.string().trim().max(255).nullable().optional(),
    colorId: id.nullable().optional(),
    colorName: z.string().trim().min(1).max(80).nullable().optional(),
    isPrimary: z.boolean().default(false),
  }).strict().refine(
    ({ colorId, colorName }) => !(colorId && colorName),
    'Provide a colour ID or legacy colour name, not both.',
  ),
}

export const adminImageUploadSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    altText: z.string().trim().max(255).optional(),
    colorId: id.optional(),
    colorName: z.string().trim().min(1).max(80).optional(),
  }).strict().refine(
    ({ colorId, colorName }) => !(colorId && colorName),
    'Provide a colour ID or legacy colour name, not both.',
  ),
}

export const adminImageUploadCompleteSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    altText: z.string().trim().max(255).optional(),
    colorId: id.optional(),
    colorName: z.string().trim().min(1).max(80).optional(),
    uploadedImage: z.object({
      publicId: z.string().max(240).regex(
        /^rivelune\/(?:products|companies)\/[1-9]\d{0,19}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      ),
      timestamp: z.number().int(),
      signature: z.string().regex(/^[0-9a-f]{40}$/i),
      context: z.string().max(180),
    }).strict(),
  }).strict().refine(
    ({ colorId, colorName }) => !(colorId && colorName),
    'Provide a colour ID or legacy colour name, not both.',
  ),
}

export const adminImageOrderSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    imageIds: z.array(id).min(1).max(100),
    primaryImageId: id,
  }).strict().refine(
    ({ imageIds, primaryImageId }) =>
      new Set(imageIds).size === imageIds.length && imageIds.includes(primaryImageId),
    'Image IDs must be unique and include the primary image.',
  ),
}

export const adminProductColorCreateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    name: z.string().trim().min(1).max(80),
    colorHex,
  }).strict(),
}

export const adminProductColorUpdateSchema = {
  params: z.object({ id, colorId: id }).strict(),
  body: z.object({
    name: z.string().trim().min(1).max(80).optional(),
    colorHex: colorHex.optional(),
    isActive: z.boolean().optional(),
  }).strict().refine(hasUpdates, 'Provide at least one colour field to update.'),
}

export const adminImageColorOrderSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    colorId: id.nullable(),
    imageIds: z.array(id).min(1).max(100),
    primaryImageId: id,
  }).strict().refine(
    ({ imageIds, primaryImageId }) =>
      new Set(imageIds).size === imageIds.length && imageIds.includes(primaryImageId),
    'Image IDs must be unique and include the primary image.',
  ),
}

export const adminImageDeleteSchema = {
  params: z.object({ id, imageId: id }).strict(),
}

export const adminVariantCreateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    sku: z.string().trim().min(1).max(100),
    size: z.string().trim().min(1).max(50),
    colorId: id.optional(),
    color: z.string().trim().min(1).max(80).optional(),
    colorHex: colorHex.optional(),
    quantity: z.number().int().min(0).max(1000000).default(0),
    lowStockThreshold: z.number().int().min(0).max(1000000).default(5),
  }).strict().refine(
    ({ colorId, color }) => Boolean(colorId || color),
    'Choose a colour.',
  ),
}

export const adminVariantUpdateSchema = {
  params: z.object({ id, variantId: id }).strict(),
  body: z.object({
    sku: z.string().trim().min(1).max(100).optional(),
    size: z.string().trim().min(1).max(50).optional(),
    colorId: id.optional(),
    color: z.string().trim().min(1).max(80).optional(),
    colorHex: colorHex.optional(),
    isActive: z.boolean().optional(),
  }).strict().refine(hasUpdates, 'Provide at least one variant field to update.'),
}

export const adminInventoryUpdateSchema = {
  params: z.object({ id, variantId: id }).strict(),
  body: z.object({
    quantity: z.number().int().min(0).max(1000000),
    reason: z.enum(['restock', 'sale', 'return', 'correction', 'reservation', 'release']),
    notes: z.string().trim().max(500).nullable().optional(),
  }).strict(),
}

export const adminInventoryListSchema = {
  query: z.object({
    search: z.string().trim().max(100).optional(),
    lowStock: z.enum(['true', 'false']).optional(),
  }).strict(),
}

export const adminOrderListSchema = {
  query: z.object({
    status: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned']).optional(),
    paymentStatus: z.enum(['pending', 'verified', 'failed', 'refunded']).optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }).strict(),
}

export const adminOrderIdSchema = {
  params: z.object({ id }).strict(),
}

export const adminOrderStatusSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    status: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned']),
    note: z.string().trim().max(500).optional(),
  }).strict(),
}

export const adminOrderNoteSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    note: z.string().trim().min(1).max(2000),
  }).strict(),
}

export const adminPaymentListSchema = {
  query: z.object({
    status: z.enum(['pending', 'verified', 'failed', 'refunded']).default('pending'),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }).strict(),
}

export const adminPaymentIdSchema = {
  params: z.object({ paymentId: id }).strict(),
}

export const adminPaymentReceiptSchema = {
  params: z.object({ paymentId: id, receiptId: id }).strict(),
}

export const adminPaymentRejectSchema = {
  params: z.object({ paymentId: id }).strict(),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
  }).strict(),
}

const paymentAccount = z.object({
  enabled: z.boolean(),
  accountName: z.string().trim().max(160).nullable(),
  accountNumber: z.string().trim().max(80).nullable(),
  instructions: z.string().trim().max(500).nullable(),
}).strict().refine(
  (account) => !account.enabled ||
    (account.accountName?.length > 0 && (account.accountNumber?.length ?? 0) >= 3),
  'Account name and number are required when a wallet payment method is enabled.',
)

export const adminPaymentSettingsSchema = {
  body: z.object({
    easypaisa: paymentAccount,
    jazzcash: paymentAccount,
  }).strict(),
}

export const adminShippingSettingsSchema = {
  body: z.object({
    defaultShippingFee: money,
    freeShippingThreshold: money.nullable(),
    cashOnDeliveryEnabled: z.boolean(),
  }).strict(),
}

export const adminShippingZoneCreateSchema = {
  body: z.object({
    code: z.string().trim().min(2).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().trim().min(1).max(140),
    description: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().default(true),
  }).strict(),
}

export const adminShippingZoneUpdateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    code: z.string().trim().min(2).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
    name: z.string().trim().min(1).max(140).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
  }).strict().refine(hasUpdates, 'Provide at least one shipping zone field to update.'),
}

const shippingRateFields = {
  shippingZoneId: id,
  city: z.string().trim().min(1).max(120),
  area: z.string().trim().max(160).nullable(),
  shippingFee: money,
  freeShippingThreshold: money.nullable(),
  minimumDeliveryDays: z.number().int().min(0).max(120).nullable(),
  maximumDeliveryDays: z.number().int().min(0).max(120).nullable(),
  isActive: z.boolean(),
}

function validDeliveryRange(value) {
  return value.minimumDeliveryDays === undefined ||
    value.minimumDeliveryDays === null ||
    value.maximumDeliveryDays === undefined ||
    value.maximumDeliveryDays === null ||
    value.maximumDeliveryDays >= value.minimumDeliveryDays
}

export const adminShippingRateCreateSchema = {
  body: z.object({
    ...shippingRateFields,
    area: shippingRateFields.area.optional().default(null),
    freeShippingThreshold: shippingRateFields.freeShippingThreshold.optional().default(null),
    minimumDeliveryDays: shippingRateFields.minimumDeliveryDays.optional().default(null),
    maximumDeliveryDays: shippingRateFields.maximumDeliveryDays.optional().default(null),
    isActive: shippingRateFields.isActive.default(true),
  }).strict().refine(validDeliveryRange, {
    path: ['maximumDeliveryDays'],
    message: 'Maximum delivery days cannot be less than minimum delivery days.',
  }),
}

export const adminShippingRateUpdateSchema = {
  params: z.object({ id }).strict(),
  body: z.object({
    shippingZoneId: shippingRateFields.shippingZoneId.optional(),
    city: shippingRateFields.city.optional(),
    area: shippingRateFields.area.optional(),
    shippingFee: shippingRateFields.shippingFee.optional(),
    freeShippingThreshold: shippingRateFields.freeShippingThreshold.optional(),
    minimumDeliveryDays: shippingRateFields.minimumDeliveryDays.optional(),
    maximumDeliveryDays: shippingRateFields.maximumDeliveryDays.optional(),
    isActive: shippingRateFields.isActive.optional(),
  }).strict().refine(hasUpdates, 'Provide at least one shipping rate field to update.')
    .refine(validDeliveryRange, {
      path: ['maximumDeliveryDays'],
      message: 'Maximum delivery days cannot be less than minimum delivery days.',
    }),
}

export const adminDecimalQuerySchema = decimalPriceQuery
