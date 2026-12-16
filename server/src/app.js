import cors from 'cors'
import express from 'express'
import { healthRouter } from './routes/health.js'

export const app = express()

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }))
app.use(express.json())
app.use('/api/v1/health', healthRouter)

app.use((_request, response) => {
  response.status(404).json({ status: 'error', message: 'Route not found' })
})

app.use((error, _request, response, _next) => {
  console.error('Unhandled API error:', error)
  response.status(500).json({ status: 'error', message: 'Internal server error' })
})
