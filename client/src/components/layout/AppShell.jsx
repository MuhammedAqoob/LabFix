import { useEffect, useRef, useState } from 'react'
import { Activity, ClipboardList, FlaskConical, LayoutDashboard, PlusCircle, Users, Wrench, X } from 'lucide-react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider.jsx'

const navigation = {
  student: [
    { label: 'Dashboard', to: '/student', Icon: LayoutDashboard, end: true },
    { label: 'My Complaints', to: '/student/complaints', Icon: ClipboardList, end: true },
    { label: 'Submit Complaint', to: '/student/complaints/new', Icon: PlusCircle },
  ],
  admin: [
    { label: 'Dashboard', to: '/admin', Icon: LayoutDashboard, end: true },
    { label: 'Complaints', to: '/admin/complaints', Icon: ClipboardList },
    { label: 'Technicians', to: '/admin/technicians', Icon: Wrench },
    { label: 'Users', to: '/admin/users', Icon: Users },
  ],
  technician: [
    { label: 'Dashboard', to: '/technician/dashboard', Icon: LayoutDashboard, end: true },
    { label: 'Assigned Work', to: '/technician', Icon: Wrench, end: true },
  ],
}

const roleName = (role) => ({ student: 'Student', technician: 'Technician', admin: 'Administrator' }[role] || 'Account')

function greeting() {
  const hour = new Date().getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

function NavigationItems({ items, onNavigate }) {
  return <nav aria-label="Main navigation" className="grid gap-1">
    {items.map(({ label, to, Icon, end }) => <NavLink key={label} to={to} end={end} onClick={onNavigate} className={({ isActive }) => `app-nav-link ${isActive ? 'app-nav-link-active' : ''}`}>
      <Icon size={18} aria-hidden="true" /><span>{label}</span>
    </NavLink>)}
  </nav>
}

export function AppShell({ title, children, wide = false }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const menuButton = useRef(null)
  const closeButton = useRef(null)
  const mobileDialog = useRef(null)
  const drawerWasOpen = useRef(false)
  const roleNavigation = navigation[user?.role] || []
  const dashboardPath = user?.role === 'student' ? '/student' : user?.role === 'admin' ? '/admin' : '/technician/dashboard'
  const isDashboard = location.pathname === dashboardPath

  useEffect(() => {
    if (!mobileOpen) {
      if (drawerWasOpen.current) menuButton.current?.focus()
      drawerWasOpen.current = false
      return undefined
    }
    drawerWasOpen.current = true
    closeButton.current?.focus()
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setMobileOpen(false)
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [mobileOpen])

  async function signOut() {
    setSigningOut(true)
    setSignOutError('')
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      setSignOutError(error.message || 'Could not sign out. Please try again.')
    } finally {
      setSigningOut(false)
    }
  }

  function closeMobile() {
    if (!mobileOpen) return
    setMobileOpen(false)
  }

  function keepFocusInDrawer(event) {
    if (event.key !== 'Tab') return
    const focusable = [...(mobileDialog.current?.querySelectorAll('a[href], button:not(:disabled)') || [])]
    const first = focusable[0]
    const last = focusable.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  const sidebar = <>
    <Link className="brand app-sidebar-brand" to={dashboardPath} aria-label="LabFix dashboard">
      <span className="brand-mark"><FlaskConical size={20} /></span><span>Lab<span className="brand-accent">Fix</span></span>
    </Link>
    <div className="app-sidebar-label">WORKSPACE</div>
    <NavigationItems items={roleNavigation} onNavigate={closeMobile} />
    <div className="app-sidebar-bottom"><Activity size={17} aria-hidden="true" /><span>LabFix service desk</span></div>
  </>

  return <div className="app-frame">
    <aside className="app-sidebar app-sidebar-desktop" aria-label="Application sidebar" aria-hidden={mobileOpen}>{sidebar}</aside>
    {mobileOpen && <div ref={mobileDialog} className="app-mobile-layer" role="dialog" aria-modal="true" aria-label="Main navigation" onKeyDown={keepFocusInDrawer}>
      <button className="app-mobile-scrim" type="button" aria-label="Close navigation backdrop" onClick={closeMobile} />
      <aside id="mobile-navigation" className="app-sidebar app-sidebar-mobile" aria-label="Mobile application navigation">
        <button ref={closeButton} className="app-mobile-close" type="button" aria-label="Close navigation menu" onClick={closeMobile}><X size={20} /></button>
        {sidebar}
      </aside>
    </div>}
    <div className="app-main-column" aria-hidden={mobileOpen} inert={mobileOpen}>
      <header className="app-topbar">
        <Link to={dashboardPath} className="brand app-topbar-brand" aria-label="LabFix dashboard"><span className="brand-mark"><FlaskConical size={18} /></span><span>Lab<span className="brand-accent">Fix</span></span></Link>
        <button ref={menuButton} className="app-menu-button" type="button" aria-label="Open navigation menu" aria-expanded={mobileOpen} aria-controls="mobile-navigation" onClick={() => setMobileOpen(true)}>Menu</button>
        <div className="app-topbar-title">{title}</div>
        <div className="app-topbar-spacer" />
        <Link to="/account" className="app-profile-link" aria-label="Account settings"><span className="app-avatar" aria-hidden="true">{user?.name?.trim()?.slice(0, 1)?.toUpperCase() || 'U'}</span><span className="app-profile-copy"><strong>{user?.name}</strong><small>{roleName(user?.role)}</small></span></Link>
        <button className="app-signout" type="button" onClick={signOut} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
        {signOutError && <p className="app-signout-error" role="alert">{signOutError}</p>}
      </header>
      <main className={`app-content ${wide ? 'app-content-wide' : ''}`}>
        {isDashboard && <p className="app-greeting">{greeting()}, {user?.name}</p>}
        <h1 className="app-page-title">{title}</h1>
        {children}
      </main>
    </div>
  </div>
}
