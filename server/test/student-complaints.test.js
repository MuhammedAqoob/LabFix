import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import request from 'supertest'
import { Complaint } from '../src/models/complaint.js'
import { signAuthToken } from '../src/security/jwt.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture
let app
let studentA
let studentB
let technician
let admin

async function makeUser(email, role = 'student', isActive = true) {
  return fixture.User.create({
    name: `${role} test`,
    email,
    role,
    isActive,
    passwordHash: 'test-only-hash',
  })
}

async function credentials(user) {
  const csrfResponse = await request(app).get('/api/v1/auth/csrf')
  const csrfToken = csrfResponse.body.csrfToken
  const csrfCookie = csrfResponse.headers['set-cookie'].find((value) => value.startsWith('labfix_csrf=')).split(';', 1)[0]
  const authToken = await signAuthToken(user._id)
  return { csrfToken, csrfCookie, authCookie: `labfix_auth=${authToken}` }
}

function write(method, path, auth, body, { origin = 'http://localhost:5173', csrf = true } = {}) {
  let req = request(app)[method](path).set('Cookie', [auth.authCookie, ...(csrf ? [auth.csrfCookie] : [])].join('; '))
  if (origin) req = req.set('Origin', origin)
  if (csrf) req = req.set('X-CSRF-Token', auth.csrfToken)
  if (body !== undefined) req = req.send(body)
  return req
}

async function createDirect(studentId, overrides = {}) {
  return Complaint.create({
    studentId,
    title: 'Projector image flickers',
    description: 'The projector image flickers after it has been running for a few minutes.',
    category: 'projector_av',
    location: { building: 'Science Building', roomOrLab: 'Lab 204' },
    activities: [{ type: 'submission', actorId: studentId, message: 'Complaint submitted for review.' }],
    ...overrides,
  })
}

before(async () => {
  fixture = await startIsolatedDatabase()
  app = fixture.app
  await Complaint.init()
  studentA = await makeUser('student-a@example.test')
  studentB = await makeUser('student-b@example.test')
  technician = await makeUser('technician@example.test', 'technician')
  admin = await makeUser('admin@example.test', 'admin')
})

after(async () => {
  await fixture?.stop()
})

test('student creates a complaint with server-owned identity and default fields', async () => {
  const auth = await credentials(studentA)
  const response = await write('post', '/api/v1/complaints', auth, {
    title: 'Projector image flickers',
    description: 'The projector image flickers after it has been running for a few minutes.',
    category: 'projector_av',
    location: { building: 'Science Building', roomOrLab: 'Lab 204' },
  })
  assert.equal(response.status, 201)
  assert.equal(response.body.complaint.status, 'pending_review')
  assert.equal(response.body.complaint.priority, 'normal')
  assert.equal(Object.hasOwn(response.body.complaint, 'studentId'), false)
  assert.equal(response.body.complaint.activities[0].type, 'submission')
  assert.equal(Object.hasOwn(response.body.complaint.activities[0], 'actorId'), false)

  const stored = await Complaint.findById(response.body.complaint.id)
  assert.equal(String(stored.studentId), String(studentA._id))
  assert.equal(String(stored.activities[0].actorId), String(studentA._id))
})

test('creation rejects protected, unknown and invalid fields', async () => {
  const auth = await credentials(studentA)
  const base = {
    title: 'Lab computer will not boot',
    description: 'The lab computer does not start when the power button is pressed.',
    category: 'hardware',
    location: { building: 'Main', roomOrLab: 'Room 12' },
  }
  for (const protectedField of ['studentId', 'currentTechnicianId', 'status', 'priority', 'activities', 'review', 'resolution', 'arbitrary']) {
    const response = await write('post', '/api/v1/complaints', auth, { ...base, [protectedField]: protectedField === 'activities' ? [] : 'forged' })
    assert.equal(response.status, 400, protectedField)
  }
  for (const invalid of [
    { ...base, title: 'tiny' },
    { ...base, description: 'short' },
    { ...base, category: 'plumbing' },
    { ...base, location: { building: 'Main', roomOrLab: 'Room 12', studentId: 'forged' } },
  ]) {
    assert.equal((await write('post', '/api/v1/complaints', auth, invalid)).status, 400)
  }
})

