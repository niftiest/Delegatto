// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { Transcript } from '../../src/renderer/components/Transcript'
import type { RenderItem } from '../../src/shared/types'

const items: RenderItem[] = [{ kind: 'text', uuid: 'm1', role: 'assistant', ts: null, model: null, text: 'hello' }]

describe('staying at the end of a chat', () => {
  let height = 2000
  beforeEach(() => {
    height = 2000
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height)
  })
  afterEach(() => { vi.restoreAllMocks() })

  function open() {
    const at = vi.fn()
    const { container } = render(<Transcript items={items} hasMore={false} loadingOlder={false} loading={false} onReachTop={() => {}} onAtBottomChange={at} />)
    const stream = container.querySelector('.stream') as HTMLElement
    stream.scrollTop = 1500
    fireEvent.scroll(stream)
    return { stream, atEnd: () => at.mock.lastCall![0] as boolean }
  }

  it('stays when the browser moved it up as its end shrank, and a reply came before that was heard of', () => {
    const { stream, atEnd } = open()
    stream.scrollTop = 1400
    height = 3000
    fireEvent.scroll(stream)
    expect(atEnd()).toBe(true)
    expect(stream.scrollTop).toBeGreaterThanOrEqual(2500)
  })

  it('lets the reader leave while a reply comes in, by wheel, key or scrollbar', () => {
    for (const act of [(el: HTMLElement) => fireEvent.wheel(el, { deltaY: -100 }), () => fireEvent.keyDown(window, { key: 'PageUp' }), (el: HTMLElement) => fireEvent.mouseDown(el)]) {
      height = 2000
      const { stream, atEnd } = open()
      act(stream)
      stream.scrollTop = 1400
      height = 3000
      fireEvent.scroll(stream)
      expect(atEnd()).toBe(false)
      expect(stream.scrollTop).toBe(1400)
    }
  })

  it('takes any other move up as the reader, when nothing changed size', () => {
    const { stream, atEnd } = open()
    stream.scrollTop = 1400
    fireEvent.scroll(stream)
    expect(atEnd()).toBe(false)
  })
})
