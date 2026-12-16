import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { authRequest } from '../services/auth-api.js'

const AuthContext = createContext(null)
const renewBeforeMs = 30 * 1000

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const [csrfToken, setCsrfToken] = useState('')
  const [csrfExpiresAt, setCsrfExpiresAt] = useState(0)
  const [error, setError] = useState('')
  const initialCsrf = useRef(null)

  const refreshCsrf = useCallback(async () => {
    const result = await authRequest('/csrf')
    setCsrfToken(result.csrfToken)
    setCsrfExpiresAt(result.csrfExpiresAt)
    return result.csrfToken
  }, [])

  const freshCsrf = useCallback(async () => {
    if (!csrfToken || Date.now() + renewBeforeMs >= csrfExpiresAt) return refreshCsrf()
    return csrfToken
  }, [csrfExpiresAt, csrfToken, refreshCsrf])

  useEffect(() => {
    let active = true
    async function restore() {
      try {
        if (!initialCsrf.current) initialCsrf.current = refreshCsrf()
        await initialCsrf.current
        const result = await authRequest('/me')
        if (active) {
          setUser(result.user)
          setStatus('authenticated')
        }
      } catch (error) {
        if (active) {
          setUser(null)
          setStatus('anonymous')
          setError(error.status === 401 ? '' : error.message || 'Could not restore your account session.')
        }
      }
    }
    restore()
    return () => { active = false }
  }, [refreshCsrf])

  const login = useCallback(async (credentials) => {
    setError('')
    const token = await freshCsrf()
    const result = await authRequest('/login', { method: 'POST', body: credentials, csrfToken: token })
    setCsrfToken(result.csrfToken)
    setCsrfExpiresAt(result.csrfExpiresAt)
    setUser(result.user)
    setStatus('authenticated')
    return result.user
  }, [freshCsrf])

  const register = useCallback(async (details) => {
    setError('')
    const token = await freshCsrf()
    const result = await authRequest('/register', { method: 'POST', body: details, csrfToken: token })
    setCsrfToken(result.csrfToken)
    setCsrfExpiresAt(result.csrfExpiresAt)
    setUser(result.user)
    setStatus('authenticated')
    return result.user
  }, [freshCsrf])

  const logout = useCallback(async () => {
    setError('')
    const token = await freshCsrf()
    await authRequest('/logout', { method: 'POST', csrfToken: token })
    setUser(null)
    setCsrfToken('')
    setCsrfExpiresAt(0)
    setStatus('anonymous')
  }, [freshCsrf])

  const value = useMemo(() => ({ user, status, error, login, register, logout }), [user, status, error, login, register, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
