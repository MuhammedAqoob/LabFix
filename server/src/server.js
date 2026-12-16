import 'dotenv/config'
import mongoose from 'mongoose'
import { app } from './app.js'

const port = Number(process.env.PORT) || 3000
const mongoUri = process.env.MONGODB_URI

if (mongoUri) {
  mongoose.connect(mongoUri).catch((error) => {
    console.error('MongoDB connection failed:', error.message)
  })
} else {
  console.warn('MONGODB_URI is not set; database health will report disconnected.')
}

const server = app.listen(port, () => {
  console.log(`LabFix API listening on port ${port}`)
})

let isShuttingDown = false

async function shutdown(signal) {
  if (isShuttingDown) return
  isShuttingDown = true
  console.log(`${signal} received; closing LabFix API`)
  server.close(async () => {
    await mongoose.disconnect()
    process.exit(0)
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
