export function normalizeEmail(email) {
  return email.trim().toLowerCase()
}

export function validateEmail(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function validateName(name) {
  return typeof name === 'string' && [...name.trim()].length >= 2 && [...name.trim()].length <= 100
}

export function validatePassword(password) {
  if (typeof password !== 'string') return false
  const bytes = Buffer.byteLength(password, 'utf8')
  return bytes >= 12 && bytes <= 72
}

export function rejectUnknownFields(body, allowedFields) {
  return body && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).every((key) => allowedFields.includes(key))
}