test('list is owner-scoped, paginated, newest-first and returns own summary only', async () => {
  await createDirect(studentA._id, { title: 'Older complaint' })
  await createDirect(studentA._id, { title: 'Newer complaint', status: 'cancelled' })
  await createDirect(studentB._id, { title: 'Another student complaint' })
  const auth = await credentials(studentA)
  const response = await request(app).get('/api/v1/complaints/mine?page=1&pageSize=1').set('Cookie', auth.authCookie)
  assert.equal(response.status, 200)
  assert.equal(response.body.complaints.length, 1)
  assert.equal(response.body.complaints[0].title, 'Newer complaint')
  assert.deepEqual(response.body.pagination, { page: 1, pageSize: 1, total: 3, pages: 3 })
  assert.equal(response.body.summary.total, 3)
  assert.equal(response.body.summary.byStatus.cancelled, 1)
  assert.equal(Object.hasOwn(response.body.complaints[0], 'activities'), false)
  assert.equal(Object.hasOwn(response.body.complaints[0], 'studentId'), false)
  assert.equal(Object.hasOwn(response.body.complaints[0], 'currentTechnicianId'), false)
})

test('list rejects invalid pagination, status, category and unknown query values', async () => {
  const auth = await credentials(studentA)
  for (const query of ['page=0', 'pageSize=51', 'page=nope', 'status=closed', 'category=plumbing', 'studentId=forged']) {
    const response = await request(app).get(`/api/v1/complaints/mine?${query}`).set('Cookie', auth.authCookie)
    assert.equal(response.status, 400, query)
  }
})

test('details return safe activity and review data only to the owning student', async () => {
  const complaint = await createDirect(studentA._id, {
    activities: [{ type: 'submission', actorId: studentA._id, message: 'Submitted.' }],
    review: { decision: 'rejected', actorId: admin._id, reason: 'Please provide more information.' },
  })
  const authA = await credentials(studentA)
  const authB = await credentials(studentB)
  const own = await request(app).get(`/api/v1/complaints/${complaint.id}`).set('Cookie', authA.authCookie)
  assert.equal(own.status, 200)
  assert.equal(own.body.complaint.activities[0].message, 'Submitted.')
  assert.equal(own.body.complaint.review.reason, 'Please provide more information.')
  assert.equal(Object.hasOwn(own.body.complaint.review, 'actorId'), false)
  assert.equal(Object.hasOwn(own.body.complaint.activities[0], 'actorId'), false)
  assert.equal((await request(app).get(`/api/v1/complaints/${complaint.id}`).set('Cookie', authB.authCookie)).status, 404)
  assert.equal((await request(app).get('/api/v1/complaints/not-an-id').set('Cookie', authA.authCookie)).status, 400)
  assert.equal((await request(app).get('/api/v1/complaints/0123456789ab').set('Cookie', authA.authCookie)).status, 400)
})

test('student can edit only their pending complaint and edit history is appended', async () => {
  const complaint = await createDirect(studentA._id)
  const authA = await credentials(studentA)
  const authB = await credentials(studentB)
  const body = { title: 'Updated projector issue' }
  const own = await write('patch', `/api/v1/complaints/${complaint.id}`, authA, body)
  assert.equal(own.status, 200)
  assert.equal(own.body.complaint.title, body.title)
  assert.equal(own.body.complaint.activities.length, 2)
  assert.equal(own.body.complaint.activities[1].type, 'details_edited')
  assert.equal((await write('patch', `/api/v1/complaints/${complaint.id}`, authB, body)).status, 404)
  assert.equal((await write('patch', `/api/v1/complaints/${complaint.id}`, authA, { status: 'approved' })).status, 400)
})

test('edit conflicts after review and a concurrent state change cannot be overwritten', async () => {
  const reviewed = await createDirect(studentA._id)
  const auth = await credentials(studentA)
  await Complaint.updateOne({ _id: reviewed._id }, { $set: { status: 'approved' }, $inc: { __v: 1 } })
  const conflict = await write('patch', `/api/v1/complaints/${reviewed.id}`, auth, { title: 'Changed too late' })
  assert.equal(conflict.status, 409)

  const racing = await createDirect(studentA._id)
  const [edit, cancel] = await Promise.all([
    write('patch', `/api/v1/complaints/${racing.id}`, auth, { title: 'Concurrent edit' }),
    write('post', `/api/v1/complaints/${racing.id}/cancellation`, auth, {}),
  ])
  assert.equal([edit.status, cancel.status].filter((status) => status === 200).length, 1)
  assert.equal([edit.status, cancel.status].filter((status) => status === 409).length, 1)
})

