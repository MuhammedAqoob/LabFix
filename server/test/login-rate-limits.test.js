import assert from 'node:assert/strict'
import { after, afterEach, before, test } from 'node:test'
import request from 'supertest'
import { clearLoginFailureCounters, resetLoginIpLimit } from '../src/middleware/login-rate-limits.js'
import { hashPassword } from '../src/security/passwords.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture, app, passwordHash, csrf
let accountNumber = 0
const correctPassword = 'a-correct-test-password'

before(async () => {
  fixture = await startIsolatedDatabase()
  app = fixture.app
  await fixture.User.init()
  passwordHash = await hashPassword(correctPassword)
  const response = await request(app).get('/api/v1/auth/csrf')
  csrf = {
    token: response.body.csrfToken,
    cookie: response.headers['set-cookie'].find((cookie) => cookie.startsWith('labfix_csrf=')).split(';', 1)[0],
  }
})

after(async () => fixture?.stop())
afterEach(async () => {
  clearLoginFailureCounters()
  await resetLoginIpLimit({ ip: '::ffff:127.0.0.1', socket: {} })
})

async function account() {
  const email = `login-limiter-${++accountNumber}@example.test`
  const user = await fixture.User.create({ name: 'Login test user', email, role: 'student', isActive: true, passwordHash })
  return { email, user }
}

function submit(credentials, { origin = 'http://localhost:5173', validCsrf = true } = {}) {
  let req = request(app).post('/api/v1/auth/login')
  if (origin) req = req.set('Origin', origin)
  if (validCsrf) req = req.set('Cookie', csrf.cookie).set('X-CSRF-Token', csrf.token)
  return req.send(credentials)
}

test('four successful logins across different accounts do not consume another account failure allowance', async () => {
  const users = await Promise.all(Array.from({ length: 4 }, account))
  for (const item of users) assert.equal((await submit({ email: item.email, password: correctPassword })).status, 200)
  assert.equal((await submit({ email: users[0].email, password: 'wrong-password' })).status, 401)
})

test('successful authentication does not increment the failed-credential counter', async () => {
  const { email } = await account()
  assert.equal((await submit({ email, password: correctPassword })).status, 200)
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' })).status, 401)
  assert.equal((await submit({ email, password: 'wrong-password' })).status, 429)
})

test('incorrect passwords increment only the matching account and client IP counter', async () => {
  const first = await account(), second = await account()
  assert.equal((await submit({ email: first.email, password: 'wrong-password' })).status, 401)
  for (let attempt = 1; attempt < 5; attempt += 1) await submit({ email: first.email, password: 'wrong-password' })
  assert.equal((await submit({ email: second.email, password: 'wrong-password' })).status, 401)
  assert.equal((await submit({ email: first.email, password: 'wrong-password' })).status, 429)
})

test('nonexistent accounts and wrong passwords use the same generic failure response', async () => {
  const { email } = await account()
  const wrong = await submit({ email, password: 'wrong-password' })
  const missing = await submit({ email: 'absent-login-user@example.test', password: 'wrong-password' })
  assert.equal(wrong.status, 401)
  assert.equal(missing.status, 401)
  assert.equal(wrong.body.code, missing.body.code)
  assert.equal(wrong.body.message, missing.body.message)
})

test('all five wrong-password attempts are processed as generic credential failures', async () => {
  const { email } = await account()
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await submit({ email, password: 'wrong-password' })
    assert.equal(response.status, 401)
    assert.equal(response.body.code, 'invalid_credentials')
  }
})

test('the sixth failed credential attempt receives 429', async () => {
  const { email } = await account()
  for (let attempt = 0; attempt < 5; attempt += 1) await submit({ email, password: 'wrong-password' })
  const response = await submit({ email, password: 'wrong-password' })
  assert.equal(response.status, 429)
  assert.equal(response.body.code, 'rate_limited')
})

test('another account on the same client IP retains an independent failure allowance', async () => {
  const first = await account(), second = await account()
  for (let attempt = 0; attempt < 5; attempt += 1) await submit({ email: first.email, password: 'wrong-password' })
  assert.equal((await submit({ email: second.email, password: 'wrong-password' })).status, 401)
  assert.equal((await submit({ email: second.email, password: correctPassword })).status, 200)
})

test('a successful login clears prior failures so five new failures are processed', async () => {
  const { email } = await account()
  for (let attempt = 0; attempt < 4; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' })).status, 401)
  assert.equal((await submit({ email, password: correctPassword })).status, 200)
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' })).status, 401)
  assert.equal((await submit({ email, password: 'wrong-password' })).status, 429)
})

test('validation failures do not count as failed credentials', async () => {
  const { email } = await account()
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: '' })).status, 400)
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' })).status, 401)
  assert.equal((await submit({ email, password: 'wrong-password' })).status, 429)
})

test('Origin and CSRF failures do not count as failed credentials', async () => {
  const { email } = await account()
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' }, { origin: 'http://evil.example' })).status, 403)
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' }, { validCsrf: false })).status, 403)
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' })).status, 401)
})

test('database unavailable does not count as failed credentials', async () => {
  const mongoose = await import('mongoose')
  const { email } = await account()
  await mongoose.default.disconnect()
  try {
    assert.equal((await submit({ email, password: 'wrong-password' })).status, 503)
  } finally {
    await mongoose.default.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
  }
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await submit({ email, password: 'wrong-password' })).status, 401)
})

test('broad IP protection blocks excessive total submissions across login attempts', async () => {
  for (let attempt = 0; attempt < 30; attempt += 1) assert.equal((await submit({ email: '', password: '' })).status, 400)
  const response = await submit({ email: '', password: '' })
  assert.equal(response.status, 429)
  assert.equal(response.body.code, 'rate_limited')
})
