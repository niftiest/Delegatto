// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { PermissionCard } from '../../src/renderer/components/PermissionCard'
import { parsePermissionArgs } from '../../src/main/engine/permission-bridge'
import type { PermissionRequest } from '../../src/shared/engine-types'

describe('what Claude Code marks on a permission ask', () => {
  it('reads suppress_always_allow_rule and agent_id', () => {
    const r = parsePermissionArgs({ tool_name: 'Bash', input: {}, suppress_always_allow_rule: true, agent_id: 'a1b2' }, 'p1', 's')
    expect(r.noAlwaysAllow).toBe(true)
    expect(r.agentId).toBe('a1b2')
    const plain = parsePermissionArgs({ tool_name: 'Bash', input: {} }, 'p1', 's')
    expect('noAlwaysAllow' in plain).toBe(false)
    expect('agentId' in plain).toBe(false)
  })

  it('offers no "Allow always" when Claude Code says not to', () => {
    const req = { id: 'p1', tool: 'Bash', input: { command: 'ls' }, noAlwaysAllow: true } as unknown as PermissionRequest
    const { queryByText, getByText } = render(<PermissionCard req={req} onResolve={vi.fn()} />)
    expect(getByText('Allow')).toBeTruthy()
    expect(queryByText(/Allow always|Allow for this session/)).toBeNull()
  })

  it('says when a subagent is the one asking', () => {
    const req = { id: 'p1', tool: 'Bash', input: { command: 'ls' }, agentId: 'a1b2' } as unknown as PermissionRequest
    const { getByText } = render(<PermissionCard req={req} onResolve={vi.fn()} />)
    expect(getByText(/A subagent is asking/)).toBeTruthy()
  })
})