test('student can cancel a pending complaint once with optional bounded reason', async () => {
  const complaint = await createDirect(studentA._id)
  const auth = await credentials(studentA)
  const cancelled = await write('post', `/api/v1/complaints/${complaint.id}/cancellation`, auth, { reason: 'Submitted by mistake.' })
  assert.equal(cancelled.status, 200)
  assert.equal(cancelled.body.complaint.status, 'cancelled')
  assert.equal(cancelled.body.complaint.activities.length, 2)
  assert.equal(cancelled.body.complaint.activities.at(-1).message, 'Submitted by mistake.')
  assert.equal((await write('post', `/api/v1/complaints/${complaint.id}/cancellation`, auth, {})).status, 409)
  assert.equal((await write('post', `/api/v1/complaints/${complaint.id}/cancellation`, auth, { reason: 'x'.repeat(501) })).status, 400)

  const reviewed = await createDirect(studentA._id)
  await Complaint.updateOne({ _id: reviewed._id }, { $set: { status: 'approved' }, $inc: { __v: 1 } })
  assert.equal((await write('post', `/api/v1/complaints/${reviewed.id}/cancellation`, auth, {})).status, 409)
})

test('write APIs enforce Origin and CSRF and all APIs enforce authentication and role', async () => {
  const complaint = await createDirect(studentA._id)
  const studentAuth = await credentials(studentA)
  const adminAuth = await credentials(admin)
  const technicianAuth = await credentials(technician)
  const badOrigin = await write('post', '/api/v1/complaints', studentAuth, {
    title: 'Projector issue in lab', description: 'The image keeps flashing during the lecture.', category: 'projector_av', location: { building: 'Main', roomOrLab: 'Lab 2' },
  }, { origin: 'https://attacker.example' })
  assert.equal(badOrigin.status, 403)
  assert.equal((await write('post', '/api/v1/complaints', adminAuth, {
    title: 'Projector issue in lab', description: 'The image keeps flashing during the lecture.', category: 'projector_av', location: { building: 'Main', roomOrLab: 'Lab 2' },
  })).status, 403)
  assert.equal((await write('patch', `/api/v1/complaints/${complaint.id}`, studentAuth, { title: 'Updated title' }, { origin: null })).status, 403)
  assert.equal((await write('post', '/api/v1/complaints', studentAuth, {}, { csrf: false })).status, 403)
  assert.equal((await write('post', '/api/v1/complaints', { ...studentAuth, csrfToken: 'invalid' }, {})).status, 403)
  const otherCsrf = await credentials(studentA)
  assert.equal((await request(app).post('/api/v1/complaints')
    .set('Origin', 'http://localhost:5173')
    .set('Cookie', `${studentAuth.authCookie}; ${otherCsrf.csrfCookie}`)
    .set('X-CSRF-Token', studentAuth.csrfToken)
    .send({})).status, 403)
  assert.equal((await request(app).get('/api/v1/complaints/mine')).status, 401)
  assert.equal((await request(app).get('/api/v1/complaints/mine').set('Cookie', 'labfix_auth=not-a-jwt')).status, 401)
  assert.equal((await request(app).get('/api/v1/complaints/mine').set('Cookie', adminAuth.authCookie)).status, 403)
  assert.equal((await request(app).get('/api/v1/complaints/mine').set('Cookie', technicianAuth.authCookie)).status, 403)
  assert.equal((await request(app).get(`/api/v1/complaints/${complaint.id}`).set('Cookie', technicianAuth.authCookie)).status, 403)
  const malformed = await request(app).post('/api/v1/complaints').set('Content-Type', 'application/json').send('{')
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.code, 'invalid_json')
})

test('deleted and inactive users cannot use complaint endpoints', async () => {
  const inactive = await makeUser('inactive-student@example.test', 'student', false)
  const inactiveAuth = await credentials(inactive)
  assert.equal((await request(app).get('/api/v1/complaints/mine').set('Cookie', inactiveAuth.authCookie)).status, 401)
  const deleted = await makeUser('deleted-student@example.test')
  const deletedAuth = await credentials(deleted)
  await fixture.User.deleteOne({ _id: deleted._id })
  assert.equal((await request(app).get('/api/v1/complaints/mine').set('Cookie', deletedAuth.authCookie)).status, 401)
})

test('database unavailability uses the standard 503 response', async () => {
  const auth = await credentials(studentA)
  await fixture.mongoose.disconnect()
  try {
    const response = await request(app).get('/api/v1/complaints/mine').set('Cookie', auth.authCookie)
    assert.equal(response.status, 503)
    assert.equal(response.body.code, 'database_unavailable')
    const writeResponse = await write('post', '/api/v1/complaints', auth, {
      title: 'Test unavailable database',
      description: 'This complaint should not be written while disconnected.',
      category: 'hardware',
      location: { building: 'Main', roomOrLab: 'Lab 1' },
    })
    assert.equal(writeResponse.status, 503)
    assert.equal(writeResponse.body.code, 'database_unavailable')
  } finally {
    await fixture.mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
  }
})
