import { z } from 'zod'

export const newsletterSubscriptionSchema = {
  body: z.object({
    email: z.string()
      .trim()
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
  }).strict(),
}
