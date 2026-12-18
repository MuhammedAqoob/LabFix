import { complaintCategories, complaintPriorities, complaintStatuses } from '../domain/complaint.js'
import { User } from '../models/user.js'
import { validateBoundedText } from '../security/complaint-validation.js'
import { normalizeEmail, rejectUnknownFields, validateEmail, validateName, validatePassword } from '../security/validation.js'

function fail(response, message, field) {
  return response.status(400).json({ status: 'error', code: 'invalid_request', message, ...(field ? { field } : {}) })
}

function bodyObject(body) {
  return Boolean(body && typeof body === 'object' && !Array.isArray(body))
}

export function validateAdminComplaintId(request, response, next) {
  if (!/^[\da-f]{24}$/i.test(request.params.id)) return fail(response, 'Complaint ID is invalid', 'id')
  return next()
}

export function validateAdminListQuery(request, response, next) {
  const query = request.query
  const allowed = new Set(['page', 'pageSize', 'status', 'category', 'priority'])
  const unknown = Object.keys(query).find((key) => !allowed.has(key))
  if (unknown) return fail(response, `${unknown} is not an accepted query parameter`, unknown)
  const page = query.page === undefined ? 1 : Number(query.page)
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize)
  if (!Number.isInteger(page) || page < 1 || page > 100_000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) return fail(response, 'Pagination parameters are invalid')
  if (query.status !== undefined && !complaintStatuses.includes(query.status)) return fail(response, 'status filter is invalid', 'status')
  if (query.category !== undefined && !complaintCategories.includes(query.category)) return fail(response, 'category filter is invalid', 'category')
  if (query.priority !== undefined && !complaintPriorities.includes(query.priority)) return fail(response, 'priority filter is invalid', 'priority')
  request.adminComplaintQuery = { page, pageSize, ...(query.status ? { status: query.status } : {}), ...(query.category ? { category: query.category } : {}), ...(query.priority ? { priority: query.priority } : {}) }
  return next()
}

export function validateAdminUserListQuery(request, response, next) {
  const query = request.query
  const allowed = new Set(['page', 'pageSize', 'role', 'status', 'search'])
  const unknown = Object.keys(query).find((key) => !allowed.has(key))
  if (unknown) return fail(response, `${unknown} is not an accepted query parameter`, unknown)
  const page = query.page === undefined ? 1 : Number(query.page)
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize)
  if (!Number.isInteger(page) || page < 1 || page > 100_000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) return fail(response, 'Pagination parameters are invalid')
  if (query.role !== undefined && !['student', 'technician', 'admin'].includes(query.role)) return fail(response, 'role filter is invalid', 'role')
  if (query.status !== undefined && !['active', 'inactive'].includes(query.status)) return fail(response, 'status filter is invalid', 'status')
  if (query.search !== undefined && (typeof query.search !== 'string' || [...query.search.trim()].length > 254)) return fail(response, 'search must contain at most 254 characters', 'search')
  request.adminUserQuery = { page, pageSize, ...(query.role ? { role: query.role } : {}), ...(query.status ? { status: query.status } : {}), ...(query.search?.trim() ? { search: query.search.trim() } : {}) }
  return next()
}

export function validateDecision(request, response, next) {
  const body = request.body
  if (!bodyObject(body)) return fail(response, 'Decision request must be an object')
  if (!rejectUnknownFields(body, ['decision', 'reason'])) return fail(response, 'Only decision and reason are accepted')
  const decisions = ['approve', 'reject', 'approve_reopen', 'reject_reopen']
  if (!decisions.includes(body.decision)) return fail(response, 'decision is invalid', 'decision')
  const requiresReason = ['reject', 'reject_reopen'].includes(body.decision)
  try {
    request.adminDecision = { decision: body.decision, ...(requiresReason ? { reason: validateBoundedText(body.reason, 'reason', { min: 5, max: 1000 }) } : {}) }
    if (!requiresReason && Object.hasOwn(body, 'reason')) return fail(response, 'reason is only accepted for rejection decisions', 'reason')
    return next()
  } catch (error) { return fail(response, error.message, error.field) }
}

export function validateAssignment(request, response, next) {
  const body = request.body
  if (!bodyObject(body) || !rejectUnknownFields(body, ['technicianId', 'reason'])) return fail(response, 'Assignment accepts technicianId and an optional reassignment reason')
  if (typeof body.technicianId !== 'string' || !/^[\da-f]{24}$/i.test(body.technicianId)) return fail(response, 'technicianId is invalid', 'technicianId')
  if (body.reason !== undefined && typeof body.reason !== 'string') return fail(response, 'reason must be a string', 'reason')
  try {
    request.adminAssignment = { technicianId: body.technicianId, ...(body.reason !== undefined ? { reason: validateBoundedText(body.reason, 'reason', { min: 5, max: 1000 }) } : {}) }
  } catch (error) { return fail(response, error.message, error.field) }
  return next()
}

export async function loadAssignmentTarget(request, response, next) {
  const technicianId = request.body?.technicianId
  if (typeof technicianId !== 'string' || !/^[\da-f]{24}$/i.test(technicianId)) return fail(response, 'technicianId is invalid', 'technicianId')
  try {
    const technician = await User.findById(technicianId).select('_id role isActive +active')
    if (!technician) return response.status(404).json({ status: 'error', code: 'technician_not_found', message: 'Technician not found' })
    if (technician.role !== 'technician' || technician.isActive !== true || technician.active === false) return response.status(400).json({ status: 'error', code: 'technician_unavailable', message: 'Target account is not an active technician' })
    request.assignmentTarget = technician
    return next()
  } catch (error) { return next(error) }
}

export function validatePriority(request, response, next) {
  if (!bodyObject(request.body) || !rejectUnknownFields(request.body, ['priority'])) return fail(response, 'Only priority is accepted')
  if (!complaintPriorities.includes(request.body.priority)) return fail(response, 'priority is invalid', 'priority')
  request.adminPriority = request.body.priority
  return next()
}

export function validateTechnicianInput(request, response, next) {
  const body = request.body
  if (!bodyObject(body) || !rejectUnknownFields(body, ['name', 'email', 'password'])) return fail(response, 'Technician creation accepts only name, email, and password')
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : ''
  if (!validateName(name)) return fail(response, 'Name must contain 2 to 100 characters', 'name')
  if (!validateEmail(email)) return fail(response, 'Email is invalid', 'email')
  if (!validatePassword(body.password)) return fail(response, 'Password must contain 12 to 72 UTF-8 bytes', 'password')
  request.validatedTechnician = { name, email, password: body.password }
  return next()
}
