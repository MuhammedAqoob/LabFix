import { complaintCategories, complaintStatuses } from '../domain/complaint.js'
import {
  ComplaintValidationError,
  validateCancellationInput,
  validateComplaintDetails,
  validateReopenExplanation,
} from '../security/complaint-validation.js'

function invalid(response, error) {
  return response.status(400).json({
    status: 'error',
    code: 'invalid_request',
    message: error.message,
    ...(error.field ? { field: error.field } : {}),
  })
}

export function validateComplaintId(request, response, next) {
  if (!/^[\da-f]{24}$/i.test(request.params.id)) {
    return response.status(400).json({ status: 'error', code: 'invalid_complaint_id', message: 'Complaint ID is invalid' })
  }
  return next()
}

export function validateCreateComplaint(request, response, next) {
  try {
    request.validatedComplaintDetails = validateComplaintDetails(request.body)
    return next()
  } catch (error) {
    if (error instanceof ComplaintValidationError) return invalid(response, error)
    return next(error)
  }
}

export function validateEditComplaint(request, response, next) {
  try {
    request.validatedComplaintDetails = validateComplaintDetails(request.body, { partial: true })
    return next()
  } catch (error) {
    if (error instanceof ComplaintValidationError) return invalid(response, error)
    return next(error)
  }
}

export function validateCancellation(request, response, next) {
  try {
    request.validatedCancellation = validateCancellationInput(request.body)
    return next()
  } catch (error) {
    if (error instanceof ComplaintValidationError) return invalid(response, error)
    return next(error)
  }
}

export function validateReopenRequest(request, response, next) {
  try {
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body) || Object.keys(request.body).some((key) => key !== 'explanation')) {
      throw new ComplaintValidationError('Only explanation is accepted.', 'body')
    }
    request.validatedReopenExplanation = validateReopenExplanation(request.body.explanation)
    return next()
  } catch (error) {
    if (error instanceof ComplaintValidationError) return invalid(response, error)
    return next(error)
  }
}

export function validateComplaintListQuery(request, response, next) {
  const query = request.query
  const allowed = new Set(['page', 'pageSize', 'status', 'category'])
  const unknown = Object.keys(query).find((key) => !allowed.has(key))
  if (unknown) return response.status(400).json({ status: 'error', code: 'invalid_query', message: `${unknown} is not an accepted query parameter` })

  const page = query.page === undefined ? 1 : Number(query.page)
  const pageSize = query.pageSize === undefined ? 10 : Number(query.pageSize)
  if (!Number.isInteger(page) || page < 1 || page > 100_000) {
    return response.status(400).json({ status: 'error', code: 'invalid_query', message: 'page must be an integer from 1 to 100000' })
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
    return response.status(400).json({ status: 'error', code: 'invalid_query', message: 'pageSize must be an integer from 1 to 50' })
  }
  if (query.status !== undefined && !complaintStatuses.includes(query.status)) {
    return response.status(400).json({ status: 'error', code: 'invalid_query', message: 'status filter is invalid' })
  }
  if (query.category !== undefined && !complaintCategories.includes(query.category)) {
    return response.status(400).json({ status: 'error', code: 'invalid_query', message: 'category filter is invalid' })
  }
  request.validatedComplaintQuery = {
    page,
    pageSize,
    ...(query.status ? { status: query.status } : {}),
    ...(query.category ? { category: query.category } : {}),
  }
  return next()
}
