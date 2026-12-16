import { timingSafeEqual } from 'node:crypto'
import { csrfCookieName, readCookie } from '../security/session-cookie.js'
import { getConfiguredClientOrigin } from '../security/config.js'
import { verifyCsrfToken } from '../security/csrf.js'

const stateChangingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function safeEqual(left, right) {
  const leftBytes = Buffer.from(left || '')
  const rightBytes = Buffer.from(right || '')
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

export function verifyOrigin(request, response, next) {
  if (request.get('origin') !== getConfiguredClientOrigin()) {
    return response.status(403).json({ status: 'error', code: 'origin_forbidden', message: 'Origin not allowed' })
  }
  return next()
}

export function verifyCsrf(request, response, next) {
  const cookieToken = readCookie(request, csrfCookieName)
  const headerToken = request.get('x-csrf-token')
  if (!safeEqual(cookieToken, headerToken) || !verifyCsrfToken(cookieToken) || !verifyCsrfToken(headerToken)) {
    return response.status(403).json({ status: 'error', code: 'csrf_invalid', message: 'CSRF validation failed' })
  }
  return next()
}

export function protectStateChangingRequests(request, response, next) {
  if (!stateChangingMethods.has(request.method)) return next()
  return verifyOrigin(request, response, () => verifyCsrf(request, response, next))
}
