import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Test workers must never inherit or load the developer's database URI.
process.env.NODE_ENV = 'test'
process.env.CLIENT_ORIGIN = 'http://localhost:5173'
process.env.JWT_SECRET = randomBytes(32).toString('base64url')
process.env.CSRF_SECRET = randomBytes(32).toString('base64url')
delete process.env.MONGODB_URI
process.env.MONGOMS_DOWNLOAD_DIR ||= join(tmpdir(), 'labfix-mongodb-binaries')
