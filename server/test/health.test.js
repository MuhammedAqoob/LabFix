import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import request from 'supertest'

process.env.NODE_ENV = 'test'
process.env.CLIENT_ORIGIN = 'http://localhost:5173'
process.env.JWT_SECRET = randomBytes(32).toString('base64url')
process.env.CSRF_SECRET = randomBytes(32).toString('base64url')

const { app } = await import('../src/app.js')

test('health stays HTTP 200 and reports degraded when MongoDB is disconnected', async () => {
  const response = await request(app).get('/api/v1/health')
  assert.equal(response.status, 200)
  assert.equal(response.body.process.status, 'available')
  assert.equal(response.body.database.status, 'disconnected')
  assert.equal(response.body.health, 'degraded')
})

test('unknown routes return a JSON 404', async () => {
  const response = await request(app).get('/not-found')
  assert.equal(response.status, 404)
  assert.equal(response.body.status, 'error')
})
