import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import request from 'supertest'
import { Complaint } from '../src/models/complaint.js'
import { signAuthToken } from '../src/security/jwt.js'
import { appendRepairNote, resolveAssignedComplaint } from '../src/services/technician-service.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture, app, student, technicianA, technicianB, admin
function complaintInput(ownerId, status = 'assigned', assigneeId = technicianA._id, extra = {}) {
  const activities = [{ type: 'submission', actorId: ownerId, message: 'Complaint submitted for review.' }]
  if (['assigned', 'in_progress', 'resolved'].includes(status) && assigneeId) activities.push({ type: 'assignment', actorId: admin._id, metadata: { technicianId: assigneeId } })
  if (status === 'in_progress') activities.push({ type: 'work_started', actorId: assigneeId, message: 'Technician started work.' })
  return {
    studentId: ownerId, title: 'Projector display flickers', description: 'The projector display flickers after it has been running for a few minutes.',
    category: 'projector_av', location: { building: 'Science Building', roomOrLab: 'Lab 204' }, status,
    ...(assigneeId ? { currentTechnicianId: assigneeId } : {}),
    activities, ...extra,
  }
}
async function createUser(email, role = 'student', isActive = true) {
  return fixture.User.create({ name: `${role} user`, email, role, isActive, passwordHash: 'test-only-password-hash' })
}
async function credentials(user) {
  const csrf = await request(app).get('/api/v1/auth/csrf')
  return {
    csrfToken: csrf.body.csrfToken,
    csrfCookie: csrf.headers['set-cookie'].find((value) => value.startsWith('labfix_csrf=')).split(';', 1)[0],
    authCookie: `labfix_auth=${await signAuthToken(user._id)}`,
  }
}
function write(method, path, auth, body, { origin = 'http://localhost:5173', csrf = true } = {}) {
  let req = request(app)[method](path).set('Cookie', [auth?.authCookie, csrf ? auth?.csrfCookie : null].filter(Boolean).join('; '))
  if (origin) req = req.set('Origin', origin)
  if (csrf && auth?.csrfToken) req = req.set('X-CSRF-Token', auth.csrfToken)
  if (body !== undefined) req = req.send(body)
  return req
}

before(async () => {
  fixture = await startIsolatedDatabase()
  app = fixture.app
  await Promise.all([Complaint.init(), fixture.User.init()])
  student = await createUser('repair-student@example.test')
  technicianA = await createUser('repair-tech-a@example.test', 'technician')
  technicianB = await createUser('repair-tech-b@example.test', 'technician')
  admin = await createUser('repair-admin@example.test', 'admin')
})
after(async () => fixture?.stop())

test('technician APIs authenticate and list only current assignments with filters and summaries', async () => {
  const assignedA = await Complaint.create(complaintInput(student._id, 'assigned', technicianA._id))
  await Complaint.create(complaintInput(student._id, 'in_progress', technicianA._id, { priority: 'high' }))
  const assignedB = await Complaint.create(complaintInput(student._id, 'assigned', technicianB._id, { title: 'Technician B private complaint' }))
  await Complaint.create(complaintInput(student._id, 'pending_review', null))
  const authA = await credentials(technicianA)
  const authB = await credentials(technicianB)
  const studentAuth = await credentials(student)
  const adminAuth = await credentials(admin)

  assert.equal((await request(app).get('/api/v1/technician/complaints')).status, 401)
  assert.equal((await request(app).get('/api/v1/technician/complaints').set('Cookie', 'labfix_auth=invalid')).status, 401)
  assert.equal((await request(app).get('/api/v1/technician/complaints').set('Cookie', studentAuth.authCookie)).status, 403)
  assert.equal((await request(app).get('/api/v1/technician/complaints').set('Cookie', adminAuth.authCookie)).status, 403)
  const list = await request(app).get('/api/v1/technician/complaints').set('Cookie', authA.authCookie)
  assert.equal(list.status, 200)
  assert.equal(list.body.pagination.total, 2)
  assert.equal(list.body.summary.byStatus.assigned, 1)
  assert.equal(list.body.summary.byStatus.in_progress, 1)
  assert.ok(list.body.complaints.every((item) => item.id !== String(assignedB._id)))
  assert.equal((await request(app).get('/api/v1/technician/complaints?status=resolved').set('Cookie', authA.authCookie)).body.complaints.length, 0)
  assert.equal((await request(app).get('/api/v1/technician/complaints?status=not-a-status').set('Cookie', authA.authCookie)).status, 400)
  assert.equal((await request(app).get('/api/v1/technician/complaints?pageSize=51').set('Cookie', authA.authCookie)).status, 400)
  assert.equal((await request(app).get(`/api/v1/technician/complaints/${assignedB.id}`).set('Cookie', authA.authCookie)).status, 404)
  assert.equal((await request(app).get('/api/v1/technician/complaints/not-an-id').set('Cookie', authA.authCookie)).status, 400)
  assert.equal((await request(app).get(`/api/v1/technician/complaints/${assignedA.id}`).set('Cookie', authA.authCookie)).status, 200)
})

