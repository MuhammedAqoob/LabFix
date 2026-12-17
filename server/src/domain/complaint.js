export const complaintStatuses = Object.freeze([
  'pending_review',
  'approved',
  'rejected',
  'assigned',
  'in_progress',
  'resolved',
  'reopen_requested',
  'cancelled',
])

export const complaintCategories = Object.freeze([
  'hardware',
  'software',
  'network',
  'projector_av',
  'account_access',
  'other',
])

export const complaintPriorities = Object.freeze(['low', 'normal', 'high'])

export const complaintActivityTypes = Object.freeze([
  'submission',
  'details_edited',
  'cancellation',
  'approval',
  'rejection',
  'priority_changed',
  'assignment',
  'reassignment',
  'work_started',
  'repair_note_added',
  'resolution',
  'reopen_requested',
  'reopen_approved',
  'reopen_rejected',
])

export const complaintDetailFields = Object.freeze(['title', 'description', 'category', 'location'])
export const complaintEditableFields = Object.freeze([...complaintDetailFields, 'priority'])
export const complaintChangedFields = Object.freeze([...complaintEditableFields])
