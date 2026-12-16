import { Buffer } from 'node:buffer'

export const JWT_ISSUER = 'labfix'
export const JWT_AUDIENCE = 'labfix-web'
export const JWT_LIFETIME_SECONDS = 60 * 60
export const CSRF_LIFETIME_SECONDS = 15 * 60

export function decodeSecret(name) {
  const encoded = process.env[name]
  if (!encoded) throw new Error(`${name} is required. Generate an independent 32-byte secret and encode it as base64url.`)

  const secret = Buffer.from(encoded, 'base64url')
  if (secret.length < 32 || secret.toString('base64url') !== encoded) {
    throw new Error(`${name} must be canonical base64url encoding of at least 32 cryptographically random bytes.`)
  }
  return secret
}

export function validateRequiredSecrets() {
  const jwtSecret = decodeSecret('JWT_SECRET')
  const csrfSecret = decodeSecret('CSRF_SECRET')
  if (jwtSecret.equals(csrfSecret)) throw new Error('JWT_SECRET and CSRF_SECRET must be independently generated and different.')
}

export function getConfiguredClientOrigin() {
  const configured = process.env.CLIENT_ORIGIN || 'http://localhost:5173'
  if (configured === '*') throw new Error('CLIENT_ORIGIN cannot be "*" when credentialed CORS is enabled.')

  let parsed
  try { parsed = new URL(configured) } catch {
    throw new Error('CLIENT_ORIGIN must be a single http:// or https:// origin.')
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== configured) {
    throw new Error('CLIENT_ORIGIN must be a single http:// or https:// origin without a path or trailing slash.')
  }
  return parsed.origin
}
