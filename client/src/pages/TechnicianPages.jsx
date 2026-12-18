import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider.jsx'
import { createTechnicianApi } from '../services/technician-api.js'
import { AppShell } from '../components/layout/AppShell.jsx'
import { ComplaintStatus, ComplaintProgress, ReopenedBadge, complaintStatusLabel } from '../components/complaints/ComplaintStatus.jsx'
import { ComplaintTimeline } from '../components/complaints/ComplaintTimeline.jsx'
import { EmptyState, InlineAlert, LoadingState } from '../components/ui/Feedback.jsx'

const statuses = ['assigned', 'in_progress', 'resolved']
const categories = ['hardware', 'software', 'network', 'projector_av', 'account_access', 'other']
const priorities = ['low', 'normal', 'high']
const label = (value) => value?.replaceAll('_', ' ') || '—'
const date = (value) => value ? new Date(value).toLocaleString() : '—'

function useTechnicianApi() {
  const { requestWithCsrf } = useAuth()
  return useMemo(() => createTechnicianApi(requestWithCsrf), [requestWithCsrf])
}

function TechnicianShell({ title, children }) {
  return <AppShell title={title} wide>{children}</AppShell>
}

function ErrorNotice({ error }) { return <InlineAlert>{error}</InlineAlert> }

function ComplaintRows({ complaints }) {
  return <section className="grid gap-3" aria-label="Assigned complaints">{complaints.map((complaint) => <Link className="info-card rounded-xl p-5 transition hover:shadow-md" to={`/technician/complaints/${complaint.id}`} key={complaint.id}>
    <div className="flex flex-wrap justify-between gap-2"><strong>{complaint.title}</strong><span className="flex flex-wrap items-center gap-2">{complaint.wasReopened && <ReopenedBadge />}<ComplaintStatus status={complaint.status} /><span className="text-sm capitalize">{complaint.priority}</span></span></div>
    <p className="mt-2 text-sm text-slate-600">{label(complaint.category)} · {complaint.location.building}, {complaint.location.roomOrLab}</p>
    <p className="mt-1 text-xs text-slate-500">Updated {date(complaint.updatedAt)}</p>
  </Link>)}</section>
}

export function TechnicianDashboardPage() {
  const api = useTechnicianApi()
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    api.list({ page: 1, pageSize: 5 }).then((value) => { if (active) setResult(value) }).catch((e) => { if (active) setError(e.message) })
    return () => { active = false }
  }, [api, reload])
  return <TechnicianShell title="Technician dashboard"><ErrorNotice error={error} />
    {!result && !error && <LoadingState>Loading assigned work…</LoadingState>}
    {result && <>
      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Workload summary">{[['Total assigned', result.summary.total], ['Assigned', result.summary.byStatus.assigned || 0], ['In progress', result.summary.byStatus.in_progress || 0], ['Resolved', result.summary.byStatus.resolved || 0]].map(([heading, count]) => <article className="info-card rounded-xl p-4" key={heading}><strong className="text-2xl">{count}</strong><p>{heading}</p></article>)}</section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Recently updated</h2><div className="flex gap-2"><button className="refresh-button" type="button" disabled={!result} onClick={() => setReload((value) => value + 1)}>Refresh</button><Link className="primary-link" to="/technician">View assigned work</Link></div></div>
      {result.complaints.length ? <ComplaintRows complaints={result.complaints} /> : <EmptyState title="No assigned work">New assignments will appear here.</EmptyState>}
    </>}
  </TechnicianShell>
}

