import { describe, expect, it } from 'vitest'
import { appCommandOf, clearCommandName, forkCommandOf, isForkCommand, isRewindCommand, renameCommandOf } from '../src/renderer/lib'

describe('commands whose arguments and aliases matter (2.1.350)', () => {
  it('/undo is /rewind', () => {
    expect(isRewindCommand('/undo')).toBe(true)
    expect(isRewindCommand('/undo it')).toBe(false)
  })
  it('/name is /rename', () => {
    expect(renameCommandOf('/name Release prep')).toBe('Release prep')
    expect(renameCommandOf('/names x')).toBeNull()
  })
  it('/branch name names the copy; /fork directive sends it there', () => {
    expect(forkCommandOf('/branch')).toEqual({})
    expect(forkCommandOf('/fork')).toEqual({})
    expect(forkCommandOf('/branch try the cache idea')).toEqual({ title: 'try the cache idea' })
    expect(forkCommandOf('/fork look into the flaky test')).toEqual({ directive: 'look into the flaky test' })
    expect(forkCommandOf('/forkx')).toBeNull()
    expect(isForkCommand('/fork please')).toBe(true)
  })
  it('/clear name names the new chat', () => {
    expect(clearCommandName('/clear')).toBeNull()
    expect(clearCommandName('/new Login work')).toBe('Login work')
  })
  it('/resume term searches for it', () => {
    expect(appCommandOf('/resume')).toEqual({ kind: 'search', query: '' })
    expect(appCommandOf('/continue flaky test')).toEqual({ kind: 'search', query: 'flaky test' })
  })
  it('/plan open shows the plan rather than starting plan mode', () => {
    expect(appCommandOf('/plan open')).toEqual({ kind: 'showPlan' })
    expect(appCommandOf('/plan make a login page')).toEqual({ kind: 'plan', text: 'make a login page' })
  })
})

describe('the chat\'s latest plan', () => {
  it('is the last ExitPlanMode call\'s plan', async () => {
    const { latestPlan } = await import('../src/renderer/lib')
    const tool = (id: string, name: string, input: unknown) => ({ kind: 'tool' as const, uuid: id, toolUseId: id, name, input, result: null, subagentToolUseId: null })
    expect(latestPlan([tool('1', 'ExitPlanMode', { plan: 'old' }), tool('2', 'Bash', {}), tool('3', 'ExitPlanMode', { plan: '# New plan' })])).toBe('# New plan')
    expect(latestPlan([tool('2', 'Bash', {})])).toBeNull()
  })
})
