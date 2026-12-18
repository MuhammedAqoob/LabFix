import mongoose from 'mongoose'
import { Complaint } from '../models/complaint.js'
import { User } from '../models/user.js'
import { canChangeComplaintPriority, decideComplaintTransition, ComplaintWorkflowError } from './complaint-workflow.js'
import { hashPassword } from '../security/passwords.js'
import { latestAssignmentAt, loadActivityPeople, presentActivity } from './complaint-activity-view.js'

export class AdminServiceError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'AdminServiceError'
    this.status = status
    this.code = code
  }
}

const raise = (status, code, message) => { throw new AdminServiceError(status, code, message) }
const idOf = (value) => String(value?._id ?? value)
const accountView = (user) => ({ id: idOf(user), name: user.name, email: user.email, role: user.role, isActive: user.isActive === true })

function complaintView(complaint, { summary = false, people = new Map() } = {}) {
  const student = complaint.studentId?.name ? complaint.studentId : null
  const technician = complaint.currentTechnicianId?.name ? complaint.currentTechnicianId : null
  return {
    id: idOf(complaint),
    title: complaint.title,
    ...(summary ? {} : { description: complaint.description }),
    category: complaint.category,
    location: complaint.location,
    priority: complaint.priority,
    status: complaint.status,
    wasReopened: (complaint.activities || []).some((event) => event.type === 'reopen_requested'),
    createdAt: complaint.createdAt,
    updatedAt: complaint.updatedAt,
    student: student ? { id: idOf(student), name: student.name, email: student.email } : { id: idOf(complaint.studentId) },
    currentTechnician: technician ? { ...accountView(technician), assignedAt: latestAssignmentAt(complaint) } : null,
    ...(summary ? {} : {
      review: complaint.review ? { decision: complaint.review.decision, actorId: idOf(complaint.review.actorId), reason: complaint.review.reason, reviewedAt: complaint.review.reviewedAt } : null,
      resolution: complaint.resolution ? {
        summary: complaint.resolution.summary,
        actorId: idOf(complaint.resolution.actorId),
        resolvedAt: complaint.resolution.resolvedAt,
        resolvedBy: people.get(idOf(complaint.resolution.actorId))
          ? { ...people.get(idOf(complaint.resolution.actorId)), role: people.get(idOf(complaint.resolution.actorId)).role === 'user' ? 'student' : people.get(idOf(complaint.resolution.actorId)).role }
          : null,
      } : null,
      activities: (complaint.activities || []).map((event) => presentActivity(event, people, { includeEmail: true, includeIds: true })),
    }),
  }
}

export async function listAdminComplaints(filters) {
  const query = Object.fromEntries(['status', 'category', 'priority'].filter((key) => filters[key]).map((key) => [key, filters[key]]))
  const skip = (filters.page - 1) * filters.pageSize
  const [rows, total, grouped] = await Promise.all([
    Complaint.find(query).select('title category location priority status studentId currentTechnicianId createdAt updatedAt activities.type')
      .populate({ path: 'studentId', select: 'name email' }).populate({ path: 'currentTechnicianId', select: 'name email role isActive' })
      .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(filters.pageSize).lean(),
    Complaint.countDocuments(query),
    Complaint.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ])
  const byStatus = Object.fromEntries(grouped.map(({ _id, count }) => [_id, count]))
  return { complaints: rows.map((row) => complaintView(row, { summary: true })), pagination: { page: filters.page, pageSize: filters.pageSize, total, pages: Math.ceil(total / filters.pageSize) }, summary: { total: Object.values(byStatus).reduce((sum, count) => sum + count, 0), byStatus, pendingReview: byStatus.pending_review || 0, approvedUnassigned: await Complaint.countDocuments({ status: 'approved', currentTechnicianId: null }), assigned: byStatus.assigned || 0, inProgress: byStatus.in_progress || 0 } }
}

export async function getAdminComplaint(id) {
  const complaint = await Complaint.findById(id).select('+__v').populate({ path: 'studentId', select: 'name email' }).populate({ path: 'currentTechnicianId', select: 'name email role isActive' }).lean()
  if (!complaint) raise(404, 'complaint_not_found', 'Complaint not found')
  const people = await loadActivityPeople([complaint])
  return complaintView(complaint, { people })
}

async function versionedUpdate(complaint, states, update) {
  if (update.action) {
    try { decideComplaintTransition({ currentStatus: complaint.status, action: update.action, actorRole: update.actor.role, context: update.context, input: update.input }) }
    catch (error) {
      if (error instanceof ComplaintWorkflowError) {
        const status = error.code === 'forbidden' ? 403 : error.code === 'invalid_transition' ? 409 : 400
        raise(status, error.code, error.message)
      }
      throw error
    }
  }
  const result = await Complaint.findOneAndUpdate(
    { _id: complaint._id, __v: complaint.__v, status: { $in: states } },
    { $set: update.set, $push: { activities: update.activity }, $inc: { __v: 1 } },
    { returnDocument: 'after', runValidators: true },
  )
  if (!result) raise(409, 'complaint_changed', 'Complaint changed during this operation. Refresh and try again.')
  return result
}

