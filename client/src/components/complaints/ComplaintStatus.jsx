const statusDetails = {
  pending_review: ['Pending review', 'bg-amber-50 text-amber-800 ring-amber-200'],
  approved: ['Approved', 'bg-sky-50 text-sky-800 ring-sky-200'],
  rejected: ['Rejected', 'bg-rose-50 text-rose-800 ring-rose-200'],
  assigned: ['Assigned', 'bg-violet-50 text-violet-800 ring-violet-200'],
  in_progress: ['In progress', 'bg-blue-50 text-blue-800 ring-blue-200'],
  resolved: ['Resolved', 'bg-emerald-50 text-emerald-800 ring-emerald-200'],
  reopen_requested: ['Reopening requested', 'bg-orange-50 text-orange-800 ring-orange-200'],
  cancelled: ['Cancelled', 'bg-slate-100 text-slate-700 ring-slate-300'],
}

export const complaintStatusLabel = (status) => statusDetails[status]?.[0] || 'Status unavailable'

const progress = [
  ['Submitted', ['pending_review', 'approved', 'rejected', 'assigned', 'in_progress', 'resolved', 'reopen_requested']],
  ['Reviewed', ['approved', 'rejected', 'assigned', 'in_progress', 'resolved', 'reopen_requested']],
  ['Assigned', ['assigned', 'in_progress', 'resolved', 'reopen_requested']],
  ['In progress', ['in_progress', 'resolved', 'reopen_requested']],
  ['Resolved', ['resolved', 'reopen_requested']],
]

export function ComplaintStatus({ status }) {
  const text = complaintStatusLabel(status)
  const colors = statusDetails[status]?.[1] || 'bg-slate-100 text-slate-700 ring-slate-300'
  return <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium capitalize ring-1 ring-inset ${colors}`}>
    <span className="sr-only">Complaint status: </span>{text}
  </span>
}

export function ReopenedBadge() {
  return <span className="inline-flex items-center rounded-full bg-orange-100 px-3 py-1 text-sm font-semibold text-orange-900 ring-1 ring-inset ring-orange-300">Reopened</span>
}

export function ComplaintProgress({ status }) {
  if (['rejected', 'cancelled'].includes(status)) return null
  const completeThrough = Math.max(0, progress.findLastIndex(([, states]) => states.includes(status)))
  return <ol aria-label="Complaint progress" className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
    {progress.map(([step], index) => <li key={step} className={`rounded-lg px-3 py-2 text-xs ${index <= completeThrough ? 'bg-emerald-50 font-medium text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
      <span className="mr-1" aria-hidden="true">{index <= completeThrough ? '✓' : '○'}</span>{step}
    </li>)}
  </ol>
}
