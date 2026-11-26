import { z } from 'zod'

const lowercaseSlug = (maximum) =>
  z
    .string()
    .min(1)
    .max(maximum)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Expected a lowercase URL slug.')

const slugSchema = lowercaseSlug(200)
const categorySlugSchema = lowercaseSlug(150)

const positiveIntegerQuery = (defaultValue, maximum) =>
  z
    .string()
    .regex(/^\d+$/, 'Expected a whole number.')
    .default(String(defaultValue))
    .transform(Number)
    .pipe(z.number().int().min(1).max(maximum))

const priceQuery = z
  .string()
  .regex(/^\d{1,10}(?:\.\d{1,2})?$/, 'Expected a price with up to two decimals.')
  .optional()

const listingQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(100).optional(),
    category: categorySlugSchema.optional(),
    minPrice: priceQuery,
    maxPrice: priceQuery,
    size: z.string().trim().min(1).max(50).optional(),
    color: z.string().trim().min(1).max(80).optional(),
    availability: z.enum(['in-stock', 'low-stock', 'out-of-stock']).optional(),
    sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
    page: positiveIntegerQuery(1, 1000000),
    limit: positiveIntegerQuery(12, 100),
  })
  .strict()
  .refine(
    ({ minPrice, maxPrice }) =>
      minPrice === undefined ||
      maxPrice === undefined ||
      priceInCents(minPrice) <= priceInCents(maxPrice),
    { path: ['maxPrice'], message: 'Maximum price must not be less than minimum price.' },
  )

function priceInCents(price) {
  const [whole, fraction = ''] = price.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

export const categoryListSchema = {
  query: z.object({}).strict(),
}

export const productListSchema = {
  query: listingQuerySchema,
}

export const productDetailSchema = {
  params: z.object({ slug: slugSchema }).strict(),
}
