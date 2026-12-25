// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import { Transcript } from '../../src/renderer/components/Transcript'
import type { RenderItem } from '../../src/shared/types'

const markdown = vi.hoisted(() => ({ renders: 0 }))
vi.mock('../../src/renderer/components/Markdown', () => ({
  Markdown: ({ text, anchor }: { text: string; anchor?: string }) => { markdown.renders++; return <div data-msg={anchor}>{text}</div> },
  UserText: ({ text }: { text: string }) => <>{text}</>
}))

const text = (i: number): RenderItem => ({ kind: 'text', uuid: `m${i}`, role: 'assistant', ts: null, model: null, text: `message ${i}` })
const items = Array.from({ length: 500 }, (_, i) => text(i))
const props = { hasMore: false, loadingOlder: false, loading: false, onReachTop: () => {} }
afterEach(() => { vi.restoreAllMocks() })

describe('a long chat', () => {
  it('leaves its messages alone while a reply is being written', () => {
    const { rerender } = render(<Transcript {...props} items={items} />)
    markdown.renders = 0
    for (const words of ['a', 'a b', 'a b c']) rerender(<Transcript {...props} items={items} livePreview={{ text: words, sealed: false } as never} />)
    expect(markdown.renders).toBe(3) // the reply itself, once per change
  })

  describe('far from the view', () => {
    let report: (near: (el: Element) => boolean) => void
    beforeEach(() => {
      const watched = new Set<Element>()
      report = near => { act(() => { callback([...watched].map(target => ({ target, isIntersecting: near(target) }))) }) }
      let callback: (entries: unknown[]) => void = () => {}
      vi.stubGlobal('IntersectionObserver', class {
        constructor(cb: typeof callback) { callback = cb }
        observe(el: Element): void { watched.add(el) }
        unobserve(el: Element): void { watched.delete(el) }
        disconnect(): void { watched.clear() }
      })
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
      const real = window.getComputedStyle.bind(window)
      vi.spyOn(window, 'getComputedStyle').mockImplementation(el => el.classList.contains('shelf') ? { height: '123.5px' } as CSSStyleDeclaration : real(el))
    })
    afterEach(() => { vi.unstubAllGlobals() })
    const has = (c: Element, uuid: string): boolean => c.querySelector(`[data-msg="${uuid}"]`) !== null

    it('empties a stretch but keeps its height, and draws it again when it comes near', () => {
      const { container } = render(<Transcript {...props} items={items} />)
      expect(container.querySelectorAll('.shelf').length).toBeGreaterThan(10)
      report(el => has(el, 'm499'))
      expect(has(container, 'm0')).toBe(false)
      expect(has(container, 'm499')).toBe(true)
      const first = container.querySelector<HTMLElement>('.shelf')!
      expect(first.style.height).toBe('123.5px')
      report(el => el === first)
      expect(has(container, 'm0')).toBe(true)
      expect(first.style.height).toBe('')
    })

    it('leaves the stretches as they are when older messages arrive above', () => {
      const { container, rerender } = render(<Transcript {...props} items={items.slice(100)} />)
      report(el => has(el, 'm499'))
      const older = markdown.renders
      rerender(<Transcript {...props} items={items} />)
      // The older messages, and the one stretch they join on to.
      expect(markdown.renders - older).toBeLessThan(200)
      expect(has(container, 'm300')).toBe(false)
    })

    it('draws the message the chat is sent to', () => {
      const { container, rerender } = render(<Transcript {...props} items={items} />)
      report(el => has(el, 'm499'))
      Element.prototype.scrollIntoView = vi.fn()
      rerender(<Transcript {...props} items={items} jumpTo="m20" />)
      rerender(<Transcript {...props} items={items} />)
      expect(has(container, 'm20')).toBe(true)
    })

    it('remembers which cards were open', () => {
      const shell: RenderItem = { kind: 'text', uuid: 'sh', role: 'assistant', ts: null, model: null, text: 'printed', literal: true }
      const { container } = render(<Transcript {...props} items={[shell, ...items]} />)
      const details = (): HTMLDetailsElement => container.querySelector('.shell-output-card details')!
      details().open = true
      fireEvent(details(), new Event('toggle'))
      report(el => has(el, 'm499'))
      expect(details()).toBeNull()
      report(() => true)
      expect(details().open).toBe(true)
      expect(container.querySelector('pre.shell-output')?.textContent).toBe('printed')
    })
  })

  it("builds a closed card's contents only once it's opened", () => {
    const tools: RenderItem[] = [1, 2].map(i => ({ kind: 'tool', uuid: `t${i}`, toolUseId: `u${i}`, name: 'Bash', input: { command: 'ls' }, result: { text: 'a file', isError: false }, subagentToolUseId: null }))
    const { container } = render(<Transcript {...props} items={tools} />)
    expect(container.querySelector('.tool')).toBeNull()
    fireEvent.click(container.querySelector('.tool-run-summary')!)
    expect(container.querySelectorAll('.tool')).toHaveLength(2)
    expect(container.querySelector('.tool-result')).toBeNull()
    fireEvent.click(container.querySelector('.tool summary')!)
    expect(container.querySelectorAll('.tool-result')).toHaveLength(1)
  })
})
