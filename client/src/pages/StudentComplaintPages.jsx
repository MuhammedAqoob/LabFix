import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider.jsx'
import { createComplaintsApi } from '../services/complaints-api.js'

const categories = [
  ['hardware', 'Hardware'],
  ['software', 'Software'],
  ['network', 'Network'],
  ['projector_av', 'Projector / AV'],
  ['account_access', 'Account access'],
  ['other', 'Other'],
]
const studentDashboardStatuses = ['pending_review', 'approved', 'rejected', 'assigned', 'in_progress', 'resolved', 'reopen_requested', 'cancelled']

const statusLabel = (status) => status.replaceAll('_', ' ')
const formatDate = (date) => new Date(date).toLocaleString()

function useStudentComplaintsApi() {
  const { requestWithCsrf } = useAuth()
  return useMemo(() => createComplaintsApi(requestWithCsrf), [requestWithCsrf])
}

function PageShell({ title, children }) {
  return (
    <main className="min-h-screen px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <Link className="brand" to="/">Lab<span className="brand-accent">Fix</span></Link>
          <nav className="flex gap-4 text-sm"><Link to="/student">Dashboard</Link><Link to="/account">My account</Link></nav>
        </header>
        <h1 className="mb-6 text-3xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  )
}

function StatusBadge({ status }) {
  return <span className="rounded-full bg-slate-100 px-3 py-1 text-sm capitalize text-slate-700">{statusLabel(status)}</span>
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
        <h3 className="font-semibold">{complaint.title}</h3>
        <StatusBadge status={complaint.status} />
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
    <PageShell title="My complaints">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Link className="primary-link" to="/student/complaints/new">Submit a complaint</Link>
        <button className="refresh-button" type="button" onClick={() => setReload((value) => value + 1)}>Refresh</button>
      </div>
      {loading && <p role="status">Loading your complaints…</p>}
      {!loading && error && <div className="rounded-xl bg-red-50 p-4 text-red-800" role="alert">{error} <button type="button" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}
      {!loading && !error && result && <>
        <section className="mb-6 grid gap-3 sm:grid-cols-4" aria-label="Your complaint summary">
          <div className="info-card rounded-xl p-4"><strong>{result.summary.total}</strong><p>Total complaints</p></div>
          {studentDashboardStatuses.map((status) => <div className="info-card rounded-xl p-4" key={status}><strong>{result.summary.byStatus[status] || 0}</strong><p className="capitalize">{statusLabel(status)}</p></div>)}
        </section>
        {result.complaints.length === 0
          ? <section className="info-card rounded-xl p-6"><h2 className="font-semibold">No complaints yet</h2><p className="mt-2 text-slate-600">Submit an issue to start tracking its progress.</p></section>
          : <section className="grid gap-3" aria-label="Recent complaints">{result.complaints.map((complaint) => <ComplaintCard key={complaint.id} complaint={complaint} />)}</section>}
        {result.pagination.total > result.complaints.length && <p className="mt-4 text-sm text-slate-600">Showing your {result.complaints.length} most recent complaints.</p>}
      </>}
    </PageShell>
  )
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
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.get(id)
      setComplaint(result.complaint)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [api, id])

  useEffect(() => { load() }, [load])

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

  if (loading) return <PageShell title="Complaint details"><p role="status">Loading complaint…</p></PageShell>
  if (error && !complaint) return <PageShell title="Complaint details"><p className="text-red-700" role="alert">{error}</p><button className="primary-link mt-4" type="button" onClick={load}>Retry</button></PageShell>
  if (!complaint) return <PageShell title="Complaint details"><p>Complaint not found.</p></PageShell>

  return <PageShell title="Complaint details">
    {error && <p className="mb-4 text-red-700" role="alert">{error}</p>}
    {editing
      ? <>
        <button className="mb-4 text-sm underline" type="button" onClick={() => setEditing(false)}>Back to complaint</button>
        <ComplaintFieldsForm initial={complaint} onSubmit={saveEdit} submitLabel="Save changes" busy={busy} />
      </>
      : <>
        <article className="info-card rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">{complaint.title}</h2><StatusBadge status={complaint.status} /></div>
          <p className="mt-4 whitespace-pre-wrap">{complaint.description}</p>
          <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="font-medium">Category</dt><dd>{complaint.category.replaceAll('_', ' ')}</dd></div>
            <div><dt className="font-medium">Location</dt><dd>{complaint.location.building}, {complaint.location.roomOrLab}</dd></div>
            <div><dt className="font-medium">Submitted</dt><dd>{formatDate(complaint.createdAt)}</dd></div>
          </dl>
          {complaint.review?.reason && <p className="mt-5 rounded-lg bg-amber-50 p-3">Review note: {complaint.review.reason}</p>}
          {complaint.resolution && <section className="mt-5 rounded-lg bg-emerald-50 p-4"><h3 className="font-semibold">Resolution</h3><p className="mt-1">{complaint.resolution.summary}</p></section>}
          {complaint.status === 'pending_review' && <div className="mt-6 flex flex-wrap gap-3">
            <button className="primary-link" type="button" onClick={() => setEditing(true)}>Edit complaint</button>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="cancel-reason">Optional cancellation reason</label>
              <input id="cancel-reason" className="rounded-lg border border-slate-300 px-3 py-2" maxLength="500" placeholder="Optional cancellation reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
              <button className="rounded-lg border border-red-300 px-4 py-2 text-red-700" type="button" onClick={cancel} disabled={busy}>Cancel complaint</button>
            </div>
          </div>}
        </article>
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Activity</h2>
          <ol className="grid gap-3">
            {complaint.activities.map((activity, index) => <li className="info-card rounded-xl p-4" key={`${activity.type}-${activity.timestamp}-${index}`}>
              <p className="font-medium capitalize">{activity.type.replaceAll('_', ' ')}</p>
              {activity.message && <p className="mt-1 text-slate-700">{activity.message}</p>}
              <time className="mt-2 block text-xs text-slate-500" dateTime={activity.timestamp}>{formatDate(activity.timestamp)}</time>
            </li>)}
          </ol>
        </section>
      </>}
    <button className="mt-6 text-sm underline" type="button" onClick={() => navigate('/student')}>Back to dashboard</button>
  </PageShell>
}
