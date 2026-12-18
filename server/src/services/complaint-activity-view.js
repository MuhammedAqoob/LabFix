import { User } from '../models/user.js'

const idOf = (value) => String(value?._id ?? value)

export async function loadActivityPeople(complaints) {
  const ids = new Set()
  for (const complaint of complaints) {
    if (complaint.resolution?.actorId) ids.add(idOf(complaint.resolution.actorId))
    for (const event of complaint.activities || []) {
      if (event.actorId) ids.add(idOf(event.actorId))
      if (event.metadata?.technicianId) ids.add(idOf(event.metadata.technicianId))
      if (event.metadata?.previousTechnicianId) ids.add(idOf(event.metadata.previousTechnicianId))
    }
  }
  if (!ids.size) return new Map()
  const users = await User.find({ _id: { $in: [...ids] } }).select('_id name email role').lean()
  return new Map(users.map((user) => [idOf(user), { name: user.name, role: user.role, ...(user.email ? { email: user.email } : {}) }]))
}

export function presentActivity(event, people, { includeEmail = false, includeIds = false } = {}) {
  const person = (value) => {
    const found = value ? people.get(idOf(value)) : null
    if (!found) return null
    return { name: found.name, role: found.role === 'user' ? 'student' : found.role, ...(includeEmail && found.email ? { email: found.email } : {}) }
  }
  const metadata = event.metadata
  return {
    type: event.type,
    timestamp: event.timestamp,
    ...(includeIds ? { actorId: idOf(event.actorId) } : {}),
    actor: person(event.actorId),
    ...(event.message ? { message: event.message } : {}),
    ...(metadata ? { metadata: {
      ...(metadata.technicianId ? { ...(includeIds ? { technicianId: idOf(metadata.technicianId) } : {}), technician: person(metadata.technicianId) } : {}),
      ...(metadata.previousTechnicianId ? { ...(includeIds ? { previousTechnicianId: idOf(metadata.previousTechnicianId) } : {}), previousTechnician: person(metadata.previousTechnicianId) } : {}),
      ...(metadata.priority ? { priority: metadata.priority } : {}),
      ...(metadata.previousPriority ? { previousPriority: metadata.previousPriority } : {}),
      ...(metadata.changedFields?.length ? { changedFields: metadata.changedFields } : {}),
    } } : {}),
  }
}

export function latestAssignmentAt(complaint) {
  const technicianId = complaint.currentTechnicianId?._id ?? complaint.currentTechnicianId
  if (!technicianId) return null
  const currentId = idOf(technicianId)
  const assignment = [...(complaint.activities || [])].reverse().find((event) =>
    ['assignment', 'reassignment'].includes(event.type) &&
    event.metadata?.technicianId && idOf(event.metadata.technicianId) === currentId)
  return assignment?.timestamp ?? null
}
