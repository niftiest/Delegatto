import { describe, it, expect } from 'vitest'
import { parseEvent } from '../src/main/engine/events'
import { deniedNotice } from '../src/renderer/lib'

describe('auto mode decisions, made visible', () => {
  it('reads a call refused without asking', () => {
    expect(parseEvent(JSON.stringify({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash', tool_use_id: 't1', decision_reason: 'Deletes files outside the project', decision_reason_type: 'classifier', message: 'x' })))
      .toEqual({ kind: 'permissionDenied', toolName: 'Bash', reason: 'Deletes files outside the project', byAutoMode: true })
    expect(parseEvent(JSON.stringify({ type: 'system', subtype: 'permission_denied', tool_name: 'Edit', decision_reason_type: 'rule' })))
      .toEqual({ kind: 'permissionDenied', toolName: 'Edit', reason: null, byAutoMode: false })
  })

  it('reads a slow safety check starting and ending', () => {
    expect(parseEvent(JSON.stringify({ type: 'system', subtype: 'permission_check_status', status: 'checking', tool_use_id: 't1' }))).toEqual({ kind: 'permissionCheck', checking: true })
    expect(parseEvent(JSON.stringify({ type: 'system', subtype: 'permission_check_status', status: 'done', tool_use_id: 't1' }))).toEqual({ kind: 'permissionCheck', checking: false })
  })

  it('says what was blocked and why', () => {
    expect(deniedNotice('Bash', 'Deletes files outside the project', true)).toBe('Auto mode blocked a Bash call: Deletes files outside the project')
    expect(deniedNotice('Edit', null, false)).toBe('A permission rule blocked an Edit call.')
  })
})
