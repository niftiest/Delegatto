import { describe, it, expect } from 'vitest'
import { lastTurnEdits } from '../src/renderer/lib'
import type { RenderItem } from '../src/shared/types'

let n = 0
const user = (text: string): RenderItem => ({ kind: 'text', uuid: `u${++n}`, role: 'user', ts: null, model: null, text }) as RenderItem
const call = (name: string, input: unknown): RenderItem =>
  ({ kind: 'tool', uuid: `t${++n}`, toolUseId: `t${n}`, name, input, result: { text: 'ok', isError: false }, subagentToolUseId: null }) as RenderItem

describe('the last turn\'s edits', () => {
  it('are the Edit and Write calls since the last message the user sent', () => {
    const items = [
      user('first'), call('Edit', { file_path: 'old.ts', old_string: 'a', new_string: 'b' }),
      user('second'), call('Read', { file_path: 'x.ts' }), call('Write', { file_path: 'new.ts', content: 'hi' }),
      call('Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' })
    ]
    expect(lastTurnEdits(items).map(e => [e.tool, e.diff.path])).toEqual([['Write', 'new.ts'], ['Edit', 'a.ts']])
  })

  it('are none before anything was edited', () => {
    expect(lastTurnEdits([user('hi')])).toEqual([])
  })
})
