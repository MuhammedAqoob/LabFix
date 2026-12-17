import { Complaint } from '../models/complaint.js'
import { decideComplaintTransition, ComplaintWorkflowError } from './complaint-workflow.js'

export class ComplaintServiceError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'ComplaintServiceError'
    this.status = status
    this.code = code
  }
}

function serviceError(status, code, message) {
  throw new ComplaintServiceError(status, code, message)
}

function workflowError(error) {
  if (!(error instanceof ComplaintWorkflowError)) throw error
  const status = error.code === 'forbidden' ? 403 : error.code === 'invalid_transition' ? 409 : 400
  throw new ComplaintServiceError(status, error.code, error.message)
}

function safeActivity(activity) {
  return {
    type: activity.type,
    timestamp: activity.timestamp,
    ...(activity.message ? { message: activity.message } : {}),
  }
}

export function toStudentComplaint(complaint, { includeActivities = false } = {}) {
  const result = {
    id: String(complaint._id),
    title: complaint.title,
    description: complaint.description,
    category: complaint.category,
    location: complaint.location,
    priority: complaint.priority,
    status: complaint.status,
    createdAt: complaint.createdAt,
    updatedAt: complaint.updatedAt,
    ...(complaint.review ? {
      review: {
        decision: complaint.review.decision,
        ...(complaint.review.reason ? { reason: complaint.review.reason } : {}),
        reviewedAt: complaint.review.reviewedAt,
      },
    } : {}),
    ...(complaint.resolution ? {
      resolution: {
        summary: complaint.resolution.summary,
        resolvedAt: complaint.resolution.resolvedAt,
      },
    } : {}),
  }
  if (includeActivities) result.activities = (complaint.activities || []).map(safeActivity)
  return result
}

export async function createStudentComplaint({ actor, details }) {
  let transition
  try {
    transition = decideComplaintTransition({ action: 'submit', actorRole: actor.role })
  } catch (error) {
    workflowError(error)
  }

  const complaint = await Complaint.create({
    ...details,
    studentId: actor._id,
    status: transition.nextStatus,
    activities: [{
      type: 'submission',
      actorId: actor._id,
      timestamp: new Date(),
      message: 'Complaint submitted for review.',
    }],
  })
  return toStudentComplaint(complaint, { includeActivities: true })
}

export async function listStudentComplaints({ studentId, filters }) {
  const query = { studentId, ...(filters.status ? { status: filters.status } : {}), ...(filters.category ? { category: filters.category } : {}) }
  const skip = (filters.page - 1) * filters.pageSize
  const [complaints, total, grouped] = await Promise.all([
    Complaint.find(query)
      .select('title description category location priority status createdAt updatedAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(filters.pageSize)
      .lean(),
    Complaint.countDocuments({ studentId }),
    Complaint.aggregate([
      { $match: { studentId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ])
  const byStatus = Object.fromEntries(grouped.map(({ _id, count }) => [_id, count]))
  const complaintsForStudent = complaints.map((complaint) => toStudentComplaint(complaint))
  return {
    complaints: complaintsForStudent,
    pagination: { page: filters.page, pageSize: filters.pageSize, total, pages: Math.ceil(total / filters.pageSize) },
    summary: { total, byStatus },
  }
}

export function getStudentComplaint({ complaint }) {
  return toStudentComplaint(complaint, { includeActivities: true })
}

export async function editStudentComplaint({ complaint, studentId, actor, details }) {
  let transition
  try {
    transition = decideComplaintTransition({
      currentStatus: complaint.status,
      action: 'edit',
      actorRole: actor.role,
      context: { isOwner: String(complaint.studentId) === String(studentId) },
    })
  } catch (error) {
    workflowError(error)
  }

  const changedFields = Object.keys(details).filter((field) => {
    if (field === 'location') return details.location.building !== complaint.location.building || details.location.roomOrLab !== complaint.location.roomOrLab
    return details[field] !== complaint[field]
  })
  if (changedFields.length === 0) serviceError(400, 'no_changes', 'At least one complaint detail must change.')

  const updated = await Complaint.findOneAndUpdate(
    { _id: complaint._id, studentId, status: 'pending_review', __v: complaint.__v },
    {
      $set: { ...details, status: transition.nextStatus },
      $push: { activities: {
        type: 'details_edited',
        actorId: actor._id,
        timestamp: new Date(),
        message: 'Complaint details updated by the student.',
        metadata: { changedFields },
      } },
      $inc: { __v: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  )
  if (updated) return toStudentComplaint(updated, { includeActivities: true })

  const stillOwned = await Complaint.exists({ _id: complaint._id, studentId })
  if (!stillOwned) serviceError(404, 'complaint_not_found', 'Complaint not found')
  serviceError(409, 'complaint_changed', 'Complaint changed while you were editing it. Refresh and try again.')
}

export async function cancelStudentComplaint({ complaint, studentId, actor, reason }) {
  let transition
  try {
    transition = decideComplaintTransition({
      currentStatus: complaint.status,
      action: 'cancel',
      actorRole: actor.role,
      context: { isOwner: String(complaint.studentId) === String(studentId) },
    })
  } catch (error) {
    workflowError(error)
  }

  const updated = await Complaint.findOneAndUpdate(
    { _id: complaint._id, studentId, status: 'pending_review', __v: complaint.__v },
    {
      $set: { status: transition.nextStatus },
      $push: { activities: { type: 'cancellation', actorId: actor._id, timestamp: new Date(), message: reason } },
      $inc: { __v: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  )
  if (updated) return toStudentComplaint(updated, { includeActivities: true })

  const stillOwned = await Complaint.exists({ _id: complaint._id, studentId })
  if (!stillOwned) serviceError(404, 'complaint_not_found', 'Complaint not found')
  serviceError(409, 'complaint_changed', 'Complaint is no longer pending review and cannot be cancelled.')
}
