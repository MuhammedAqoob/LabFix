import {
  cancelStudentComplaint,
  createStudentComplaint,
  editStudentComplaint,
  getStudentComplaint,
  listStudentComplaints,
  requestStudentComplaintReopening,
  ComplaintServiceError,
} from '../services/complaint-service.js'

function handleError(error, response, next) {
  if (error instanceof ComplaintServiceError) {
    return response.status(error.status).json({ status: 'error', code: error.code, message: error.message })
  }
  return next(error)
}

export async function createComplaint(request, response, next) {
  try {
    const complaint = await createStudentComplaint({ actor: request.auth.user, details: request.validatedComplaintDetails })
    return response.status(201).json({ complaint })
  } catch (error) {
    return handleError(error, response, next)
  }
}

export async function listComplaints(request, response, next) {
  try {
    const result = await listStudentComplaints({ studentId: request.auth.user._id, filters: request.validatedComplaintQuery })
    return response.json(result)
  } catch (error) {
    return handleError(error, response, next)
  }
}

export async function viewComplaint(request, response, next) {
  try {
    return response.json({ complaint: await getStudentComplaint({ complaint: request.complaint }) })
  } catch (error) {
    return handleError(error, response, next)
  }
}

export async function editComplaint(request, response, next) {
  try {
    const complaint = await editStudentComplaint({
      complaint: request.complaint,
      studentId: request.auth.user._id,
      actor: request.auth.user,
      details: request.validatedComplaintDetails,
    })
    return response.json({ complaint })
  } catch (error) {
    return handleError(error, response, next)
  }
}

export async function cancelComplaint(request, response, next) {
  try {
    const complaint = await cancelStudentComplaint({
      complaint: request.complaint,
      studentId: request.auth.user._id,
      actor: request.auth.user,
      reason: request.validatedCancellation.reason,
    })
    return response.json({ complaint })
  } catch (error) {
    return handleError(error, response, next)
  }
}

export async function requestReopening(request, response, next) {
  try {
    const complaint = await requestStudentComplaintReopening({
      complaint: request.complaint,
      studentId: request.auth.user._id,
      actor: request.auth.user,
      explanation: request.validatedReopenExplanation,
    })
    return response.json({ complaint })
  } catch (error) {
    return handleError(error, response, next)
  }
}
