import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import { app } from '../src/app.js'

after(async () => {
  await mongoose.disconnect()
})

test('versioned health endpoint reports API and database connectivity separately', async () => {
  const response = await request(app).get('/api/v1/health')

  assert.equal(response.status, 200)
  assert.equal(response.body.process.status, 'available')
  assert.equal(response.body.database.status, 'disconnected')
})

test('unknown routes return a JSON 404', async () => {
  const response = await request(app).get('/not-found')

  assert.equal(response.status, 404)
  assert.equal(response.body.status, 'error')
})
