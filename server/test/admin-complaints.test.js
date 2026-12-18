import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import request from 'supertest'
import { Complaint } from '../src/models/complaint.js'
import { signAuthToken } from '../src/security/jwt.js'
import { verifyPassword } from '../src/security/passwords.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture, app, student, technician, inactiveTechnician, admin, secondAdmin
const baseComplaint = (studentId, extras = {}) => ({
  studentId, title: 'Projector display flickers', description: 'The projector display flickers after running for a few minutes.',
  category: 'projector_av', location: { building: 'Science Building', roomOrLab: 'Lab 204' },
  activities: [{ type: 'submission', actorId: studentId, message: 'Complaint submitted for review.' }], ...extras,
})
async function createUser(email, role = 'student', isActive = true) {
  return fixture.User.create({ name: `${role} account`, email, role, isActive, passwordHash: 'not-a-real-password-hash' })
}
async function authFor(user) {
  const response = await request(app).get('/api/v1/auth/csrf')
  const csrfToken = response.body.csrfToken
  const csrfCookie = response.headers['set-cookie'].find((cookie) => cookie.startsWith('labfix_csrf=')).split(';', 1)[0]
  return { csrfToken, csrfCookie, authCookie: `labfix_auth=${await signAuthToken(user._id)}` }
}
function write(method, path, auth, body, { origin = 'http://localhost:5173', csrf = true } = {}) {
  let req = request(app)[method](path).set('Cookie', [auth?.authCookie, csrf ? auth?.csrfCookie : null].filter(Boolean).join('; '))
  if (origin) req = req.set('Origin', origin)
  if (csrf && auth?.csrfToken) req = req.set('X-CSRF-Token', auth.csrfToken)
  if (body !== undefined) req = req.send(body)
  return req
}
const adminRead = (path, auth) => request(app).get(path).set('Cookie', auth?.authCookie || 'missing=1')

before(async () => {
  fixture = await startIsolatedDatabase(); app = fixture.app
  await Promise.all([Complaint.init(), fixture.User.init()])
  student = await createUser('student-admin-test@example.test')
  technician = await createUser('technician-admin-test@example.test', 'technician')
  inactiveTechnician = await createUser('inactive-technician@example.test', 'technician', false)
  admin = await createUser('admin-review@example.test', 'admin')
  secondAdmin = await createUser('admin-two@example.test', 'admin')
})
after(async () => fixture?.stop())

test('admin APIs enforce authentication, current database role, and active account status', async () => {
  const adminAuth = await authFor(admin)
  const studentAuth = await authFor(student)
  const technicianAuth = await authFor(technician)
  assert.equal((await adminRead('/api/v1/admin/technicians')).status, 401)
  assert.equal((await adminRead('/api/v1/admin/technicians', studentAuth)).status, 403)
  assert.equal((await adminRead('/api/v1/admin/technicians', technicianAuth)).status, 403)
  assert.equal((await request(app).get('/api/v1/admin/technicians').set('Cookie', 'labfix_auth=not-a-jwt')).status, 401)
  const available = await adminRead('/api/v1/admin/technicians', adminAuth)
  assert.equal(available.status, 200)
  assert.ok(available.body.technicians.some((user) => user.id === String(technician._id)))
  assert.ok(!available.body.technicians.some((user) => user.id === String(inactiveTechnician._id)))
  const pending = await Complaint.create(baseComplaint(student._id))
  const approved = await Complaint.create(baseComplaint(student._id, { status: 'approved' }))
  assert.equal((await write('post', `/api/v1/admin/complaints/${pending.id}/decision`, studentAuth, { decision: 'approve' })).status, 403)
  assert.equal((await write('post', `/api/v1/admin/complaints/${pending.id}/decision`, technicianAuth, { decision: 'approve' })).status, 403)
  assert.equal((await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, studentAuth, { technicianId: String(technician._id) })).status, 403)
  assert.equal((await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, technicianAuth, { technicianId: String(technician._id) })).status, 403)
  await Complaint.deleteMany({ _id: { $in: [pending._id, approved._id] } })
  const inactiveAdmin = await createUser('inactive-admin@example.test', 'admin', false)
  assert.equal((await adminRead('/api/v1/admin/technicians', await authFor(inactiveAdmin))).status, 401)
  const deletedAdmin = await createUser('deleted-admin@example.test', 'admin')
  const deletedAuth = await authFor(deletedAdmin)
  await fixture.User.deleteOne({ _id: deletedAdmin._id })
  assert.equal((await adminRead('/api/v1/admin/technicians', deletedAuth)).status, 401)
})

