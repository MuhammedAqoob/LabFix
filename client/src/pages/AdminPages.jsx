import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider.jsx'
import { createAdminApi } from '../services/admin-api.js'
import { AppShell } from '../components/layout/AppShell.jsx'
import { ComplaintStatus, ComplaintProgress, ReopenedBadge, complaintStatusLabel } from '../components/complaints/ComplaintStatus.jsx'
import { ComplaintTimeline } from '../components/complaints/ComplaintTimeline.jsx'
import { EmptyState, InlineAlert, LoadingState } from '../components/ui/Feedback.jsx'

const statuses = ['pending_review', 'approved', 'rejected', 'assigned', 'in_progress', 'resolved', 'reopen_requested', 'cancelled']
const categories = ['hardware', 'software', 'network', 'projector_av', 'account_access', 'other']
const priorities = ['low', 'normal', 'high']
const label = (value) => value?.replaceAll('_', ' ') || '—'
const date = (value) => value ? new Date(value).toLocaleString() : '—'

function useAdminApi() {
  const { requestWithCsrf } = useAuth()
  return useMemo(() => createAdminApi(requestWithCsrf), [requestWithCsrf])
}

function AdminShell({ title, children }) {
  return <AppShell title={title} wide>{children}</AppShell>
}

function ErrorNotice({ error }) { return <InlineAlert>{error}</InlineAlert> }

export function AdminDashboardPage() {
  const api = useAdminApi()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.listComplaints({ page: 1, pageSize: 8 }).then(setData).catch((e) => setError(e.message)) }, [api])
  return <AdminShell title="Admin dashboard"><ErrorNotice error={error} />
    {!data ? <LoadingState>Loading complaint summary…</LoadingState> : <>
      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Complaint summary">
        {[['Pending review', data.summary.pendingReview], ['Reopening requested', data.summary.byStatus.reopen_requested || 0], ['Approved, unassigned', data.summary.approvedUnassigned], ['Assigned', data.summary.assigned], ['In progress', data.summary.inProgress]].map(([name, count]) => <article className="info-card rounded-xl p-5" key={name}><strong className="text-2xl">{count}</strong><p>{name}</p></article>)}
      </section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Recently submitted</h2><nav className="flex flex-wrap gap-4"><Link className="underline" to="/admin/complaints?status=pending_review">Review queue</Link><Link className="font-medium text-orange-800 underline" to="/admin/complaints?status=reopen_requested">Reopening requests</Link></nav></div>
      <ComplaintRows complaints={data.complaints} />
    </>}
  </AdminShell>
}

export function AdminUsersPage() {
  const api = useAdminApi()
  const [filters, setFilters] = useState({ role: '', status: '', search: '' })
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setResult(null)
    setError('')
    api.listUsers({ ...filters, page, pageSize: 20 })
      .then((value) => { if (active) setResult(value) })
      .catch((requestError) => { if (active) setError(requestError.message) })
    return () => { active = false }
  }, [api, filters, page])

  function updateFilter(key, value) {
    setPage(1)
    setFilters((current) => ({ ...current, [key]: value }))
  }
  function submitSearch(event) {
    event.preventDefault()
    updateFilter('search', searchInput.trim())
  }

  return <AdminShell title="User directory">
    <form className="info-card mb-5 grid gap-3 rounded-2xl p-5 sm:grid-cols-[minmax(15rem,1fr)_auto_auto_auto] sm:items-end" onSubmit={submitSearch}>
      <label className="grid gap-1 text-sm">Search name or email
        <input className="rounded-lg border border-slate-300 px-3 py-2" type="search" maxLength="254" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Name or email" />
      </label>
      <label className="grid gap-1 text-sm">Role
        <select className="rounded-lg border border-slate-300 px-3 py-2" aria-label="Filter by role" value={filters.role} onChange={(event) => updateFilter('role', event.target.value)}>
          <option value="">All roles</option><option value="student">Students</option><option value="technician">Technicians</option><option value="admin">Admins</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">Account status
        <select className="rounded-lg border border-slate-300 px-3 py-2" aria-label="Filter by account status" value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}>
          <option value="">All accounts</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select>
      </label>
      <button className="primary-link justify-center" type="submit">Search</button>
    </form>
    <ErrorNotice error={error} />
    {!result ? !error && <p role="status">Loading users…</p> : <>
      {result.users.length === 0
        ? <EmptyState title="No users found">Try changing the search or filters.</EmptyState>
        : <section className="grid gap-3" aria-label="Users">{result.users.map((person) => <article className="info-card flex flex-wrap items-start justify-between gap-3 rounded-xl p-5" key={person.id}>
          <div><h2 className="font-semibold">{person.name}</h2><p className="mt-1 text-sm text-slate-600">{person.email}</p><p className="mt-2 text-xs text-slate-500">Registered {date(person.createdAt)}</p></div>
          <div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-3 py-1 text-sm capitalize">{person.role}</span><span className={`rounded-full px-3 py-1 text-sm ${person.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>{person.isActive ? 'Active' : 'Inactive'}</span></div>
        </article>)}</section>}
      <div className="mt-5 flex items-center gap-4"><button className="refresh-button" type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {Math.max(1, result.pagination.pages)} · {result.pagination.total} users</span><button className="refresh-button" type="button" disabled={page >= result.pagination.pages} onClick={() => setPage((value) => value + 1)}>Next</button></div>
    </>}
  </AdminShell>
}

