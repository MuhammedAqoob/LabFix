import { createHash } from 'node:crypto'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'

const windowMs = 15 * 60 * 1000
const failures = new Map()

export const loginIpLimiter = rateLimit({
  windowMs,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', code: 'rate_limited', message: 'Too many login submissions; try again later' },
})

export function prepareLoginCredentials(request, response, next) {
  const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const password = typeof request.body?.password === 'string' ? request.body.password : ''
  if (!email || !password || Buffer.byteLength(password, 'utf8') > 72 || email.length > 254) {
    return response.status(400).json({ status: 'error', code: 'invalid_credentials', message: 'Email or password is invalid' })
  }

  const accountHash = createHash('sha256').update(email).digest('hex')
  // express-rate-limit's helper keeps IPv4 addresses exact and groups IPv6 by subnet,
  // avoiding trivial quota evasion by rotating privacy addresses.
  const ip = ipKeyGenerator(request.ip || request.socket.remoteAddress || '127.0.0.1')
  request.loginCredentials = { email, password }
  request.loginFailureKey = `${ip}:${accountHash}`
  next()
}

export function failedCredentialLimitReached(request) {
  const now = Date.now()
  for (const [key, entry] of failures) if (entry.resetAt <= now) failures.delete(key)
  const entry = failures.get(request.loginFailureKey)
  return Boolean(entry?.count >= 5 && entry.resetAt > now)
}

export function recordFailedCredential(request) {
  const now = Date.now()
  const current = failures.get(request.loginFailureKey)
  if (!current || current.resetAt <= now) failures.set(request.loginFailureKey, { count: 1, resetAt: now + windowMs })
  else current.count += 1
}

export function resetFailedCredentialCounter(request) {
  failures.delete(request.loginFailureKey)
}

// Test helpers keep in-memory state isolated between integration cases.
export function clearLoginFailureCounters() { failures.clear() }
export function resetLoginIpLimit(request) { return loginIpLimiter.resetKey(ipKeyGenerator(request.ip || request.socket.remoteAddress || '127.0.0.1')) }
