// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { PlanApprovalCard } from '../../src/renderer/components/PlanApprovalCard'
import type { PermissionRequest } from '../../src/shared/engine-types'

const longPlan = '# Plan\n\n' + 'step\n'.repeat(3000) + 'THE END'
const req = { id: 'p1', tool: 'ExitPlanMode', input: { plan: longPlan } } as unknown as PermissionRequest

describe('the plan approval card', () => {
  it('shows the whole plan as Markdown', () => {
    const { container } = render(<PlanApprovalCard req={req} onResolve={() => {}} />)
    expect(container.querySelector('.plan-card h1')?.textContent).toBe('Plan')
    expect(container.textContent).toContain('THE END')
  })

  it('approves in auto mode', () => {
    const onResolve = vi.fn()
    const { getByText } = render(<PlanApprovalCard req={req} onResolve={onResolve} />)
    fireEvent.click(getByText('Approve in auto mode'))
    expect(onResolve).toHaveBeenCalledWith('p1', 'allow_auto', undefined, undefined)
  })

  it('approves with the notes added to the plan', () => {
    const onResolve = vi.fn()
    const { getByLabelText, getByText } = render(<PlanApprovalCard req={req} onResolve={onResolve} />)
    fireEvent.change(getByLabelText('Notes on the plan'), { target: { value: 'skip the docs' } })
    fireEvent.click(getByText('Approve, keep asking'))
    expect(onResolve).toHaveBeenCalledWith('p1', 'allow', { plan: `${longPlan}\n\nNotes from the user: skip the docs` }, undefined)
  })

  it('keeps planning with the notes as what to change', () => {
    const onResolve = vi.fn()
    const { getByLabelText, getByText } = render(<PlanApprovalCard req={req} onResolve={onResolve} />)
    fireEvent.change(getByLabelText('Notes on the plan'), { target: { value: 'fewer steps' } })
    fireEvent.click(getByText('Keep planning'))
    expect(onResolve).toHaveBeenCalledWith('p1', 'deny', undefined, 'Keep planning. fewer steps')
  })
})
