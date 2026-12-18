import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import request from 'supertest'
import { Complaint } from '../src/models/complaint.js'
import { signAuthToken } from '../src/security/jwt.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture, app, studentA, studentB, technicianA, technicianB, admin, secondAdmin
const details = {
  title: 'Projector still flickers',
  description: 'The projector image flickers after running for a few minutes.',
  category: 'projector_av',
  location: { building: 'Science Building', roomOrLab: 'Lab 204' },
}

async function createUser(email, role = 'student', isActive = true) {
  return fixture.User.create({ name: `${role} ${email.split('@')[0]}`, email, role, isActive, passwordHash: 'test-only-hash' })
}

async function authFor(user) {
  const response = await request(app).get('/api/v1/auth/csrf')
  return {
    authCookie: `labfix_auth=${await signAuthToken(user._id)}`,
    csrfCookie: response.headers['set-cookie'].find((cookie) => cookie.startsWith('labfix_csrf=')).split(';', 1)[0],
    csrfToken: response.body.csrfToken,
  }
}

function write(method, path, auth, body, { origin = 'http://localhost:5173', csrf = true, cookieOverride } = {}) {
  let req = request(app)[method](path)
  if (origin) req = req.set('Origin', origin)
  const cookies = cookieOverride ?? [auth?.authCookie, csrf ? auth?.csrfCookie : null].filter(Boolean).join('; ')
  if (cookies) req = req.set('Cookie', cookies)
  if (csrf && auth?.csrfToken) req = req.set('X-CSRF-Token', auth.csrfToken)
  if (body !== undefined) req = req.send(body)
  return req
}

function safeRead(path, auth) {
  return request(app).get(path).set('Cookie', auth.authCookie)
}

async function requestResolvedComplaint(owner = studentA, assigned = technicianA) {
  const complaint = await Complaint.create({
    ...details,
    studentId: owner._id,
    status: 'resolved',
    currentTechnicianId: assigned._id,
    review: { decision: 'approved', actorId: admin._id, reviewedAt: new Date('2026-01-01T00:01:00Z') },
    resolution: { summary: 'Replaced the cable and tested the projector.', actorId: assigned._id, resolvedAt: new Date('2026-01-01T02:00:00Z') },
    activities: [
      { type: 'submission', actorId: owner._id, timestamp: new Date('2026-01-01T00:00:00Z'), message: 'Complaint submitted for review.' },
      { type: 'approval', actorId: admin._id, timestamp: new Date('2026-01-01T00:01:00Z'), message: 'Complaint approved.' },
      { type: 'assignment', actorId: admin._id, timestamp: new Date('2026-01-01T00:02:00Z'), metadata: { technicianId: assigned._id } },
      { type: 'work_started', actorId: assigned._id, timestamp: new Date('2026-01-01T00:03:00Z'), message: 'Technician started work.' },
      { type: 'repair_note_added', actorId: assigned._id, timestamp: new Date('2026-01-01T00:04:00Z'), message: 'Re-seated the display cable.' },
      { type: 'resolution', actorId: assigned._id, timestamp: new Date('2026-01-01T02:00:00Z'), message: 'Replaced the cable and tested the projector.' },
    ],
  })
  return complaint
}

before(async () => {
  fixture = await startIsolatedDatabase()
  app = fixture.app
  await Promise.all([Complaint.init(), fixture.User.init()])
  studentA = await createUser('reopen-student-a@example.test')
  studentB = await createUser('reopen-student-b@example.test')
  technicianA = await createUser('reopen-tech-a@example.test', 'technician')
  technicianB = await createUser('reopen-tech-b@example.test', 'technician')
  admin = await createUser('reopen-admin@example.test', 'admin')
  secondAdmin = await createUser('reopen-admin-two@example.test', 'admin')
})

after(async () => fixture?.stop())

