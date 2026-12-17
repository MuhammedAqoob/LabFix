import mongoose from 'mongoose'

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

export async function connectDatabase(uri, {
  connect = (connectionString, options) => mongoose.connect(connectionString, options),
  delay = wait,
  onAttemptFailure = () => {},
} = {}) {
  if (!uri) return { connected: false, skipped: true }

  let lastError
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await connect(uri, { serverSelectionTimeoutMS: 5000 })
      return { connected: true, attempts: attempt }
    } catch (error) {
      lastError = error
      onAttemptFailure(attempt, error)
      if (attempt < 3) await delay(2000 * attempt)
    }
  }
  return { connected: false, skipped: false, attempts: 3, error: lastError }
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1
}

export function databaseUnavailable(response) {
  return response.status(503).json({ status: 'error', code: 'database_unavailable', message: 'Database unavailable' })
}

export function isDatabaseError(error) {
  return Boolean(error && (
    error.name?.startsWith('Mongo') && error.code !== 11000 ||
    error.name === 'MongooseServerSelectionError' ||
    error.name === 'MongoServerSelectionError' ||
    error.name === 'MongoNetworkError' ||
    error.name === 'MongoNotConnectedError' ||
    error.name === 'MongooseError' && /buffering timed out/i.test(error.message)
  ))
}
