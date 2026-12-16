import { User } from '../models/user.js'
import { authCookieName, readCookie } from '../security/session-cookie.js'
import { verifyAuthToken } from '../security/jwt.js'
import { isDatabaseError } from '../database.js'

export async function authenticate(request, response, next) {
  const token = readCookie(request, authCookieName)
  if (!token) return response.status(401).json({ status: 'error', code: 'authentication_required', message: 'Authentication required' })

  try {
    const payload = await verifyAuthToken(token)
    const user = await User.findById(payload.sub).select('_id name email role isActive +active')
    if (!user || user.isActive === false || user.active === false) {
      return response.status(401).json({ status: 'error', code: 'account_unavailable', message: 'Account unavailable' })
    }
    if (user.role === 'user') user.role = 'student'
    request.auth = { user }
    return next()
  } catch (error) {
    if (isDatabaseError(error)) {
      return response.status(503).json({ status: 'error', code: 'database_unavailable', message: 'Database unavailable' })
    }
    return response.status(401).json({ status: 'error', code: 'authentication_required', message: 'Authentication required' })
  }
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.auth) return response.status(401).json({ status: 'error', code: 'authentication_required', message: 'Authentication required' })
    if (!roles.includes(request.auth.user.role)) return response.status(403).json({ status: 'error', code: 'forbidden', message: 'Forbidden' })
    return next()
  }
}
