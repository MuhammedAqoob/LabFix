export function createTechnicianApi(request) {
  return {
    list({ page = 1, pageSize = 10, status, category, priority } = {}) {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
      if (status) query.set('status', status)
      if (category) query.set('category', category)
      if (priority) query.set('priority', priority)
      return request(`/technician/complaints?${query}`)
    },
    get(id) { return request(`/technician/complaints/${encodeURIComponent(id)}`) },
    start(id) { return request(`/technician/complaints/${encodeURIComponent(id)}/start`, { method: 'POST' }) },
    addNote(id, note) { return request(`/technician/complaints/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { note } }) },
    resolve(id, summary) { return request(`/technician/complaints/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { summary } }) },
  }
}
