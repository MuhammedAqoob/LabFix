import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx'
import { useAuth } from '../auth/AuthProvider.jsx'
import { AdminComplaintDetailPage, AdminComplaintQueuePage, AdminDashboardPage, AdminUsersPage } from './AdminPages.jsx'

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: vi.fn() }))

const complaint = {
  id: '0123456789abcdef01234567', title: 'Projector display flickers', description: 'The display flickers after a few minutes.',
  category: 'projector_av', location: { building: 'Science', roomOrLab: 'Lab 2' }, priority: 'normal', status: 'pending_review',
  student: { id: 'student-id', name: 'Test Student', email: 'student@example.test' }, currentTechnician: null,
  createdAt: '2026-01-01T00:00:00Z', activities: [{ type: 'submission', actor: { name: 'Test Student', role: 'student' }, timestamp: '2026-01-01T00:00:00Z' }],
}
const directoryUsers = [
  { id: 'user-student', name: 'Directory Student', email: 'directory.student@example.test', role: 'student', isActive: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'user-tech', name: 'Directory Technician', email: 'directory.tech@example.test', role: 'technician', isActive: false, createdAt: '2025-12-01T00:00:00Z' },
]
let apiRequest
let complaintRecord
let assignmentError

afterEach(() => cleanup())

function renderRoute(path, element) {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/admin" element={element} /><Route path="/admin/complaints" element={element} /><Route path="/admin/complaints/:id" element={element} /></Routes></MemoryRouter>)
}

beforeEach(() => {
  complaintRecord = structuredClone(complaint)
  assignmentError = false
  apiRequest = vi.fn(async (path, options = {}) => {
    if (path.startsWith('/admin/users?')) {
      const query = new URLSearchParams(path.split('?')[1])
      const users = query.get('status') === 'inactive' ? [] : directoryUsers.filter((user) => !query.get('role') || user.role === query.get('role'))
      return { users, pagination: { page: Number(query.get('page') || 1), pageSize: 20, total: users.length ? 21 : 0, pages: users.length ? 2 : 0 } }
    }
    if (path.startsWith('/admin/complaints?')) return { complaints: [complaintRecord], pagination: { page: 1, pageSize: 20, total: 1, pages: 1 }, summary: { total: 1, pendingReview: 1, approvedUnassigned: 0, assigned: 0, inProgress: 0, byStatus: { pending_review: 1 } } }
    if (path === '/admin/technicians') return { technicians: [
      { id: 'current-tech', name: 'Current Technician', email: 'current@example.test' },
      { id: 'next-tech', name: 'Next Technician', email: 'next@example.test' },
    ] }
    if (path.endsWith(`/${complaint.id}`)) return { complaint: complaintRecord }
    if (path.endsWith('/decision')) {
      const decision = options.body.decision
      const reopening = decision.endsWith('_reopen')
      const rejected = decision.startsWith('reject')
      const type = reopening ? (rejected ? 'reopen_rejected' : 'reopen_approved') : (rejected ? 'rejection' : 'approval')
      complaintRecord = { ...complaintRecord, status: reopening ? (rejected ? 'resolved' : 'approved') : (rejected ? 'rejected' : 'approved'), currentTechnician: reopening ? null : complaintRecord.currentTechnician, review: { decision, ...(options.body.reason ? { reason: options.body.reason } : {}), reviewedAt: '2026-01-01T01:00:00Z' }, activities: [...complaintRecord.activities, { type, actor: { name: 'Admin', role: 'admin' }, timestamp: '2026-01-01T01:00:00Z', ...(options.body.reason ? { message: options.body.reason } : {}) }] }
      return { complaint: complaintRecord }
    }
    if (path.endsWith('/assignment')) {
      if (assignmentError) throw new Error('Technician assignment could not be saved.')
      if (options.body.reason && options.body.reason.length < 5) throw new Error('Reassignment reason is too short')
      const previousTechnician = complaintRecord.currentTechnician
      const nextTechnician = { id: options.body.technicianId, name: 'Next Technician', email: 'next@example.test', role: 'technician', isActive: true, assignedAt: '2026-01-01T02:00:00Z' }
      const reassigning = ['assigned', 'in_progress'].includes(complaintRecord.status)
      complaintRecord = { ...complaintRecord, status: 'assigned', currentTechnician: nextTechnician, activities: [...complaintRecord.activities, { type: reassigning ? 'reassignment' : 'assignment', actor: { name: 'Admin', role: 'admin' }, timestamp: nextTechnician.assignedAt, ...(reassigning ? { message: options.body.reason, metadata: { previousTechnician: previousTechnician ? { name: previousTechnician.name, email: previousTechnician.email } : undefined, technician: { name: nextTechnician.name, email: nextTechnician.email } } } : { metadata: { technician: { name: nextTechnician.name, email: nextTechnician.email } } }) }] }
      return { complaint: complaintRecord }
    }
    return { complaint: complaintRecord }
  })
  useAuth.mockReturnValue({ user: { id: 'admin-id', name: 'Admin', role: 'admin' }, logout: vi.fn(), requestWithCsrf: apiRequest })
})

