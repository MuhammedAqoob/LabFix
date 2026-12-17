export function createAdminApi(request) {
  return {
    listComplaints({ page = 1, pageSize = 20, status, category, priority } = {}) {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
      if (status) query.set('status', status)
      if (category) query.set('category', category)
      if (priority) query.set('priority', priority)
      return request(`/admin/complaints?${query}`)
    },
    getComplaint(id) { return request(`/admin/complaints/${encodeURIComponent(id)}`) },
    decide(id, decision, reason) { return request(`/admin/complaints/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { decision, ...(reason ? { reason } : {}) } }) },
    assign(id, technicianId, reason) { return request(`/admin/complaints/${encodeURIComponent(id)}/assignment`, { method: 'PUT', body: { technicianId, ...(reason ? { reason } : {}) } }) },
    setPriority(id, priority) { return request(`/admin/complaints/${encodeURIComponent(id)}/priority`, { method: 'PATCH', body: { priority } }) },
    technicians() { return request('/admin/technicians') },
    createTechnician(details) { return request('/admin/technicians', { method: 'POST', body: details }) },
  }
}
