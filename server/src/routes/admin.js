import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { Complaint } from '../models/complaint.js'
import { requireDatabase } from '../middleware/database-availability.js'
import { authenticate, requireRole } from '../middleware/authentication.js'
import {
  loadAssignmentTarget, validateAdminComplaintId, validateAdminListQuery, validateAdminUserListQuery, validateAssignment, validateDecision,
  validatePriority, validateTechnicianInput,
} from '../middleware/admin-request-validation.js'
import {
  assignComplaint, changePriority, createTechnician, decideComplaint, getComplaint,
  listComplaints, listTechnicians, listUsers,
} from '../controllers/admin-controller.js'

export const adminRouter = Router()
const adminReadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false })
const adminWriteLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 200, standardHeaders: true, legacyHeaders: false })
const technicianCreateLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false })

async function loadComplaint(request, response, next) {
  try {
    const complaint = await Complaint.findById(request.params.id).select('+__v')
    if (!complaint) return response.status(404).json({ status: 'error', code: 'complaint_not_found', message: 'Complaint not found' })
    request.complaint = complaint
    return next()
  } catch (error) { return next(error) }
}

const admin = [requireDatabase, authenticate, requireRole('admin')]
adminRouter.get('/complaints', adminReadLimiter, ...admin, validateAdminListQuery, listComplaints)
adminRouter.get('/users', adminReadLimiter, ...admin, validateAdminUserListQuery, listUsers)
adminRouter.get('/complaints/:id', adminReadLimiter, ...admin, validateAdminComplaintId, loadComplaint, getComplaint)
adminRouter.post('/complaints/:id/decision', adminWriteLimiter, ...admin, validateAdminComplaintId, loadComplaint, validateDecision, decideComplaint)
adminRouter.put('/complaints/:id/assignment', adminWriteLimiter, ...admin, validateAdminComplaintId, loadComplaint, loadAssignmentTarget, validateAssignment, assignComplaint)
adminRouter.patch('/complaints/:id/priority', adminWriteLimiter, ...admin, validateAdminComplaintId, loadComplaint, validatePriority, changePriority)
adminRouter.get('/technicians', adminReadLimiter, ...admin, listTechnicians)
adminRouter.post('/technicians', technicianCreateLimiter, ...admin, validateTechnicianInput, createTechnician)
