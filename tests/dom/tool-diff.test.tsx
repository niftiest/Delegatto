// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { ToolCard } from '../../src/renderer/components/ToolCard'
import type { RenderItem } from '../../src/shared/types'

type ToolItem = Extract<RenderItem, { kind: 'tool' }>
const tool = (name: string, input: unknown): ToolItem =>
  ({ kind: 'tool', uuid: 't', toolUseId: 'tu', name, input, result: { text: 'ok', isError: false }, subagentToolUseId: null })

describe('Edit and Write calls in the transcript', () => {
  it('shows an edit as the lines it changed', () => {
    const { container } = render(<ToolCard item={tool('Edit', { file_path: 'a.ts', old_string: 'one\ntwo', new_string: 'one\nthree' })} defaultOpen />)
    const lines = [...container.querySelectorAll('.perm-diff-line')].map(l => [l.className.split(' ')[1], l.textContent])
    expect(lines).toEqual([['same', '  one'], ['removed', '- two'], ['added', '+ three']])
    expect(container.querySelector('.perm-diff-path')?.textContent).toBe('a.ts')
    expect(container.querySelector('pre')?.textContent).toBe('ok') // only the result, no input JSON
  })

  it('shows a new file as added lines', () => {
    const { container } = render(<ToolCard item={tool('Write', { file_path: 'b.ts', content: 'x\ny' })} defaultOpen />)
    expect(container.querySelectorAll('.perm-diff-line.added')).toHaveLength(2)
  })

  it('keeps the input JSON for other tools', () => {
    const { container } = render(<ToolCard item={tool('Read', { file_path: 'c.ts' })} defaultOpen />)
    expect(container.querySelector('.perm-diff')).toBeNull()
    expect(container.querySelector('pre')?.textContent).toContain('"file_path": "c.ts"')
  })
})
