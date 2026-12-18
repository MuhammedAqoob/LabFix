import {
  appendRepairNote, getAssignedComplaint, listAssignedComplaints, resolveAssignedComplaint,
  startAssignedWork, TechnicianServiceError,
} from '../services/technician-service.js'

function handle(error, response, next) {
  if (error instanceof TechnicianServiceError) return response.status(error.status).json({ status: 'error', code: error.code, message: error.message })
  return next(error)
}

export async function listComplaints(request, response, next) {
  try { return response.json(await listAssignedComplaints({ technicianId: request.auth.user._id, filters: request.technicianComplaintQuery })) }
  catch (error) { return next(error) }
}

export async function viewComplaint(request, response, next) {
  try { return response.json({ complaint: await getAssignedComplaint({ complaint: request.complaint }) }) }
  catch (error) { return handle(error, response, next) }
}

async function run(operation, request, response, next) {
  try { return response.json({ complaint: await operation({ complaint: request.complaint, actor: request.auth.user, ...request.technicianAction }) }) }
  catch (error) { return handle(error, response, next) }
}

export function startWork(request, response, next) {
  return run(startAssignedWork, request, response, next)
}
export function addRepairNote(request, response, next) {
  return run(appendRepairNote, request, response, next)
}
export function resolveComplaint(request, response, next) {
  return run(resolveAssignedComplaint, request, response, next)
}

export function setRepairNote(request, _response, next) {
  request.technicianAction = { note: request.validatedRepairNote }
  return next()
}
export function setResolutionSummary(request, _response, next) {
  request.technicianAction = { summary: request.validatedResolutionSummary }
  return next()
}
