import cors from 'cors'
import express from 'express'
import { healthRouter } from './routes/health.js'
import { authRouter } from './routes/auth.js'
import { isDatabaseError, databaseUnavailable } from './database.js'
import { protectStateChangingRequests } from './middleware/request-security.js'
import { getConfiguredClientOrigin, validateRequiredSecrets } from './security/config.js'

validateRequiredSecrets()
const clientOrigin = getConfiguredClientOrigin()

export const app = express()
app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false)

app.use(cors({
  origin: clientOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
}))
app.use(express.json())
app.use(protectStateChangingRequests)
app.use('/api/v1/health', healthRouter)
app.use('/api/v1/auth', authRouter)

app.use((_request, response) => {
  response.status(404).json({ status: 'error', message: 'Route not found' })
})

app.use((error, _request, response, _next) => {
  if (isDatabaseError(error)) return databaseUnavailable(response)
  console.error('Unhandled API error:', error.name || 'UnknownError', error.code || '')
  response.status(500).json({ status: 'error', message: 'Internal server error' })
})
