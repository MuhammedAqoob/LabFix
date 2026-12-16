export async function startIsolatedDatabase() {
  // Do not load dotenv here: tests must not inherit server/.env credentials.
  delete process.env.MONGODB_URI

  const { MongoMemoryServer } = await import('mongodb-memory-server')
  let mongod
  let mongoose
  try {
    mongod = await MongoMemoryServer.create()
    process.env.MONGODB_URI = mongod.getUri()

    mongoose = (await import('mongoose')).default
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
    const [{ app }, { User }] = await Promise.all([
      import('../src/app.js'),
      import('../src/models/user.js'),
    ])
    await User.init()

    let stopped = false
    return {
      app,
      mongoose,
      User,
      uri: process.env.MONGODB_URI,
      async stop() {
        if (stopped) return
        stopped = true
        try {
          await mongoose.disconnect()
        } finally {
          await mongod.stop()
          delete process.env.MONGODB_URI
        }
      },
    }
  } catch (error) {
    try {
      if (mongoose && mongoose.connection.readyState !== 0) await mongoose.disconnect()
    } finally {
      await mongod?.stop()
      delete process.env.MONGODB_URI
    }
    throw error
  }
}
