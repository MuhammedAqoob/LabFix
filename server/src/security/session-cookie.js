export const authCookieName = 'labfix_auth'
export const csrfCookieName = 'labfix_csrf'
export const authCookieMaxAgeMs = 60 * 60 * 1000
export const csrfCookieMaxAgeMs = 15 * 60 * 1000
export const legacyAuthCookieNames = ['labfix_session', 'session']

export function readCookie(request, name) {
  const header = request.headers.cookie || ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0 || part.slice(0, index).trim() !== name) continue
    try { return decodeURIComponent(part.slice(index + 1).trim()) } catch { return null }
  }
  return null
}

export function cookieOptions(kind, nodeEnv = process.env.NODE_ENV) {
  const crossSiteProduction = nodeEnv === 'production'
  return {
    httpOnly: true,
    secure: crossSiteProduction,
    sameSite: crossSiteProduction ? 'none' : 'lax',
    path: '/',
    maxAge: kind === 'auth' ? authCookieMaxAgeMs : csrfCookieMaxAgeMs,
  }
}
