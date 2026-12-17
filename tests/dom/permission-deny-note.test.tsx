// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { PermissionCard } from '../../src/renderer/components/PermissionCard'
import type { PermissionRequest } from '../../src/shared/engine-types'

const req = { id: 'p1', tool: 'Bash', input: { command: 'rm -rf build' } } as unknown as PermissionRequest

describe('denying a tool call', () => {
  it('tells Claude what to do instead when the user wrote it', () => {
    const onResolve = vi.fn()
    const { getByLabelText, getByText } = render(<PermissionCard req={req} onResolve={onResolve} />)
    fireEvent.change(getByLabelText('What Claude should do instead'), { target: { value: 'use npm run clean' } })
    fireEvent.click(getByText('Deny'))
    expect(onResolve).toHaveBeenCalledWith('p1', 'deny', undefined, "The user said no to this, and said: use npm run clean")
  })

  it('says it was denied when nothing was written', () => {
    const onResolve = vi.fn()
    const { getByText } = render(<PermissionCard req={req} onResolve={onResolve} />)
    fireEvent.click(getByText('Deny'))
    expect(onResolve).toHaveBeenCalledWith('p1', 'deny', undefined, 'Denied by user')
  })
})
