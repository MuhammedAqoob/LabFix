import assert from 'node:assert/strict'
import { test } from 'node:test'
import request from 'supertest'

test('login and registration rate limits return 429 after five attempts per process', async () => {
  delete process.env.MONGODB_URI
  const { app } = await import('../src/app.js')
  const csrfResponse = await request(app).get('/api/v1/auth/csrf')
  const token = csrfResponse.body.csrfToken
  const cookie = csrfResponse.headers['set-cookie'].find((value) => value.startsWith('labfix_csrf=')).split(';', 1)[0]

  for (const route of ['/api/v1/auth/login', '/api/v1/auth/register']) {
    let lastResponse
    for (let attempt = 0; attempt < 6; attempt += 1) {
      lastResponse = await request(app).post(route)
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ email: 'rate-limit@example.test', name: 'Rate Limit', password: 'long-enough-password' })
      if (attempt < 5) assert.equal(lastResponse.status, 503)
    }
    assert.equal(lastResponse.status, 429)
    assert.equal(lastResponse.body.code, 'rate_limited')
  }
})
