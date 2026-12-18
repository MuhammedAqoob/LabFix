import { CheckCircle2, CircleDot, FileText, History, MessageSquareText, RotateCcw, UserRound, Wrench, XCircle } from 'lucide-react'

const eventPresentation = {
  submission: { title: 'Complaint submitted', Icon: CircleDot, tone: 'text-sky-700 bg-sky-50' },
  details_edited: { title: 'Complaint details updated', Icon: FileText, tone: 'text-slate-700 bg-slate-100' },
  cancellation: { title: 'Complaint cancelled', Icon: XCircle, tone: 'text-slate-700 bg-slate-100' },
  approval: { title: 'Complaint approved', Icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50' },
  rejection: { title: 'Complaint rejected', Icon: XCircle, tone: 'text-rose-700 bg-rose-50' },
  priority_changed: { title: 'Priority updated', Icon: CircleDot, tone: 'text-amber-700 bg-amber-50' },
  assignment: { title: 'Technician assigned', Icon: UserRound, tone: 'text-violet-700 bg-violet-50' },
  reassignment: { title: 'Technician reassigned', Icon: RotateCcw, tone: 'text-violet-700 bg-violet-50' },
  work_started: { title: 'Technician started work', Icon: Wrench, tone: 'text-blue-700 bg-blue-50' },
  repair_note_added: { title: 'Repair update', Icon: MessageSquareText, tone: 'text-cyan-800 bg-cyan-50' },
  resolution: { title: 'Complaint marked resolved', Icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50' },
  reopen_requested: { title: 'Reopening requested', Icon: RotateCcw, tone: 'text-orange-700 bg-orange-50' },
  reopen_approved: { title: 'Complaint approved for review', Icon: CheckCircle2, tone: 'text-sky-700 bg-sky-50' },
  reopen_rejected: { title: 'Reopening request declined', Icon: XCircle, tone: 'text-rose-700 bg-rose-50' },
}

const roleLabel = (role) => ({ student: 'Student', technician: 'Technician', admin: 'LabFix administrator' }[role] || 'LabFix team member')
const formatDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? 'Time unavailable' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
const priorityLabel = (value) => ({ low: 'Low', normal: 'Normal', high: 'High' }[value] || 'Priority updated')
const changedFieldLabels = { title: 'title', description: 'description', category: 'category', location: 'location', priority: 'priority' }

function eventDetail(event) {
  const metadata = event.metadata || {}
  if (event.type === 'assignment' && metadata.technician) return `Assigned to ${metadata.technician.name}${metadata.technician.email ? ` (${metadata.technician.email})` : ''}.`
  if (event.type === 'reassignment') {
    const from = metadata.previousTechnician?.name || 'a previous technician'
    const to = metadata.technician?.name || 'a new technician'
    const emails = [metadata.previousTechnician?.email, metadata.technician?.email].filter(Boolean)
    return `Reassigned from ${from}${emails[0] ? ` (${emails[0]})` : ''} to ${to}${emails[1] ? ` (${emails[1]})` : ''}.`
  }
  if (event.type === 'priority_changed' && metadata.priority) return `Priority changed from ${priorityLabel(metadata.previousPriority)} to ${priorityLabel(metadata.priority)}.`
  if (event.type === 'details_edited' && metadata.changedFields?.length) return `Updated ${metadata.changedFields.map((field) => changedFieldLabels[field] || 'complaint information').join(', ')}.`
  return event.message || ''
}

export function ComplaintTimeline({ activities = [], title = 'Activity history' }) {
  if (!activities.length) return <section className="mt-8"><h2 className="mb-3 text-lg font-semibold">{title}</h2><p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-600">No activity has been recorded yet.</p></section>
  return <section className="mt-8" aria-label={title}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{title}</h2><span className="text-xs text-slate-500">Oldest first</span></div>
    <ol className="activity-timeline">
      {activities.map((event, index) => {
        const view = eventPresentation[event.type] || { title: 'Complaint update', Icon: History, tone: 'text-slate-700 bg-slate-100' }
        const Icon = view.Icon
        const detail = eventDetail(event)
        const repair = event.type === 'repair_note_added'
        return <li className={`activity-entry ${repair ? 'activity-entry-repair' : ''}`} key={`${event.type}-${event.timestamp}-${index}`}>
          <div className={`activity-icon ${view.tone}`} aria-hidden="true"><Icon size={17} /></div>
          <article className={`info-card min-w-0 flex-1 rounded-xl p-4 ${repair ? 'border-cyan-200 bg-cyan-50/40' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">{view.title}</h3><time className="text-xs text-slate-500" dateTime={event.timestamp}>{formatDate(event.timestamp)}</time></div>
            <p className="mt-1 text-sm text-slate-600">{event.actor?.name || roleLabel(event.actor?.role)}</p>
            {detail && <p className={`mt-2 whitespace-pre-wrap text-sm ${repair ? 'font-medium text-slate-800' : 'text-slate-700'}`}>{detail}</p>}
          </article>
        </li>
      })}
    </ol>
  </section>
}
