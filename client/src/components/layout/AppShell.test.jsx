import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider.jsx'
import { AppShell } from './AppShell.jsx'

vi.mock('../../auth/AuthProvider.jsx', () => ({ useAuth: vi.fn() }))

afterEach(() => cleanup())

function renderShell(role, path) {
  useAuth.mockReturnValue({ user: { id: 'user-id', name: 'Jordan Rivera', email: 'jordan@example.test', role }, logout: vi.fn() })
  return render(<MemoryRouter initialEntries={[path]}><AppShell title="Role workspace">Example content</AppShell></MemoryRouter>)
}

describe('shared application shell', () => {
  it('shows the authenticated user, role and dashboard greeting', () => {
    renderShell('student', '/student')
    expect(screen.getByText(/Good (morning|afternoon|evening), Jordan Rivera/)).toBeTruthy()
    expect(screen.getByText('Student')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Account settings' })).toBeTruthy()
    expect(document.querySelector('.app-topbar').firstElementChild.classList.contains('app-topbar-brand')).toBe(true)
    expect(document.querySelector('.lucide-menu')).toBeNull()
  })

  it('shows only navigation for the authenticated role', () => {
    const cases = [
      ['student', '/student', ['Dashboard', 'My Complaints', 'Submit Complaint'], ['Complaints', 'Technicians', 'Users', 'Assigned Work']],
      ['admin', '/admin', ['Dashboard', 'Complaints', 'Technicians', 'Users'], ['My Complaints', 'Submit Complaint', 'Assigned Work']],
      ['technician', '/technician/dashboard', ['Dashboard', 'Assigned Work'], ['My Complaints', 'Submit Complaint', 'Complaints', 'Technicians', 'Users']],
    ]
    for (const [role, path, included, excluded] of cases) {
      const view = renderShell(role, path)
      const nav = screen.getByRole('navigation', { name: 'Main navigation' })
      for (const name of included) expect(within(nav).getByRole('link', { name })).toBeTruthy()
      for (const name of excluded) expect(within(nav).queryByRole('link', { name })).toBeNull()
      view.unmount()
    }
  })

  it('opens a keyboard accessible mobile drawer and restores focus when closed', () => {
    renderShell('technician', '/technician')
    const menu = screen.getByRole('button', { name: 'Open navigation menu' })
    menu.focus()
    fireEvent.click(menu)
    expect(screen.getByRole('dialog', { name: 'Main navigation' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close navigation menu' }) === document.activeElement).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Main navigation' })).toBeNull()
    expect(document.activeElement === menu).toBe(true)
  })
})
