// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { Markdown } from '../../src/renderer/components/Markdown'
import { ToolCard } from '../../src/renderer/components/ToolCard'

const colored = (cls: string): string[] => [...document.querySelectorAll(`.hljs-${cls}`)].map(e => e.textContent!)
const tool = (name: string, input: unknown, result: string | null = null) =>
  render(<ToolCard defaultOpen item={{ kind: 'tool', uuid: 'u', toolUseId: 't', name, input, subagentToolUseId: null, result: result === null ? null : { text: result, isError: false } } as never} />)

describe('colored code in a chat', () => {
  it('colors a code block, also while it’s still being written', () => {
    render(<Markdown text={'```ts\nconst a = "x"\n```'} />)
    expect(colored('keyword')).toEqual(['const'])
    render(<Markdown highlight={false} text={'```python\nimport os'} />)
    expect(colored('keyword')).toContain('import')
  })

  it('shows a command as a command', () => {
    tool('Bash', { command: 'cd /x\necho "hi"', description: 'Say hi' })
    expect(document.querySelector('.tool-command')!.textContent).toBe('$ cd /x\necho "hi"')
    expect(colored('string')).toContain('"hi"')
    expect(document.body.textContent).toContain('Say hi')
  })

  it('colors what an edit changes, in the file’s language', () => {
    tool('Edit', { file_path: 'a.ts', old_string: 'const a = 1', new_string: 'const b = 2' })
    expect([...document.querySelectorAll('.perm-diff-line')].map(l => l.textContent)).toEqual(['- const a = 1', '+ const b = 2'])
    expect(colored('keyword')).toEqual(['const', 'const'])
  })

  it('colors a file Claude read, beside its line numbers', () => {
    tool('Read', { file_path: 'a.py' }, '     1\timport os\n     2\tx = 1')
    expect(colored('keyword')).toEqual(['import'])
    expect(document.querySelectorAll('.code-line-no')).toHaveLength(2)
    expect(document.querySelector('.tool-result')!.textContent).toBe('     1\timport os\n     2\tx = 1')
  })

  it('colors output only when it’s JSON', () => {
    tool('Bash', { command: 'x' }, '{"a": 1}')
    expect(document.querySelector('.tool-result .hljs-number')!.textContent).toBe('1')
    document.body.innerHTML = ''
    tool('Bash', { command: 'x' }, 'import this is not code')
    expect(document.querySelector('.tool-result [class^=hljs]')).toBeNull()
  })
})