test('only the current assignee can start work and concurrent starts have one winner', async () => {
  const complaint = await Complaint.create(complaintInput(student._id, 'assigned', technicianA._id))
  const authA = await credentials(technicianA)
  const authB = await credentials(technicianB)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, authB, {})).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, authA, { status: 'in_progress' })).status, 400)

  const [first, second] = await Promise.all([
    write('post', `/api/v1/technician/complaints/${complaint.id}/start`, authA),
    write('post', `/api/v1/technician/complaints/${complaint.id}/start`, authA),
  ])
  assert.equal([first, second].filter((response) => response.status === 200).length, 1)
  assert.equal([first, second].filter((response) => response.status === 409).length, 1)
  const stored = await Complaint.findById(complaint.id)
  assert.equal(stored.status, 'in_progress')
  const started = stored.activities.filter((activity) => activity.type === 'work_started')
  assert.equal(started.length, 1)
  assert.equal(String(started[0].actorId), String(technicianA._id))
  assert.ok(started[0].timestamp instanceof Date)

  const pending = await Complaint.create(complaintInput(student._id, 'pending_review', null))
  const unassigned = await Complaint.create(complaintInput(student._id, 'approved', null))
  assert.equal((await write('post', `/api/v1/technician/complaints/${pending.id}/start`, authA, {})).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${unassigned.id}/start`, authA, {})).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, authA, {})).status, 409)
})

test('technicians append bounded notes only while in progress without changing earlier notes', async () => {
  const complaint = await Complaint.create(complaintInput(student._id, 'in_progress', technicianA._id, {
    activities: [
      { type: 'submission', actorId: student._id, message: 'Submitted.' },
      { type: 'assignment', actorId: admin._id, metadata: { technicianId: technicianA._id } },
      { type: 'work_started', actorId: technicianA._id, message: 'Started work.' },
      { type: 'repair_note_added', actorId: technicianA._id, message: 'Earlier inspection note.' },
    ],
  }))
  const authA = await credentials(technicianA)
  const authB = await credentials(technicianB)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authB, { note: 'Unauthorized note.' })).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authA, { note: '' })).status, 400)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authA, { note: 'valid note', actorId: String(technicianB._id) })).status, 400)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authA, { note: 'x'.repeat(2001) })).status, 400)
  const response = await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authA, { note: 'Checked and reseated the cable.' })
  assert.equal(response.status, 200)
  assert.equal(response.body.complaint.activities.filter((activity) => activity.type === 'repair_note_added').length, 2)
  assert.ok(response.body.complaint.activities.some((activity) => activity.message === 'Earlier inspection note.'))
  assert.equal(response.body.complaint.activities.at(-1).actor.name, technicianA.name)
  assert.equal(response.body.complaint.activities.at(-1).actorId, String(technicianA._id))

  const assigned = await Complaint.create(complaintInput(student._id, 'assigned', technicianA._id))
  assert.equal((await write('post', `/api/v1/technician/complaints/${assigned.id}/notes`, authA, { note: 'Too early.' })).status, 409)
})

test('current assignee resolves in-progress work and students/admins see the stored resolution', async () => {
  const complaint = await Complaint.create(complaintInput(student._id, 'in_progress', technicianA._id))
  const authA = await credentials(technicianA)
  const authB = await credentials(technicianB)
  const studentAuth = await credentials(student)
  const adminAuth = await credentials(admin)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, authA, {})).status, 400)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, authA, { summary: 'x' })).status, 400)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, authB, { summary: 'Replaced the display cable and verified the image.' })).status, 404)
  const summary = 'Replaced the display cable and verified the image.'
  const resolved = await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, authA, { summary })
  assert.equal(resolved.status, 200)
  assert.equal(resolved.body.complaint.status, 'resolved')
  assert.equal(resolved.body.complaint.resolution.summary, summary)
  assert.equal(resolved.body.complaint.resolution.resolvedBy.name, technicianA.name)
  assert.ok(resolved.body.complaint.resolution.resolvedAt)
  assert.equal(resolved.body.complaint.activities.at(-1).type, 'resolution')
  assert.equal(resolved.body.complaint.activities.at(-1).message, summary)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, authA, { summary })).status, 409)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authA, { note: 'Cannot add after resolve.' })).status, 409)

  const studentDetail = await request(app).get(`/api/v1/complaints/${complaint.id}`).set('Cookie', studentAuth.authCookie)
  assert.equal(studentDetail.status, 200)
  assert.equal(studentDetail.body.complaint.status, 'resolved')
  assert.equal(studentDetail.body.complaint.resolution.summary, summary)
  assert.ok(studentDetail.body.complaint.activities.some((activity) => activity.type === 'resolution' && activity.message === summary))
  assert.equal(studentDetail.body.complaint.activities.at(-1).actor.name, technicianA.name)
  assert.equal(studentDetail.body.complaint.resolution.resolvedBy.name, technicianA.name)
  assert.equal(Object.hasOwn(studentDetail.body.complaint.activities.at(-1), 'actorId'), false)
  assert.equal(Object.hasOwn(studentDetail.body.complaint.activities.at(-1).actor, 'passwordHash'), false)
  const adminDetail = await request(app).get(`/api/v1/admin/complaints/${complaint.id}`).set('Cookie', adminAuth.authCookie)
  assert.equal(adminDetail.status, 200)
  assert.equal(adminDetail.body.complaint.resolution.summary, summary)
  assert.equal(adminDetail.body.complaint.resolution.resolvedBy.name, technicianA.name)
  assert.ok(adminDetail.body.complaint.activities.some((activity) => activity.message === summary))
  assert.equal((await Complaint.findById(complaint.id)).status, 'resolved', 'reading an admin resolution review is read-only')
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, studentAuth, { summary })).status, 403)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, adminAuth, { summary })).status, 403)

  const assigned = await Complaint.create(complaintInput(student._id, 'assigned', technicianA._id))
  assert.equal((await write('post', `/api/v1/technician/complaints/${assigned.id}/resolve`, authA, { summary })).status, 409)
  const pending = await Complaint.create(complaintInput(student._id, 'pending_review', null))
  assert.equal((await write('post', `/api/v1/technician/complaints/${pending.id}/resolve`, authA, { summary })).status, 404)
})

test('admin reassignment immediately removes prior technician access and stale writes fail', async () => {
  const complaint = await Complaint.create(complaintInput(student._id, 'in_progress', technicianA._id, {
    activities: [
      { type: 'submission', actorId: student._id, message: 'Submitted.' },
      { type: 'assignment', actorId: admin._id, metadata: { technicianId: technicianA._id } },
      { type: 'repair_note_added', actorId: technicianA._id, message: 'Previously recorded repair note.' },
    ],
  }))
  const authA = await credentials(technicianA)
  const authB = await credentials(technicianB)
  const adminAuth = await credentials(admin)
  const staleDocument = await Complaint.findById(complaint.id)
  const reassigned = await write('put', `/api/v1/admin/complaints/${complaint.id}/assignment`, adminAuth, { technicianId: String(technicianB._id), reason: 'A specialist is required.' })
  assert.equal(reassigned.status, 200)
  assert.equal(reassigned.body.complaint.status, 'assigned')
  assert.equal(reassigned.body.complaint.currentTechnician.name, technicianB.name)
  assert.equal(reassigned.body.complaint.activities.at(-1).metadata.previousTechnician.name, technicianA.name)
  assert.equal(reassigned.body.complaint.activities.at(-1).metadata.technician.name, technicianB.name)
  assert.ok(reassigned.body.complaint.activities.some((activity) => activity.message === 'Previously recorded repair note.'))
  assert.equal((await request(app).get(`/api/v1/technician/complaints/${complaint.id}`).set('Cookie', authA.authCookie)).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/notes`, authA, { note: 'Old assignee write.' })).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/resolve`, authA, { summary: 'Old assignee resolution.' })).status, 404)
  assert.equal((await request(app).get(`/api/v1/technician/complaints/${complaint.id}`).set('Cookie', authB.authCookie)).status, 200)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, authB, {})).status, 200)
  assert.equal((await appendRepairNote({ complaint: staleDocument, actor: technicianA, note: 'Stale document note.' }).then(() => 200, (error) => error.status)), 404)
  assert.equal((await resolveAssignedComplaint({ complaint: staleDocument, actor: technicianA, summary: 'Stale resolution attempt.' }).then(() => 200, (error) => error.status)), 404)
})

test('technician unsafe requests retain Origin and signed CSRF protection', async () => {
  const complaint = await Complaint.create(complaintInput(student._id, 'assigned', technicianA._id))
  const auth = await credentials(technicianA)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, auth, {}, { origin: null })).status, 403)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, auth, {}, { origin: 'https://attacker.example' })).status, 403)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, auth, {}, { csrf: false })).status, 403)
  assert.equal((await write('post', `/api/v1/technician/complaints/${complaint.id}/start`, { ...auth, csrfToken: 'invalid' }, {})).status, 403)
  const otherCsrf = await credentials(technicianA)
  assert.equal((await request(app).post(`/api/v1/technician/complaints/${complaint.id}/start`).set('Origin', 'http://localhost:5173').set('Cookie', `${auth.authCookie}; ${otherCsrf.csrfCookie}`).set('X-CSRF-Token', auth.csrfToken).send({})).status, 403)
  const inactive = await createUser('inactive-repair-tech@example.test', 'technician', false)
  assert.equal((await request(app).get('/api/v1/technician/complaints').set('Cookie', `labfix_auth=${await signAuthToken(inactive._id)}`)).status, 401)
  const deleted = await createUser('deleted-repair-tech@example.test', 'technician')
  const deletedToken = await signAuthToken(deleted._id)
  await fixture.User.deleteOne({ _id: deleted._id })
  assert.equal((await request(app).get('/api/v1/technician/complaints').set('Cookie', `labfix_auth=${deletedToken}`)).status, 401)
})

test('technician APIs return database_unavailable while MongoDB is disconnected', async () => {
  const auth = await credentials(technicianA)
  await fixture.mongoose.disconnect()
  try {
    const response = await request(app).get('/api/v1/technician/complaints').set('Cookie', auth.authCookie)
    assert.equal(response.status, 503)
    assert.equal(response.body.code, 'database_unavailable')
  } finally {
    await fixture.mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
  }
})

test('technician write rate limit returns 429 after the configured per-process limit', async () => {
  const auth = await credentials(student)
  const failures = []
  for (let index = 0; index < 70; index += 1) {
    failures.push(await write('post', '/api/v1/technician/complaints/000000000000000000000000/start', auth, {}))
  }
  assert.ok(failures.some((response) => response.status === 429))
})
