import { createHash, timingSafeEqual } from 'node:crypto'
import { config } from '../config/env.js'

export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60
export const ADMIN_SESSION_COOKIE = config.environment === 'production'
  ? '__Host-rivelune_admin_session'
  : 'rivelune_admin_session'

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function readSessionCookie(header = '') {
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0 || part.slice(0, separator).trim() !== ADMIN_SESSION_COOKIE) continue
    try {
      return decodeURIComponent(part.slice(separator + 1).trim())
    } catch {
      return ''
    }
  }
  return ''
}

export function setSessionCookie(response, token) {
  const attributes = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${ADMIN_SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (config.environment === 'production') attributes.push('Secure')
  response.append('Set-Cookie', attributes.join('; '))
}

export function clearSessionCookie(response) {
  const attributes = [
    `${ADMIN_SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (config.environment === 'production') attributes.push('Secure')
  response.append('Set-Cookie', attributes.join('; '))
}

export function tokensMatch(first, second) {
  if (typeof first !== 'string' || typeof second !== 'string') return false
  const firstBuffer = Buffer.from(first)
  const secondBuffer = Buffer.from(second)
  return firstBuffer.length === secondBuffer.length &&
    timingSafeEqual(firstBuffer, secondBuffer)
}
