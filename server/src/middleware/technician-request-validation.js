import { complaintCategories, complaintPriorities } from '../domain/complaint.js'
import { validateBoundedText } from '../security/complaint-validation.js'

function invalid(response, message, field) {
  return response.status(400).json({ status: 'error', code: 'invalid_request', message, ...(field ? { field } : {}) })
}

export function validateTechnicianComplaintId(request, response, next) {
  if (!/^[\da-f]{24}$/i.test(request.params.id)) return invalid(response, 'Complaint ID is invalid', 'id')
  return next()
}

export function validateTechnicianListQuery(request, response, next) {
  const { query } = request
  const allowed = new Set(['page', 'pageSize', 'status', 'category', 'priority'])
  const unknown = Object.keys(query).find((key) => !allowed.has(key))
  if (unknown) return invalid(response, `${unknown} is not an accepted query parameter`, unknown)
  const page = query.page === undefined ? 1 : Number(query.page)
  const pageSize = query.pageSize === undefined ? 10 : Number(query.pageSize)
  if (!Number.isInteger(page) || page < 1 || page > 100_000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) return invalid(response, 'Pagination parameters are invalid')
  if (query.status !== undefined && !['assigned', 'in_progress', 'resolved'].includes(query.status)) return invalid(response, 'status filter is invalid', 'status')
  if (query.category !== undefined && !complaintCategories.includes(query.category)) return invalid(response, 'category filter is invalid', 'category')
  if (query.priority !== undefined && !complaintPriorities.includes(query.priority)) return invalid(response, 'priority filter is invalid', 'priority')
  request.technicianComplaintQuery = { page, pageSize, ...(query.status ? { status: query.status } : {}), ...(query.category ? { category: query.category } : {}), ...(query.priority ? { priority: query.priority } : {}) }
  return next()
}

function exactBody(body, allowed, response) {
  if (body === undefined && allowed.length === 0) return true
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    invalid(response, 'Request data must be an object')
    return false
  }
  const unknown = Object.keys(body).find((key) => !allowed.includes(key))
  if (unknown) {
    invalid(response, `${unknown} is not an accepted field`, unknown)
    return false
  }
  return true
}

export function validateStartWork(request, response, next) {
  if (!exactBody(request.body, [], response)) return
  request.validatedStart = true
  return next()
}

export function validateRepairNote(request, response, next) {
  if (!exactBody(request.body, ['note'], response)) return
  try {
    request.validatedRepairNote = validateBoundedText(request.body.note, 'note', { min: 1, max: 2000 })
    return next()
  } catch (error) { return invalid(response, error.message, error.field) }
}

export function validateResolution(request, response, next) {
  if (!exactBody(request.body, ['summary'], response)) return
  try {
    request.validatedResolutionSummary = validateBoundedText(request.body.summary, 'summary', { min: 5, max: 2000 })
    return next()
  } catch (error) { return invalid(response, error.message, error.field) }
}