export function TechnicianAssignedWorkPage() {
  const api = useTechnicianApi()
  const [filters, setFilters] = useState({ status: '', category: '', priority: '' })
  const [page, setPage] = useState(1)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setResult(null); setError('')
    api.list({ ...filters, page, pageSize: 10 }).then((value) => { if (active) setResult(value) }).catch((e) => { if (active) setError(e.message) })
    return () => { active = false }
  }, [api, filters, page, reload])
  function update(key, value) { setPage(1); setFilters((current) => ({ ...current, [key]: value })) }
  return <TechnicianShell title="Assigned work"><ErrorNotice error={error} />
    {result && <section className="mb-6 grid gap-3 sm:grid-cols-3" aria-label="Workload summary">
      {[['Total assigned', result.summary.total], ['Assigned', result.summary.byStatus.assigned || 0], ['In progress', result.summary.byStatus.in_progress || 0], ['Resolved', result.summary.byStatus.resolved || 0]].map(([heading, count]) => <article className="info-card rounded-xl p-4" key={heading}><strong className="text-2xl">{count}</strong><p>{heading}</p></article>)}
    </section>}
    <section className="info-card mb-5 flex flex-wrap items-end gap-3 rounded-xl p-4" aria-label="Work filters">
      <label className="grid gap-1 text-sm">Status<select className="rounded-lg border p-2 capitalize" value={filters.status} onChange={(e) => update('status', e.target.value)}><option value="">All statuses</option>{statuses.map((value) => <option value={value} key={value}>{complaintStatusLabel(value)}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Category<select className="rounded-lg border p-2 capitalize" value={filters.category} onChange={(e) => update('category', e.target.value)}><option value="">All categories</option>{categories.map((value) => <option value={value} key={value}>{label(value)}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Priority<select className="rounded-lg border p-2 capitalize" value={filters.priority} onChange={(e) => update('priority', e.target.value)}><option value="">All priorities</option>{priorities.map((value) => <option value={value} key={value}>{value}</option>)}</select></label>
      <button className="refresh-button" type="button" disabled={!result} onClick={() => setReload((value) => value + 1)}>Refresh</button>
    </section>
    {!result && !error && <LoadingState>Loading assigned complaints…</LoadingState>}
    {result && result.complaints.length === 0 && <EmptyState title="No assigned complaints">Assigned work will appear here.</EmptyState>}
    {result && result.complaints.length > 0 && <><ComplaintRows complaints={result.complaints} />
      <div className="mt-5 flex items-center gap-4"><button className="refresh-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {Math.max(1, result.pagination.pages)}</span><button className="refresh-button" disabled={page >= result.pagination.pages} onClick={() => setPage((value) => value + 1)}>Next</button></div>
    </>}
  </TechnicianShell>
}

export function TechnicianComplaintPage() {
  const { id } = useParams()
  const api = useTechnicianApi()
  const [complaint, setComplaint] = useState(null)
  const [note, setNote] = useState('')
  const [summary, setSummary] = useState('')
  const [showResolutionForm, setShowResolutionForm] = useState(false)
  const [resolutionError, setResolutionError] = useState('')
  const [confirmingResolution, setConfirmingResolution] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [retry, setRetry] = useState(0)
  const load = useCallback(async () => {
    setError('')
    try { setComplaint((await api.get(id)).complaint) } catch (e) { setError(e.message) }
  }, [api, id])
  useEffect(() => { load() }, [load, retry])

  async function perform(operation, message) {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await operation()
      setComplaint(result.complaint)
      setNotice(message)
      return true
    } catch (e) { setError(e.message); return false }
    finally { setBusy(false) }
  }
  async function submitNote(event) {
    event.preventDefault()
    const normalized = note.trim()
    if (!normalized || normalized.length > 2000) return
    if (await perform(() => api.addNote(id, normalized), 'Repair note added.')) setNote('')
  }
  async function confirmResolve() {
    if (summary.trim().length < 5 || summary.trim().length > 2000) {
      setResolutionError('Enter a resolution summary of 5 to 2000 characters.')
      setConfirmingResolution(false)
      return
    }
    if (await perform(() => api.resolve(id, summary.trim()), 'Complaint resolved.')) setConfirmingResolution(false)
  }

  if (!complaint) return <TechnicianShell title="Complaint workbench"><ErrorNotice error={error} />{!error && <p role="status">Loading complaint…</p>}<button className="mt-4 underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></TechnicianShell>
  return <TechnicianShell title="Complaint workbench"><Link className="refresh-button mb-4" to="/technician">← Back to assigned work</Link><ErrorNotice error={error} />{notice && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-emerald-800" role="status">{notice}</p>}
    <article className="info-card rounded-2xl p-6"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">{complaint.title}</h2><span className="flex flex-wrap items-center gap-2">{complaint.wasReopened && <ReopenedBadge />}<ComplaintStatus status={complaint.status} /></span></div><ComplaintProgress status={complaint.status} />
      <p className="mt-4 whitespace-pre-wrap">{complaint.description}</p><dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="font-medium">Category</dt><dd>{label(complaint.category)}</dd></div><div><dt className="font-medium">Location</dt><dd>{complaint.location.building}, {complaint.location.roomOrLab}</dd></div><div><dt className="font-medium">Priority</dt><dd className="capitalize">{complaint.priority}</dd></div><div><dt className="font-medium">Assignment</dt><dd>Currently assigned to you</dd></div><div><dt className="font-medium">Submitted</dt><dd>{date(complaint.createdAt)}</dd></div><div><dt className="font-medium">Last updated</dt><dd>{date(complaint.updatedAt)}</dd></div></dl>
      {complaint.wasReopened && <section className="mt-5 rounded-lg border border-orange-300 bg-orange-50 p-4" aria-label="Student reopening explanation"><h3 className="font-semibold text-orange-950">Student reported the issue again</h3><p className="mt-1 text-sm text-orange-950">Review the latest explanation before starting or continuing the repair.</p><p className="mt-3 whitespace-pre-wrap text-slate-800">{complaint.activities?.findLast((activity) => activity.type === 'reopen_requested')?.message || 'No reopening explanation was recorded.'}</p></section>}
      {complaint.resolution && <section className="mt-5 rounded-lg bg-emerald-50 p-4"><h3 className="font-semibold">Resolution summary</h3><p className="mt-1 whitespace-pre-wrap">{complaint.resolution.summary}</p><p className="mt-2 text-xs">Resolved {date(complaint.resolution.resolvedAt)}</p></section>}
    </article>
    <section className="info-card mt-5 grid gap-4 rounded-2xl p-6"><h2 className="text-lg font-semibold">Work actions</h2>
      {complaint.status === 'assigned' && <div><p className="mb-3 text-slate-600">This complaint is assigned to you and ready to begin.</p><button className="primary-link" disabled={busy} onClick={() => perform(() => api.start(id), 'Work started.')}>{busy ? 'Saving…' : 'Start work'}</button></div>}
      {complaint.status === 'in_progress' && <>
        <form className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4" onSubmit={submitNote}><label className="grid gap-2 text-sm font-medium" htmlFor="repair-note">Repair/progress note<textarea id="repair-note" className="min-h-24 rounded-lg border border-slate-300 bg-white p-3" maxLength="2000" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Record inspection or repair progress" /></label><button className="primary-link justify-self-start" disabled={busy || !note.trim() || note.trim().length > 2000}>{busy ? 'Saving…' : 'Add repair note'}</button></form>
        <div className="grid gap-3 border-t border-slate-200 pt-5">
          {!showResolutionForm && <button className="primary-link" type="button" disabled={busy} onClick={() => { setShowResolutionForm(true); setResolutionError('') }}>Resolve Complaint</button>}
          {showResolutionForm && <form className="grid gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4" onSubmit={(event) => { event.preventDefault(); const length = summary.trim().length; if (length < 5 || length > 2000) { setResolutionError('Enter a resolution summary of 5 to 2000 characters.'); return } setResolutionError(''); setConfirmingResolution(true) }} noValidate>
            <h3 className="font-semibold">Resolution summary</h3><p className="text-sm text-slate-600">Describe the repair completed and the result. Students can see this as soon as you resolve the complaint.</p>
            <label className="grid gap-1 text-sm font-medium" htmlFor="resolution-summary">Summary<textarea id="resolution-summary" className="min-h-28 rounded-lg border border-slate-300 p-3" minLength="5" maxLength="2000" value={summary} aria-invalid={Boolean(resolutionError)} aria-describedby={resolutionError ? 'resolution-summary-error' : undefined} onChange={(event) => { setSummary(event.target.value); setConfirmingResolution(false); setResolutionError('') }} placeholder="Describe the completed repair and result" /></label>
            {resolutionError && <p id="resolution-summary-error" className="text-sm text-red-700" role="alert">{resolutionError}</p>}
            {!confirmingResolution ? <div className="flex flex-wrap gap-3"><button className="primary-link" type="submit" disabled={busy}>Review resolution</button><button className="underline" type="button" disabled={busy} onClick={() => setShowResolutionForm(false)}>Cancel</button></div> : <div className="rounded-lg bg-amber-50 p-4" role="group" aria-label="Confirm complaint resolution"><p className="font-semibold">Confirm resolution</p><p className="mt-1">This will mark the complaint resolved and make your summary visible to the student.</p><p className="my-3 whitespace-pre-wrap rounded-md bg-white/70 p-3">{summary.trim()}</p><div className="flex flex-wrap gap-3"><button className="primary-link" type="button" disabled={busy} onClick={confirmResolve}>{busy ? 'Resolving…' : 'Confirm resolution'}</button><button className="underline" type="button" disabled={busy} onClick={() => setConfirmingResolution(false)}>Edit summary</button></div></div>}
          </form>}
        </div>
      </>}
      {complaint.status === 'resolved' && <p className="rounded-lg bg-emerald-50 p-4">This complaint is complete. Repair history is read-only.</p>}
      {busy && <p role="status">Saving your update…</p>}
    </section>
    <ComplaintTimeline activities={complaint.activities} title="Activity and repair history" />
  </TechnicianShell>
}
