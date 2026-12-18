// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { fake } from './fake-api'
import { flush } from './render'
import { Composer } from '../../src/renderer/components/Composer'
import { APP_COMMANDS, type ClaudeCommand, type ClaudeInfo } from '../../src/shared/claude-info-types'

const cmd = (name: string, description = '', aliases: string[] = [], source: ClaudeCommand['source'] = 'builtin'): ClaudeCommand =>
  ({ name, description, argumentHint: '', aliases, source, plugin: null })
/** What Claude Code lists, with enough like-named ones to get in each other's way. */
const COMMANDS: ClaudeCommand[] = [
  cmd('compact', 'Free up context'), cmd('context', 'Show context use'), cmd('model', 'Choose a model'), cmd('mcp', 'MCP servers'),
  cmd('init', 'Make a CLAUDE.md'), cmd('code-review', 'Review changes'), cmd('security-review', 'Security review'), cmd('review', 'Review a PR'),
  cmd('plan-review', 'Review a plan', [], 'user'), cmd('cleanup', 'Scan for dead code', [], 'user'), cmd('superpowers:brainstorming', 'Before building', [], 'plugin'),
  ...APP_COMMANDS.map(c => ({ ...c, aliases: [...c.aliases], source: 'builtin' as const, plugin: null }))
]
const INFO: ClaudeInfo = { commands: COMMANDS, agents: [], models: [], version: '2.1.352', fetchedAt: 0 }

function mount(claudeInfo: () => Promise<unknown> = () => Promise.resolve({ ok: true, info: INFO })) {
  fake.override({ claudeInfo: claudeInfo as never, listProjectFiles: () => Promise.resolve(['src/plan.ts']) })
  const onSend = vi.fn()
  const view = render(<Composer sessionPk={1} running={false} cwd="C:\\p" onSend={onSend} onInterrupt={() => {}} />)
  const box = view.container.querySelector<HTMLTextAreaElement>('.composer-input')!
  const type = async (text: string): Promise<void> => { fireEvent.change(box, { target: { value: text, selectionStart: text.length, selectionEnd: text.length } }); await flush() }
  const key = async (k: string): Promise<void> => { fireEvent.keyDown(box, { key: k }); await flush() }
  const highlighted = (): string | undefined => view.container.querySelector('.composer-menu-item.selected .composer-menu-name')?.textContent ?? undefined
  return { box, type, key, onSend, highlighted }
}

