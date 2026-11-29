// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { TextMenuHost } from '../../src/renderer/components/TextMenu'
import { Transcript } from '../../src/renderer/components/Transcript'
import type { RenderItem } from '../../src/shared/types'
import type { TextMenuRequest } from '../../src/shared/text-menu'

const reply = 'Here is a **table**:\n\n| a | b |\n|---|---|\n| 1 | 2 |'
const shot = { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' }
const items: RenderItem[] = [
  { kind: 'image', uuid: 'u1', role: 'user', source: shot },
  { kind: 'text', uuid: 'u1', role: 'user', ts: null, model: null, text: 'what is this?' },
  { kind: 'text', uuid: 'a1', role: 'assistant', ts: null, model: null, text: reply }
]
const request = (over: Partial<TextMenuRequest> = {}): TextMenuRequest => ({
  x: 5, y: 5, linkUrl: null, editable: false, canCut: false, canCopy: false, canPaste: false, misspelled: null, suggestions: [], image: false, ...over
})

let copied: string[] = []
beforeEach(() => {
  copied = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve() } } })
})

function mount() {
  render(<>
    <TextMenuHost pinned={new Set()} onPin={() => {}} onUnpin={() => {}} />
    <Transcript items={items} hasMore={false} loadingOlder={false} loading={false} onReachTop={() => {}} />
  </>)
}
function rightClick(el: Element, req: TextMenuRequest) {
  fireEvent.contextMenu(el)
  act(() => { fake.emit('onTextMenu', req) })
}

describe('copying from the right-click menu', () => {
  it('copies a Claude message as it was written, markdown and all', () => {
    mount()
    rightClick(document.querySelector('[data-msg="a1"]')!, request())
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy Message' }))
    expect(copied).toEqual([reply])
    expect(fake.fn('textMenuAction')).not.toHaveBeenCalled()
  })

  it('copies one of the user\'s messages too', () => {
    mount()
    rightClick(document.querySelector('[data-msg="u1"]')!, request())
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy Message' }))
    expect(copied).toEqual(['what is this?'])
  })

  it('copies an image in the chat or the full-size viewer', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'View image full size' }))
    rightClick(document.querySelector('.image-viewer img')!, request({ image: true }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy Image' }))
    expect(fake.fn('textMenuAction')).toHaveBeenCalledWith({ kind: 'copyImage' })
  })
})