describe('admin pages', () => {
  it('shows summary counts and recent complaints', async () => {
    renderRoute('/admin', <AdminDashboardPage />)
    expect((await screen.findAllByText('Pending review')).length).toBeGreaterThan(0)
    expect(screen.getByText('Projector display flickers')).toBeTruthy()
  })

  it('lists complaints and supports admin status filtering', async () => {
    renderRoute('/admin/complaints', <AdminComplaintQueuePage />)
    expect(await screen.findByText('Projector display flickers')).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining('/admin/complaints?'))
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'pending_review' } })
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining('status=pending_review')))
  })

  it('allows approval from the complaint details page and updates its status', async () => {
    render(<MemoryRouter initialEntries={[`/admin/complaints/${complaint.id}`]}><Routes><Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Projector display flickers' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('Complaint approved.')).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(`/admin/complaints/${complaint.id}/decision`, { method: 'POST', body: { decision: 'approve' } })
  })

  it('reviews a reopening request, requires a rejection reason, and refreshes the complete history', async () => {
    complaintRecord = { ...complaintRecord, status: 'reopen_requested', currentTechnician: null, resolution: { summary: 'Replaced the cable and tested the projector.', resolvedAt: '2026-01-01T00:20:00Z', resolvedBy: { name: 'Technician', role: 'technician' } }, activities: [
      { type: 'assignment', actor: { name: 'Admin', role: 'admin' }, timestamp: '2026-01-01T00:01:00Z', metadata: { technician: { name: 'Technician A' } } },
      { type: 'repair_note_added', actor: { name: 'Technician A', role: 'technician' }, timestamp: '2026-01-01T00:10:00Z', message: 'Re-seated the connector.' },
      { type: 'resolution', actor: { name: 'Technician A', role: 'technician' }, timestamp: '2026-01-01T00:20:00Z', message: 'Replaced the cable and tested the projector.' },
      { type: 'reopen_requested', actor: { name: 'Test Student', role: 'student' }, timestamp: '2026-01-02T00:00:00Z', message: 'The projector flickers again after the repair.' },
    ] }
    render(<MemoryRouter initialEntries={[`/admin/complaints/${complaint.id}`]}><Routes><Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('region', { name: 'Student reopening request' })).toBeTruthy()
    expect(screen.getByText('Re-seated the connector.')).toBeTruthy()
    expect(screen.getAllByText('The projector flickers again after the repair.')).toHaveLength(2)
    const reject = screen.getByRole('button', { name: 'Reject reopening' })
    expect(reject.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Reopening rejection explanation'), { target: { value: 'Issue was retested successfully.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reject reopening' }))
    expect(await screen.findByText('Reopening rejected. The complaint remains resolved.')).toBeTruthy()
    expect(screen.getByText('Reopening request rejected')).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(`/admin/complaints/${complaint.id}/decision`, { method: 'POST', body: { decision: 'reject_reopen', reason: 'Issue was retested successfully.' } })
  })

  it('approves reopening into approved/unassigned state and permits a new assignment without reassignment reason', async () => {
    complaintRecord = { ...complaintRecord, status: 'reopen_requested', currentTechnician: null, resolution: { summary: 'Original repair was completed.', resolvedAt: '2026-01-01T00:20:00Z' }, activities: [{ type: 'reopen_requested', actor: { name: 'Test Student', role: 'student' }, timestamp: '2026-01-02T00:00:00Z', message: 'The fault returned.' }] }
    render(<MemoryRouter initialEntries={[`/admin/complaints/${complaint.id}`]}><Routes><Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} /></Routes></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve reopening' }))
    expect(await screen.findByText('Reopening approved. The complaint is ready for technician assignment.')).toBeTruthy()
    const select = screen.getByLabelText('Technician')
    fireEvent.change(select, { target: { value: 'next-tech' } })
    fireEvent.click(screen.getByRole('button', { name: 'Assign technician' }))
    expect(await screen.findByText('Technician assigned.')).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(`/admin/complaints/${complaint.id}/assignment`, { method: 'PUT', body: { technicianId: 'next-tech' } })
    expect(apiRequest).not.toHaveBeenCalledWith(`/admin/complaints/${complaint.id}/assignment`, expect.objectContaining({ body: expect.objectContaining({ reason: expect.anything() }) }))
  })

  it('shows current technician and reassigns with a required reason, then reloads detail and candidates', async () => {
    complaintRecord = { ...complaintRecord, status: 'in_progress', currentTechnician: { id: 'current-tech', name: 'Current Technician', email: 'current@example.test', role: 'technician', isActive: true, assignedAt: '2026-01-01T01:00:00Z' } }
    render(<MemoryRouter initialEntries={[`/admin/complaints/${complaint.id}`]}><Routes><Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('Current Technician', { exact: true })).toBeTruthy()
    expect(screen.getByText(/Current assignment/)).toBeTruthy()
    expect(screen.getByRole('option', { name: /Next Technician/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Current Technician/ })).toBeNull()
    const submit = screen.getByRole('button', { name: 'Reassign technician' })
    expect(submit.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('New technician'), { target: { value: 'next-tech' } })
    fireEvent.change(screen.getByLabelText('Reason for reassignment'), { target: { value: 'A specialist is needed.' } })
    fireEvent.click(submit)
    expect(await screen.findByText('Technician reassigned.')).toBeTruthy()
    expect(screen.getByText(/Reassigned from Current Technician/)).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(`/admin/complaints/${complaint.id}/assignment`, { method: 'PUT', body: { technicianId: 'next-tech', reason: 'A specialist is needed.' } })
    expect(apiRequest.mock.calls.filter(([path]) => path === `/admin/complaints/${complaint.id}`).length).toBeGreaterThanOrEqual(2)
  })

  it('keeps reassignment failures visible and permits a retry', async () => {
    assignmentError = true
    complaintRecord = { ...complaintRecord, status: 'in_progress', currentTechnician: { id: 'current-tech', name: 'Current Technician', email: 'current@example.test', role: 'technician', isActive: true } }
    render(<MemoryRouter initialEntries={[`/admin/complaints/${complaint.id}`]}><Routes><Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} /></Routes></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('New technician'), { target: { value: 'next-tech' } })
    fireEvent.change(screen.getByLabelText('Reason for reassignment'), { target: { value: 'A specialist is needed.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reassign technician' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Technician assignment could not be saved.')
    expect(screen.getByRole('button', { name: 'Reassign technician' }).disabled).toBe(false)
    expect(screen.queryByText('Technician reassigned.')).toBeNull()
  })

  it('shows current technician identity in the admin complaint queue', async () => {
    complaintRecord = { ...complaintRecord, status: 'assigned', currentTechnician: { id: 'current-tech', name: 'Current Technician', email: 'current@example.test', assignedAt: '2026-01-01T01:00:00Z' } }
    renderRoute('/admin/complaints', <AdminComplaintQueuePage />)
    expect(await screen.findByText(/Assigned to/)).toBeTruthy()
    expect(screen.getByText(/current@example.test/)).toBeTruthy()
  })

  it('presents a resolved complaint review as read-only and displays repair history', async () => {
    complaintRecord = { ...complaintRecord, status: 'resolved', resolution: { summary: 'Replaced the cable and tested the projector.', resolvedAt: '2026-01-01T03:00:00Z', resolvedBy: { name: 'Current Technician', role: 'technician' } }, activities: [
      { type: 'assignment', actor: { name: 'Admin', role: 'admin' }, timestamp: '2026-01-01T01:00:00Z', metadata: { technician: { name: 'Current Technician', email: 'current@example.test' } } },
      { type: 'work_started', actor: { name: 'Current Technician', role: 'technician' }, timestamp: '2026-01-01T02:00:00Z' },
      { type: 'repair_note_added', actor: { name: 'Current Technician', role: 'technician' }, timestamp: '2026-01-01T02:30:00Z', message: 'Re-seated the connector.' },
      { type: 'resolution', actor: { name: 'Current Technician', role: 'technician' }, timestamp: '2026-01-01T03:00:00Z', message: 'Replaced the cable and tested the projector.' },
    ] }
    render(<MemoryRouter initialEntries={[`/admin/complaints/${complaint.id}`]}><Routes><Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('region', { name: 'Read-only resolution review' })).toBeTruthy()
    expect(screen.getByText(/no further approval required/i)).toBeTruthy()
    expect(screen.getByText('Re-seated the connector.')).toBeTruthy()
    expect(screen.getByText('Complaint marked resolved')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(apiRequest).not.toHaveBeenCalledWith(expect.stringMatching(/decision|assignment/), expect.anything())
    expect(screen.queryByText('admin-id')).toBeNull()
  })

  it('shows safe directory fields and applies role, search, and pagination filters', async () => {
    render(<MemoryRouter initialEntries={['/admin/users']}><Routes><Route path="/admin/users" element={<AdminUsersPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('Directory Student')).toBeTruthy()
    expect(screen.getByText('directory.student@example.test')).toBeTruthy()
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'technician' } })
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining('role=technician')))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search name or email' }), { target: { value: 'needle@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining('search=needle%40example.test')))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining('page=2')))
  })

  it('shows empty and error states in the user directory', async () => {
    render(<MemoryRouter initialEntries={['/admin/users']}><Routes><Route path="/admin/users" element={<AdminUsersPage />} /></Routes></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('Filter by account status'), { target: { value: 'inactive' } })
    expect(await screen.findByText('No users found')).toBeTruthy()
  })

  it('shows user directory request errors', async () => {
    apiRequest.mockRejectedValueOnce(new Error('Directory unavailable'))
    render(<MemoryRouter initialEntries={['/admin/users']}><Routes><Route path="/admin/users" element={<AdminUsersPage />} /></Routes></MemoryRouter>)
    expect((await screen.findByRole('alert')).textContent).toContain('Directory unavailable')
  })

  it('keeps admin pages behind the admin role gate', () => {
    useAuth.mockReturnValue({ status: 'authenticated', user: { role: 'student' } })
    render(<MemoryRouter initialEntries={['/admin']}><ProtectedRoute roles={['admin']}><AdminDashboardPage /></ProtectedRoute></MemoryRouter>)
    expect(screen.getByText('You do not have access to this page')).toBeTruthy()
  })
})
