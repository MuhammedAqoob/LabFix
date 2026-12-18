import { Complaint } from '../models/complaint.js'
import { decideComplaintTransition, ComplaintWorkflowError } from './complaint-workflow.js'
import { loadActivityPeople, presentActivity } from './complaint-activity-view.js'

export class TechnicianServiceError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'TechnicianServiceError'
    this.status = status
    this.code = code
  }
}

const fail = (status, code, message) => { throw new TechnicianServiceError(status, code, message) }
const idOf = (value) => String(value?._id ?? value)

function mapWorkflow(error) {
  if (!(error instanceof ComplaintWorkflowError)) throw error
  const status = error.code === 'forbidden' ? 403 : error.code === 'invalid_transition' ? 409 : 400
  fail(status, error.code, error.message)
}

export function toTechnicianComplaint(complaint, { summary = false, people = new Map() } = {}) {
  return {
    id: idOf(complaint),
    title: complaint.title,
    ...(!summary ? { description: complaint.description } : {}),
    category: complaint.category,
    location: complaint.location,
    priority: complaint.priority,
    status: complaint.status,
    wasReopened: (complaint.activities || []).some((event) => event.type === 'reopen_requested'),
    createdAt: complaint.createdAt,
    updatedAt: complaint.updatedAt,
    ...(!summary ? {
      review: complaint.review ? {
        decision: complaint.review.decision,
        ...(complaint.review.reason ? { reason: complaint.review.reason } : {}),
        reviewedAt: complaint.review.reviewedAt,
      } : null,
      resolution: complaint.resolution ? {
        summary: complaint.resolution.summary,
        actorId: idOf(complaint.resolution.actorId),
        resolvedAt: complaint.resolution.resolvedAt,
        resolvedBy: people.get(idOf(complaint.resolution.actorId))
          ? { name: people.get(idOf(complaint.resolution.actorId)).name, role: people.get(idOf(complaint.resolution.actorId)).role === 'user' ? 'student' : people.get(idOf(complaint.resolution.actorId)).role }
          : null,
      } : null,
      activities: (complaint.activities || []).map((event) => presentActivity(event, people, { includeIds: true })),
    } : {}),
  }
}

export async function listAssignedComplaints({ technicianId, filters }) {
  const query = { currentTechnicianId: technicianId }
  for (const field of ['status', 'category', 'priority']) if (filters[field]) query[field] = filters[field]
  const skip = (filters.page - 1) * filters.pageSize
  const workloadQuery = { currentTechnicianId: technicianId }
  const [rows, total, grouped] = await Promise.all([
    Complaint.find(query).select('title category location priority status createdAt updatedAt activities.type')
      .sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(filters.pageSize).lean(),
    Complaint.countDocuments(query),
    Complaint.aggregate([{ $match: workloadQuery }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ])
  const byStatus = Object.fromEntries(grouped.map(({ _id, count }) => [_id, count]))
  return {
    complaints: rows.map((complaint) => toTechnicianComplaint(complaint, { summary: true })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, pages: Math.ceil(total / filters.pageSize) },
    summary: { total: Object.values(byStatus).reduce((sum, count) => sum + count, 0), byStatus },
  }
}

export async function getAssignedComplaint({ complaint }) {
  const people = await loadActivityPeople([complaint])
  return toTechnicianComplaint(complaint, { people })
}

async function updateAssignedComplaint({ complaint, actor, action, expectedStatus, nextStatus, activity, set = {} }) {
  try {
    decideComplaintTransition({
      currentStatus: complaint.status,
      action,
      actorRole: actor.role,
      context: { isAssignedTechnician: String(complaint.currentTechnicianId) === String(actor._id) },
      input: activity.type === 'repair_note_added' ? { note: activity.message } : activity.type === 'resolution' ? { resolutionSummary: activity.message } : {},
    })
  } catch (error) { mapWorkflow(error) }

  const updated = await Complaint.findOneAndUpdate(
    { _id: complaint._id, currentTechnicianId: actor._id, status: expectedStatus, __v: complaint.__v },
    { $set: { ...(nextStatus ? { status: nextStatus } : {}), ...set }, $push: { activities: activity }, $inc: { __v: 1 } },
    { returnDocument: 'after', runValidators: true },
  )
  if (updated) {
    const people = await loadActivityPeople([updated])
    return toTechnicianComplaint(updated, { people })
  }
  const stillAssigned = await Complaint.exists({ _id: complaint._id, currentTechnicianId: actor._id })
  if (!stillAssigned) fail(404, 'complaint_not_found', 'Complaint not found')
  fail(409, 'complaint_changed', 'Complaint changed during this operation. Refresh and try again.')
}

export async function startAssignedWork({ complaint, actor }) {
  const timestamp = new Date()
  return updateAssignedComplaint({
    complaint, actor, action: 'start_work', expectedStatus: 'assigned', nextStatus: 'in_progress',
    activity: { type: 'work_started', actorId: actor._id, timestamp, message: 'Technician started work.' },
  })
}

export async function appendRepairNote({ complaint, actor, note }) {
  return updateAssignedComplaint({
    complaint, actor, action: 'add_note', expectedStatus: 'in_progress',
    activity: { type: 'repair_note_added', actorId: actor._id, timestamp: new Date(), message: note },
  })
}

export async function resolveAssignedComplaint({ complaint, actor, summary }) {
  const timestamp = new Date()
  return updateAssignedComplaint({
    complaint, actor, action: 'resolve', expectedStatus: 'in_progress', nextStatus: 'resolved',
    set: { resolution: { summary, actorId: actor._id, resolvedAt: timestamp } },
    activity: { type: 'resolution', actorId: actor._id, timestamp, message: summary },
  })
}
