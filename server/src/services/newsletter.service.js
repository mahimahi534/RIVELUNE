import { ApiError } from '../utils/ApiError.js'

export function createNewsletterService(pool, { logger = console } = {}) {
  return {
    async subscribe(email, companyId) {
      if (!pool) {
        throw new ApiError(
          503,
          'NEWSLETTER_UNAVAILABLE',
          'We could not save your subscription right now. Please try again later.',
        )
      }

      try {
        await pool.execute(
          'INSERT INTO newsletter_subscribers (company_id, email) VALUES (?, ?)',
          [companyId, email],
        )
        return { alreadySubscribed: false }
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') {
          return { alreadySubscribed: true }
        }
        logger.error('Newsletter subscription could not be stored.', {
          code: error?.code ?? 'DATABASE_ERROR',
        })
        throw new ApiError(
          503,
          'NEWSLETTER_UNAVAILABLE',
          'We could not save your subscription right now. Please try again later.',
        )
      }
    },
  }
}