function ComplaintRows({ complaints }) {
  return <section className="grid gap-3">{complaints.map((item) => <Link className="info-card rounded-xl p-4 hover:shadow" to={`/admin/complaints/${item.id}`} key={item.id}>
    <div className="flex flex-wrap justify-between gap-2"><strong>{item.title}</strong><span className="flex flex-wrap items-center gap-2">{item.wasReopened && <ReopenedBadge />}<ComplaintStatus status={item.status} /><span className="text-sm capitalize">{item.priority}</span></span></div>
    <p className="mt-1 text-sm text-slate-600">{item.student?.name || 'Student'} · {label(item.category)} · {item.location.building}, {item.location.roomOrLab}</p>
    {item.status === 'reopen_requested' && <p className="mt-2 rounded-lg bg-orange-50 px-3 py-2 text-sm font-medium text-orange-950">Student requested reopening · Admin review required</p>}
    {item.currentTechnician && <p className="mt-2 text-sm text-slate-700">Assigned to <strong>{item.currentTechnician.name}</strong>{item.currentTechnician.email ? ` (${item.currentTechnician.email})` : ''}{item.currentTechnician.assignedAt ? ` · Since ${date(item.currentTechnician.assignedAt)}` : ''}</p>}
    <time className="mt-1 block text-xs text-slate-500">{date(item.createdAt)}</time>
  </Link>)}</section>
}

