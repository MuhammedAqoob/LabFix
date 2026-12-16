import bcrypt from 'bcryptjs'
import { scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
export async function hashPassword(password) {
  return bcrypt.hash(password, 12)
}

export async function verifyPassword(password, encoded) {
  if (encoded.startsWith('$2')) return bcrypt.compare(password, encoded)
  return verifyLegacyScrypt(password, encoded)
}

async function verifyLegacyScrypt(password, encoded) {
  const [algorithm, saltHex, keyHex] = encoded.split(':')
  if (algorithm !== 'scrypt' || !saltHex || !keyHex || !/^(?:[0-9a-f]{2})+$/i.test(saltHex) || !/^(?:[0-9a-f]{2})+$/i.test(keyHex)) return false
  const expected = Buffer.from(keyHex, 'hex')
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
