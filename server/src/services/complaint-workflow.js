const roles = new Set(['student', 'technician', 'admin'])
const priorityChangeStatuses = new Set(['pending_review', 'approved', 'assigned', 'in_progress'])

export class ComplaintWorkflowError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ComplaintWorkflowError'
    this.code = code
  }
}

function deny(code, message) {
  throw new ComplaintWorkflowError(code, message)
}

function requireContext(condition, message) {
  if (!condition) deny('forbidden', message)
}

function requireMessage(value, name) {
  if (typeof value !== 'string' || !value.trim()) deny('invalid_input', `${name} is required.`)
}

const actions = {
  submit: {
    role: 'student',
    from: [null, undefined],
    to: 'pending_review',
  },
  edit: { role: 'student', from: ['pending_review'], to: 'pending_review', resource: 'owner' },
  cancel: { role: 'student', from: ['pending_review'], to: 'cancelled', resource: 'owner' },
  approve: { role: 'admin', from: ['pending_review'], to: 'approved' },
  reject: { role: 'admin', from: ['pending_review'], to: 'rejected', message: 'reason' },
  assign: { role: 'admin', from: ['approved'], to: 'assigned', targetTechnician: true },
  start_work: { role: 'technician', from: ['assigned'], to: 'in_progress', resource: 'assignee' },
  add_note: { role: 'technician', from: ['in_progress'], to: 'in_progress', resource: 'assignee', message: 'note' },
  resolve: { role: 'technician', from: ['in_progress'], to: 'resolved', resource: 'assignee', message: 'resolutionSummary' },
  request_reopen: { role: 'student', from: ['resolved'], to: 'reopen_requested', resource: 'owner', message: 'explanation' },
  approve_reopen: { role: 'admin', from: ['reopen_requested'], to: 'approved' },
  reject_reopen: { role: 'admin', from: ['reopen_requested'], to: 'resolved', message: 'reason' },
  reassign: { role: 'admin', from: ['assigned', 'in_progress'], to: 'assigned', message: 'reason', targetTechnician: true },
}

export function decideComplaintTransition({ currentStatus, action, actorRole, context = {}, input = {} }) {
  if (!Object.hasOwn(actions, action)) deny('unknown_action', 'Unknown complaint action.')
  if (!roles.has(actorRole)) deny('forbidden', 'A recognized actor role is required.')

  const rule = actions[action]
  if (actorRole !== rule.role) deny('forbidden', `${actorRole} cannot perform ${action}.`)
  if (!rule.from.includes(currentStatus)) deny('invalid_transition', `Cannot perform ${action} from ${currentStatus ?? 'new'}.`)

  if (rule.resource === 'owner') requireContext(context.isOwner === true, 'The student must own this complaint.')
  if (rule.resource === 'assignee') requireContext(context.isAssignedTechnician === true, 'The technician must be currently assigned to this complaint.')
  if (rule.targetTechnician) requireContext(context.targetTechnicianEligible === true, 'The target must be an active technician.')
  if (rule.message) requireMessage(input[rule.message], rule.message)

  return { action, previousStatus: currentStatus ?? null, nextStatus: rule.to }
}

export function getComplaintActions() {
  return Object.keys(actions)
}

export function canChangeComplaintPriority({ currentStatus, actorRole }) {
  return actorRole === 'admin' && priorityChangeStatuses.has(currentStatus)
}
