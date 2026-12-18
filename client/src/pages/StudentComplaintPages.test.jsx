import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthProvider.jsx'
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx'
import { NewStudentComplaintPage, StudentComplaintDetailPage, StudentDashboardPage } from './StudentComplaintPages.jsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const student = { id: 'student-id', name: 'Test Student', email: 'student@example.test', role: 'student' }
const complaint = {
  id: 'complaint-1',
  title: 'Projector image flickers',
  description: 'The projector image flickers after it has been running.',
  category: 'projector_av',
  location: { building: 'Science Building', roomOrLab: 'Lab 204' },
  priority: 'normal',
  status: 'pending_review',
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  activities: [{ type: 'submission', message: 'Complaint submitted for review.', timestamp: '2026-12-17T10:00:00.000Z' }],
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function makeFetch({ user = student, listResult, complaintResult = complaint, createResult, meResponses = [] } = {}) {
  return vi.fn(async (url, options = {}) => {
    const path = String(url)
    const method = options.method || 'GET'
    if (path.endsWith('/auth/csrf')) return jsonResponse({ csrfToken: 'csrf-test', csrfExpiresAt: Date.now() + 900_000 })
    if (path.endsWith('/auth/me')) return meResponses.shift() || jsonResponse({ user })
    if (path.includes('/complaints/mine?')) return listResult || jsonResponse({ complaints: [], pagination: { page: 1, pageSize: 5, total: 0, pages: 0 }, summary: { total: 0, byStatus: {} } })
    if (path.endsWith('/complaints') && method === 'POST') return createResult || jsonResponse({ complaint })
    if (path.endsWith('/reopen-requests') && method === 'POST') return jsonResponse({ complaint: { ...complaintResult, status: 'reopen_requested', activities: [...(complaintResult.activities || []), { type: 'reopen_requested', actor: { name: student.name, role: 'student' }, timestamp: '2026-12-18T10:00:00.000Z', message: JSON.parse(options.body).explanation }] } })
    if (path.endsWith('/complaint-1') && method === 'GET') return jsonResponse({ complaint: complaintResult })
    if (path.endsWith('/complaint-1') && method === 'PATCH') return jsonResponse({ complaint: { ...complaint, ...JSON.parse(options.body) } })
    if (path.endsWith('/complaint-1/cancellation') && method === 'POST') return jsonResponse({ complaint: { ...complaint, status: 'cancelled' } })
    return jsonResponse({ status: 'error', code: 'not_found', message: `Unhandled test request: ${method} ${path}` }, 404)
  })
}

function testApp(path, user = student) {
  return <MemoryRouter initialEntries={[path]}>
    <AuthProvider>
      <Routes>
        <Route path="/student" element={<ProtectedRoute roles={['student']}><StudentDashboardPage /></ProtectedRoute>} />
        <Route path="/student/complaints/new" element={<ProtectedRoute roles={['student']}><NewStudentComplaintPage /></ProtectedRoute>} />
        <Route path="/student/complaints/:id" element={<ProtectedRoute roles={['student']}><StudentComplaintDetailPage /></ProtectedRoute>} />
        <Route path="*" element={<p>Not found</p>} />
      </Routes>
    </AuthProvider>
  </MemoryRouter>
}

describe('student complaint pages', () => {
  it('shows loading and empty states for the student dashboard', async () => {
    let resolveMe
    const fetchMock = makeFetch({ meResponses: [new Promise((resolve) => { resolveMe = resolve })] })
    vi.stubGlobal('fetch', fetchMock)
    render(testApp('/student'))
    expect(await screen.findByText('Checking your account…')).toBeTruthy()
    resolveMe(jsonResponse({ user: student }))
    expect(await screen.findByText('No complaints yet')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Submit a complaint' })).toBeTruthy()
  })

  it('shows a temporary unavailable state and restores the session on retry', async () => {
    const fetchMock = makeFetch({ meResponses: [
      jsonResponse({ status: 'error', code: 'database_unavailable', message: 'Database unavailable' }, 503),
      jsonResponse({ user: student }),
    ] })
    vi.stubGlobal('fetch', fetchMock)
    render(testApp('/student'))
    expect(await screen.findByRole('heading', { name: 'Account service unavailable' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Database unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No complaints yet')).toBeTruthy()
  })

  it('validates the form and submits only complaint details with credentials and CSRF', async () => {
    const fetchMock = makeFetch({ createResult: jsonResponse({ complaint: { ...complaint, id: 'complaint-1' } }, 201) })
    vi.stubGlobal('fetch', fetchMock)
    render(testApp('/student/complaints/new'))

    fireEvent.click(await screen.findByRole('button', { name: 'Submit complaint' }))
    expect(await screen.findByText('Title must contain 5 to 120 characters.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Projector image flickers' } })
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'The projector image flickers after several minutes.' } })
    fireEvent.change(screen.getByLabelText(/Building/), { target: { value: 'Science Building' } })
    fireEvent.change(screen.getByLabelText(/Room or lab/), { target: { value: 'Lab 204' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit complaint' }))

    expect(await screen.findByRole('heading', { name: 'Complaint details' })).toBeTruthy()
    const createCall = fetchMock.mock.calls.find(([url, options]) => String(url).endsWith('/complaints') && options.method === 'POST')
    expect(createCall[1].credentials).toBe('include')
    expect(createCall[1].headers['X-CSRF-Token']).toBe('csrf-test')
    expect(JSON.parse(createCall[1].body)).toEqual({
      title: 'Projector image flickers',
      description: 'The projector image flickers after several minutes.',
      category: 'hardware',
      location: { building: 'Science Building', roomOrLab: 'Lab 204' },
    })
  })

  it('shows API failures without losing the dashboard context', async () => {
    vi.stubGlobal('fetch', makeFetch({ listResult: jsonResponse({ status: 'error', code: 'database_unavailable', message: 'Database unavailable' }, 503) }))
    render(testApp('/student'))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Database unavailable Retry')
  })

  it('blocks non-students from student complaint routes', async () => {
    const fetchMock = makeFetch({ user: { ...student, role: 'admin' } })
    vi.stubGlobal('fetch', fetchMock)
    render(testApp('/student', { ...student, role: 'admin' }))
    expect(await screen.findByRole('heading', { name: 'You do not have access to this page' })).toBeTruthy()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/complaints/mine'))).toBe(false)
  })

  it('shows edit and cancel only while pending review', async () => {
    vi.stubGlobal('fetch', makeFetch())
    render(testApp('/student/complaints/complaint-1'))
    expect(await screen.findByRole('button', { name: 'Edit complaint' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel complaint' })).toBeTruthy()

    cleanup()
    vi.stubGlobal('fetch', makeFetch({ complaintResult: { ...complaint, status: 'approved' } }))
    render(testApp('/student/complaints/complaint-1'))
    await screen.findByRole('heading', { name: 'Complaint details' })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit complaint' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Cancel complaint' })).toBeNull()
  })

  it('lets a student request reopening only for resolved complaints and preserves the explanation on failure', async () => {
    const resolved = { ...complaint, status: 'resolved', resolution: { summary: 'Replaced the cable and verified the projector.', resolvedAt: '2026-12-17T11:00:00.000Z', resolvedBy: { name: 'Technician', role: 'technician' } } }
    const fetchMock = makeFetch({ complaintResult: resolved })
    vi.stubGlobal('fetch', fetchMock)
    render(testApp('/student/complaints/complaint-1'))
    await screen.findByRole('heading', { name: 'Complaint details' })
    fireEvent.click(await screen.findByRole('button', { name: 'Request Reopening' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send to admin review' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Explain why the issue is still faulty in 5 to 1000 characters.')

    const explanation = 'The projector still flickers after running for several minutes.'
    fireEvent.change(screen.getByLabelText('Why is the issue still faulty?'), { target: { value: explanation } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to admin review' }))
    expect(await screen.findByText('Your reopening request was sent to the admin review queue.')).toBeTruthy()
    expect(screen.getByText('Reopening request pending admin review.')).toBeTruthy()
    expect(screen.getByText(explanation)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Request Reopening' })).toBeNull()
    expect(fetchMock.mock.calls.some(([url, options]) => String(url).endsWith('/complaints/complaint-1/reopen-requests') && JSON.parse(options.body).explanation === explanation)).toBe(true)
  })

  it('shows a technician resolution and human-readable repair history to the student', async () => {
    const resolved = {
      ...complaint,
      status: 'resolved',
      resolution: { summary: 'Replaced the cable and verified the projector output.', resolvedAt: '2026-12-17T12:00:00Z', resolvedBy: { name: 'Tech Taylor', role: 'technician' } },
      activities: [
        { type: 'work_started', actor: { name: 'Tech Taylor', role: 'technician' }, timestamp: '2026-12-17T11:00:00Z' },
        { type: 'repair_note_added', actor: { name: 'Tech Taylor', role: 'technician' }, timestamp: '2026-12-17T11:30:00Z', message: 'Reseated the display cable.' },
        { type: 'resolution', actor: { name: 'Tech Taylor', role: 'technician' }, timestamp: '2026-12-17T12:00:00Z', message: 'Replaced the cable and verified the projector output.' },
      ],
    }
    vi.stubGlobal('fetch', makeFetch({ complaintResult: resolved }))
    render(testApp('/student/complaints/complaint-1'))
    expect((await screen.findAllByText('Replaced the cable and verified the projector output.')).length).toBeGreaterThan(0)
    expect(screen.getByText(/by Tech Taylor/)).toBeTruthy()
    expect(screen.getByText('Repair update')).toBeTruthy()
    expect(screen.getByText('Reseated the display cable.')).toBeTruthy()
    expect(screen.queryByText('repair_note_added')).toBeNull()
    expect(screen.queryByText('technician-id')).toBeNull()
  })
})
