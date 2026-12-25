import { describe, it, expect } from 'vitest'
import { reduceLivePreview, mergeReloadedPage, stableItemKeys, groupIntoTurns, suppressSealedPreview, previewSaved } from '../src/renderer/lib'
import type { RenderItem } from '../src/shared/types'

const text = (uuid: string, role: 'user' | 'assistant' = 'assistant', body = uuid): RenderItem =>
  ({ kind: 'text', uuid, role, text: body, ts: null }) as RenderItem
const firstTurnKey = (items: RenderItem[]): string => stableItemKeys(items)[groupIntoTurns(items)[0]!.startIndex]!

describe('reloading a chat while Claude works', () => {
  it('keeps what is above the page, so a long turn is not rebuilt', () => {
    const current = ['u', 'a1', 'a2', 'a3'].map((id, i) => text(id, i === 0 ? 'user' : 'assistant'))
    const page = ['a2', 'a3', 'a4'].map(id => text(id))
    const merged = mergeReloadedPage(current, page)
    expect(merged.items.map(i => i.uuid)).toEqual(['u', 'a1', 'a2', 'a3', 'a4'])
    expect(merged.keptAbove).toBe(2)
    expect(firstTurnKey(merged.items)).toBe(firstTurnKey(current))
  })

  it('keeps the first turn the same when the page has moved inside it', () => {
    const current = ['a1', 'a2', 'a3'].map(id => text(id))
    const page = ['a2', 'a3', 'a4'].map(id => text(id))
    expect(firstTurnKey(mergeReloadedPage(current, page).items)).toBe(firstTurnKey(current))
  })

  it('takes the fresh copy of everything the page covers', () => {
    const merged = mergeReloadedPage([text('a1'), text('a2', 'assistant', 'old')], [text('a2', 'assistant', 'new')])
    expect(merged.items.map(i => (i as { text: string }).text)).toEqual(['a1', 'new'])
  })

  it('does not repeat a message that made several items', () => {
    const current = [text('a1'), text('a2', 'assistant', 'one'), text('a2', 'assistant', 'two')]
    const merged = mergeReloadedPage(current, [text('a2', 'assistant', 'one'), text('a2', 'assistant', 'two'), text('a3')])
    expect(merged.items.map(i => i.uuid)).toEqual(['a1', 'a2', 'a2', 'a3'])
    expect(new Set(stableItemKeys(merged.items)).size).toBe(4)
  })

  it('replaces everything when the page shares nothing with the view', () => {
    const merged = mergeReloadedPage([text('old')], [text('new')])
    expect(merged.items.map(i => i.uuid)).toEqual(['new'])
    expect(merged.keptAbove).toBe(0)
  })

  it('changes nothing when the page says what is already showing', () => {
    const current = ['a1', 'a2', 'a3'].map(id => text(id))
    expect(mergeReloadedPage(current, ['a2', 'a3'].map(id => text(id))).items).toBe(current)
    const merged = mergeReloadedPage(current, [text('a2'), text('a3', 'assistant', 'new')]).items
    expect(merged[1]).toBe(current[1])
    expect((merged[2] as { text: string }).text).toBe('new')
  })

  it('keeps messages that came in while the page was being read, and only those', () => {
    const current = ['a1', 'a2', 'gone', 'live'].map(id => text(id))
    const merged = mergeReloadedPage(current, ['a1', 'a2'].map(id => text(id)), new Set(['live']))
    expect(merged.items.map(i => i.uuid)).toEqual(['a1', 'a2', 'live'])
  })

  it('keeps an answer that came in while the page was being read', () => {
    const tool = (result: unknown): RenderItem => ({ kind: 'tool', uuid: 't', toolUseId: 'u', name: 'Bash', input: {}, result, subagentToolUseId: null }) as RenderItem
    const done = tool({ text: 'ok', isError: false })
    expect(mergeReloadedPage([done], [tool(null)], new Set(['u'])).items[0]).toBe(done)
  })

  it('accepts an empty page as it is', () => {
    expect(mergeReloadedPage([text('a')], [])).toEqual({ items: [], keptAbove: 0 })
  })

  it('leaves text still being typed alone, and clears a finished bubble', () => {
    expect(suppressSealedPreview({ text: 'half a sen', sealed: false }, true)).toEqual({ text: 'half a sen', sealed: false })
    expect(suppressSealedPreview({ text: 'done', sealed: true }, true)).toBeNull()
    expect(suppressSealedPreview(null, true)).toBeNull()
  })

  it('keeps a finished bubble past the end of the turn, until the saved row replaces it', () => {
    const result = { kind: 'result', isError: false, costUsd: 0, text: '' } as const
    const kept = reduceLivePreview({ text: 'all done', sealed: true }, result)
    expect(kept).toEqual({ text: 'all done', sealed: true })
    expect(suppressSealedPreview(kept, true)).toBeNull()
    expect(reduceLivePreview({ text: 'half a sen', sealed: false }, result)).toBeNull()
    expect(reduceLivePreview({ text: 'all done', sealed: true }, { kind: 'exit', code: 1 } as never)).toBeNull()
  })
})

describe('a finished reply bubble waits for its own saved copy', () => {
  const tool = { kind: 'tool', uuid: 't1', id: 'toolu_1', name: 'Bash', input: {}, ts: null } as unknown as RenderItem
  const bubble = { text: 'Here is the summary.\n\nAll done.', sealed: true }

  it('is not saved yet when only an earlier message or a tool call has landed', () => {
    expect(previewSaved(bubble, [text('u', 'user', 'go'), text('a1', 'assistant', 'Let me look.'), tool])).toBe(false)
  })

  it('is saved once a Claude message with the same text is in the transcript, whatever the spacing', () => {
    expect(previewSaved(bubble, [text('u', 'user', 'go'), tool, text('a2', 'assistant', 'Here is the summary.\nAll done.  ')])).toBe(true)
  })

  it('is saved when its text was written as separate rows', () => {
    expect(previewSaved(bubble, [text('a2', 'assistant', 'Here is the summary.'), text('a3', 'assistant', 'All done.')])).toBe(true)
  })

  it('does not count the user saying the same thing', () => {
    expect(previewSaved(bubble, [text('u', 'user', 'Here is the summary. All done.')])).toBe(false)
  })

  it('has nothing to wait for with no bubble', () => {
    expect(previewSaved(null, [])).toBe(true)
  })
})
