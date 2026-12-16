import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider.jsx'

export function ProtectedRoute({ children }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <p className="p-8 text-center" role="status">Checking your account…</p>
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location }} />
  return children
}
