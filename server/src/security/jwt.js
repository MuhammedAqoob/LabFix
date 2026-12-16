import { SignJWT, jwtVerify } from 'jose'
import { decodeSecret, JWT_AUDIENCE, JWT_ISSUER, JWT_LIFETIME_SECONDS } from './config.js'

export async function signAuthToken(userId, now = Date.now()) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setSubject(String(userId))
    .setIssuedAt(Math.floor(now / 1000))
    .setExpirationTime(Math.floor(now / 1000) + JWT_LIFETIME_SECONDS)
    .sign(decodeSecret('JWT_SECRET'))
}

export async function verifyAuthToken(token, now = Date.now()) {
  const result = await jwtVerify(token, decodeSecret('JWT_SECRET'), {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    requiredClaims: ['sub', 'iat', 'exp'],
    currentDate: new Date(now),
  })
  if (typeof result.payload.sub !== 'string' || !result.payload.sub) throw new Error('Invalid subject claim')
  return result.payload
}
