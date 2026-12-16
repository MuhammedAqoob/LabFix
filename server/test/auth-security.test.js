import assert from 'node:assert/strict'
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'
import { test } from 'node:test'
import { hashPassword, verifyPassword } from '../src/security/passwords.js'
import { issueCsrfToken, verifyCsrfToken } from '../src/security/csrf.js'
import { cookieOptions, readCookie } from '../src/security/session-cookie.js'
import { getConfiguredClientOrigin, validateRequiredSecrets } from '../src/security/config.js'
import { validateEmail, validateName, validatePassword, rejectUnknownFields } from '../src/security/validation.js'

test('bcrypt hashes are salted and compare asynchronously', async () => {
  const first = await hashPassword('a sufficiently long password')
  const second = await hashPassword('a sufficiently long password')
  assert.notEqual(first, second)
  assert.match(first, /^\$2/)
  assert.equal(await verifyPassword('a sufficiently long password', first), true)
  assert.equal(await verifyPassword('a different password', first), false)
})

test('legacy Atlas scrypt hashes remain verifiable for safe login migration', async () => {
  const password = 'legacy-admin-password'
  const salt = randomBytes(16)
  const key = await promisify(scryptCallback)(password, salt, 64)
  const hash = `scrypt:${salt.toString('hex')}:${key.toString('hex')}`
  assert.equal(await verifyPassword(password, hash), true)
  assert.equal(await verifyPassword('wrong-password', hash), false)
})

test('CSRF token signature, nonce and expiry are validated', () => {
  process.env.CSRF_SECRET = randomBytes(32).toString('base64url')
  const issued = issueCsrfToken(1_700_000_000_000)
  assert.equal(verifyCsrfToken(issued.token, 1_700_000_000_000), true)
  const tokenParts = issued.token.split('.')
  tokenParts[2] = `${tokenParts[2][0] === 'a' ? 'b' : 'a'}${tokenParts[2].slice(1)}`
  assert.equal(verifyCsrfToken(tokenParts.join('.'), 1_700_000_000_000), false)
  assert.equal(verifyCsrfToken(issued.token, issued.expiresAt + 1), false)
  assert.equal(verifyCsrfToken(undefined), false)
})

test('cookie parsing handles encoded values and malformed encoding', () => {
  assert.equal(readCookie({ headers: { cookie: 'other=x; labfix_csrf=token%2Bvalue' } }, 'labfix_csrf'), 'token+value')
  assert.equal(readCookie({ headers: { cookie: 'labfix_csrf=%E0%A4%A' } }, 'labfix_csrf'), null)
  assert.equal(readCookie({ headers: {} }, 'labfix_csrf'), null)
})

test('cookie policies vary by environment and preserve the required lifetimes', () => {
  const localAuth = cookieOptions('auth', 'development')
  assert.equal(localAuth.httpOnly, true)
  assert.equal(localAuth.sameSite, 'lax')
  assert.equal(localAuth.secure, false)
  assert.equal(localAuth.maxAge, 60 * 60 * 1000)
  const productionAuth = cookieOptions('auth', 'production')
  assert.equal(productionAuth.sameSite, 'none')
  assert.equal(productionAuth.secure, true)
  const productionCsrf = cookieOptions('csrf', 'production')
  assert.equal(productionCsrf.httpOnly, true)
  assert.equal(productionCsrf.maxAge, 15 * 60 * 1000)
})

test('backend validators enforce email, name, password, and registration field allowlist', () => {
  assert.equal(validateEmail('person@example.test'), true)
  assert.equal(validateEmail('not-an-email'), false)
  assert.equal(validateName('A'), false)
  assert.equal(validateName('Al'), true)
  assert.equal(validateName('x'.repeat(101)), false)
  assert.equal(validatePassword('short'), false)
  assert.equal(validatePassword('123456789012'), true)
  assert.equal(validatePassword('🙂'.repeat(18)), true)
  assert.equal(validatePassword('🙂'.repeat(19)), false)
  assert.equal(rejectUnknownFields({ name: 'Al', email: 'a@b.c', password: 'long enough password' }, ['name', 'email', 'password']), true)
  assert.equal(rejectUnknownFields({ name: 'Al', email: 'a@b.c', password: 'long enough password', role: 'admin' }, ['name', 'email', 'password']), false)
})

test('required secrets reject missing or short material and CORS rejects wildcard origins', () => {
  const originalJwt = process.env.JWT_SECRET
  const originalCsrf = process.env.CSRF_SECRET
  const originalOrigin = process.env.CLIENT_ORIGIN
  try {
    process.env.JWT_SECRET = randomBytes(32).toString('base64url')
    process.env.CSRF_SECRET = randomBytes(32).toString('base64url')
    assert.doesNotThrow(validateRequiredSecrets)
    process.env.CSRF_SECRET = process.env.JWT_SECRET
    assert.throws(validateRequiredSecrets, /independently generated and different/)
    process.env.CSRF_SECRET = randomBytes(32).toString('base64url')
    process.env.JWT_SECRET = randomBytes(16).toString('base64url')
    assert.throws(validateRequiredSecrets, /JWT_SECRET/)
    process.env.CLIENT_ORIGIN = '*'
    assert.throws(getConfiguredClientOrigin, /cannot be/)
  } finally {
    if (originalJwt === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalJwt
    if (originalCsrf === undefined) delete process.env.CSRF_SECRET; else process.env.CSRF_SECRET = originalCsrf
    if (originalOrigin === undefined) delete process.env.CLIENT_ORIGIN; else process.env.CLIENT_ORIGIN = originalOrigin
  }
})
