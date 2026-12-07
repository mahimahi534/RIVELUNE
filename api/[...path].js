import { randomUUID } from 'node:crypto'
import app from '../server/src/app.js'

const diagnosticPaths = new Set([
  '/api/admin',
  '/api/admin/auth/me',
  '/admin',
  '/admin/auth/me',
])

function safePath(url) {
  const pathname = new URL(url || '/', 'http://vercel.invalid').pathname
    .replace(/\/+$/, '') || '/'

  return diagnosticPaths.has(pathname) ? pathname : '/other'
}

export function createVercelApiHandler(expressApp) {
  return function handler(request, response) {
    const query = request.query
    if (
      query &&
      typeof query === 'object' &&
      Object.hasOwn(query, '...path')
    ) {
      delete query['...path']
    }
    if (query && typeof query === 'object' && Object.hasOwn(query, 'adminPath')) {
      delete query.adminPath
    }

    const diagnosticId = randomUUID()
    request.riveluneDiagnosticId = diagnosticId

    console.info(JSON.stringify({
      event: 'vercel_api_entry',
      diagnosticId,
      method: request.method,
      path: safePath(request.url),
    }))

    return expressApp(request, response)
  }
}

export default createVercelApiHandler(app)