test('admin complaint list validates filters, paginates newest first, and provides workflow counts', async () => {
  await Complaint.create(baseComplaint(student._id, { title: 'Older pending complaint' }))
  await Complaint.create(baseComplaint(student._id, { title: 'Approved software complaint', category: 'software', status: 'approved', priority: 'high' }))
  await Complaint.create(baseComplaint(student._id, { title: 'Most recent pending complaint', priority: 'low' }))
  const auth = await authFor(admin)
  const response = await adminRead('/api/v1/admin/complaints?status=pending_review&pageSize=1', auth)
  assert.equal(response.status, 200)
  assert.equal(response.body.complaints.length, 1)
  assert.equal(response.body.complaints[0].title, 'Most recent pending complaint')
  assert.equal(response.body.complaints[0].student.email, student.email)
  assert.equal(response.body.summary.pendingReview, 2)
  assert.equal(response.body.summary.approvedUnassigned, 1)
  const assignedComplaint = await Complaint.create(baseComplaint(student._id, {
    title: 'Assigned complaint with technician details', status: 'assigned', currentTechnicianId: technician._id,
    activities: [
      { type: 'submission', actorId: student._id },
      { type: 'assignment', actorId: admin._id, timestamp: new Date('2026-01-02T10:00:00Z'), metadata: { technicianId: technician._id } },
    ],
  }))
  const assigned = await adminRead('/api/v1/admin/complaints?status=assigned', auth)
  assert.equal(assigned.body.complaints[0].currentTechnician.name, technician.name)
  assert.equal(assigned.body.complaints[0].currentTechnician.email, technician.email)
  const assignedDetail = await adminRead(`/api/v1/admin/complaints/${assignedComplaint.id}`, auth)
  assert.equal(new Date(assignedDetail.body.complaint.currentTechnician.assignedAt).toISOString(), '2026-01-02T10:00:00.000Z')
  for (const query of ['status=invalid', 'category=invalid', 'priority=urgent', 'pageSize=99', 'extra=1']) {
    assert.equal((await adminRead(`/api/v1/admin/complaints?${query}`, auth)).status, 400, query)
  }
})

test('admin can inspect safe complaint details and review a pending complaint once', async () => {
  const complaint = await Complaint.create(baseComplaint(student._id))
  const auth = await authFor(admin)
  const detail = await adminRead(`/api/v1/admin/complaints/${complaint.id}`, auth)
  assert.equal(detail.status, 200)
  assert.equal(detail.body.complaint.student.email, student.email)
  assert.equal(Object.hasOwn(detail.body.complaint.student, 'passwordHash'), false)
  assert.equal(Object.hasOwn(detail.body.complaint, 'studentId'), false)
  assert.equal((await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, auth, { decision: 'approve', status: 'approved' })).status, 400)
  const approved = await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, auth, { decision: 'approve' })
  assert.equal(approved.status, 200)
  assert.equal(approved.body.complaint.status, 'approved')
  const stored = await Complaint.findById(complaint.id)
  assert.equal(String(stored.review.actorId), String(admin._id))
  assert.equal(stored.activities.at(-1).type, 'approval')
  assert.equal(String(stored.activities.at(-1).actorId), String(admin._id))
  assert.equal((await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, auth, { decision: 'reject', reason: 'Not now.' })).status, 409)
})

