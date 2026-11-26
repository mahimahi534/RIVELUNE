import { ApiError } from '../utils/ApiError.js'

export function notFound(request, _response, next) {
  next(
    new ApiError(
      404,
      'NOT_FOUND',
      `No route matches ${request.method} ${request.path}.`,
    ),
  )
}
