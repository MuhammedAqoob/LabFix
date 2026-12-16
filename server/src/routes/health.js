import { Router } from 'express'
import mongoose from 'mongoose'

export const healthRouter = Router()

healthRouter.get('/', (_request, response) => {
  response.json({
    process: { status: 'available' },
    database: { status: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' },
  })
})
