import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider.jsx'
import { createComplaintsApi } from '../services/complaints-api.js'
import { AppShell } from '../components/layout/AppShell.jsx'
import { ComplaintStatus, ComplaintProgress, ReopenedBadge, complaintStatusLabel } from '../components/complaints/ComplaintStatus.jsx'
import { ComplaintTimeline } from '../components/complaints/ComplaintTimeline.jsx'
import { EmptyState, LoadingState } from '../components/ui/Feedback.jsx'

const categories = [
  ['hardware', 'Hardware'],
  ['software', 'Software'],
  ['network', 'Network'],
  ['projector_av', 'Projector / AV'],
  ['account_access', 'Account access'],
  ['other', 'Other'],
]
const studentDashboardStatuses = ['pending_review', 'approved', 'rejected', 'assigned', 'in_progress', 'resolved', 'reopen_requested', 'cancelled']

const statusLabel = complaintStatusLabel
const formatDate = (date) => new Date(date).toLocaleString()

function useStudentComplaintsApi() {
  const { requestWithCsrf } = useAuth()
  return useMemo(() => createComplaintsApi(requestWithCsrf), [requestWithCsrf])
}

function PageShell({ title, children }) {
  return <AppShell title={title}>{children}</AppShell>
}

function ComplaintFieldsForm({ initial = {}, onSubmit, submitLabel, busy }) {
  const [title, setTitle] = useState(initial.title || '')
  const [description, setDescription] = useState(initial.description || '')
  const [category, setCategory] = useState(initial.category || 'hardware')
  const [building, setBuilding] = useState(initial.location?.building || '')
  const [roomOrLab, setRoomOrLab] = useState(initial.location?.roomOrLab || '')
  const [errors, setErrors] = useState({})

  function submit(event) {
    event.preventDefault()
    const nextErrors = {}
    if (title.trim().length < 5 || title.trim().length > 120) nextErrors.title = 'Title must contain 5 to 120 characters.'
    if (description.trim().length < 10 || description.trim().length > 5000) nextErrors.description = 'Description must contain 10 to 5000 characters.'
    if (!categories.some(([value]) => value === category)) nextErrors.category = 'Choose a valid category.'
    if (!building.trim() || building.trim().length > 100) nextErrors.building = 'Building is required and must be at most 100 characters.'
    if (!roomOrLab.trim() || roomOrLab.trim().length > 80) nextErrors.roomOrLab = 'Room or lab is required and must be at most 80 characters.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    onSubmit({ title: title.trim(), description: description.trim(), category, location: { building: building.trim(), roomOrLab: roomOrLab.trim() } })
  }

  return (
    <form className="info-card grid gap-4 rounded-2xl p-6" onSubmit={submit} noValidate>
      <label className="grid gap-1 text-sm font-medium">Title
        <input className="rounded-lg border border-slate-300 px-3 py-2" required minLength="5" maxLength="120" value={title} onChange={(event) => setTitle(event.target.value)} aria-invalid={Boolean(errors.title)} />
        {errors.title && <span className="text-red-700" role="alert">{errors.title}</span>}
      </label>
      <label className="grid gap-1 text-sm font-medium">Description
        <textarea className="min-h-32 rounded-lg border border-slate-300 px-3 py-2" required minLength="10" maxLength="5000" value={description} onChange={(event) => setDescription(event.target.value)} aria-invalid={Boolean(errors.description)} />
        {errors.description && <span className="text-red-700" role="alert">{errors.description}</span>}
      </label>
      <label className="grid gap-1 text-sm font-medium">Category
        <select className="rounded-lg border border-slate-300 px-3 py-2" value={category} onChange={(event) => setCategory(event.target.value)}>
          {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {errors.category && <span className="text-red-700" role="alert">{errors.category}</span>}
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">Building
          <input className="rounded-lg border border-slate-300 px-3 py-2" required maxLength="100" value={building} onChange={(event) => setBuilding(event.target.value)} aria-invalid={Boolean(errors.building)} />
          {errors.building && <span className="text-red-700" role="alert">{errors.building}</span>}
        </label>
        <label className="grid gap-1 text-sm font-medium">Room or lab
          <input className="rounded-lg border border-slate-300 px-3 py-2" required maxLength="80" value={roomOrLab} onChange={(event) => setRoomOrLab(event.target.value)} aria-invalid={Boolean(errors.roomOrLab)} />
          {errors.roomOrLab && <span className="text-red-700" role="alert">{errors.roomOrLab}</span>}
        </label>
      </div>
      <button className="primary-link justify-center" type="submit" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  )
}

function ComplaintCard({ complaint }) {
  return (
    <Link className="info-card block rounded-xl p-5 transition hover:shadow-md" to={`/student/complaints/${complaint.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{complaint.title}</h3>{complaint.wasReopened && <ReopenedBadge />}</div>
        <ComplaintStatus status={complaint.status} />
      </div>
      <p className="mt-2 text-sm text-slate-600">{complaint.category.replaceAll('_', ' ')} · {complaint.location.building}, {complaint.location.roomOrLab}</p>
      <p className="mt-2 text-xs text-slate-500">Submitted {formatDate(complaint.createdAt)}</p>
    </Link>
  )
}

export function StudentDashboardPage() {
  const api = useStudentComplaintsApi()
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    api.list({ page: 1, pageSize: 5 })
      .then((value) => { if (active) { setResult(value); setError('') } })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, reload])

  useEffect(() => {
    const refreshWhenFocused = () => setReload((value) => value + 1)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshWhenFocused()
    }, 10_000)
    window.addEventListener('focus', refreshWhenFocused)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshWhenFocused)
    }
  }, [])

  return (
    <PageShell title="Student dashboard">
      <div className="mb-6 flex flex-wrap items-center gap-3"><Link className="primary-link" to="/student/complaints/new">Submit a complaint</Link><Link className="refresh-button" to="/student/complaints">View all complaints</Link><button className="refresh-button" type="button" onClick={() => setReload((value) => value + 1)}>Refresh</button></div>
      {loading && <LoadingState>Loading your complaints…</LoadingState>}
      {!loading && error && <div className="rounded-xl bg-red-50 p-4 text-red-800" role="alert">{error} <button type="button" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}
      {!loading && !error && result && <>
        <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Your complaint summary">
          {[['Total complaints', result.summary.total], ['Pending review', result.summary.byStatus.pending_review || 0], ['In progress', result.summary.byStatus.in_progress || 0], ['Resolved', result.summary.byStatus.resolved || 0]].map(([label, count]) => <div className="info-card rounded-xl p-4" key={label}><strong className="text-2xl">{count}</strong><p>{label}</p></div>)}
        </section>
        <h2 className="mb-3 text-lg font-semibold">Recent complaints</h2>
        {result.complaints.length === 0
          ? <EmptyState title="No complaints yet">Submit an issue to start tracking its progress.</EmptyState>
          : <section className="grid gap-3" aria-label="Recent complaints">{result.complaints.map((complaint) => <ComplaintCard key={complaint.id} complaint={complaint} />)}</section>}
        {result.pagination.total > result.complaints.length && <p className="mt-4 text-sm text-slate-600">Showing {result.complaints.length} recent complaints.</p>}
      </>}
    </PageShell>
  )
}

export function StudentComplaintListPage() {
  const api = useStudentComplaintsApi()
  const [filters, setFilters] = useState({ status: '', category: '' })
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setResult(null); setError('')
    api.list({ ...filters, page, pageSize: 10 }).then((value) => { if (active) setResult(value) }).catch((e) => { if (active) setError(e.message) })
    return () => { active = false }
  }, [api, filters, page, reload])
  const change = (key, value) => { setPage(1); setFilters((current) => ({ ...current, [key]: value })) }
  return <PageShell title="My complaints">
    <div className="mb-5 flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">Status<select className="rounded-lg border p-2 capitalize" value={filters.status} onChange={(e) => change('status', e.target.value)}><option value="">All statuses</option>{studentDashboardStatuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Category<select className="rounded-lg border p-2 capitalize" value={filters.category} onChange={(e) => change('category', e.target.value)}><option value="">All categories</option>{categories.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <button className="refresh-button" type="button" onClick={() => setReload((value) => value + 1)} disabled={!result}>Refresh</button>
    </div>
    {error && <div className="mb-4 rounded-xl bg-red-50 p-4 text-red-800" role="alert">{error} <button type="button" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}
    {!result && !error && <LoadingState>Loading your complaints…</LoadingState>}
    {result && !result.complaints.length && <EmptyState title="No complaints found">Try another filter or submit a complaint to start tracking an issue.</EmptyState>}
    {result?.complaints.length > 0 && <><section className="grid gap-3" aria-label="Complaint history">{result.complaints.map((complaint) => <ComplaintCard key={complaint.id} complaint={complaint} />)}</section><div className="mt-5 flex flex-wrap items-center gap-3"><button className="refresh-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {Math.max(1, result.pagination.pages)} · {result.pagination.total} complaints</span><button className="refresh-button" disabled={page >= result.pagination.pages} onClick={() => setPage((value) => value + 1)}>Next</button></div></>}
  </PageShell>
}

export function NewStudentComplaintPage() {
  const api = useStudentComplaintsApi()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = useCallback(async (details) => {
    setBusy(true)
    setError('')
    try {
      const { complaint } = await api.create(details)
      navigate(`/student/complaints/${complaint.id}`, { replace: true, state: { notice: 'Complaint submitted for review.' } })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }, [api, navigate])

  return <PageShell title="Submit a complaint">
    <p className="mb-4 text-slate-600">Describe the issue and where it occurred. Your complaint will enter admin review.</p>
    {error && <p className="mb-4 text-red-700" role="alert">{error}</p>}
    <ComplaintFieldsForm onSubmit={submit} submitLabel="Submit complaint" busy={busy} />
  </PageShell>
}

export function StudentComplaintDetailPage() {
  const { id } = useParams()
  const api = useStudentComplaintsApi()
  const navigate = useNavigate()
  const [complaint, setComplaint] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [reopening, setReopening] = useState(false)
  const [reopenExplanation, setReopenExplanation] = useState('')
  const [reopenValidation, setReopenValidation] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const result = await api.get(id)
      setComplaint(result.complaint)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [api, id])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!complaint || complaint.status === 'resolved') return undefined
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void load({ quiet: true })
    }
    const timer = window.setInterval(refreshIfVisible, 10_000)
    window.addEventListener('focus', refreshIfVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshIfVisible)
    }
  }, [complaint?.status, load])

  async function saveEdit(details) {
    setBusy(true)
    setError('')
    try {
      const result = await api.update(id, details)
      setComplaint(result.complaint)
      setEditing(false)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    setBusy(true)
    setError('')
    try {
      const result = await api.cancel(id, cancelReason.trim() || undefined)
      setComplaint(result.complaint)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function requestReopening(event) {
    event.preventDefault()
    const explanation = reopenExplanation.trim()
    if (explanation.length < 5 || explanation.length > 1000) {
      setReopenValidation('Explain why the issue is still faulty in 5 to 1000 characters.')
      return
    }
    setBusy(true)
    setError('')
    setReopenValidation('')
    try {
      const result = await api.requestReopening(id, explanation)
      setComplaint(result.complaint)
      setReopening(false)
      setNotice('Your reopening request was sent to the admin review queue.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <PageShell title="Complaint details"><LoadingState>Loading complaint…</LoadingState></PageShell>
  if (error && !complaint) return <PageShell title="Complaint details"><p className="text-red-700" role="alert">{error}</p><button className="primary-link mt-4" type="button" onClick={load}>Retry</button></PageShell>
  if (!complaint) return <PageShell title="Complaint details"><p>Complaint not found.</p></PageShell>

  return <PageShell title="Complaint details">
    <Link className="refresh-button mb-4 inline-flex" to="/student/complaints">← Back to My complaints</Link>
    {error && <p className="mb-4 text-red-700" role="alert">{error}</p>}
    {notice && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-emerald-900" role="status">{notice}</p>}
    {editing
      ? <>
        <button className="mb-4 text-sm underline" type="button" onClick={() => setEditing(false)}>Back to complaint</button>
        <ComplaintFieldsForm initial={complaint} onSubmit={saveEdit} submitLabel="Save changes" busy={busy} />
      </>
      : <>
        <button className="refresh-button mb-4 inline-flex w-auto px-3" type="button" onClick={load} disabled={busy}>Refresh complaint</button>
        <article className="info-card rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">{complaint.title}</h2><ComplaintStatus status={complaint.status} /></div>
          <ComplaintProgress status={complaint.status} />
          <p className="mt-4 whitespace-pre-wrap">{complaint.description}</p>
          <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="font-medium">Category</dt><dd>{complaint.category.replaceAll('_', ' ')}</dd></div>
            <div><dt className="font-medium">Location</dt><dd>{complaint.location.building}, {complaint.location.roomOrLab}</dd></div>
            <div><dt className="font-medium">Submitted</dt><dd>{formatDate(complaint.createdAt)}</dd></div>
          </dl>
          {complaint.review?.reason && <p className="mt-5 rounded-lg bg-amber-50 p-3">Review note: {complaint.review.reason}</p>}
          {complaint.resolution && <section className="mt-5 rounded-lg bg-emerald-50 p-4"><h3 className="font-semibold">Resolution</h3><p className="mt-1 whitespace-pre-wrap">{complaint.resolution.summary}</p><p className="mt-2 text-sm text-emerald-900">Resolved {formatDate(complaint.resolution.resolvedAt)}{complaint.resolution.resolvedBy?.name ? ` by ${complaint.resolution.resolvedBy.name}` : ''}</p></section>}
          {complaint.status === 'reopen_requested' && <p className="mt-5 rounded-lg border border-orange-200 bg-orange-50 p-4 text-orange-950" role="status"><strong>Reopening request pending admin review.</strong> Your original complaint and repair history are still attached.</p>}
          {complaint.status === 'resolved' && !reopening && <button className="primary-link mt-5" type="button" disabled={busy} onClick={() => { setReopening(true); setReopenValidation('') }}>Request Reopening</button>}
          {complaint.status === 'resolved' && reopening && <form className="mt-5 grid gap-4 rounded-xl border border-orange-200 bg-orange-50/60 p-5" onSubmit={requestReopening} noValidate>
            <div><h3 className="font-semibold">Request reopening</h3><p className="mt-1 text-sm text-slate-700">Explain why the issue is still faulty. This sends the existing complaint and its repair history back to the admin review queue.</p></div>
            <label className="grid gap-2 text-sm font-medium" htmlFor="reopen-explanation">Why is the issue still faulty?
              <textarea id="reopen-explanation" className="min-h-28 rounded-lg border border-slate-300 bg-white p-3" minLength="5" maxLength="1000" required value={reopenExplanation} onChange={(event) => { setReopenExplanation(event.target.value); setReopenValidation('') }} aria-invalid={Boolean(reopenValidation)} aria-describedby={reopenValidation ? 'reopen-explanation-error' : undefined} />
            </label>
            {reopenValidation && <p id="reopen-explanation-error" className="text-sm text-red-700" role="alert">{reopenValidation}</p>}
            <div className="flex flex-wrap gap-3"><button className="primary-link" type="submit" disabled={busy}>{busy ? 'Sending request…' : 'Send to admin review'}</button><button className="refresh-button" type="button" disabled={busy} onClick={() => { setReopening(false); setReopenValidation('') }}>Cancel</button></div>
          </form>}
          {complaint.status === 'pending_review' && <div className="mt-6 flex flex-wrap gap-3">
            <button className="primary-link" type="button" onClick={() => setEditing(true)}>Edit complaint</button>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="cancel-reason">Optional cancellation reason</label>
              <input id="cancel-reason" className="rounded-lg border border-slate-300 px-3 py-2" maxLength="500" placeholder="Optional cancellation reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
              <button className="rounded-lg border border-red-300 px-4 py-2 text-red-700" type="button" onClick={cancel} disabled={busy}>Cancel complaint</button>
            </div>
          </div>}
        </article>
        <ComplaintTimeline activities={complaint.activities} title="Complaint activity" />
      </>}
  </PageShell>
}
