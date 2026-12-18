import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './AuthProvider.jsx'
import { ProtectedRoute } from './ProtectedRoute.jsx'
import { LoginPage, RegisterPage, AccountPage } from '../pages/AuthPages.jsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function testApp(path) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/account" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
          <Route path="/student" element={<ProtectedRoute roles={['student']}><AccountPage /></ProtectedRoute>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  )
}

const student = { id: 'student-id', name: 'Test Student', email: 'student@example.test', role: 'student' }

describe('authentication frontend', () => {
  it('protects account routes and restores an existing account after refresh', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-init', csrfExpiresAt: Date.now() + 900_000 }))
      .mockResolvedValueOnce(jsonResponse({ user: student })))

    render(testApp('/account'))
    expect(await screen.findByText('student@example.test')).toBeTruthy()
    expect(screen.getByText('student')).toBeTruthy()
    expect(fetch.mock.calls.every(([, options]) => options.credentials === 'include')).toBe(true)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('redirects anonymous account requests to login', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-init', csrfExpiresAt: Date.now() + 900_000 }))
      .mockResolvedValueOnce(jsonResponse({ code: 'authentication_required', message: 'Authentication required' }, 401)))

    render(testApp('/account'))
    expect(await screen.findByRole('heading', { name: 'Sign in to LabFix' })).toBeTruthy()
  })

  it('renews an expiring CSRF token before login and submits it in the header', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-old', csrfExpiresAt: Date.now() + 500 }))
      .mockResolvedValueOnce(jsonResponse({ code: 'authentication_required', message: 'Authentication required' }, 401))
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-fresh', csrfExpiresAt: Date.now() + 900_000 }))
      .mockResolvedValueOnce(jsonResponse({ user: student, csrfToken: 'csrf-rotated', csrfExpiresAt: Date.now() + 900_000 }))
    vi.stubGlobal('fetch', fetchMock)

    render(testApp('/login'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' }).disabled).toBe(false))
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: student.email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText(student.email)).toBeTruthy()
    const loginCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/auth/login'))
    expect(loginCall[1].credentials).toBe('include')
    expect(loginCall[1].headers['X-CSRF-Token']).toBe('csrf-fresh')
    expect(JSON.parse(loginCall[1].body)).toEqual({ email: student.email, password: 'long-enough-password' })
  })

  it('registers a student with only name, email and password', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-init', csrfExpiresAt: Date.now() + 900_000 }))
      .mockResolvedValueOnce(jsonResponse({ code: 'authentication_required', message: 'Authentication required' }, 401))
      .mockResolvedValueOnce(jsonResponse({ user: student, csrfToken: 'csrf-rotated', csrfExpiresAt: Date.now() + 900_000 }, 201))
    vi.stubGlobal('fetch', fetchMock)

    render(testApp('/register'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create account' }).disabled).toBe(false))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: student.name } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: student.email } })
    fireEvent.change(screen.getByLabelText('Password (12–72 UTF-8 bytes)'), { target: { value: 'long-enough-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText(student.email)).toBeTruthy()
    const registerCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/auth/register'))
    expect(registerCall[1].headers['X-CSRF-Token']).toBe('csrf-init')
    expect(JSON.parse(registerCall[1].body)).toEqual({ name: student.name, email: student.email, password: 'long-enough-password' })
  })

  it('logs out, sends CSRF header and returns to the login route', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: 'csrf-init', csrfExpiresAt: Date.now() + 900_000 }))
      .mockResolvedValueOnce(jsonResponse({ user: student }))
      .mockResolvedValueOnce({ ok: true, status: 204 })
    vi.stubGlobal('fetch', fetchMock)

    render(testApp('/account'))
    await screen.findByRole('heading', { name: 'Your LabFix account' })
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to LabFix' })).toBeTruthy()
    const logoutCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/auth/logout'))
    expect(logoutCall[1].credentials).toBe('include')
    expect(logoutCall[1].headers['X-CSRF-Token']).toBe('csrf-init')
  })
})