test('activity serializers batch safe actor lookup and handle deleted actors', async () => {
  const deletedActor = await createUser('deleted-history-actor@example.test', 'technician')
  const complaint = await Complaint.create(baseComplaint(student._id, {
    activities: [
      { type: 'submission', actorId: student._id, message: 'Complaint submitted.' },
      { type: 'work_started', actorId: deletedActor._id, message: 'Technician started work.' },
    ],
  }))
  await fixture.User.findByIdAndDelete(deletedActor._id)
  const response = await adminRead(`/api/v1/admin/complaints/${complaint.id}`, await authFor(admin))
  assert.equal(response.status, 200)
  assert.equal(response.body.complaint.activities[0].actor.name, student.name)
  assert.equal(response.body.complaint.activities[1].actor, null)
  assert.equal(response.body.complaint.activities[1].actorId, String(deletedActor._id))
  assert.equal(JSON.stringify(response.body.complaint.activities).includes('passwordHash'), false)
})

test('rejections require a bounded reason and concurrent decisions have one winner', async () => {
  const auth = await authFor(admin)
  const rejected = await Complaint.create(baseComplaint(student._id))
  assert.equal((await write('post', `/api/v1/admin/complaints/${rejected.id}/decision`, auth, { decision: 'reject' })).status, 400)
  const result = await write('post', `/api/v1/admin/complaints/${rejected.id}/decision`, auth, { decision: 'reject', reason: 'Duplicate request.' })
  assert.equal(result.status, 200)
  assert.equal(result.body.complaint.review.reason, 'Duplicate request.')
  assert.equal(result.body.complaint.activities.at(-1).type, 'rejection')

  const racing = await Complaint.create(baseComplaint(student._id))
  const auth2 = await authFor(secondAdmin)
  const decisions = await Promise.all([
    write('post', `/api/v1/admin/complaints/${racing.id}/decision`, auth, { decision: 'approve' }),
    write('post', `/api/v1/admin/complaints/${racing.id}/decision`, auth2, { decision: 'reject', reason: 'Needs more details.' }),
  ])
  assert.equal(decisions.filter((item) => item.status === 200).length, 1)
  assert.equal(decisions.filter((item) => item.status === 409).length, 1)
})

