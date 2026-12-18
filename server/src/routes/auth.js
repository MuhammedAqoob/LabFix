import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import rateLimit from 'express-rate-limit'
import { User } from '../models/user.js'
import { requireDatabase } from '../middleware/database-availability.js'
import { authenticate } from '../middleware/authentication.js'
import { authCookieName, cookieOptions, csrfCookieName, legacyAuthCookieNames } from '../security/session-cookie.js'
import { issueCsrfToken } from '../security/csrf.js'
import { signAuthToken } from '../security/jwt.js'
import { hashPassword, verifyPassword } from '../security/passwords.js'
import { normalizeEmail, rejectUnknownFields, validateEmail, validateName, validatePassword } from '../security/validation.js'
import { failedCredentialLimitReached, loginIpLimiter, prepareLoginCredentials, recordFailedCredential, resetFailedCredentialCounter } from '../middleware/login-rate-limits.js'

export const authRouter = Router()
const registrationLimits = {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', code: 'rate_limited', message: 'Too many attempts; try again later' },
}
const registrationLimiter = rateLimit(registrationLimits)
const dummyPasswordHash = await hashPassword(randomBytes(32).toString('base64url'))

function issueCsrfCookie(response) {
  const { token, expiresAt } = issueCsrfToken()
  response.cookie(csrfCookieName, token, cookieOptions('csrf'))
  return { csrfToken: token, csrfExpiresAt: expiresAt }
}

function safeUser(user) {
  return { id: String(user._id), name: user.name, email: user.email, role: user.role }
}

function legacyDisplayName(email) {
  const name = email.split('@')[0].replace(/[._-]+/g, ' ').trim()
  const trimmed = [...name].slice(0, 100).join('')
  return [...trimmed].length >= 2 ? trimmed : 'LabFix User'
}

async function findUserByEmail(email) {
  const exact = await User.findOne({ email }).select('+passwordHash +active')
  if (exact) return exact
  const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return User.findOne({ email: { $regex: `^${escapedEmail}$`, $options: 'i' } }).select('+passwordHash +active')
}

async function createAuthResponse(user, response, status = 200) {
  const jwt = await signAuthToken(user._id)
  const csrf = issueCsrfCookie(response)
  response.cookie(authCookieName, jwt, cookieOptions('auth'))
  return response.status(status).json({ user: safeUser(user), ...csrf })
}

authRouter.get('/csrf', (_request, response) => {
  response.json(issueCsrfCookie(response))
})

authRouter.post('/register', registrationLimiter, requireDatabase, async (request, response, next) => {
  try {
    const body = request.body
    if (!rejectUnknownFields(body, ['name', 'email', 'password'])) {
      return response.status(400).json({ status: 'error', code: 'invalid_registration_fields', message: 'Registration accepts only name, email, and password' })
    }
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const email = typeof body.email === 'string' ? normalizeEmail(body.email) : ''
    const password = body.password
    if (!validateName(name) || !validateEmail(email) || !validatePassword(password)) {
      return response.status(400).json({ status: 'error', code: 'invalid_registration', message: 'Provide a valid name, email, and password of 12 to 72 UTF-8 bytes' })
    }
    if (await findUserByEmail(email)) {
      return response.status(409).json({ status: 'error', code: 'email_unavailable', message: 'An account with that email already exists' })
    }

    const passwordHash = await hashPassword(password)
    const user = await User.create({ name, email, passwordHash, role: 'student', isActive: true })
    return await createAuthResponse(user, response, 201)
  } catch (error) {
    if (error.code === 11000) return response.status(409).json({ status: 'error', code: 'email_unavailable', message: 'An account with that email already exists' })
    return next(error)
  }
})

authRouter.post('/login', loginIpLimiter, prepareLoginCredentials, requireDatabase, async (request, response, next) => {
  try {
    const { email, password } = request.loginCredentials

    const user = await findUserByEmail(email)
    const passwordMatches = await verifyPassword(password, user?.passwordHash || dummyPasswordHash)
    if (!user || !passwordMatches) {
      if (failedCredentialLimitReached(request)) {
        return response.status(429).json({ status: 'error', code: 'rate_limited', message: 'Too many failed sign-in attempts; try again later' })
      }
      recordFailedCredential(request)
      return response.status(401).json({ status: 'error', code: 'invalid_credentials', message: 'Invalid email or password' })
    }
    if (user.isActive === false || user.active === false) {
      return response.status(401).json({ status: 'error', code: 'invalid_credentials', message: 'Invalid email or password' })
    }

    if (user.email !== email) {
      const collision = await User.findOne({ email }).select('_id')
      if (collision && !collision._id.equals(user._id)) {
        return response.status(409).json({ status: 'error', code: 'account_migration_required', message: 'Account requires administrator review' })
      }
      user.email = email
    }
    if (!user.name) user.name = legacyDisplayName(email)
    if (user.role === 'user') user.role = 'student'
    user.isActive = true
    user.markModified('isActive')
    if (!user.passwordHash.startsWith('$2')) user.passwordHash = await hashPassword(password)
    if (user.isModified()) await user.save()

    const authResponse = await createAuthResponse(user, response)
    resetFailedCredentialCounter(request)
    return authResponse
  } catch (error) {
    return next(error)
  }
})

authRouter.post('/logout', (_request, response) => {
  response.clearCookie(authCookieName, { ...cookieOptions('auth'), maxAge: undefined })
  response.clearCookie(csrfCookieName, { ...cookieOptions('csrf'), maxAge: undefined })
  const legacyOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' }
  for (const name of legacyAuthCookieNames) response.clearCookie(name, legacyOptions)
  return response.status(204).end()
})

authRouter.get('/me', requireDatabase, authenticate, (request, response) => {
  response.json({ user: safeUser(request.auth.user) })
})
