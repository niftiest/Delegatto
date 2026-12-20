// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Markdown } from '../../src/renderer/components/Markdown'
import { skinCss } from '../../src/shared/claude-page-fit'

const css = readFileSync('src/renderer/styles.css', 'utf8')
const wrapped = (code: string): boolean => {
  const { container, unmount } = render(<Markdown text={'```\n' + code + '\n```'} />)
  const drawn = container.querySelector('.md-code')!.classList.contains('drawn')
  unmount()
  return !drawn
}

describe('long lines in a code block', () => {
  it('wrap, at spaces where there are any', () => {
    expect(wrapped('reg add "HKLM\\SOFTWARE\\Microsoft" /v Name /t REG_DWORD /d 0 /f')).toBe(true)
    expect(css).toMatch(/\.md-code pre code \{[^}]*white-space:pre-wrap; overflow-wrap:anywhere;/)
    expect(css).toMatch(/\.mg-pre \{[^}]*white-space:pre-wrap; overflow-wrap:anywhere;/)
  })
  it('are copied exactly as written', () => {
    const copy = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copy } })
    const line = `reg add "HKLM\\SOFTWARE\\${'Long\\'.repeat(60)}Device" /v Name  /d "two  spaces" /f`
    const { container, unmount } = render(<Markdown text={'```\n' + line + '\n```'} />)
    expect(container.querySelector('pre')!.textContent!.trimEnd()).toBe(line)
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenCalledWith(line)
    unmount(); vi.unstubAllGlobals()
  })
  it('stay whole in a drawing, which wrapping would scramble', () => {
    expect(wrapped('┌────┐\n│ a  │\n└────┘')).toBe(false)
    expect(wrapped('src\n├── a.ts\n└── b.ts')).toBe(false)
    expect(wrapped('+----+----+\n| a  | b  |\n+----+----+')).toBe(false)
    expect(css).toMatch(/\.md-code\.drawn pre code \{[^}]*white-space:pre;/)
  })
  it("aren't mistaken for a drawing by a bar or a dash", () => {
    expect(wrapped('cat a.txt | grep -v "---" | sort')).toBe(true)
    expect(wrapped('git diff --stat\n+++ b/a.ts\n--- a/a.ts')).toBe(true)
  })
})

it('wrap on a remote session’s page too', () => {
  const hex = '#111111'
  const sheet = skinCss({ s1: hex, s2: hex, s3: hex, line: hex, tx: hex, txt: hex, mu: hex, accent: hex, accentHover: hex, onAccent: hex, mine: hex, font: 'A', mono: 'B', size: 15, bubbles: true, icon: { text: 'x', color: hex } })
  expect(sheet).toContain('[data-cds="Prose"] :is(pre, pre code) { white-space:pre-wrap !important; overflow-wrap:anywhere !important; }')
})
