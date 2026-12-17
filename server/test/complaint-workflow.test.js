import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decideComplaintTransition, ComplaintWorkflowError, getComplaintActions } from '../src/services/complaint-workflow.js'

function decide(options) {
  return decideComplaintTransition(options)
}

function rejectsCode(options, code) {
  assert.throws(() => decide(options), (error) => error instanceof ComplaintWorkflowError && error.code === code)
}

test('approved complaint actions produce only the specified next states', () => {
  const cases = [
    [{ action: 'submit', actorRole: 'student' }, 'pending_review'],
    [{ action: 'edit', actorRole: 'student', currentStatus: 'pending_review', context: { isOwner: true } }, 'pending_review'],
    [{ action: 'cancel', actorRole: 'student', currentStatus: 'pending_review', context: { isOwner: true } }, 'cancelled'],
    [{ action: 'approve', actorRole: 'admin', currentStatus: 'pending_review' }, 'approved'],
    [{ action: 'reject', actorRole: 'admin', currentStatus: 'pending_review', input: { reason: 'Not eligible.' } }, 'rejected'],
    [{ action: 'assign', actorRole: 'admin', currentStatus: 'approved', context: { targetTechnicianEligible: true } }, 'assigned'],
    [{ action: 'start_work', actorRole: 'technician', currentStatus: 'assigned', context: { isAssignedTechnician: true } }, 'in_progress'],
    [{ action: 'add_note', actorRole: 'technician', currentStatus: 'in_progress', context: { isAssignedTechnician: true }, input: { note: 'Checked the cable.' } }, 'in_progress'],
    [{ action: 'resolve', actorRole: 'technician', currentStatus: 'in_progress', context: { isAssignedTechnician: true }, input: { resolutionSummary: 'Replaced the damaged cable.' } }, 'resolved'],
    [{ action: 'request_reopen', actorRole: 'student', currentStatus: 'resolved', context: { isOwner: true }, input: { explanation: 'The display still flickers.' } }, 'reopen_requested'],
    [{ action: 'approve_reopen', actorRole: 'admin', currentStatus: 'reopen_requested' }, 'approved'],
    [{ action: 'reject_reopen', actorRole: 'admin', currentStatus: 'reopen_requested', input: { reason: 'Issue was retested successfully.' } }, 'resolved'],
    [{ action: 'reassign', actorRole: 'admin', currentStatus: 'assigned', context: { targetTechnicianEligible: true }, input: { reason: 'Technician schedule changed.' } }, 'assigned'],
    [{ action: 'reassign', actorRole: 'admin', currentStatus: 'in_progress', context: { targetTechnicianEligible: true }, input: { reason: 'Specialist is required.' } }, 'assigned'],
  ]

  for (const [options, nextStatus] of cases) {
    assert.equal(decide(options).nextStatus, nextStatus, options.action)
  }
  assert.deepEqual(getComplaintActions(), [
    'submit', 'edit', 'cancel', 'approve', 'reject', 'assign', 'start_work', 'add_note',
    'resolve', 'request_reopen', 'approve_reopen', 'reject_reopen', 'reassign',
  ])
})

test('role and resource authorization are both required', () => {
  rejectsCode({ action: 'approve', actorRole: 'student', currentStatus: 'pending_review' }, 'forbidden')
  rejectsCode({ action: 'reject', actorRole: 'technician', currentStatus: 'pending_review', input: { reason: 'No.' } }, 'forbidden')
  rejectsCode({ action: 'start_work', actorRole: 'admin', currentStatus: 'assigned' }, 'forbidden')
  rejectsCode({ action: 'edit', actorRole: 'student', currentStatus: 'pending_review' }, 'forbidden')
  rejectsCode({ action: 'add_note', actorRole: 'technician', currentStatus: 'in_progress', context: { isAssignedTechnician: false }, input: { note: 'Updated.' } }, 'forbidden')
  rejectsCode({ action: 'request_reopen', actorRole: 'student', currentStatus: 'resolved', context: { isOwner: false }, input: { explanation: 'Still broken.' } }, 'forbidden')
  rejectsCode({ action: 'assign', actorRole: 'admin', currentStatus: 'approved', context: { targetTechnicianEligible: false } }, 'forbidden')
})

test('invalid states cannot be skipped, including admin review after reopening', () => {
  rejectsCode({ action: 'cancel', actorRole: 'student', currentStatus: 'approved', context: { isOwner: true } }, 'invalid_transition')
  rejectsCode({ action: 'edit', actorRole: 'student', currentStatus: 'assigned', context: { isOwner: true } }, 'invalid_transition')
  rejectsCode({ action: 'start_work', actorRole: 'technician', currentStatus: 'approved', context: { isAssignedTechnician: true } }, 'invalid_transition')
  rejectsCode({ action: 'resolve', actorRole: 'technician', currentStatus: 'assigned', context: { isAssignedTechnician: true }, input: { resolutionSummary: 'Fixed the issue.' } }, 'invalid_transition')
  rejectsCode({ action: 'assign', actorRole: 'admin', currentStatus: 'reopen_requested', context: { targetTechnicianEligible: true } }, 'invalid_transition')
  rejectsCode({ action: 'approve_reopen', actorRole: 'admin', currentStatus: 'resolved' }, 'invalid_transition')
})

test('rejection, reassignment, reopening and resolution require explanations', () => {
  rejectsCode({ action: 'reject', actorRole: 'admin', currentStatus: 'pending_review' }, 'invalid_input')
  rejectsCode({ action: 'reassign', actorRole: 'admin', currentStatus: 'in_progress', context: { targetTechnicianEligible: true } }, 'invalid_input')
  rejectsCode({ action: 'request_reopen', actorRole: 'student', currentStatus: 'resolved', context: { isOwner: true } }, 'invalid_input')
  rejectsCode({ action: 'resolve', actorRole: 'technician', currentStatus: 'in_progress', context: { isAssignedTechnician: true } }, 'invalid_input')
  rejectsCode({ action: 'reject_reopen', actorRole: 'admin', currentStatus: 'reopen_requested' }, 'invalid_input')
})

test('unknown actions and unrecognized roles are rejected explicitly', () => {
  rejectsCode({ action: 'set_status', actorRole: 'admin', currentStatus: 'pending_review' }, 'unknown_action')
  rejectsCode({ action: 'approve', actorRole: 'owner', currentStatus: 'pending_review' }, 'forbidden')
})
