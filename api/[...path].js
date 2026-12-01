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

export default function handler(request, response) {
  const diagnosticId = randomUUID()
  request.riveluneDiagnosticId = diagnosticId

  console.info(JSON.stringify({
    event: 'vercel_api_entry',
    diagnosticId,
    method: request.method,
    path: safePath(request.url),
  }))

  return app(request, response)
}
