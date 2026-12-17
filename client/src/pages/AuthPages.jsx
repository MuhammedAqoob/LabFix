import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider.jsx'

function AuthLayout({ title, children }) {
  return (
    <main className="min-h-screen px-5 py-10 sm:px-8">
      <section className="info-card mx-auto mt-12 max-w-lg rounded-2xl p-8">
        <Link className="brand" to="/">Lab<span className="brand-accent">Fix</span></Link>
        <h1 className="mt-6 text-2xl font-semibold">{title}</h1>
        {children}
      </section>
    </main>
  )
}

export function LoginPage() {
  const { login, status, user, error: restoreError } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const homeFor = (role) => role === 'student' ? '/student' : role === 'admin' ? '/admin' : '/account'
  if (status === 'authenticated') return <Navigate to={homeFor(user.role)} replace />

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const signedInUser = await login({ email, password })
      navigate(location.state?.from?.pathname || homeFor(signedInUser.role), { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Sign in to LabFix">
      <form className="mt-5 grid gap-4" onSubmit={submit}>
        <label className="grid gap-1 text-sm font-medium text-slate-700">Email
          <input className="rounded-lg border border-slate-300 px-3 py-2" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">Password
          <input className="rounded-lg border border-slate-300 px-3 py-2" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button className="primary-link justify-center" type="submit" disabled={busy || status === 'loading'}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {(error || restoreError) && <p className="mt-3 text-sm text-red-700" role="alert">{error || restoreError}</p>}
      <p className="mt-5 text-sm text-slate-600">New to LabFix? <Link to="/register">Create a student account</Link></p>
    </AuthLayout>
  )
}

export function RegisterPage() {
  const { register, status, user, error: restoreError } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (status === 'authenticated') return <Navigate to={user.role === 'student' ? '/student' : user.role === 'admin' ? '/admin' : '/account'} replace />

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await register({ name, email, password })
      navigate('/student', { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Create a student account">
      <form className="mt-5 grid gap-4" onSubmit={submit}>
        <label className="grid gap-1 text-sm font-medium text-slate-700">Name
          <input className="rounded-lg border border-slate-300 px-3 py-2" autoComplete="name" minLength="2" maxLength="100" required value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">Email
          <input className="rounded-lg border border-slate-300 px-3 py-2" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">Password (12–72 UTF-8 bytes)
          <input className="rounded-lg border border-slate-300 px-3 py-2" type="password" autoComplete="new-password" minLength="12" maxLength="72" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button className="primary-link justify-center" type="submit" disabled={busy || status === 'loading'}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      {(error || restoreError) && <p className="mt-3 text-sm text-red-700" role="alert">{error || restoreError}</p>}
      <p className="mt-5 text-sm text-slate-600">Already registered? <Link to="/login">Sign in</Link></p>
    </AuthLayout>
  )
}

export function AccountPage() {
  const { user, logout } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function signOut() {
    setBusy(true)
    setError('')
    try { await logout() } catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }

  return (
    <AuthLayout title="Your LabFix account">
      <dl className="mt-5 grid gap-3 text-slate-700">
        <div><dt className="font-medium">Name</dt><dd>{user.name}</dd></div>
        <div><dt className="font-medium">Email</dt><dd>{user.email}</dd></div>
        <div><dt className="font-medium">Role</dt><dd>{user.role}</dd></div>
      </dl>
      {user.role === 'student' && <Link className="primary-link mt-6 justify-center" to="/student">View my complaints</Link>}
      <button className="primary-link mt-6 justify-center" type="button" onClick={signOut} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button>
      {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
    </AuthLayout>
  )
}
