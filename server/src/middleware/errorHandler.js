export function errorHandler(error, _request, response, next) {
  if (response.headersSent) return next(error)

  const isInvalidJson = error.type === 'entity.parse.failed'
  const isApiError = Number.isInteger(error.statusCode) && typeof error.code === 'string'
  const statusCode = isApiError
    ? error.statusCode
    : isInvalidJson
      ? 400
      : Number.isInteger(error.status) && error.status >= 400 && error.status < 600
        ? error.status
        : 500
  const code = isApiError
    ? error.code
    : isInvalidJson
      ? 'INVALID_JSON'
      : statusCode === 413
        ? 'PAYLOAD_TOO_LARGE'
        : statusCode === 500
          ? 'INTERNAL_SERVER_ERROR'
          : 'BAD_REQUEST'
  const message = isApiError
    ? error.message
    : isInvalidJson
      ? 'Request body must contain valid JSON.'
      : statusCode === 413
        ? 'Request body is too large.'
        : statusCode === 500
          ? 'An unexpected server error occurred.'
          : 'The request could not be processed.'

  const expectedDatabaseUnavailable =
    isApiError && statusCode === 503 && code === 'DATABASE_UNAVAILABLE'
  if (statusCode >= 500 && !expectedDatabaseUnavailable) {
    console.error('Unhandled API error.', error)
  }

  const payload = { error: { code, message } }
  if (isApiError && error.details) payload.error.details = error.details
  return response.status(statusCode).json(payload)
}
