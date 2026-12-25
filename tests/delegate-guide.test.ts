import { describe, expect, it } from 'vitest'
import { AGENT_NOTE, DELEGATE_NOTE, DELEGATE_REMINDER, DelegateGuide } from '../src/main/engine/delegate-guide'
import { ArtifactGuard } from '../src/main/engine/artifact-guard'
import { Transport, type ChildLike } from '../src/main/engine/transport'
import { delegationWanted } from '../src/shared/project-options'

const PROMPT = 'delegatto-delegate-prompt'
const AGENT = 'delegatto-delegate-agent'
const said = (answer: object | null): string | undefined => (answer as { hookSpecificOutput?: { additionalContext: string } } | null)?.hookSpecificOutput?.additionalContext

describe('handing work to subagents', () => {
  it("follows Settings unless the project has chosen", () => {
    expect(delegationWanted(true, {})).toBe(true)
    expect(delegationWanted(true, { delegateWork: false })).toBe(false)
    expect(delegationWanted(false, { delegateWork: true })).toBe(true)
    expect(delegationWanted(false, null)).toBe(false)
  })

  it('gives the whole note first, then a line, and the whole note again now and then', () => {
    const guide = new DelegateGuide(() => true)
    const notes = Array.from({ length: 11 }, () => said(guide.answer(PROMPT, { prompt: 'hi' })))
    expect(notes[0]).toBe(DELEGATE_NOTE)
    expect(notes.slice(1, 10).every(n => n === DELEGATE_REMINDER)).toBe(true)
    expect(notes[10]).toBe(DELEGATE_NOTE)
  })

  it('tells each subagent to keep a log, and says nothing when an agent reports back', () => {
    const guide = new DelegateGuide(() => true)
    expect(said(guide.answer(AGENT, { agent_type: 'fork' }))).toBe(AGENT_NOTE)
    expect(guide.answer(PROMPT, { prompt: '<task-notification>\n<task-id>a</task-id>' })).toEqual({})
  })

  it('turns on and off in a running chat', () => {
    let on = false
    const guide = new DelegateGuide(() => on)
    expect(guide.answer(PROMPT, { prompt: 'hi' })).toEqual({})
    expect(guide.answer(AGENT, {})).toEqual({})
    on = true
    expect(said(guide.answer(PROMPT, { prompt: 'hi' }))).toBe(DELEGATE_NOTE)
    on = false
    guide.answer(PROMPT, { prompt: 'hi' })
    on = true
    expect(said(guide.answer(PROMPT, { prompt: 'hi' }))).toBe(DELEGATE_NOTE)
    expect(guide.answer('someone-elses', {})).toBeNull()
  })

  it('shares an event with the other hooks', () => {
    const t = new Transport({ cwd: 'C:\\w', skipPermissions: false }, { claudeBin: 'claude', spawnFn: () => ({}) as ChildLike, hookSets: [new DelegateGuide(() => true), new ArtifactGuard(() => true)] })
    const hooks = t.hooks as Record<string, object[]>
    expect(hooks.UserPromptSubmit).toHaveLength(2)
    expect(Object.keys(hooks).sort()).toEqual(['PostToolUse', 'PreToolUse', 'SubagentStart', 'UserPromptSubmit'])
  })
})