export function AdminComplaintQueuePage() {
  const api = useAdminApi()
  const [filters, setFilters] = useState({ status: new URLSearchParams(location.search).get('status') || '', category: '', priority: '' })
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => { setData(null); api.listComplaints({ ...filters, page, pageSize: 20 }).then(setData).catch((e) => setError(e.message)) }, [api, filters, page, reload])
  function update(key, value) { setPage(1); setFilters((current) => ({ ...current, [key]: value })) }
  return <AdminShell title="Complaint review queue"><ErrorNotice error={error} />
    <section className="mb-5 flex flex-wrap gap-3" aria-label="Complaint filters">
      <select aria-label="Filter by status" className="rounded-lg border p-2" value={filters.status} onChange={(e) => update('status', e.target.value)}><option value="">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{complaintStatusLabel(item)}</option>)}</select>
      <select aria-label="Filter by category" className="rounded-lg border p-2" value={filters.category} onChange={(e) => update('category', e.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select>
      <select aria-label="Filter by priority" className="rounded-lg border p-2" value={filters.priority} onChange={(e) => update('priority', e.target.value)}><option value="">All priorities</option>{priorities.map((item) => <option key={item}>{item}</option>)}</select>
      <button className="refresh-button" type="button" onClick={() => setReload((n) => n + 1)}>Refresh</button>
    </section>
    {!data ? <LoadingState>Loading complaints…</LoadingState> : <><ComplaintRows complaints={data.complaints} />
      {data.complaints.length === 0 && <p>No complaints match these filters.</p>}
      <div className="mt-5 flex items-center gap-4"><button className="refresh-button" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>Previous</button><span>Page {page} of {Math.max(1, data.pagination.pages)}</span><button className="refresh-button" disabled={page >= data.pagination.pages} onClick={() => setPage((n) => n + 1)}>Next</button></div>
    </>}
  </AdminShell>
}

export function AdminComplaintDetailPage() {
  const { id } = useParams()
  const api = useAdminApi()
  const [complaint, setComplaint] = useState(null)
  const [technicians, setTechnicians] = useState([])
  const [technicianId, setTechnicianId] = useState('')
  const [reason, setReason] = useState('')
  const [assignmentValidation, setAssignmentValidation] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [priority, setPriority] = useState('normal')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const load = useCallback(async () => {
    setError('')
    try {
      const result = await api.getComplaint(id)
      setComplaint(result.complaint)
      setPriority(result.complaint.priority)
      if (result.complaint.status === 'approved' || ['assigned', 'in_progress'].includes(result.complaint.status)) {
        try { setTechnicians((await api.technicians()).technicians) }
        catch (candidateError) { setTechnicians([]); setError(candidateError.message) }
      } else setTechnicians([])
    }
    catch (e) { setError(e.message) }
  }, [api, id])
  useEffect(() => { load() }, [load, reload])
  async function act(operation, success) {
    setBusy(true); setError(''); setNotice('')
    try { const result = await operation(); if (result?.complaint) setComplaint(result.complaint); setNotice(success); setReason(''); setRejectReason(''); setTechnicianId(''); await load() }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  function submitAssignment() {
    const normalizedReason = reason.trim()
    if (!technicianId) { setAssignmentValidation('Select an active technician.'); return }
    if (reassigning && normalizedReason.length < 5) { setAssignmentValidation('Reason must contain at least 5 characters.'); return }
    if (reassigning && normalizedReason.length > 1000) { setAssignmentValidation('Reason must be no more than 1000 characters.'); return }
    setAssignmentValidation('')
    void act(() => api.assign(id, technicianId, reassigning ? normalizedReason : undefined), reassigning ? 'Technician reassigned.' : 'Technician assigned.')
  }
  const reassigning = complaint && ['assigned', 'in_progress'].includes(complaint.status)
  if (!complaint) return <AdminShell title="Complaint details"><ErrorNotice error={error} />{!error && <p role="status">Loading complaint…</p>}<button className="mt-4 underline" onClick={() => setReload((n) => n + 1)}>Retry</button></AdminShell>
  return <AdminShell title="Complaint review"><Link className="refresh-button mb-4" to="/admin/complaints">← Back to complaint queue</Link><ErrorNotice error={error} />{notice && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-emerald-800" role="status">{notice}</p>}
    <article className="info-card rounded-2xl p-6"><div className="flex flex-wrap justify-between gap-3"><h2 className="text-xl font-semibold">{complaint.title}</h2><ComplaintStatus status={complaint.status} /></div>
      <ComplaintProgress status={complaint.status} />
      <p className="mt-4 whitespace-pre-wrap">{complaint.description}</p><dl className="mt-5 grid gap-3 sm:grid-cols-2"><div><dt className="font-medium">Student</dt><dd>{complaint.student.name} · {complaint.student.email}</dd></div><div><dt className="font-medium">Category</dt><dd>{label(complaint.category)}</dd></div><div><dt className="font-medium">Location</dt><dd>{complaint.location.building}, {complaint.location.roomOrLab}</dd></div><div><dt className="font-medium">Priority</dt><dd className="capitalize">{complaint.priority}</dd></div><div><dt className="font-medium">Current technician</dt><dd>{complaint.currentTechnician ? <><strong>{complaint.currentTechnician.name}</strong>{complaint.currentTechnician.email && <span> · {complaint.currentTechnician.email}</span>}</> : 'No technician assigned'}</dd><dd className="text-sm text-slate-500">{complaint.currentTechnician ? `Current assignment · ${complaint.currentTechnician.assignedAt ? date(complaint.currentTechnician.assignedAt) : 'time unavailable'}` : 'Unassigned'}</dd></div><div><dt className="font-medium">Submitted</dt><dd>{date(complaint.createdAt)}</dd></div></dl>
      {complaint.review && <p className="mt-4">Review: {label(complaint.review.decision)}{complaint.review.reason ? ` — ${complaint.review.reason}` : ''} · {date(complaint.review.reviewedAt)}</p>}
      {complaint.resolution && <section className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-5" aria-label="Read-only resolution review"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-emerald-950">Resolution review</h3><span className="text-sm text-emerald-800">Read only · no further approval required</span></div><p className="mt-3 whitespace-pre-wrap text-slate-800">{complaint.resolution.summary}</p><p className="mt-3 text-sm text-slate-600">Resolved {date(complaint.resolution.resolvedAt)}{complaint.resolution.resolvedBy?.name ? ` by ${complaint.resolution.resolvedBy.name}` : ''}</p></section>}
      {complaint.status === 'reopen_requested' && <section className="mt-5 rounded-xl border border-orange-200 bg-orange-50 p-5" aria-label="Student reopening request"><h3 className="font-semibold text-orange-950">Student requested reopening</h3><p className="mt-2 whitespace-pre-wrap text-slate-800">{complaint.activities.findLast((activity) => activity.type === 'reopen_requested')?.message || 'No explanation was recorded.'}</p><p className="mt-2 text-sm text-slate-600">The previous resolution and repair history are retained below.</p></section>}
    </article>
    <section className="info-card mt-5 grid gap-4 rounded-2xl p-6"><h2 className="text-lg font-semibold">Actions</h2>
      {complaint.status === 'pending_review' && <div className="flex flex-wrap items-end gap-3"><button className="primary-link" disabled={busy} onClick={() => act(() => api.decide(id, 'approve'), 'Complaint approved.')}>Approve</button><label className="grid gap-1 text-sm">Rejection reason<textarea className="rounded-lg border p-2" minLength="5" maxLength="1000" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></label><button className="rounded-lg border border-red-300 px-4 py-2 text-red-700" disabled={busy || rejectReason.trim().length < 5} onClick={() => act(() => api.decide(id, 'reject', rejectReason.trim()), 'Complaint rejected.')}>Reject</button></div>}
      {complaint.status === 'reopen_requested' && <div className="grid gap-3 rounded-xl border border-orange-200 bg-orange-50/60 p-4"><h3 className="font-semibold">Review reopening request</h3><p className="text-sm text-slate-700">Approving returns this complaint to the approved queue without assigning a technician. Rejecting returns it to resolved and preserves its resolution and repair history.</p><label className="grid max-w-2xl gap-1 text-sm">Rejection explanation<textarea aria-label="Reopening rejection explanation" className="rounded-lg border border-slate-300 bg-white p-2" minLength="5" maxLength="1000" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></label><div className="flex flex-wrap gap-3"><button className="primary-link" type="button" disabled={busy} onClick={() => act(() => api.decide(id, 'approve_reopen'), 'Reopening approved. The complaint is ready for technician assignment.')}>{busy ? 'Saving…' : 'Approve reopening'}</button><button className="rounded-lg border border-red-300 bg-white px-4 py-2 text-red-700" type="button" disabled={busy || rejectReason.trim().length < 5} onClick={() => act(() => api.decide(id, 'reject_reopen', rejectReason.trim()), 'Reopening rejected. The complaint remains resolved.')}>{busy ? 'Saving…' : 'Reject reopening'}</button></div>{rejectReason.trim().length < 5 && <p className="text-sm text-slate-600">Provide at least 5 characters to enable rejection.</p>}</div>}
      {['pending_review', 'approved', 'assigned', 'in_progress'].includes(complaint.status) && <div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-sm">Priority<select className="rounded-lg border p-2 capitalize" value={priority} onChange={(e) => setPriority(e.target.value)}>{priorities.map((value) => <option key={value}>{value}</option>)}</select></label><button className="refresh-button" disabled={busy || priority === complaint.priority} onClick={() => act(() => api.setPriority(id, priority), 'Priority updated.')}>Save priority</button></div>}
      {(complaint.status === 'approved' || reassigning) && <div className="grid gap-3 border-t border-slate-200 pt-4"><h3 className="font-semibold">{reassigning ? 'Reassign technician' : 'Assign technician'}</h3>{reassigning && <p className="text-sm text-slate-600">Currently assigned to {complaint.currentTechnician?.name || 'a technician'}{complaint.currentTechnician?.email ? ` (${complaint.currentTechnician.email})` : ''}. The previous technician loses access when reassignment succeeds.</p>}<div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-sm">{reassigning ? 'New technician' : 'Technician'}<select aria-label={reassigning ? 'New technician' : 'Technician'} className="min-w-64 rounded-lg border p-2" value={technicianId} onChange={(e) => { setTechnicianId(e.target.value); setAssignmentValidation('') }}><option value="">Select active technician</option>{technicians.filter((person) => person.id !== complaint.currentTechnician?.id).map((person) => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}</select></label>{reassigning && <label className="grid gap-1 text-sm">Reason for reassignment<textarea aria-label="Reason for reassignment" className="rounded-lg border p-2" minLength="5" maxLength="1000" required value={reason} onChange={(e) => { setReason(e.target.value); setAssignmentValidation('') }} /></label>}<button className="primary-link" disabled={busy || !technicianId || (reassigning && (reason.trim().length < 5 || reason.trim().length > 1000))} onClick={submitAssignment}>{busy ? 'Saving…' : reassigning ? 'Reassign technician' : 'Assign technician'}</button></div><p className="text-sm text-slate-600" aria-live="polite">{assignmentValidation || (!technicianId ? 'Choose an active technician to enable assignment.' : reassigning && reason.trim().length < 5 ? 'Reason must contain at least 5 characters.' : reassigning && reason.trim().length > 1000 ? 'Reason must be no more than 1000 characters.' : '')}</p></div>}
      {busy && <p role="status">Saving…</p>}
    </section>
    <ComplaintTimeline activities={complaint.activities} title="Complaint activity and repair history" />
  </AdminShell>
}

export function AdminTechniciansPage() {
  const api = useAdminApi()
  const [technicians, setTechnicians] = useState([])
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => { api.technicians().then((result) => setTechnicians(result.technicians)).catch((e) => setError(e.message)) }, [api, reload])
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try { const result = await api.createTechnician(form); setTechnicians((items) => [...items, result.technician]); setForm({ name: '', email: '', password: '' }); setNotice('Technician account created. Share the initial credentials securely.') }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <AdminShell title="Technician accounts"><ErrorNotice error={error} />{notice && <p className="my-4 rounded-lg bg-emerald-50 p-3" role="status">{notice}</p>}
    <form className="info-card mb-8 grid max-w-2xl gap-4 rounded-2xl p-6" onSubmit={submit}><h2 className="text-lg font-semibold">Create technician</h2>
      <label className="grid gap-1 text-sm">Name<input className="rounded-lg border p-2" minLength="2" maxLength="100" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label className="grid gap-1 text-sm">Email<input className="rounded-lg border p-2" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
      <label className="grid gap-1 text-sm">Initial password<input className="rounded-lg border p-2" type="password" minLength="12" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /><span>12–72 UTF-8 bytes. Share the initial credentials through a secure channel.</span></label>
      <button className="primary-link justify-center" disabled={busy}>{busy ? 'Creating…' : 'Create technician'}</button>
    </form>
    <h2 className="mb-3 text-lg font-semibold">Active technicians</h2><section className="grid gap-3">{technicians.map((person) => <article className="info-card rounded-xl p-4" key={person.id}><strong>{person.name}</strong><p>{person.email}</p></article>)}</section>
  </AdminShell>
}
