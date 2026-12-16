import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { connectDatabase } from './database.js'
import { validateRequiredSecrets } from './security/config.js'

dotenv.config()
validateRequiredSecrets()

const { app } = await import('./app.js')
const port = Number(process.env.PORT) || 3000
const mongoUri = process.env.MONGODB_URI

const server = app.listen(port, () => {
  console.log(`LabFix API listening on port ${port}`)
})

if (!mongoUri) {
  console.warn('MONGODB_URI is not set; LabFix API is running in degraded mode.')
} else {
  void connectDatabase(mongoUri).then((result) => {
    if (!result.connected) {
      console.error(`MongoDB unavailable after ${result.attempts} initial attempts; API remains available in degraded mode (${result.error?.name || 'connection error'}).`)
    }
  })
}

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
