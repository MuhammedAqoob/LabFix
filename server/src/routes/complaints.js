import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { createComplaint, listComplaints, viewComplaint, editComplaint, cancelComplaint, requestReopening } from '../controllers/complaint-controller.js'
import { requireDatabase } from '../middleware/database-availability.js'
import { authenticate, requireRole } from '../middleware/authentication.js'
import {
  validateCancellation,
  validateComplaintId,
  validateComplaintListQuery,
  validateCreateComplaint,
  validateEditComplaint,
  validateReopenRequest,
} from '../middleware/complaint-request-validation.js'
import { Complaint } from '../models/complaint.js'

export const complaintsRouter = Router()

const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_request, response) => response.status(429).json({
    status: 'error',
    code: 'rate_limited',
    message: 'Too many complaint submissions; try again later',
  }),
})
const reopenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', code: 'rate_limited', message: 'Too many reopening requests; try again later' },
})

async function loadOwnedComplaint(request, response, next) {
  try {
    const complaint = await Complaint.findOne({ _id: request.params.id, studentId: request.auth.user._id })
    if (!complaint) return response.status(404).json({ status: 'error', code: 'complaint_not_found', message: 'Complaint not found' })
    request.complaint = complaint
    return next()
  } catch (error) {
    return next(error)
  }
}

complaintsRouter.post('/', createLimiter, requireDatabase, authenticate, requireRole('student'), validateCreateComplaint, createComplaint)
complaintsRouter.get('/mine', requireDatabase, authenticate, requireRole('student'), validateComplaintListQuery, listComplaints)
complaintsRouter.get('/:id', requireDatabase, authenticate, requireRole('student'), validateComplaintId, loadOwnedComplaint, viewComplaint)
complaintsRouter.patch('/:id', requireDatabase, authenticate, requireRole('student'), validateComplaintId, loadOwnedComplaint, validateEditComplaint, editComplaint)
complaintsRouter.post('/:id/cancellation', requireDatabase, authenticate, requireRole('student'), validateComplaintId, loadOwnedComplaint, validateCancellation, cancelComplaint)
complaintsRouter.post('/:id/reopen-requests', reopenLimiter, requireDatabase, authenticate, requireRole('student'), validateComplaintId, loadOwnedComplaint, validateReopenRequest, requestReopening)
