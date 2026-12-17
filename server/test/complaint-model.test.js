import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import { complaintActivityTypes, complaintCategories, complaintPriorities, complaintStatuses } from '../src/domain/complaint.js'
import { Complaint } from '../src/models/complaint.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture
const studentId = new mongoose.Types.ObjectId()
const actorId = new mongoose.Types.ObjectId()

function validComplaint(overrides = {}) {
  return new Complaint({
    studentId,
    title: 'Projector image flickers',
    description: 'The projector image flickers after it has been running for a few minutes.',
    category: 'projector_av',
    location: { building: 'Science Building', roomOrLab: 'Lab 204' },
    ...overrides,
  })
}

async function validationError(complaint) {
  try {
    await complaint.validate()
    return null
  } catch (error) {
    return error
  }
}

async function assertInvalid(complaint, path) {
  const error = await validationError(complaint)
  assert.ok(error?.errors[path], `expected validation error for ${path}; received ${Object.keys(error?.errors || {}).join(', ')}`)
}

before(async () => {
  fixture = await startIsolatedDatabase()
  await Complaint.init()
})

after(async () => {
  await fixture?.stop()
})

test('valid complaints receive workflow defaults and use timestamp/version settings', async () => {
  const complaint = validComplaint()
  assert.equal(await validationError(complaint), null)
  assert.equal(complaint.status, 'pending_review')
  assert.equal(complaint.priority, 'normal')
  assert.equal(complaint.currentTechnicianId, null)
  assert.deepEqual(complaint.activities, [])
  assert.equal(Complaint.schema.options.timestamps, true)
  assert.equal(Complaint.schema.options.versionKey, '__v')

  await complaint.save()
  assert.ok(complaint.createdAt instanceof Date)
  assert.ok(complaint.updatedAt instanceof Date)
  assert.equal(complaint.__v, 0)
})

test('category, priority and status enums accept only approved values', async () => {
  for (const category of complaintCategories) assert.equal(await validationError(validComplaint({ category })), null)
  for (const priority of complaintPriorities) assert.equal(await validationError(validComplaint({ priority })), null)
  for (const status of complaintStatuses) {
    const complaint = validComplaint({ status, ...(status === 'resolved' ? { resolution: { summary: 'Replaced a damaged component.', actorId } } : {}) })
    assert.equal(await validationError(complaint), null, status)
  }
  await assertInvalid(validComplaint({ category: 'plumbing' }), 'category')
  await assertInvalid(validComplaint({ priority: 'urgent' }), 'priority')
  await assertInvalid(validComplaint({ status: 'closed' }), 'status')
})

test('required fields and sensible string and location bounds are enforced', async () => {
  await assertInvalid(new Complaint(), 'studentId')
  await assertInvalid(validComplaint({ title: 'Tiny' }), 'title')
  await assertInvalid(validComplaint({ title: 'T'.repeat(121) }), 'title')
  await assertInvalid(validComplaint({ description: 'Too short' }), 'description')
  await assertInvalid(validComplaint({ description: 'D'.repeat(5001) }), 'description')
  await assertInvalid(validComplaint({ location: { building: '', roomOrLab: 'Lab 2' } }), 'location.building')
  await assertInvalid(validComplaint({ location: { building: 'B', roomOrLab: 'R'.repeat(81) } }), 'location.roomOrLab')
  assert.equal(Complaint.schema.path('location.campusSecret'), undefined)
  await assertInvalid(validComplaint({ studentId: 'not-an-object-id' }), 'studentId')
})

test('activity events validate event type, actor, message and structured assignment metadata', async () => {
  const valid = validComplaint({ activities: [{ type: 'submission', actorId }] })
  assert.equal(await validationError(valid), null)
  await assertInvalid(validComplaint({ activities: [{ type: 'unknown', actorId }] }), 'activities.0.type')
  await assertInvalid(validComplaint({ activities: [{ type: 'rejection', actorId }] }), 'activities.0.message')
  await assertInvalid(validComplaint({ activities: [{ type: 'assignment', actorId }] }), 'activities.0.metadata.technicianId')
  await assertInvalid(validComplaint({ activities: [{ type: 'reassignment', actorId, message: 'Schedule change.' }] }), 'activities.0.metadata')
  await assertInvalid(validComplaint({ activities: [{ type: 'details_edited', actorId, metadata: { changedFields: ['studentId'] } }] }), 'activities.0.metadata.changedFields.0')
  assert.equal(Complaint.schema.path('activities.metadata.authToken'), undefined)
  assert.ok(complaintActivityTypes.includes('reopen_rejected'))
})

test('rejected review records require a reason', async () => {
  await assertInvalid(validComplaint({ review: { decision: 'rejected', actorId } }), 'review.reason')
  assert.equal(await validationError(validComplaint({ review: { decision: 'rejected', actorId, reason: 'Outside the supported scope.' } })), null)
})

test('student ownership is immutable after initial persistence', async () => {
  const complaint = validComplaint()
  await complaint.save()
  const originalStudentId = complaint.studentId.toString()
  complaint.studentId = new mongoose.Types.ObjectId()
  assert.equal(complaint.studentId.toString(), originalStudentId)
  assert.equal(Complaint.schema.path('studentId').options.immutable, true)
})

test('complaints define the three query indexes without adding a custom version field', () => {
  const indexes = Complaint.schema.indexes().map(([keys]) => keys)
  assert.ok(indexes.some((index) => index.studentId === 1 && index.createdAt === -1))
  assert.ok(indexes.some((index) => index.status === 1 && index.createdAt === 1))
  assert.ok(indexes.some((index) => index.currentTechnicianId === 1 && index.status === 1 && index.updatedAt === -1))
  assert.equal(Complaint.schema.path('version'), undefined)
  assert.equal(Complaint.schema.options.versionKey, '__v')
})