test('assignment requires approved status and an active technician; reassignment retains activity history', async () => {
  const auth = await authFor(admin)
  const pending = await Complaint.create(baseComplaint(student._id))
  assert.equal((await write('put', `/api/v1/admin/complaints/${pending.id}/assignment`, auth, { technicianId: String(technician._id) })).status, 409)
  const approved = await Complaint.create(baseComplaint(student._id, { status: 'approved' }))
  for (const badId of [String(student._id), String(admin._id), String(inactiveTechnician._id), 'aaaaaaaaaaaaaaaaaaaaaaaa']) {
    assert.ok([400, 404].includes((await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, auth, { technicianId: badId })).status), badId)
  }
  const assigned = await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, auth, { technicianId: String(technician._id) })
  assert.equal(assigned.status, 200)
  assert.equal(assigned.body.complaint.status, 'assigned')
  assert.equal(assigned.body.complaint.currentTechnician.id, String(technician._id))
  const previousCount = assigned.body.complaint.activities.length
  const otherTechnician = await createUser('technician-second@example.test', 'technician')
  assert.equal((await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, auth, { technicianId: String(otherTechnician._id) })).status, 400)
  const reassigned = await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, auth, { technicianId: String(otherTechnician._id), reason: 'Schedule changed.' })
  assert.equal(reassigned.status, 200)
  assert.equal(reassigned.body.complaint.currentTechnician.id, String(otherTechnician._id))
  assert.equal(reassigned.body.complaint.status, 'assigned')
  assert.equal(reassigned.body.complaint.activities.length, previousCount + 1)
  const event = reassigned.body.complaint.activities.at(-1)
  assert.equal(event.type, 'reassignment')
  assert.equal(event.message, 'Schedule changed.')
  assert.equal(event.actor.name, admin.name)
  assert.equal(event.metadata.previousTechnician.name, technician.name)
  assert.equal(event.metadata.technician.name, otherTechnician.name)
  assert.equal(event.metadata.previousTechnicianId, String(technician._id))
  assert.ok(assigned.body.complaint.currentTechnician.assignedAt)
  assert.equal(String((await Complaint.findById(approved.id)).activities[1].metadata.technicianId), String(technician._id))
  assert.equal((await write('put', `/api/v1/admin/complaints/${approved.id}/assignment`, auth, { technicianId: String(technician._id) })).status, 400)

  const inProgress = await Complaint.create(baseComplaint(student._id, {
    status: 'in_progress', currentTechnicianId: technician._id,
    activities: [
      { type: 'submission', actorId: student._id, message: 'Complaint submitted.' },
      { type: 'assignment', actorId: admin._id, metadata: { technicianId: technician._id } },
      { type: 'repair_note_added', actorId: technician._id, message: 'Inspected the projector cable.' },
    ],
  }))
  const fromInProgress = await write('put', `/api/v1/admin/complaints/${inProgress.id}/assignment`, auth, { technicianId: String(otherTechnician._id), reason: 'A specialist is needed.' })
  assert.equal(fromInProgress.status, 200)
  assert.equal(fromInProgress.body.complaint.status, 'assigned')
  assert.ok(fromInProgress.body.complaint.activities.some((event) => event.message === 'Inspected the projector cable.'))
})

test('concurrent assignment yields one winner and one conflict', async () => {
  const complaint = await Complaint.create(baseComplaint(student._id, { status: 'approved' }))
  const other = await createUser('technician-race@example.test', 'technician')
  const auth = await authFor(admin)
  const auth2 = await authFor(secondAdmin)
  const [left, right] = await Promise.all([
    write('put', `/api/v1/admin/complaints/${complaint.id}/assignment`, auth, { technicianId: String(technician._id) }),
    write('put', `/api/v1/admin/complaints/${complaint.id}/assignment`, auth2, { technicianId: String(other._id) }),
  ])
  assert.equal([left, right].filter((item) => item.status === 200).length, 1)
  assert.equal([left, right].filter((item) => item.status === 409).length, 1)
  assert.equal((await Complaint.findById(complaint.id)).activities.filter((event) => event.type === 'assignment').length, 1)
})

test('priority updates are limited to active workflow states and append the old/new values', async () => {
  const auth = await authFor(admin)
  const complaint = await Complaint.create(baseComplaint(student._id))
  const changed = await write('patch', `/api/v1/admin/complaints/${complaint.id}/priority`, auth, { priority: 'high' })
  assert.equal(changed.status, 200)
  assert.equal(changed.body.complaint.activities.at(-1).metadata.previousPriority, 'normal')
  assert.equal(changed.body.complaint.activities.at(-1).metadata.priority, 'high')
  assert.equal((await write('patch', `/api/v1/admin/complaints/${complaint.id}/priority`, auth, { priority: 'urgent' })).status, 400)
  const terminal = await Complaint.create(baseComplaint(student._id, { status: 'cancelled' }))
  assert.equal((await write('patch', `/api/v1/admin/complaints/${terminal.id}/priority`, auth, { priority: 'low' })).status, 409)
  assert.equal((await write('patch', `/api/v1/admin/complaints/${complaint.id}/priority`, await authFor(student), { priority: 'low' })).status, 403)
  assert.equal((await write('patch', `/api/v1/admin/complaints/${complaint.id}/priority`, await authFor(technician), { priority: 'low' })).status, 403)
})

