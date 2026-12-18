import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { Complaint } from '../models/complaint.js'
import { requireDatabase } from '../middleware/database-availability.js'
import { authenticate, requireRole } from '../middleware/authentication.js'
import {
  validateRepairNote, validateResolution, validateStartWork,
  validateTechnicianComplaintId, validateTechnicianListQuery,
} from '../middleware/technician-request-validation.js'
import {
  addRepairNote, listComplaints, resolveComplaint, setRepairNote, setResolutionSummary,
  startWork, viewComplaint,
} from '../controllers/technician-controller.js'

export const technicianRouter = Router()
const technicianReadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false })
const technicianWriteLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false })
const technician = [requireDatabase, authenticate, requireRole('technician')]

async function loadCurrentlyAssignedComplaint(request, response, next) {
  try {
    const complaint = await Complaint.findOne({ _id: request.params.id, currentTechnicianId: request.auth.user._id })
    if (!complaint) return response.status(404).json({ status: 'error', code: 'complaint_not_found', message: 'Complaint not found' })
    request.complaint = complaint
    return next()
  } catch (error) { return next(error) }
}

technicianRouter.get('/complaints', technicianReadLimiter, ...technician, validateTechnicianListQuery, listComplaints)
technicianRouter.get('/complaints/:id', technicianReadLimiter, ...technician, validateTechnicianComplaintId, loadCurrentlyAssignedComplaint, viewComplaint)
technicianRouter.post('/complaints/:id/start', technicianWriteLimiter, ...technician, validateTechnicianComplaintId, loadCurrentlyAssignedComplaint, validateStartWork, startWork)
technicianRouter.post('/complaints/:id/notes', technicianWriteLimiter, ...technician, validateTechnicianComplaintId, loadCurrentlyAssignedComplaint, validateRepairNote, setRepairNote, addRepairNote)
technicianRouter.post('/complaints/:id/resolve', technicianWriteLimiter, ...technician, validateTechnicianComplaintId, loadCurrentlyAssignedComplaint, validateResolution, setResolutionSummary, resolveComplaint)
