import {
  AdminServiceError, assignAdminComplaint, changeAdminComplaintPriority, createTechnicianAccount,
  decideAdminComplaint, getAdminComplaint, listActiveTechnicians, listAdminComplaints, listAdminUsers,
} from '../services/admin-service.js'

function handle(error, response, next) {
  if (error instanceof AdminServiceError) return response.status(error.status).json({ status: 'error', code: error.code, message: error.message })
  return next(error)
}

export async function listComplaints(request, response, next) {
  try { return response.json(await listAdminComplaints(request.adminComplaintQuery)) } catch (error) { return handle(error, response, next) }
}
export async function getComplaint(request, response, next) {
  try { return response.json({ complaint: await getAdminComplaint(request.params.id) }) } catch (error) { return handle(error, response, next) }
}
export async function decideComplaint(request, response, next) {
  try {
    const complaint = await decideAdminComplaint({ complaint: request.complaint, actor: request.auth.user, ...request.adminDecision })
    return response.json({ complaint })
  } catch (error) { return handle(error, response, next) }
}
export async function assignComplaint(request, response, next) {
  try {
    const complaint = await assignAdminComplaint({ complaint: request.complaint, actor: request.auth.user, ...request.adminAssignment })
    return response.json({ complaint })
  } catch (error) { return handle(error, response, next) }
}
export async function changePriority(request, response, next) {
  try {
    const complaint = await changeAdminComplaintPriority({ complaint: request.complaint, actor: request.auth.user, priority: request.adminPriority })
    return response.json({ complaint })
  } catch (error) { return handle(error, response, next) }
}
export async function listTechnicians(_request, response, next) {
  try { return response.json({ technicians: await listActiveTechnicians() }) } catch (error) { return next(error) }
}
export async function listUsers(request, response, next) {
  try { return response.json(await listAdminUsers(request.adminUserQuery)) } catch (error) { return next(error) }
}
export async function createTechnician(request, response, next) {
  try { return response.status(201).json({ technician: await createTechnicianAccount(request.validatedTechnician) }) } catch (error) { return handle(error, response, next) }
}