test('admin technician provisioning forces safe role, hashes password and preserves student registration', async () => {
  const auth = await authFor(admin)
  const body = { name: 'New Technician', email: '  NEW.TECH@example.test ', password: 'a-strong-initial-password' }
  const created = await write('post', '/api/v1/admin/technicians', auth, body)
  assert.equal(created.status, 201)
  assert.equal(created.body.technician.role, 'technician')
  assert.equal(created.body.technician.email, 'new.tech@example.test')
  assert.equal(Object.hasOwn(created.body.technician, 'passwordHash'), false)
  const record = await fixture.User.findOne({ email: body.email.trim().toLowerCase() }).select('+passwordHash')
  assert.notEqual(record.passwordHash, body.password)
  assert.equal(await verifyPassword(body.password, record.passwordHash), true)
  const csrf = await request(app).get('/api/v1/auth/csrf')
  const login = await request(app).post('/api/v1/auth/login').set('Origin', 'http://localhost:5173').set('Cookie', csrf.headers['set-cookie'].find((item) => item.startsWith('labfix_csrf=')).split(';', 1)[0]).set('X-CSRF-Token', csrf.body.csrfToken).send({ email: body.email, password: body.password })
  assert.equal(login.status, 200)
  assert.equal(login.body.user.role, 'technician')
  assert.equal((await write('post', '/api/v1/admin/technicians', auth, body)).status, 409)
  assert.equal((await write('post', '/api/v1/admin/technicians', auth, { ...body, role: 'admin' })).status, 400)
  assert.equal((await write('post', '/api/v1/admin/technicians', await authFor(student), { ...body, email: 'x@example.test' })).status, 403)
  assert.equal((await write('post', '/api/v1/admin/technicians', await authFor(technician), { ...body, email: 'y@example.test' })).status, 403)
  assert.equal((await write('post', '/api/v1/admin/technicians', auth, { ...body, email: 'z@example.test' })).status, 429)

  const anonymousCsrf = await request(app).get('/api/v1/auth/csrf')
  const token = anonymousCsrf.body.csrfToken
  const cookie = anonymousCsrf.headers['set-cookie'].find((item) => item.startsWith('labfix_csrf=')).split(';', 1)[0]
  const registered = await request(app).post('/api/v1/auth/register').set('Origin', 'http://localhost:5173').set('Cookie', cookie).set('X-CSRF-Token', token).send({ name: 'Public Student', email: 'public-student@example.test', password: 'a-public-student-password' })
  assert.equal(registered.status, 201)
  assert.equal(registered.body.user.role, 'student')
})

test('admin APIs return database_unavailable when MongoDB is disconnected', async () => {
  const auth = await authFor(admin)
  await fixture.mongoose.disconnect()
  try {
    const response = await adminRead('/api/v1/admin/complaints', auth)
    assert.equal(response.status, 503)
    assert.equal(response.body.code, 'database_unavailable')
  } finally {
    await fixture.mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
  }
})

test('admin unsafe endpoints retain exact-origin and signed CSRF enforcement', async () => {
  const complaint = await Complaint.create(baseComplaint(student._id))
  const auth = await authFor(admin)
  assert.equal((await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, auth, { decision: 'approve' }, { origin: null })).status, 403)
  assert.equal((await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, auth, { decision: 'approve' }, { origin: 'https://attacker.example' })).status, 403)
  assert.equal((await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, auth, { decision: 'approve' }, { csrf: false })).status, 403)
  assert.equal((await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, { ...auth, csrfToken: 'invalid' }, { decision: 'approve' })).status, 403)
  const malformed = await request(app).post(`/api/v1/admin/complaints/${complaint.id}/decision`).set('Origin', 'http://localhost:5173').set('Cookie', `${auth.authCookie}; ${auth.csrfCookie}`).set('X-CSRF-Token', auth.csrfToken).set('Content-Type', 'application/json').send('{')
  assert.equal(malformed.status, 400)
  assert.equal((await adminRead('/api/v1/admin/complaints/not-an-object-id', auth)).status, 400)
})
