import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { decodeSecret, CSRF_LIFETIME_SECONDS } from './config.js'

function signature(payload, secret = decodeSecret('CSRF_SECRET')) {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

function safeEqual(left, right) {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}

export function issueCsrfToken(now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + CSRF_LIFETIME_SECONDS
  const nonce = randomBytes(32).toString('base64url')
  const payload = `${expiresAt}.${nonce}`
  return { token: `${payload}.${signature(payload)}`, expiresAt: expiresAt * 1000 }
}

export function verifyCsrfToken(token, now = Date.now()) {
  if (typeof token !== 'string') return false
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [expiryText, nonce, suppliedSignature] = parts
  if (!/^\d+$/.test(expiryText) || !/^[A-Za-z0-9_-]{40,}$/.test(nonce) || !/^[A-Za-z0-9_-]{43}$/.test(suppliedSignature)) return false

  const expiry = Number(expiryText)
  const nowSeconds = Math.floor(now / 1000)
  if (!Number.isSafeInteger(expiry) || expiry <= nowSeconds || expiry > nowSeconds + CSRF_LIFETIME_SECONDS) return false
  return safeEqual(signature(`${expiryText}.${nonce}`), suppliedSignature)
}
