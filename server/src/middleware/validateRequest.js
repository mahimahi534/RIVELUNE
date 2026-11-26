import { ApiError } from '../utils/ApiError.js'

const requestParts = ['body', 'params', 'query', 'headers']

export function validateRequest(schemas) {
  return function requestValidationMiddleware(request, response, next) {
    const validated = {}

    for (const part of requestParts) {
      const schema = schemas[part]
      if (!schema) continue

      const result = schema.safeParse(request[part])
      if (!result.success) {
        const details = result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }))
        return next(
          new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', details),
        )
      }

      validated[part] = result.data
    }

    response.locals.validatedRequest = validated
    return next()
  }
}
