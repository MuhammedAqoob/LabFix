import {
  complaintCategories,
  complaintDetailFields,
  complaintEditableFields,
  complaintPriorities,
} from '../domain/complaint.js'

export const complaintFieldLimits = Object.freeze({
  title: { min: 5, max: 120 },
  description: { min: 10, max: 5000 },
  building: { min: 1, max: 100 },
  roomOrLab: { min: 1, max: 80 },
  rejectionReason: { min: 5, max: 1000 },
  reassignmentReason: { min: 5, max: 1000 },
  reopenExplanation: { min: 5, max: 1000 },
  cancellationReason: { min: 1, max: 500 },
  repairNote: { min: 1, max: 2000 },
  resolutionSummary: { min: 5, max: 2000 },
})

export class ComplaintValidationError extends Error {
  constructor(message, field) {
    super(message)
    this.name = 'ComplaintValidationError'
    this.code = 'invalid_input'
    this.field = field
  }
}

function invalid(field, message) {
  throw new ComplaintValidationError(message, field)
}

export function validateBoundedText(value, field, { min, max }) {
  if (typeof value !== 'string') invalid(field, `${field} must be a string.`)
  const normalized = value.trim()
  const length = [...normalized].length
  if (length < min || length > max) invalid(field, `${field} must contain ${min} to ${max} characters.`)
  return normalized
}

export function validateComplaintTitle(value) {
  return validateBoundedText(value, 'title', complaintFieldLimits.title)
}

export function validateComplaintDescription(value) {
  return validateBoundedText(value, 'description', complaintFieldLimits.description)
}

export function validateComplaintCategory(value) {
  if (!complaintCategories.includes(value)) invalid('category', 'category is invalid.')
  return value
}

export function validateComplaintPriority(value) {
  if (!complaintPriorities.includes(value)) invalid('priority', 'priority is invalid.')
  return value
}

export function validateBuilding(value) {
  return validateBoundedText(value, 'building', complaintFieldLimits.building)
}

export function validateRoomOrLab(value) {
  return validateBoundedText(value, 'roomOrLab', complaintFieldLimits.roomOrLab)
}

export function validateRejectionReason(value) {
  return validateBoundedText(value, 'rejectionReason', complaintFieldLimits.rejectionReason)
}

export function validateReassignmentReason(value) {
  return validateBoundedText(value, 'reassignmentReason', complaintFieldLimits.reassignmentReason)
}

export function validateReopenExplanation(value) {
  return validateBoundedText(value, 'reopenExplanation', complaintFieldLimits.reopenExplanation)
}

export function validateRepairNote(value) {
  return validateBoundedText(value, 'repairNote', complaintFieldLimits.repairNote)
}

export function validateResolutionSummary(value) {
  return validateBoundedText(value, 'resolutionSummary', complaintFieldLimits.resolutionSummary)
}

export function validateCancellationReason(value) {
  return validateBoundedText(value, 'cancellationReason', complaintFieldLimits.cancellationReason)
}

function assertAllowedFields(value, allowedFields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('body', 'Request data must be an object.')
  const unknown = Object.keys(value).find((key) => !allowedFields.includes(key))
  if (unknown) invalid(unknown, `${unknown} is not an accepted complaint field.`)
}

export function validateComplaintDetails(value, { partial = false, allowPriority = false } = {}) {
  const allowedFields = allowPriority ? complaintEditableFields : complaintDetailFields
  assertAllowedFields(value, allowedFields)
  const requiredFields = partial ? [] : complaintDetailFields
  for (const field of requiredFields) {
    if (!Object.hasOwn(value, field)) invalid(field, `${field} is required.`)
  }
  if (partial && Object.keys(value).length === 0) invalid('body', 'At least one complaint field is required.')

  const result = {}
  if (Object.hasOwn(value, 'title')) result.title = validateComplaintTitle(value.title)
  if (Object.hasOwn(value, 'description')) result.description = validateComplaintDescription(value.description)
  if (Object.hasOwn(value, 'category')) result.category = validateComplaintCategory(value.category)
  if (Object.hasOwn(value, 'priority')) result.priority = validateComplaintPriority(value.priority)
  if (Object.hasOwn(value, 'location')) {
    assertAllowedFields(value.location, ['building', 'roomOrLab'])
    if (!Object.hasOwn(value.location, 'building')) invalid('location.building', 'building is required.')
    if (!Object.hasOwn(value.location, 'roomOrLab')) invalid('location.roomOrLab', 'roomOrLab is required.')
    result.location = {
      building: validateBuilding(value.location.building),
      roomOrLab: validateRoomOrLab(value.location.roomOrLab),
    }
  }
  return result
}

export function validateCancellationInput(value) {
  assertAllowedFields(value ?? {}, ['reason'])
  return Object.hasOwn(value ?? {}, 'reason')
    ? { reason: validateCancellationReason(value.reason) }
    : { reason: 'Cancelled by the student.' }
}
