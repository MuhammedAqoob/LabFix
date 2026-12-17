import assert from 'node:assert/strict'
import { test } from 'node:test'
import request from 'supertest'

test('complaint creation is limited to twenty attempts per fifteen minutes per process', async () => {
  delete process.env.MONGODB_URI
  const { app } = await import('../src/app.js')
  const csrf = await request(app).get('/api/v1/auth/csrf')
  const token = csrf.body.csrfToken
  const cookie = csrf.headers['set-cookie'].find((value) => value.startsWith('labfix_csrf=')).split(';', 1)[0]
  for (let attempt = 0; attempt < 21; attempt += 1) {
    const response = await request(app).post('/api/v1/complaints')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({})
    assert.equal(response.status, attempt < 20 ? 503 : 429)
    if (attempt === 20) assert.equal(response.body.code, 'rate_limited')
  }
})
