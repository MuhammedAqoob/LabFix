import mongoose from 'mongoose'
import {
  complaintActivityTypes,
  complaintCategories,
  complaintChangedFields,
  complaintPriorities,
  complaintStatuses,
} from '../domain/complaint.js'

const { Schema } = mongoose

const locationSchema = new Schema({
  building: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
  roomOrLab: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
}, { _id: false, strict: 'throw' })

const reviewSchema = new Schema({
  decision: { type: String, enum: ['approved', 'rejected', 'reopen_approved', 'reopen_rejected'], required: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, trim: true, maxlength: 1000 },
  reviewedAt: { type: Date, required: true, default: Date.now },
}, { _id: false, strict: 'throw' })

reviewSchema.pre('validate', function requireReviewReason() {
  if (['rejected', 'reopen_rejected'].includes(this.decision) && !this.reason?.trim()) {
    this.invalidate('reason', 'A reason is required for a rejected review.')
  }
})

const resolutionSchema = new Schema({
  summary: { type: String, required: true, trim: true, minlength: 5, maxlength: 2000 },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  resolvedAt: { type: Date, required: true, default: Date.now },
}, { _id: false, strict: 'throw' })

const activityMetadataSchema = new Schema({
  technicianId: { type: Schema.Types.ObjectId, ref: 'User' },
  previousTechnicianId: { type: Schema.Types.ObjectId, ref: 'User' },
  priority: { type: String, enum: complaintPriorities },
  previousPriority: { type: String, enum: complaintPriorities },
  changedFields: [{ type: String, enum: complaintChangedFields }],
}, { _id: false, strict: 'throw' })

const activitySchema = new Schema({
  type: { type: String, enum: complaintActivityTypes, required: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  timestamp: { type: Date, required: true, default: Date.now },
  message: { type: String, trim: true, maxlength: 2000 },
  metadata: { type: activityMetadataSchema },
}, { strict: 'throw' })

activitySchema.pre('validate', function validateActivityShape() {
  const messageRequired = ['rejection', 'reassignment', 'reopen_requested', 'reopen_rejected', 'resolution', 'repair_note_added']
  if (messageRequired.includes(this.type) && !this.message?.trim()) {
    this.invalidate('message', 'This activity type requires a message.')
  }

  if (this.type === 'assignment' && !this.metadata?.technicianId) {
    this.invalidate('metadata.technicianId', 'An assignment event requires the assigned technician.')
  } else if (this.type === 'reassignment') {
    if (!this.metadata?.technicianId || !this.metadata?.previousTechnicianId) {
      this.invalidate('metadata', 'A reassignment event requires previous and new technicians.')
    } else if (this.metadata.technicianId.equals(this.metadata.previousTechnicianId)) {
      this.invalidate('metadata.technicianId', 'A reassignment must change the assigned technician.')
    }
  } else if (this.type === 'priority_changed') {
    if (!this.metadata?.priority || !this.metadata?.previousPriority || this.metadata.priority === this.metadata.previousPriority) {
      this.invalidate('metadata', 'A priority change event requires different previous and new priorities.')
    }
  } else if (this.type === 'details_edited' && !this.metadata?.changedFields?.length) {
    this.invalidate('metadata.changedFields', 'A details edit event must identify changed fields.')
  }
})

const complaintSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  title: { type: String, required: true, trim: true, minlength: 5, maxlength: 120 },
  description: { type: String, required: true, trim: true, minlength: 10, maxlength: 5000 },
  category: { type: String, enum: complaintCategories, required: true },
  location: { type: locationSchema, required: true },
  priority: { type: String, enum: complaintPriorities, default: 'normal', required: true },
  status: { type: String, enum: complaintStatuses, default: 'pending_review', required: true },
  currentTechnicianId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  review: { type: reviewSchema, default: undefined },
  resolution: { type: resolutionSchema, default: undefined },
  activities: { type: [activitySchema], default: [] },
}, {
  timestamps: true,
  strict: 'throw',
})

complaintSchema.index({ studentId: 1, createdAt: -1 })
complaintSchema.index({ status: 1, createdAt: 1 })
complaintSchema.index({ currentTechnicianId: 1, status: 1, updatedAt: -1 })
complaintSchema.path('activities').validate((activities) => activities.length <= 5000, 'A complaint may not exceed 5000 activity records.')
complaintSchema.pre('validate', function validateResolvedComplaint() {
  if (this.status === 'resolved' && !this.resolution) {
    this.invalidate('resolution', 'A resolved complaint requires resolution information.')
  }
})

export const Complaint = mongoose.models.Complaint || mongoose.model('Complaint', complaintSchema)
