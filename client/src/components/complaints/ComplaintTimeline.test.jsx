import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ComplaintTimeline } from './ComplaintTimeline.jsx'
import { ComplaintProgress, ComplaintStatus } from './ComplaintStatus.jsx'

describe('complaint presentation components', () => {
  it('translates every stored activity type to a readable action and actor', () => {
    const types = ['submission', 'details_edited', 'cancellation', 'approval', 'rejection', 'priority_changed', 'assignment', 'reassignment', 'work_started', 'repair_note_added', 'resolution', 'reopen_requested', 'reopen_approved', 'reopen_rejected']
    const activities = types.map((type, index) => ({
      type,
      timestamp: `2026-01-${String(index + 1).padStart(2, '0')}T12:00:00Z`,
      actor: { name: `Actor ${index + 1}`, role: 'technician' },
      ...(type === 'repair_note_added' ? { message: 'Inspected the connector.' } : {}),
    }))
    render(<ComplaintTimeline activities={activities} />)
    for (const title of ['Complaint submitted', 'Complaint details updated', 'Complaint cancelled', 'Complaint approved', 'Complaint rejected', 'Priority updated', 'Technician assigned', 'Technician reassigned', 'Technician started work', 'Repair update', 'Complaint marked resolved', 'Reopening requested', 'Complaint approved for review', 'Reopening request declined']) {
      expect(screen.getByText(title)).toBeTruthy()
    }
    expect(screen.getByText('Actor 1')).toBeTruthy()
    expect(screen.getByText('Inspected the connector.')).toBeTruthy()
    expect(screen.getByText('Oldest first')).toBeTruthy()
    expect(document.body.textContent).not.toContain('technician-id')
    expect(document.body.textContent).not.toContain('repair_note_added')
  })

  it('handles deleted actors without exposing their identifier', () => {
    render(<ComplaintTimeline activities={[{ type: 'work_started', actor: null, timestamp: '2026-01-01T12:00:00Z' }]} />)
    expect(screen.getByText('LabFix team member')).toBeTruthy()
  })

  it('uses a consistent status label and shows terminal outcomes without normal progress', () => {
    const { rerender } = render(<><ComplaintStatus status="in_progress" /><ComplaintProgress status="in_progress" /></>)
    expect(screen.getAllByText('In progress', { exact: false }).length).toBeGreaterThan(0)
    expect(screen.getByRole('list', { name: 'Complaint progress' })).toBeTruthy()
    rerender(<><ComplaintStatus status="rejected" /><ComplaintProgress status="rejected" /></>)
    expect(screen.getByText('Rejected')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Complaint progress' })).toBeNull()
    rerender(<><ComplaintStatus status="reopen_requested" /><ComplaintProgress status="reopen_requested" /></>)
    expect(screen.getAllByText('Reopening requested').length).toBeGreaterThan(0)
  })
})
