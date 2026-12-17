import { describe, expect, it } from 'vitest'
import { parseEvent } from '../src/main/engine/events'
import { uncheckedNotice } from '../src/renderer/lib'

describe('a turn where auto mode could not check some actions (2.1.350)', () => {
  it('is a finished turn with the reply, naming the actions that did not run', () => {
    const row = {
      type: 'result', subtype: 'success', is_error: true, total_cost_usd: 0.01, result: 'I made the change, but the test run was refused.',
      permission_denials: [
        { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'npm test' }, auto_mode_unchecked: 'no_verdict' },
        { tool_name: 'Bash', tool_use_id: 't2', tool_input: {}, auto_mode_unchecked: 'no_verdict' },
        { tool_name: 'Write', tool_use_id: 't3', tool_input: {}, auto_mode_unchecked: 'nobody_to_ask' }
      ]
    }
    expect(parseEvent(JSON.stringify(row))).toEqual({ kind: 'result', isError: false, costUsd: 0.01, text: 'I made the change, but the test run was refused.', unchecked: ['Bash', 'Write'] })
  })
  it('stays an error when nothing was left unchecked', () => {
    const row = { type: 'result', subtype: 'success', is_error: true, total_cost_usd: 0, result: 'API Error: 500', permission_denials: [{ tool_name: 'Bash', tool_use_id: 't1', tool_input: {} }] }
    expect(parseEvent(JSON.stringify(row))).toMatchObject({ kind: 'result', isError: true, text: 'API Error: 500' })
  })
  it('says what did not run, and what to do', () => {
    expect(uncheckedNotice(['Bash'])).toBe("Auto mode couldn't check a Bash call, so it didn't run. To run it, switch this chat to Ask first and try again, or add an allow rule for it.")
    expect(uncheckedNotice(['Bash', 'Write'])).toBe("Auto mode couldn't check some Bash and Write calls, so they didn't run. To run them, switch this chat to Ask first and try again, or add allow rules for them.")
  })
})
