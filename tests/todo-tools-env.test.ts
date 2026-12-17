import { describe, it, expect } from 'vitest'
import { childEnv } from '../src/main/engine/transport'

describe('the task list tools', () => {
  it('are turned on for chats, which run without them by default (Claude Code 2.1.351)', () => {
    expect(childEnv({ PATH: 'p' }).CLAUDE_CODE_ENABLE_TODO_TOOLS).toBe('1')
  })

  it('stay off when the user turned them off', () => {
    expect(childEnv({ CLAUDE_CODE_ENABLE_TODO_TOOLS: '0' }).CLAUDE_CODE_ENABLE_TODO_TOOLS).toBe('0')
  })
})
