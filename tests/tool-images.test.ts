import { describe, it, expect } from 'vitest'
import { buildRenderItems } from '../src/main/jsonl/render'
import { toolImagesForTexts } from '../src/renderer/lib'
import type { RenderItem } from '../src/shared/types'

const shot = (n: number) => ({ type: 'base64', media_type: 'image/png', data: `AAA${n}` })
const tool = (id: string, images?: unknown[]): RenderItem =>
  ({ kind: 'tool', uuid: `t-${id}`, toolUseId: id, name: 'Read', input: {}, result: { text: '', isError: false, ...(images ? { images } : {}) }, subagentToolUseId: null })
const say = (uuid: string, role: 'user' | 'assistant' = 'assistant'): RenderItem => ({ kind: 'text', uuid, role, ts: null, model: null, text: uuid })

describe('images a tool hands back', () => {
  it('are kept on the tool result, next to its text', () => {
    const rows = [
      { type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'screen.png' } }] } },
      { type: 'user', uuid: 'u1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: [{ type: 'text', text: 'read it' }, { type: 'image', source: shot(1) }] }] } }
    ]
    const items = buildRenderItems(rows as never)
    expect(items[0]).toMatchObject({ kind: 'tool', result: { text: 'read it', images: [shot(1)] } })
  })

  it('leave a result with no images as it was', () => {
    const rows = [
      { type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: {} }] } },
      { type: 'user', uuid: 'u1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'ok' }] } }
    ]
    expect((buildRenderItems(rows as never)[0] as { result: object }).result).toEqual({ text: 'ok', isError: false })
  })
})

describe('which message a screenshot goes with', () => {
  it('goes on Claude\'s next message, several in order', () => {
    const items = [say('q', 'user'), tool('1', [shot(1)]), tool('2'), tool('3', [shot(3)]), say('after'), tool('4', [shot(4)]), say('later')]
    const map = toolImagesForTexts(items)
    expect(map.get(items[4]!)).toEqual([shot(1), shot(3)])
    expect(map.get(items[6]!)).toEqual([shot(4)])
    expect(map.size).toBe(2)
  })

  it('goes on the last message of the turn when none comes after it', () => {
    const items = [say('q', 'user'), say('first'), tool('1', [shot(1)]), say('q2', 'user'), tool('2', [shot(2)])]
    const map = toolImagesForTexts(items)
    expect(map.get(items[1]!)).toEqual([shot(1)])
    // A turn with no message of Claude's at all: nowhere to put it (its tool card still shows it).
    expect(map.size).toBe(1)
  })
})
