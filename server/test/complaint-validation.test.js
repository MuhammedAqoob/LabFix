import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ComplaintValidationError,
  validateBoundedText,
  validateBuilding,
  validateComplaintCategory,
  validateComplaintDescription,
  validateComplaintDetails,
  validateComplaintPriority,
  validateComplaintTitle,
  validateReassignmentReason,
  validateRejectionReason,
  validateRepairNote,
  validateReopenExplanation,
  validateResolutionSummary,
  validateRoomOrLab,
} from '../src/security/complaint-validation.js'

function invalid(fn) {
  assert.throws(fn, ComplaintValidationError)
}

test('complaint fields trim valid values and reject empty or oversized input', () => {
  assert.equal(validateComplaintTitle('  Projector flickers  '), 'Projector flickers')
  assert.equal(validateComplaintDescription(` ${'D'.repeat(30)} `), 'D'.repeat(30))
  assert.equal(validateBuilding(' Main building '), 'Main building')
  assert.equal(validateRoomOrLab(' Lab 2 '), 'Lab 2')
  invalid(() => validateComplaintTitle('  '))
  invalid(() => validateComplaintDescription('short'))
  invalid(() => validateBuilding(''))
  invalid(() => validateRoomOrLab('R'.repeat(81)))
  invalid(() => validateBoundedText(4, 'note', { min: 1, max: 10 }))
})

test('category and priority validators accept only defined enum values', () => {
  assert.equal(validateComplaintCategory('hardware'), 'hardware')
  assert.equal(validateComplaintPriority('normal'), 'normal')
  invalid(() => validateComplaintCategory('other,network'))
  invalid(() => validateComplaintPriority('urgent'))
})

test('reasons, repair notes and resolution summaries are bounded and required', () => {
  assert.equal(validateRejectionReason('Not a lab issue.'), 'Not a lab issue.')
  assert.equal(validateReassignmentReason('Technician is unavailable.'), 'Technician is unavailable.')
  assert.equal(validateReopenExplanation('The fault is still present.'), 'The fault is still present.')
  assert.equal(validateRepairNote('Checked the power connection.'), 'Checked the power connection.')
  assert.equal(validateResolutionSummary('Replaced the damaged cable.'), 'Replaced the damaged cable.')
  for (const validator of [validateRejectionReason, validateReassignmentReason, validateReopenExplanation, validateRepairNote, validateResolutionSummary]) {
    invalid(() => validator(''))
    invalid(() => validator('x'.repeat(3000)))
  }
})

test('complaint detail allowlists reject protected fields and validate partial updates', () => {
  const details = {
    title: 'Broken lab keyboard',
    description: 'Several keys do not respond during use.',
    category: 'hardware',
    location: { building: 'Main', roomOrLab: 'Lab 5' },
  }
  assert.deepEqual(validateComplaintDetails(details), details)
  assert.deepEqual(validateComplaintDetails({ title: 'Updated title' }, { partial: true }), { title: 'Updated title' })
  assert.deepEqual(validateComplaintDetails({ priority: 'high' }, { partial: true, allowPriority: true }), { priority: 'high' })
  invalid(() => validateComplaintDetails({ ...details, studentId: 'forged' }))
  invalid(() => validateComplaintDetails({ status: 'resolved' }, { partial: true }))
  invalid(() => validateComplaintDetails({ activities: [] }, { partial: true }))
  invalid(() => validateComplaintDetails({ location: { building: 'Main', roomOrLab: 'Lab 5', studentId: 'forged' } }, { partial: true }))
  invalid(() => validateComplaintDetails({}, { partial: true }))
  invalid(() => validateComplaintDetails({ ...details, priority: 'high' }))
})
