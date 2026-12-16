import { databaseUnavailable, isDatabaseConnected } from '../database.js'

export function requireDatabase(_request, response, next) {
  if (!isDatabaseConnected()) return databaseUnavailable(response)
  return next()
}
