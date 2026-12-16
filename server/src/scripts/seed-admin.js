import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import { User } from '../models/user.js'
import { hashPassword } from '../security/passwords.js'
import { normalizeEmail, validateEmail, validatePassword } from '../security/validation.js'

export async function seedAdmin({ email: inputEmail, password }) {
  const email = typeof inputEmail === 'string' ? normalizeEmail(inputEmail) : ''
  if (!validateEmail(email)) throw new Error('ADMIN_EMAIL must be a valid email address.')
  if (!validatePassword(password)) throw new Error('ADMIN_PASSWORD must be between 12 and 72 UTF-8 bytes.')

  let existing = await User.findOne({ email }).select('_id role isActive +active')
  if (!existing) {
    const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    existing = await User.findOne({ email: { $regex: `^${escaped}$`, $options: 'i' } }).select('_id role isActive +active')
  }
  if (existing) {
    const active = existing.isActive !== false && existing.active !== false
    if (existing.role !== 'admin') throw new Error('ADMIN_EMAIL already belongs to a non-admin account; no changes were made.')
    if (!active) throw new Error('ADMIN_EMAIL belongs to an inactive admin account; no changes were made.')
    return { user: existing, created: false }
  }

  const user = await User.create({
    name: 'LabFix Admin',
    email,
    passwordHash: await hashPassword(password),
    role: 'admin',
    isActive: true,
  })
  return { user, created: true }
}

async function main() {
  dotenv.config()
  if (!process.env.MONGODB_URI || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    throw new Error('Set MONGODB_URI, ADMIN_EMAIL, and ADMIN_PASSWORD before seeding the admin user.')
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
  const result = await seedAdmin({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
  console.log(result.created ? `Created admin account ${result.user.email}.` : `Admin account ${result.user.email} already exists; no changes made.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      const message = error.name?.startsWith('Mongo') || error.name === 'MongooseServerSelectionError'
        ? `MongoDB operation failed (${error.name}).`
        : error.message
      console.error('Admin seed failed:', message)
      process.exitCode = 1
    })
    .finally(() => mongoose.disconnect())
}