export async function decideAdminComplaint({ complaint, actor, decision, reason }) {
  const reopening = ['approve_reopen', 'reject_reopen'].includes(decision)
  const rejected = ['reject', 'reject_reopen'].includes(decision)
  const approved = !rejected
  const action = decision
  const timestamp = new Date()
  const nextStatus = reopening ? (approved ? 'approved' : 'resolved') : (approved ? 'approved' : 'rejected')
  const updated = await versionedUpdate(complaint, [reopening ? 'reopen_requested' : 'pending_review'], {
    set: {
      status: nextStatus,
      ...(reopening ? { currentTechnicianId: null } : {}),
      review: { decision: reopening ? (approved ? 'reopen_approved' : 'reopen_rejected') : (approved ? 'approved' : 'rejected'), actorId: actor._id, ...(reason ? { reason } : {}), reviewedAt: timestamp },
    },
    activity: { type: reopening ? (approved ? 'reopen_approved' : 'reopen_rejected') : (approved ? 'approval' : 'rejection'), actorId: actor._id, timestamp, ...(reason ? { message: reason } : {}) },
    input: { reason }, actor, action,
  })
  return getAdminComplaint(updated._id)
}

export async function assignAdminComplaint({ complaint, actor, technicianId, reason }) {
  if (!mongoose.isValidObjectId(technicianId)) raise(400, 'invalid_technician_id', 'Technician ID is invalid')
  const technician = await User.findById(technicianId).select('_id name email role isActive +active')
  if (!technician) raise(404, 'technician_not_found', 'Technician not found')
  if (technician.role !== 'technician' || technician.isActive !== true || technician.active === false) raise(400, 'technician_unavailable', 'Target account is not an active technician')
  const reassign = ['assigned', 'in_progress'].includes(complaint.status)
  const priorTechnicianId = complaint.currentTechnicianId
  if (!reassign && reason !== undefined) raise(400, 'invalid_assignment_reason', 'A reason is accepted only for reassignment')
  if (reassign && !priorTechnicianId) raise(409, 'assignment_inconsistent', 'Complaint has no current technician to reassign')
  if (reassign && priorTechnicianId && String(priorTechnicianId) === String(technician._id)) raise(400, 'same_technician', 'Choose a different technician to reassign')
  const timestamp = new Date()
  const updated = await versionedUpdate(complaint, reassign ? ['assigned', 'in_progress'] : ['approved'], {
    set: { status: 'assigned', currentTechnicianId: technician._id },
    activity: { type: reassign ? 'reassignment' : 'assignment', actorId: actor._id, timestamp, ...(reassign ? { message: reason } : {}), metadata: { technicianId: technician._id, ...(reassign ? { previousTechnicianId: priorTechnicianId } : {}) } },
    context: { targetTechnicianEligible: true }, input: { reason }, actor, action: reassign ? 'reassign' : 'assign',
  })
  return getAdminComplaint(updated._id)
}

export async function changeAdminComplaintPriority({ complaint, actor, priority }) {
  if (!canChangeComplaintPriority({ currentStatus: complaint.status, actorRole: actor.role })) raise(409, 'invalid_transition', `Cannot change priority from ${complaint.status}.`)
  if (complaint.priority === priority) raise(400, 'no_change', 'Complaint already has that priority')
  const previousPriority = complaint.priority
  const updated = await versionedUpdate(complaint, ['pending_review', 'approved', 'assigned', 'in_progress'], {
    set: { priority },
    activity: { type: 'priority_changed', actorId: actor._id, timestamp: new Date(), metadata: { priority, previousPriority } },
    actor,
  })
  return getAdminComplaint(updated._id)
}

export async function listActiveTechnicians() {
  const users = await User.find({ role: 'technician', isActive: true, active: { $ne: false } }).select('_id name email role isActive').sort({ name: 1, _id: 1 }).lean()
  return users.map(accountView)
}

export async function listAdminUsers(filters) {
  const conditions = []
  if (filters.role) conditions.push({ role: filters.role })
  if (filters.status === 'active') conditions.push({ isActive: { $ne: false }, active: { $ne: false } })
  if (filters.status === 'inactive') conditions.push({ $or: [{ isActive: false }, { active: false }] })
  if (filters.search) {
    const search = filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    conditions.push({ $or: [{ name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }] })
  }
  const query = conditions.length > 1 ? { $and: conditions } : conditions[0] || {}
  const skip = (filters.page - 1) * filters.pageSize
  const [rows, total] = await Promise.all([
    User.find(query).select('_id name email role isActive createdAt +active')
      .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(filters.pageSize).lean(),
    User.countDocuments(query),
  ])
  return {
    users: rows.map((user) => ({ id: idOf(user), name: user.name, email: user.email, role: user.role, isActive: user.isActive !== false && user.active !== false, createdAt: user.createdAt ?? null })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, pages: Math.ceil(total / filters.pageSize) },
  }
}

export async function createTechnicianAccount({ name, email, password }) {
  const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const existing = await User.findOne({ email: { $regex: `^${escapedEmail}$`, $options: 'i' } }).select('_id')
  if (existing) raise(409, 'email_unavailable', 'An account with that email already exists')
  try {
    const created = await User.create({ name, email, passwordHash: await hashPassword(password), role: 'technician', isActive: true })
    return accountView(created)
  } catch (error) {
    if (error.code === 11000) raise(409, 'email_unavailable', 'An account with that email already exists')
    throw error
  }
}
