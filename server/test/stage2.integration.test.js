import assert from 'node:assert/strict'
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'
import { SignJWT } from 'jose'
import request from 'supertest'
import { after, before, describe, test } from 'node:test'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture
let app
let mongoose
let User
let connectDatabase
let verifyCsrfToken
let signAuthToken
let verifyAuthToken
let cookieOptions
let csrfCookieName
let authCookieName
let hashPassword
let verifyPassword
let validatePassword
let validateName
let seedAdmin

describe('Stage 2 integration', { concurrency: false }, () => {
before(async () => {
  fixture = await startIsolatedDatabase()
  ;({ app, mongoose, User } = fixture)
  ;({ connectDatabase } = await import('../src/database.js'))
  ;({ verifyCsrfToken } = await import('../src/security/csrf.js'))
  ;({ signAuthToken, verifyAuthToken } = await import('../src/security/jwt.js'))
  ;({ cookieOptions, csrfCookieName, authCookieName } = await import('../src/security/session-cookie.js'))
  ;({ hashPassword, verifyPassword } = await import('../src/security/passwords.js'))
  ;({ validatePassword, validateName } = await import('../src/security/validation.js'))
  ;({ seedAdmin } = await import('../src/scripts/seed-admin.js'))
}, { timeout: 120_000 })

after(async () => {
  await fixture?.stop()
})

function cookiePair(setCookie, name) {
  const header = (Array.isArray(setCookie) ? setCookie : [setCookie]).find((value) => value?.startsWith(`${name}=`))
  assert.ok(header, `${name} cookie should be present`)
  return header.split(';', 1)[0]
}

async function getCsrf() {
  const response = await request(app).get('/api/v1/auth/csrf')
  assert.equal(response.status, 200)
  return { token: response.body.csrfToken, cookie: cookiePair(response.headers['set-cookie'], csrfCookieName) }
}

function csrfRequest(method, path, csrf, authCookie) {
  let req = request(app)[method](path)
    .set('Origin', 'http://localhost:5173')
    .set('X-CSRF-Token', csrf.token)
    .set('Cookie', csrf.cookie)
  if (authCookie) req = req.set('Cookie', `${csrf.cookie}; ${authCookie}`)
  return req
}

test('database lifecycle skips a missing URI and bounds initial retries', async () => {
  let skippedCalls = 0
  const skipped = await connectDatabase(undefined, { connect: async () => { skippedCalls += 1 } })
  assert.deepEqual(skipped, { connected: false, skipped: true })
  assert.equal(skippedCalls, 0)

  const optionsSeen = []
  const delays = []
  let attempts = 0
  const result = await connectDatabase('mongodb://isolated.invalid/db', {
    connect: async (_uri, options) => { optionsSeen.push(options); attempts += 1; throw new Error('offline') },
    delay: async (milliseconds) => { delays.push(milliseconds) },
  })
  assert.equal(result.connected, false)
  assert.equal(result.attempts, 3)
  assert.equal(attempts, 3)
  assert.deepEqual(optionsSeen, Array.from({ length: 3 }, () => ({ serverSelectionTimeoutMS: 5000 })))
  assert.deepEqual(delays, [2000, 2000])
})

test('health reports connected and degraded states with HTTP 200', async () => {
  let response = await request(app).get('/api/v1/health')
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, {
    process: { status: 'available' },
    database: { status: 'connected' },
    health: 'healthy',
  })

  await mongoose.disconnect()
  response = await request(app).get('/api/v1/health')
  assert.equal(response.status, 200)
  assert.equal(response.body.database.status, 'disconnected')
  assert.equal(response.body.health, 'degraded')
  await mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
})

test('database-dependent authentication returns database_unavailable while disconnected', async () => {
  const csrf = await getCsrf()
  await mongoose.disconnect()
  const response = await csrfRequest('post', '/api/v1/auth/register', csrf)
    .send({ name: 'Test Student', email: 'offline@example.test', password: 'long-enough-password' })
  assert.equal(response.status, 503)
  assert.equal(response.body.code, 'database_unavailable')
  const loginResponse = await csrfRequest('post', '/api/v1/auth/login', csrf)
    .send({ email: 'offline@example.test', password: 'long-enough-password' })
  assert.equal(loginResponse.status, 503)
  assert.equal(loginResponse.body.code, 'database_unavailable')
  const meResponse = await request(app).get('/api/v1/auth/me')
  assert.equal(meResponse.status, 503)
  assert.equal(meResponse.body.code, 'database_unavailable')
  await mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
})

test('password and name validation use the required lengths', () => {
  assert.equal(validatePassword('short'), false)
  assert.equal(validatePassword('123456789012'), true)
  assert.equal(validatePassword('🙂🙂🙂'), true)
  assert.equal(validatePassword('🙂'.repeat(19)), false)
  assert.equal(validateName('A'), false)
  assert.equal(validateName('Al'), true)
  assert.equal(validateName('x'.repeat(101)), false)
})

test('registration normalizes email, creates a student, rejects privileged fields, and omits JWTs', async () => {
  const csrf = await getCsrf()
  const rejected = await csrfRequest('post', '/api/v1/auth/register', csrf)
    .send({ name: 'Student Name', email: 'role@example.test', password: 'long-enough-password', role: 'admin' })
  assert.equal(rejected.status, 400)
  const rejectedHash = await csrfRequest('post', '/api/v1/auth/register', csrf)
    .send({ name: 'Student Name', email: 'hash@example.test', password: 'long-enough-password', passwordHash: '$2fake' })
  assert.equal(rejectedHash.status, 400)

  const response = await csrfRequest('post', '/api/v1/auth/register', csrf)
    .send({ name: 'Student Name', email: '  STUDENT@Example.Test ', password: 'long-enough-password' })
  assert.equal(response.status, 201)
  assert.equal(response.body.user.email, 'student@example.test')
  assert.equal(response.body.user.role, 'student')
  assert.equal(Object.hasOwn(response.body, 'token'), false)
  assert.equal(Object.hasOwn(response.body, 'jwt'), false)
  assert.notEqual(response.body.csrfToken, csrf.token)

  const stored = await User.findOne({ email: 'student@example.test' })
  const storedWithHash = await User.findOne({ email: 'student@example.test' }).select('+passwordHash')
  assert.equal(stored.role, 'student')
  assert.match(storedWithHash.passwordHash, /^\$2/)
  assert.equal(stored.name, 'Student Name')
  assert.equal(Object.hasOwn(stored.toJSON(), 'passwordHash'), false)
})

test('normalized email uniqueness is enforced by the database index', async () => {
  await assert.rejects(
    User.create({ name: 'Other Student', email: 'STUDENT@example.test', passwordHash: await hashPassword('other-long-password'), role: 'student' }),
    (error) => error.code === 11000,
  )
})

test('the User model defaults newly-created accounts to student', async () => {
  const user = await User.create({ name: 'Default Student', email: 'default.student@example.test', passwordHash: await hashPassword('a-default-password') })
  assert.equal(user.role, 'student')
  assert.equal(user.isActive, true)
  assert.ok(user.createdAt instanceof Date)
  assert.ok(user.updatedAt instanceof Date)
})

test('login errors are generic and successful login issues a 60-minute HS256 JWT cookie only', async () => {
  const csrf = await getCsrf()
  const missing = await csrfRequest('post', '/api/v1/auth/login', csrf)
    .send({ email: 'missing@example.test', password: 'incorrect-password' })
  const wrong = await csrfRequest('post', '/api/v1/auth/login', csrf)
    .send({ email: 'student@example.test', password: 'incorrect-password' })
  assert.equal(missing.status, 401)
  assert.equal(wrong.status, 401)
  assert.equal(missing.body.message, wrong.body.message)

  const response = await csrfRequest('post', '/api/v1/auth/login', csrf)
    .send({ email: 'student@example.test', password: 'long-enough-password' })
  assert.equal(response.status, 200)
  assert.equal(Object.hasOwn(response.body, 'token'), false)
  const authCookie = cookiePair(response.headers['set-cookie'], authCookieName)
  const jwt = decodeURIComponent(authCookie.slice(authCookie.indexOf('=') + 1))
  const claims = await verifyAuthToken(jwt)
  assert.equal(claims.sub, response.body.user.id)
  assert.equal(claims.iss, 'labfix')
  assert.equal(claims.aud, 'labfix-web')
  assert.equal(claims.exp - claims.iat, 3600)
  assert.equal(Object.hasOwn(claims, 'role'), false)
  const cookieHeader = response.headers['set-cookie'].find((value) => value.startsWith(`${authCookieName}=`))
  assert.match(cookieHeader, /HttpOnly/i)
  assert.match(cookieHeader, /SameSite=Lax/i)
  assert.match(cookieHeader, /Max-Age=3600/i)
})

test('JWT verification rejects expiry, algorithm, issuer, and audience violations', async () => {
  const user = await User.findOne({ email: 'student@example.test' })
  const expired = await signAuthToken(user._id, Date.now() - 61 * 60 * 1000)
  await assert.rejects(verifyAuthToken(expired))

  const secret = Buffer.from(process.env.JWT_SECRET, 'base64url')
  const badAlgorithm = await new SignJWT({}).setProtectedHeader({ alg: 'HS384' }).setIssuer('labfix').setAudience('labfix-web').setSubject(String(user._id)).setIssuedAt().setExpirationTime('60m').sign(secret)
  const badIssuer = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setIssuer('wrong-issuer').setAudience('labfix-web').setSubject(String(user._id)).setIssuedAt().setExpirationTime('60m').sign(secret)
  const badAudience = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setIssuer('labfix').setAudience('wrong-audience').setSubject(String(user._id)).setIssuedAt().setExpirationTime('60m').sign(secret)
  await assert.rejects(verifyAuthToken(badAlgorithm))
  await assert.rejects(verifyAuthToken(badIssuer))
  await assert.rejects(verifyAuthToken(badAudience))
})

test('CSRF endpoint issues HttpOnly 15-minute cookie and tokens expire and authenticate signatures', async () => {
  const csrf = await getCsrf()
  assert.equal(verifyCsrfToken(csrf.token), true)
  const csrfCookie = (await request(app).get('/api/v1/auth/csrf')).headers['set-cookie'].find((value) => value.startsWith(`${csrfCookieName}=`))
  assert.match(csrfCookie, /HttpOnly/i)
  assert.match(csrfCookie, /SameSite=Lax/i)
  assert.match(csrfCookie, /Max-Age=900/i)
  assert.equal(verifyCsrfToken(csrf.token, Date.now() + 16 * 60 * 1000), false)
})

test('authentication reads current database state and requireRole uses the current role', async () => {
  const student = await User.findOne({ email: 'student@example.test' })
  const token = await signAuthToken(student._id)
  const roleApp = express()
  const { authenticate, requireRole } = await import('../src/middleware/authentication.js')
  roleApp.get('/admin', authenticate, requireRole('admin'), (_request, response) => response.sendStatus(204))
  let response = await request(roleApp).get('/admin').set('Cookie', `${authCookieName}=${token}`)
  assert.equal(response.status, 403)
  const expired = await signAuthToken(student._id, Date.now() - 61 * 60 * 1000)
  response = await request(app).get('/api/v1/auth/me').set('Cookie', `${authCookieName}=${expired}`)
  assert.equal(response.status, 401)
  response = await request(app).get('/api/v1/auth/me').set('Cookie', `${authCookieName}=not-a-jwt`)
  assert.equal(response.status, 401)

  student.role = 'admin'
  await student.save()
  response = await request(roleApp).get('/admin').set('Cookie', `${authCookieName}=${token}`)
  assert.equal(response.status, 204)

  student.isActive = false
  await student.save()
  response = await request(app).get('/api/v1/auth/me').set('Cookie', `${authCookieName}=${token}`)
  assert.equal(response.status, 401)
  assert.equal(response.body.code, 'account_unavailable')
  await User.deleteOne({ _id: student._id })
  response = await request(app).get('/api/v1/auth/me').set('Cookie', `${authCookieName}=${token}`)
  assert.equal(response.status, 401)
  assert.equal(response.body.code, 'account_unavailable')
})

test('legacy Atlas admin records remain usable and migrate without discarding legacy fields', async () => {
  const password = 'legacy-admin-password'
  const salt = randomBytes(16)
  const scrypt = promisify(scryptCallback)
  const key = await scrypt(password, salt, 64)
  await User.collection.insertOne({
    email: 'legacy.admin@example.test',
    passwordHash: `scrypt:${salt.toString('hex')}:${key.toString('hex')}`,
    role: 'admin',
    active: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  const csrf = await getCsrf()
  const response = await csrfRequest('post', '/api/v1/auth/login', csrf)
    .send({ email: 'legacy.admin@example.test', password })
  assert.equal(response.status, 200)
  const saved = await User.collection.findOne({ email: 'legacy.admin@example.test' })
  assert.equal(saved.role, 'admin')
  assert.equal(saved.active, true)
  assert.equal(saved.isActive, true)
  assert.match(saved.passwordHash, /^\$2/)
  assert.equal(typeof saved.name, 'string')
})

test('admin seed is idempotent and refuses to promote an existing student', async () => {
  const password = 'a-strong-admin-password'
  const created = await seedAdmin({ email: ' NEW.ADMIN@EXAMPLE.TEST ', password })
  assert.equal(created.created, true)
  const savedHash = created.user.passwordHash
  const again = await seedAdmin({ email: 'new.admin@example.test', password: 'different-valid-admin-password' })
  assert.equal(again.created, false)
  assert.equal((await User.findById(created.user._id).select('+passwordHash')).passwordHash, savedHash)

  const student = await User.create({ name: 'Existing Student', email: 'existing.student@example.test', passwordHash: await hashPassword(password), role: 'student' })
  await assert.rejects(seedAdmin({ email: student.email, password }), /non-admin account/)
  assert.equal((await User.findById(student._id)).role, 'student')
  await assert.rejects(seedAdmin({ email: 'bad@example.test', password: 'short' }), /12 and 72 UTF-8 bytes/)
})

test('logout clears auth and legacy cookies with valid CSRF even without JWT or database', async () => {
  const csrf = await getCsrf()
  const attrs = cookieOptions('auth')
  assert.equal(attrs.httpOnly, true)
  assert.equal(attrs.sameSite, 'lax')
  assert.equal(attrs.secure, false)
  await mongoose.disconnect()

  const validJwt = await signAuthToken('000000000000000000000001')
  for (const authValue of [undefined, validJwt, 'bad.jwt.value', 'malformed', 'invalid.signature']) {
    const response = await csrfRequest('post', '/api/v1/auth/logout', csrf, authValue ? `${authCookieName}=${authValue}` : undefined)
    assert.equal(response.status, 204)
    const cleared = response.headers['set-cookie'].join('\n')
    assert.match(cleared, /labfix_auth=/)
    assert.match(cleared, /labfix_csrf=/)
    assert.match(cleared, /labfix_session=/)
    assert.match(cleared, /session=/)
    const clearedAuth = response.headers['set-cookie'].find((value) => value.startsWith(`${authCookieName}=`))
    assert.match(clearedAuth, /HttpOnly/i)
    assert.match(clearedAuth, /SameSite=Lax/i)
    assert.match(clearedAuth, /Path=\//i)
    const clearedCsrf = response.headers['set-cookie'].find((value) => value.startsWith(`${csrfCookieName}=`))
    assert.match(clearedCsrf, /HttpOnly/i)
    assert.match(clearedCsrf, /SameSite=Lax/i)
  }

  const expiredJwt = await signAuthToken('000000000000000000000001', Date.now() - 61 * 60 * 1000)
  const expired = await csrfRequest('post', '/api/v1/auth/logout', csrf, `${authCookieName}=${expiredJwt}`)
  assert.equal(expired.status, 204)

  const blockedOrigin = await csrfRequest('post', '/api/v1/auth/logout', csrf).set('Origin', 'https://attacker.example')
  assert.equal(blockedOrigin.status, 403)
  assert.equal(blockedOrigin.headers['set-cookie'], undefined)
  const blockedCsrf = await request(app).post('/api/v1/auth/logout').set('Origin', 'http://localhost:5173')
    .set('Cookie', csrf.cookie).set('X-CSRF-Token', 'invalid')
  assert.equal(blockedCsrf.status, 403)
  assert.equal(blockedCsrf.headers['set-cookie'], undefined)
  const missingCsrf = await request(app).post('/api/v1/auth/logout').set('Origin', 'http://localhost:5173')
  assert.equal(missingCsrf.status, 403)
  assert.equal(missingCsrf.headers['set-cookie'], undefined)
  const otherCsrf = await getCsrf()
  const mismatched = await request(app).post('/api/v1/auth/logout').set('Origin', 'http://localhost:5173')
    .set('Cookie', csrf.cookie).set('X-CSRF-Token', otherCsrf.token)
  assert.equal(mismatched.status, 403)
  assert.equal(mismatched.headers['set-cookie'], undefined)
  await mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
})

test('Origin and CORS policy accept the exact origin, reject missing origin, and permit preflight', async () => {
  const allowed = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173')
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173')
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true')

  const csrf = await getCsrf()
  const missing = await request(app).post('/api/v1/auth/logout').set('Cookie', csrf.cookie).set('X-CSRF-Token', csrf.token)
  assert.equal(missing.status, 403)

  const preflight = await request(app).options('/api/v1/auth/logout')
    .set('Origin', 'http://localhost:5173')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type,x-csrf-token')
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers['access-control-allow-headers'], /x-csrf-token/i)
})
})
