import assert from 'node:assert/strict'
import { test } from 'node:test'
import request from 'supertest'
import { resetLoginIpLimit } from '../src/middleware/login-rate-limits.js'
import { after } from 'node:test'

after(async () => resetLoginIpLimit({ ip: '::ffff:127.0.0.1', socket: {} }))

test('login IP limiter allows thirty submissions while registration keeps its five-attempt limit', async () => {
  delete process.env.MONGODB_URI
  const { app } = await import('../src/app.js')
  const csrfResponse = await request(app).get('/api/v1/auth/csrf')
  const token = csrfResponse.body.csrfToken
  const cookie = csrfResponse.headers['set-cookie'].find((value) => value.startsWith('labfix_csrf=')).split(';', 1)[0]

  for (const route of ['/api/v1/auth/login', '/api/v1/auth/register']) {
    let lastResponse
    const maximum = route.endsWith('/login') ? 30 : 5
    for (let attempt = 0; attempt <= maximum; attempt += 1) {
      lastResponse = await request(app).post(route)
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ email: 'rate-limit@example.test', name: 'Rate Limit', password: 'long-enough-password' })
      if (attempt < maximum) assert.equal(lastResponse.status, 503)
    }
    assert.equal(lastResponse.status, 429)
    assert.equal(lastResponse.body.code, 'rate_limited')
  }
})