test('full lifecycle reopens one resolved complaint, revokes the old technician, and assigns repair to a new technician', async () => {
  const studentAuth = await authFor(studentA)
  const adminAuth = await authFor(admin)
  const techAAuth = await authFor(technicianA)
  const techBAuth = await authFor(technicianB)

  const created = await write('post', '/api/v1/complaints', studentAuth, details)
  assert.equal(created.status, 201)
  const id = created.body.complaint.id
  assert.equal((await write('post', `/api/v1/admin/complaints/${id}/decision`, adminAuth, { decision: 'approve' })).status, 200)
  assert.equal((await write('put', `/api/v1/admin/complaints/${id}/assignment`, adminAuth, { technicianId: String(technicianA._id) })).status, 200)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/start`, techAAuth, {})).status, 200)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/notes`, techAAuth, { note: 'Re-seated the projector cable.' })).status, 200)
  const resolved = await write('post', `/api/v1/technician/complaints/${id}/resolve`, techAAuth, { summary: 'Replaced the cable and confirmed a stable picture.' })
  assert.equal(resolved.status, 200)
  assert.equal((await safeRead(`/api/v1/complaints/${id}`, studentAuth)).body.complaint.resolution.summary, 'Replaced the cable and confirmed a stable picture.')

  const explanation = 'The projector still flickers after the repair during longer sessions.'
  const reopened = await write('post', `/api/v1/complaints/${id}/reopen-requests`, studentAuth, { explanation })
  assert.equal(reopened.status, 200)
  assert.equal(reopened.body.complaint.status, 'reopen_requested')
  assert.equal(reopened.body.complaint.resolution.summary, 'Replaced the cable and confirmed a stable picture.')
  assert.equal(reopened.body.complaint.description, details.description)
  assert.equal(reopened.body.complaint.activities.at(-1).type, 'reopen_requested')
  assert.equal(reopened.body.complaint.activities.at(-1).message, explanation)
  assert.equal(reopened.body.complaint.activities.at(-1).actor.name, studentA.name)
  assert.equal(Object.hasOwn(reopened.body.complaint.activities.at(-1), 'actorId'), false)
  assert.equal(await Complaint.countDocuments({ _id: id }), 1)

  assert.equal((await safeRead(`/api/v1/technician/complaints/${id}`, techAAuth)).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/start`, techAAuth, {})).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/notes`, techAAuth, { note: 'Stale technician note.' })).status, 404)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/resolve`, techAAuth, { summary: 'Stale technician resolution.' })).status, 404)
  assert.equal((await safeRead(`/api/v1/technician/complaints/${id}`, techBAuth)).status, 404)
  assert.equal((await write('put', `/api/v1/admin/complaints/${id}/assignment`, adminAuth, { technicianId: String(technicianB._id) })).status, 409)

  const adminDetail = await safeRead(`/api/v1/admin/complaints/${id}`, adminAuth)
  assert.equal(adminDetail.status, 200)
  assert.equal(adminDetail.body.complaint.currentTechnician, null)
  assert.ok(adminDetail.body.complaint.activities.some((activity) => activity.message === 'Re-seated the projector cable.'))
  assert.ok(adminDetail.body.complaint.activities.some((activity) => activity.message === explanation))
  assert.ok(adminDetail.body.complaint.activities.some((activity) => activity.metadata?.technician?.name === technicianA.name))

  const approved = await write('post', `/api/v1/admin/complaints/${id}/decision`, adminAuth, { decision: 'approve_reopen' })
  assert.equal(approved.status, 200)
  assert.equal(approved.body.complaint.status, 'approved')
  assert.equal(approved.body.complaint.currentTechnician, null)
  assert.equal(approved.body.complaint.activities.at(-1).actor.name, admin.name)
  assert.equal((await safeRead(`/api/v1/technician/complaints/${id}`, techBAuth)).status, 404)

  const inactiveTech = await createUser('reopen-inactive-tech@example.test', 'technician', false)
  assert.equal((await write('put', `/api/v1/admin/complaints/${id}/assignment`, adminAuth, { technicianId: String(inactiveTech._id) })).status, 400)
  const assignedB = await write('put', `/api/v1/admin/complaints/${id}/assignment`, adminAuth, { technicianId: String(technicianB._id) })
  assert.equal(assignedB.status, 200, 'approved reopened complaint can be assigned without a reassignment reason')
  assert.equal(assignedB.body.complaint.currentTechnician.name, technicianB.name)
  assert.equal(assignedB.body.complaint.activities.at(-1).type, 'assignment')
  assert.equal((await safeRead(`/api/v1/technician/complaints/${id}`, techAAuth)).status, 404)
  assert.equal((await safeRead(`/api/v1/technician/complaints/${id}`, techBAuth)).status, 200)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/start`, techBAuth, {})).status, 200)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/notes`, techBAuth, { note: 'Replaced the projector lamp.' })).status, 200)
  assert.equal((await write('post', `/api/v1/technician/complaints/${id}/resolve`, techBAuth, { summary: 'Replaced the lamp and verified an hour of stable operation.' })).status, 200)

  const finalStudentDetail = await safeRead(`/api/v1/complaints/${id}`, studentAuth)
  assert.equal(finalStudentDetail.status, 200)
  assert.equal(finalStudentDetail.body.complaint.status, 'resolved')
  assert.equal(finalStudentDetail.body.complaint.resolution.summary, 'Replaced the lamp and verified an hour of stable operation.')
  assert.deepEqual(finalStudentDetail.body.complaint.activities.filter((activity) => activity.type === 'resolution').map((activity) => activity.message), [
    'Replaced the cable and confirmed a stable picture.',
    'Replaced the lamp and verified an hour of stable operation.',
  ])
  assert.ok(finalStudentDetail.body.complaint.activities.some((activity) => activity.message === explanation))
  assert.ok(finalStudentDetail.body.complaint.activities.some((activity) => activity.message === 'Re-seated the projector cable.'))
  assert.ok(finalStudentDetail.body.complaint.activities.some((activity) => activity.message === 'Replaced the projector lamp.'))
  assert.equal(await Complaint.countDocuments({ _id: id, studentId: studentA._id }), 1)
})

test('reopening rejection returns the same complaint to resolved and does not restore a technician assignment', async () => {
  const complaint = await requestResolvedComplaint()
  const studentAuth = await authFor(studentA)
  const adminAuth = await authFor(admin)
  const techAuth = await authFor(technicianA)
  const explanation = 'The projector flickers again after the reported fix.'
  assert.equal((await write('post', `/api/v1/complaints/${complaint.id}/reopen-requests`, studentAuth, { explanation })).status, 200)
  const rejected = await write('post', `/api/v1/admin/complaints/${complaint.id}/decision`, adminAuth, { decision: 'reject_reopen', reason: 'The recorded test confirms stable operation.' })
  assert.equal(rejected.status, 200)
  assert.equal(rejected.body.complaint.status, 'resolved')
  assert.equal(rejected.body.complaint.currentTechnician, null)
  assert.equal(rejected.body.complaint.resolution.summary, 'Replaced the cable and tested the projector.')
  const event = rejected.body.complaint.activities.at(-1)
  assert.equal(event.type, 'reopen_rejected')
  assert.equal(event.message, 'The recorded test confirms stable operation.')
  assert.equal(event.actor.name, admin.name)
  assert.equal(rejected.body.complaint.review.decision, 'reopen_rejected')
  assert.equal((await safeRead(`/api/v1/technician/complaints/${complaint.id}`, techAuth)).status, 404)
  assert.equal(await Complaint.countDocuments({ _id: complaint._id }), 1)
})

test('reopen validation, ownership, state, allowlist and duplicate-request rules are enforced', async () => {
  const complaint = await requestResolvedComplaint()
  const ownerAuth = await authFor(studentA)
  const otherAuth = await authFor(studentB)
  const adminAuth = await authFor(admin)
  const techAuth = await authFor(technicianA)
  const path = `/api/v1/complaints/${complaint.id}/reopen-requests`

  assert.equal((await write('post', path, otherAuth, { explanation: 'Still not working.' })).status, 404)
  assert.equal((await write('post', path, ownerAuth, {})).status, 400)
  assert.equal((await write('post', path, ownerAuth, { explanation: '   ' })).status, 400)
  assert.equal((await write('post', path, ownerAuth, { explanation: 'x'.repeat(1001) })).status, 400)
  for (const extra of [{ status: 'approved' }, { actorId: String(studentB._id) }, { studentId: String(studentB._id) }]) {
    assert.equal((await write('post', path, ownerAuth, { explanation: 'The issue remains faulty.', ...extra })).status, 400)
  }
  assert.equal((await write('post', path, adminAuth, { explanation: 'The issue remains faulty.' })).status, 403)
  assert.equal((await write('post', path, techAuth, { explanation: 'The issue remains faulty.' })).status, 403)

  const pending = await Complaint.create({ ...details, studentId: studentA._id, status: 'pending_review', activities: [{ type: 'submission', actorId: studentA._id }] })
  assert.equal((await write('post', `/api/v1/complaints/${pending.id}/reopen-requests`, ownerAuth, { explanation: 'The issue remains faulty.' })).status, 409)
  const [first, second] = await Promise.all([
    write('post', path, ownerAuth, { explanation: 'The issue remains faulty.' }),
    write('post', path, ownerAuth, { explanation: 'The issue remains faulty after testing.' }),
  ])
  assert.equal([first, second].filter((response) => response.status === 200).length, 1)
  assert.equal([first, second].filter((response) => response.status === 409).length, 1)
  assert.equal((await write('post', path, ownerAuth, { explanation: 'Repeated reopening request.' })).status, 409)
  assert.equal(await Complaint.countDocuments({ _id: complaint._id }), 1)
})

test('admin reopen decisions require the correct role, reason and current status and are atomic', async () => {
  const complaint = await requestResolvedComplaint()
  const studentAuth = await authFor(studentA)
  const techAuth = await authFor(technicianA)
  const adminAuth = await authFor(admin)
  const secondAdminAuth = await authFor(secondAdmin)
  const path = `/api/v1/admin/complaints/${complaint.id}/decision`
  assert.equal((await write('post', `/api/v1/complaints/${complaint.id}/reopen-requests`, studentAuth, { explanation: 'It still fails intermittently.' })).status, 200)
  assert.equal((await write('post', path, studentAuth, { decision: 'approve_reopen' })).status, 403)
  assert.equal((await write('post', path, techAuth, { decision: 'approve_reopen' })).status, 403)
  assert.equal((await write('post', path, adminAuth, { decision: 'reject_reopen' })).status, 400)
  assert.equal((await write('post', path, adminAuth, { decision: 'reject_reopen', reason: 'x' })).status, 400)
  assert.equal((await write('post', path, adminAuth, { decision: 'approve_reopen', status: 'approved' })).status, 400)

  const [first, second] = await Promise.all([
    write('post', path, adminAuth, { decision: 'approve_reopen' }),
    write('post', path, secondAdminAuth, { decision: 'reject_reopen', reason: 'No fault found on inspection.' }),
  ])
  assert.equal([first, second].filter((response) => response.status === 200).length, 1)
  assert.equal([first, second].filter((response) => response.status === 409).length, 1)
  const winner = first.status === 200 ? first.body.complaint : second.body.complaint
  assert.ok(['approved', 'resolved'].includes(winner.status))
  assert.equal(winner.activities.at(-1).actor.name, first.status === 200 ? admin.name : secondAdmin.name)
  if (winner.status === 'approved') {
    assert.equal(winner.currentTechnician, null)
    assert.equal(winner.activities.at(-1).type, 'reopen_approved')
  } else {
    assert.equal(winner.activities.at(-1).type, 'reopen_rejected')
    assert.equal(winner.activities.at(-1).message, 'No fault found on inspection.')
  }
  assert.equal((await write('post', path, adminAuth, { decision: 'approve_reopen' })).status, 409)
})

test('student reopen endpoint preserves exact Origin, signed CSRF, JWT, role and database controls', async () => {
  const complaint = await requestResolvedComplaint()
  const studentAuth = await authFor(studentA)
  const path = `/api/v1/complaints/${complaint.id}/reopen-requests`
  const body = { explanation: 'The display still flickers after repair.' }
  assert.equal((await write('post', path, studentAuth, body, { origin: null })).status, 403)
  assert.equal((await write('post', path, studentAuth, body, { origin: 'https://attacker.example' })).status, 403)
  assert.equal((await write('post', path, studentAuth, body, { csrf: false })).status, 403)
  assert.equal((await write('post', path, { ...studentAuth, csrfToken: 'invalid' }, body)).status, 403)
  const otherCsrf = await authFor(studentA)
  assert.equal((await write('post', path, studentAuth, body, { cookieOverride: `${studentAuth.authCookie}; ${otherCsrf.csrfCookie}` })).status, 403)
  assert.equal((await write('post', path, { csrfCookie: studentAuth.csrfCookie, csrfToken: studentAuth.csrfToken }, body)).status, 401)
  assert.equal((await write('post', path, { ...studentAuth, authCookie: 'labfix_auth=invalid' }, body)).status, 401)

  await fixture.mongoose.disconnect()
  try {
    const unavailable = await write('post', path, studentAuth, body)
    assert.equal(unavailable.status, 503)
    assert.equal(unavailable.body.code, 'database_unavailable')
  } finally {
    await fixture.mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 })
  }
})
