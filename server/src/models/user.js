import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    validate: {
      validator: (name) => [...name.trim()].length >= 2 && [...name.trim()].length <= 100,
      message: 'Name must contain 2 to 100 characters.',
    },
  },
  email: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['student', 'technician', 'admin'], default: 'student', required: true },
  isActive: { type: Boolean, default: true, required: true },
  active: { type: Boolean, select: false },
}, { timestamps: true })

userSchema.index({ email: 1 }, { unique: true })

export const User = mongoose.models.User || mongoose.model('User', userSchema)