describe('Enter in the / menu', () => {
  it('never sends a half-typed command: it fills in the highlighted one', async () => {
    const { box, type, key, onSend, highlighted } = mount()
    const whole = new Set(COMMANDS.flatMap(c => [c.name, ...c.aliases]))
    for (const { name } of COMMANDS) {
      for (let n = 0; n < name.length; n++) {
        const typed = name.slice(0, n)
        if (whole.has(typed)) continue
        await type(`/${typed}`)
        const pick = highlighted()
        expect(pick, `/${typed}`).toBeTruthy()
        await key('Enter')
        expect(onSend, `/${typed}`).not.toHaveBeenCalled()
        expect(box.value, `/${typed}`).toBe(`${pick} `)
      }
    }
  })
  it('reaches every command with the arrows', async () => {
    const { box, type, key, onSend, highlighted } = mount()
    for (let i = 0; i < COMMANDS.length; i++) {
      await type(''); await type('/')
      for (let n = 0; n < i; n++) await key('ArrowDown')
      const pick = highlighted()
      await key('Enter')
      expect(box.value).toBe(`${pick} `)
    }
    expect(onSend).not.toHaveBeenCalled()
  })
  it('sends a command typed in full', async () => {
    const { type, key, onSend } = mount()
    for (const { name } of COMMANDS.filter(c => !['rewind', 'variables'].includes(c.name))) {
      onSend.mockClear()
      await type(`/${name}`); await key('Enter')
      expect(onSend, name).toHaveBeenCalledTimes(1)
    }
  })
  it('takes one found only by its description, but not over a command that works unlisted', async () => {
    const { box, type, key, onSend, highlighted } = mount()
    await type('/dead')
    expect(highlighted()).toBe('/cleanup')
    await key('Enter')
    expect(box.value).toBe('/cleanup '); expect(onSend).not.toHaveBeenCalled()
    // /login isn't listed. Claude Code's terminal has it, so it goes as typed.
    await type('/login'); await key('Enter')
    expect(onSend.mock.calls[0]![0]).toBe('/login')
  })
  it('takes the highlighted one partway through a message, but leaves a path alone', async () => {
    const { box, type, key, onSend, highlighted } = mount()
    await type('then run /clean')
    expect(highlighted()).toBe('/cleanup')
    await key('Enter')
    expect(box.value).toBe('then run /cleanup '); expect(onSend).not.toHaveBeenCalled()
    // A word found only in a description isn't offered here: "/dead" is more likely a path.
    await type('look in /dead'); expect(highlighted()).toBeUndefined(); await key('Enter')
    expect(onSend.mock.calls[0]![0]).toBe('look in /dead')
  })
  it('never sends a skill mid-sentence, partly or fully typed, with or without words after it', async () => {
    const { box, type, key, onSend, highlighted } = mount()
    const skills = COMMANDS.filter(c => c.source !== 'builtin').map(c => c.name)
    for (const after of ['', ' and tell me']) for (const name of skills) for (let from = 0; from < name.length; from++) for (let to = from + 1; to <= name.length; to++) {
      const typed = name.slice(from, to)
      const before = `please use /${typed}`
      await type('')
      fireEvent.change(box, { target: { value: before + after, selectionStart: before.length, selectionEnd: before.length } }); await flush()
      const pick = highlighted()
      expect(pick, typed).toBeTruthy()
      await key('Enter')
      expect(onSend, typed).not.toHaveBeenCalled()
      expect(box.value, typed).toBe(`please use ${pick} ${after.trimStart()}`)
    }
  }, 30_000) // every part of every name: about 1 s here, over 5 s on CI
  it('sends on the next Enter, once the skill is in', async () => {
    const { type, key, onSend } = mount()
    await type('please use /cleanup'); await key('Enter')
    expect(onSend).not.toHaveBeenCalled()
    await key('Enter')
    expect(onSend.mock.calls[0]![0]).toBe('please use /cleanup ')
  })
  it('offers every command after a space or a blank line too', async () => {
    const { box, type, key, highlighted } = mount()
    await type('\n /comp')
    expect(highlighted()).toBe('/compact')
    await key('Enter')
    expect(box.value).toBe('\n /compact ')
  })
})

describe('Enter before the list has loaded', () => {
  function slow() {
    let answer: (v: unknown) => void = () => {}
    const m = mount(() => new Promise(r => { answer = r }))
    return { ...m, load: async (v: unknown = { ok: true, info: INFO }) => { answer(v); await flush() } }
  }
  it('waits, then fills in the match', async () => {
    const { box, type, key, onSend, load } = slow()
    await type('/comp'); await key('Enter')
    expect(onSend).not.toHaveBeenCalled()
    await load()
    expect(box.value).toBe('/compact '); expect(onSend).not.toHaveBeenCalled()
  })
  it('waits, then sends one typed in full', async () => {
    const { type, key, onSend, load } = slow()
    await type('/compact'); await key('Enter'); await load()
    expect(onSend).toHaveBeenCalledTimes(1)
  })
  it('does nothing by itself if you type on', async () => {
    const { box, type, key, onSend, load } = slow()
    await type('/co'); await key('Enter'); await type('/cont'); await load()
    expect(box.value).toBe('/cont'); expect(onSend).not.toHaveBeenCalled()
  })
  it('sends as typed when the list can\'t be had, or Esc closed it', async () => {
    const a = slow()
    await a.type('/mine'); await a.key('Enter'); await a.load({ ok: false, error: 'x' })
    expect(a.onSend).toHaveBeenCalledTimes(1)
    cleanup()
    const b = slow()
    await b.type('/mine'); await b.key('Escape'); await b.key('Enter')
    expect(b.onSend).toHaveBeenCalledTimes(1)
  })
})
