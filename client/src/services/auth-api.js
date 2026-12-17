export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'

export async function apiRequest(path, { method = 'GET', body, csrfToken } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    credentials: 'include',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const result = response.status === 204 ? null : await response.json()
  if (!response.ok) {
    const error = new Error(result?.message || 'Authentication request failed')
    error.code = result?.code
    error.status = response.status
    throw error
  }
  return result
}

export function authRequest(path, options) {
  return apiRequest(`/auth${path}`, options)
}
