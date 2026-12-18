export function createComplaintsApi(request) {
  return {
    list({ page = 1, pageSize = 10, status, category } = {}) {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
      if (status) query.set('status', status)
      if (category) query.set('category', category)
      return request(`/complaints/mine?${query}`)
    },
    get(id) {
      return request(`/complaints/${encodeURIComponent(id)}`)
    },
    create(details) {
      return request('/complaints', { method: 'POST', body: details })
    },
    update(id, details) {
      return request(`/complaints/${encodeURIComponent(id)}`, { method: 'PATCH', body: details })
    },
    cancel(id, reason) {
      return request(`/complaints/${encodeURIComponent(id)}/cancellation`, { method: 'POST', body: reason ? { reason } : {} })
    },
    requestReopening(id, explanation) {
      return request(`/complaints/${encodeURIComponent(id)}/reopen-requests`, { method: 'POST', body: { explanation } })
    },
  }
}
