import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider.jsx'

export function ProtectedRoute({ children, roles }) {
  const { status, user, error, retrySession } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <p className="p-8 text-center" role="status">Checking your account…</p>
  if (status === 'unavailable') return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">Account service unavailable</h1>
      <p className="mt-3" role="alert">{error || 'Your session could not be checked. Please try again.'}</p>
      <button className="primary-link mt-5" type="button" onClick={() => retrySession()}>Retry</button>
    </main>
  )
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location }} />
  if (roles && !roles.includes(user.role)) return (
    <main className="mx-auto max-w-xl p-8 text-center">
      <h1 className="text-xl font-semibold">You do not have access to this page</h1>
    </main>
  )
  return children
}
