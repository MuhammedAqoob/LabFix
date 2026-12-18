import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx'
import { useAuth } from '../auth/AuthProvider.jsx'
import { TechnicianAssignedWorkPage, TechnicianComplaintPage, TechnicianDashboardPage } from './TechnicianPages.jsx'

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: vi.fn() }))

const baseComplaint = {
  id: 'abcdef0123456789abcdef01', title: 'Projector image flickers', description: 'The projector image flickers after running for several minutes.',
  category: 'projector_av', location: { building: 'Science', roomOrLab: 'Lab 8' }, priority: 'high', status: 'assigned',
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', review: { decision: 'approved', reviewedAt: '2026-01-01T00:01:00Z' },
  resolution: null, activities: [{ type: 'assignment', actor: { name: 'Admin', role: 'admin' }, timestamp: '2026-01-01T00:01:00Z', metadata: { technician: { name: 'Technician', role: 'technician' } } }],
}
let apiRequest
let currentComplaint

afterEach(() => cleanup())

beforeEach(() => {
  currentComplaint = structuredClone(baseComplaint)
  apiRequest = vi.fn(async (path, options = {}) => {
    if (path.startsWith('/technician/complaints?page=1&pageSize=')) return { complaints: [currentComplaint], pagination: { page: 1, pageSize: Number(path.split('pageSize=')[1]), total: 1, pages: 1 }, summary: { total: 1, byStatus: { assigned: 1 } } }
    if (path === `/technician/complaints/${currentComplaint.id}` && !options.method) return { complaint: currentComplaint }
    if (path.endsWith('/start')) {
      currentComplaint = { ...currentComplaint, status: 'in_progress', activities: [...currentComplaint.activities, { type: 'work_started', actor: { name: 'Technician', role: 'technician' }, timestamp: '2026-01-01T01:00:00Z', message: 'Technician started work.' }] }
      return { complaint: currentComplaint }
    }
    if (path.endsWith('/notes')) {
      currentComplaint = { ...currentComplaint, activities: [...currentComplaint.activities, { type: 'repair_note_added', actor: { name: 'Technician', role: 'technician' }, timestamp: '2026-01-01T02:00:00Z', message: options.body.note }] }
      return { complaint: currentComplaint }
    }
    if (path.endsWith('/resolve')) {
      currentComplaint = { ...currentComplaint, status: 'resolved', resolution: { summary: options.body.summary, resolvedAt: '2026-01-01T03:00:00Z', resolvedBy: { name: 'Technician', role: 'technician' } }, activities: [...currentComplaint.activities, { type: 'resolution', actor: { name: 'Technician', role: 'technician' }, timestamp: '2026-01-01T03:00:00Z', message: options.body.summary }] }
      return { complaint: currentComplaint }
    }
    throw new Error(`Unexpected API request: ${path}`)
  })
  useAuth.mockReturnValue({ user: { id: 'technician-id', name: 'Technician', role: 'technician' }, logout: vi.fn(), requestWithCsrf: apiRequest })
})

describe('technician pages', () => {
  it('shows dashboard counts and a short recently updated list', async () => {
    render(<MemoryRouter initialEntries={['/technician/dashboard']}><Routes><Route path="/technician/dashboard" element={<TechnicianDashboardPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('Projector image flickers')).toBeTruthy()
    expect(screen.getAllByText('Assigned').length).toBeGreaterThan(0)
    expect(apiRequest).toHaveBeenCalledWith('/technician/complaints?page=1&pageSize=5')
    expect(screen.getByRole('link', { name: 'View assigned work' })).toBeTruthy()
  })

  it('provides the complete assigned-work queue separately from the dashboard', async () => {
    render(<MemoryRouter initialEntries={['/technician']}><Routes><Route path="/technician" element={<TechnicianAssignedWorkPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('Projector image flickers')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Work filters' })).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith('/technician/complaints?page=1&pageSize=10')
  })

  it('starts work, appends notes, then confirms and submits resolution', async () => {
    render(<MemoryRouter initialEntries={[`/technician/complaints/${baseComplaint.id}`]}><Routes><Route path="/technician/complaints/:id" element={<TechnicianComplaintPage />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Projector image flickers' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start work' }))
    expect(await screen.findByText('Work started.')).toBeTruthy()

    const noteField = screen.getByLabelText('Repair/progress note')
    fireEvent.change(noteField, { target: { value: 'Reseated and inspected the display cable.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add repair note' }))
    expect(await screen.findByText('Repair note added.')).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(`/technician/complaints/${baseComplaint.id}/notes`, { method: 'POST', body: { note: 'Reseated and inspected the display cable.' } })
    await waitFor(() => expect(screen.getByLabelText('Repair/progress note').value).toBe(''))

    const summary = 'Replaced the cable and confirmed stable projector output.'
    fireEvent.click(screen.getByRole('button', { name: 'Resolve Complaint' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review resolution' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Enter a resolution summary of 5 to 2000 characters.')
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: summary } })
    fireEvent.click(screen.getByRole('button', { name: 'Review resolution' }))
    expect(screen.getByText(/This will mark the complaint resolved/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm resolution' }))
    expect(await screen.findByText('Complaint resolved.')).toBeTruthy()
    expect(screen.getByText('This complaint is complete. Repair history is read-only.')).toBeTruthy()
    expect(apiRequest).toHaveBeenCalledWith(`/technician/complaints/${baseComplaint.id}/resolve`, { method: 'POST', body: { summary } })
  })

  it('disables resolution confirmation while the request is pending', async () => {
    const originalRequest = apiRequest
    apiRequest = vi.fn((path, options) => path.endsWith('/resolve') ? new Promise(() => {}) : originalRequest(path, options))
    useAuth.mockReturnValue({ user: { id: 'technician-id', name: 'Technician', role: 'technician' }, logout: vi.fn(), requestWithCsrf: apiRequest })
    render(<MemoryRouter initialEntries={[`/technician/complaints/${baseComplaint.id}`]}><Routes><Route path="/technician/complaints/:id" element={<TechnicianComplaintPage />} /></Routes></MemoryRouter>)
    await screen.findByRole('heading', { name: 'Projector image flickers' })
    fireEvent.click(screen.getByRole('button', { name: 'Start work' }))
    await screen.findByText('Work started.')
    fireEvent.click(screen.getByRole('button', { name: 'Resolve Complaint' }))
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'Replaced the cable and verified the output.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review resolution' }))
    const confirm = screen.getByRole('button', { name: 'Confirm resolution' })
    fireEvent.click(confirm)
    expect(confirm.disabled).toBe(true)
    fireEvent.click(confirm)
    expect(apiRequest.mock.calls.filter(([path]) => path.endsWith('/resolve'))).toHaveLength(1)
  })

  it('blocks students and admins from technician pages in frontend routing', () => {
    for (const role of ['student', 'admin']) {
      useAuth.mockReturnValue({ status: 'authenticated', user: { role } })
      const view = render(<MemoryRouter initialEntries={['/technician']}><ProtectedRoute roles={['technician']}><TechnicianDashboardPage /></ProtectedRoute></MemoryRouter>)
      expect(screen.getByText('You do not have access to this page')).toBeTruthy()
      view.unmount()
    }
  })
})
