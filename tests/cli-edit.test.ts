import { describe, it, expect } from 'vitest'
import { hookEdit, parseCliEditReply, cliEditEnv } from '../src/main/claude-settings/cli-edit'

describe('claude edit-hook', () => {
  it('adds a hook to the scope\'s settings file', () => {
    expect(hookEdit({ op: 'add', scope: 'local', event: 'Stop', matcher: null, hook: { type: 'command', command: 'echo hi' } }))
      .toEqual({ op: 'add', event: 'Stop', source: 'localSettings', hook: { type: 'command', command: 'echo hi' } })
    expect(hookEdit({ op: 'add', scope: 'user', event: 'PreToolUse', matcher: 'Bash', hook: { type: 'command', command: 'x', shell: 'powershell' } }))
      .toEqual({ op: 'add', event: 'PreToolUse', source: 'userSettings', matcher: 'Bash', hook: { type: 'command', command: 'x', shell: 'powershell' } })
  })

  it('removes a hook by naming it as the target', () => {
    const hook = { type: 'command', command: 'echo pre' }
    expect(hookEdit({ op: 'remove', scope: 'project', event: 'PreToolUse', matcher: 'Bash', hook }))
      .toEqual({ op: 'remove', event: 'PreToolUse', source: 'projectSettings', target: { event: 'PreToolUse', source: 'projectSettings', matcher: 'Bash', hook } })
  })

  it('reads what Claude Code answered, and says when it couldn\'t be asked', () => {
    expect(parseCliEditReply('{"ok":true}\n')).toEqual({ ok: true })
    expect(parseCliEditReply('{"ok":false,"error":"edit_hook: an identical hook is already configured for Stop in localSettings","code":"duplicate"}\nedit_hook: ...'))
      .toEqual({ ok: false, error: 'An identical hook is already configured for Stop in localSettings', code: 'duplicate' })
    expect(parseCliEditReply('error: unknown command \'edit-hook\'')).toBeNull()
  })

  it('runs outside any Claude Code session, which these commands refuse', () => {
    const env = cliEditEnv({ PATH: 'p', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CONFIG_DIR: 'C:/c', ANTHROPIC_API_KEY: 'k' })
    expect(env).toEqual({ PATH: 'p', CLAUDE_CONFIG_DIR: 'C:/c', ANTHROPIC_API_KEY: 'k' })
  })
})
