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
  createdAt: '2026-01-01T00:00:00Z', activities: [{ type: 'submission', actorId: 'student-id', timestamp: '2026-01-01T00:00:00Z' }],
}
const directoryUsers = [
  { id: 'user-student', name: 'Directory Student', email: 'directory.student@example.test', role: 'student', isActive: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'user-tech', name: 'Directory Technician', email: 'directory.tech@example.test', role: 'technician', isActive: false, createdAt: '2025-12-01T00:00:00Z' },
]
let apiRequest

afterEach(() => cleanup())

function renderRoute(path, element) {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/admin" element={element} /><Route path="/admin/complaints" element={element} /><Route path="/admin/complaints/:id" element={element} /></Routes></MemoryRouter>)
}

beforeEach(() => {
  apiRequest = vi.fn(async (path, options = {}) => {
    if (path.startsWith('/admin/users?')) {
      const query = new URLSearchParams(path.split('?')[1])
      const users = query.get('status') === 'inactive' ? [] : directoryUsers.filter((user) => !query.get('role') || user.role === query.get('role'))
      return { users, pagination: { page: Number(query.get('page') || 1), pageSize: 20, total: users.length ? 21 : 0, pages: users.length ? 2 : 0 } }
    }
    if (path.startsWith('/admin/complaints?')) return { complaints: [complaint], pagination: { page: 1, pageSize: 20, total: 1, pages: 1 }, summary: { total: 1, pendingReview: 1, approvedUnassigned: 0, assigned: 0, inProgress: 0, byStatus: { pending_review: 1 } } }
    if (path === '/admin/technicians') return { technicians: [] }
    if (path.endsWith(`/${complaint.id}`)) return { complaint }
    if (path.endsWith('/decision')) return { complaint: { ...complaint, status: 'approved', activities: [...complaint.activities, { type: 'approval', actorId: 'admin-id', timestamp: '2026-01-01T01:00:00Z' }] } }
    return { complaint }
  })
  useAuth.mockReturnValue({ user: { id: 'admin-id', name: 'Admin', role: 'admin' }, logout: vi.fn(), requestWithCsrf: apiRequest })
})

describe('admin pages', () => {
  it('shows summary counts and recent complaints', async () => {
    renderRoute('/admin', <AdminDashboardPage />)
    expect(await screen.findByText('Pending review')).toBeTruthy()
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
