import { Router } from 'express'
import mongoose from 'mongoose'
import { isDatabaseConnected } from '../database.js'

export const healthRouter = Router()

healthRouter.get('/', (_request, response) => {
  const databaseStatus = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnected',
  }[mongoose.connection.readyState] ?? 'disconnected'

  response.json({
    process: { status: 'available' },
    database: { status: databaseStatus },
    health: isDatabaseConnected() ? 'healthy' : 'degraded',
  })
})
