// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { Composer } from '../../src/renderer/components/Composer'
import { KeyWarningHost } from '../../src/renderer/components/KeyWarning'
import { QuestionCard } from '../../src/renderer/components/QuestionCard'
import { SettingsWindow } from '../../src/renderer/components/SettingsWindow'
import { forgetAllowedKeys, setKeyWarning } from '../../src/renderer/key-check'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import type { EnvVar } from '../../src/shared/env-types'

const v = (name: string): EnvVar => ({ name, locked: false, afterRestart: false })
const KEY = ['gs', 'k_', 'Qw8Zt2Lm9Xc4Vb7Nn1Rk5Jh3Gf6Ds0PaQw8Zt2Lm9Xc4Vb7N'].join('')
const button = (name: string): HTMLElement => screen.getByRole('button', { name })
const asked = (): HTMLElement | null => screen.queryByRole('alertdialog')

beforeEach(() => {
  setKeyWarning(true); forgetAllowedKeys()
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Windows' })
})

async function composer(vars: EnvVar[] = [], held: string | null = null) {
  fake.override({
    envList: () => Promise.resolve({ ok: true, vars }), envNameOf: () => Promise.resolve(held),
    envSet: name => Promise.resolve({ ok: true, vars: [...vars, v(name)] })
  })
  const onSend = vi.fn()
  const view = render(<><Composer sessionPk={1} running={false} cwd="C:\\p" onSend={onSend} onInterrupt={() => {}} /><KeyWarningHost /></>)
  const box = view.container.querySelector<HTMLTextAreaElement>('.composer-input')!
  const send = async (text: string): Promise<void> => {
    fireEvent.change(box, { target: { value: text, selectionStart: text.length, selectionEnd: text.length } }); await flush()
    fireEvent.keyDown(box, { key: 'Enter' }); await flush(3)
  }
  return { box, send, onSend }
}

describe('a key in a message', () => {
  it('holds the message, and says which key without showing it', async () => {
    const { box, send, onSend } = await composer()
    await send(`use ${KEY} for this`)
    expect(onSend).not.toHaveBeenCalled()
    expect(asked()!.textContent).toContain('Groq API key')
    expect(document.body.textContent!.replace(box.value, '')).not.toContain(KEY)
    // A second Enter lands on this one.
    expect(document.activeElement).toBe(button('Edit message'))
    fireEvent.click(button('Edit message')); await flush()
    expect(asked()).toBeNull()
    expect(box.value).toBe(`use ${KEY} for this`)
    expect(onSend).not.toHaveBeenCalled()
  })

  it('sends it anyway, and doesn\'t ask about that key again', async () => {
    const { send, onSend } = await composer()
    await send(`use ${KEY}`)
    fireEvent.click(button('Send anyway')); await flush()
    expect(onSend.mock.calls.map(c => c[0])).toEqual([`use ${KEY}`])
    await send(`again: ${KEY}`)
    expect(asked()).toBeNull()
    expect(onSend).toHaveBeenCalledTimes(2)
  })

  it('saves it as a variable and puts the name in the message, unsent', async () => {
    const { box, send, onSend } = await composer([v('GROQ_API_KEY')])
    await send(`use ${KEY} for this`)
    const name = screen.getByRole('textbox', { name: /Variable name/ }) as HTMLInputElement
    // Not over the one that's there.
    expect(name.value).toBe('GROQ_API_KEY_2')
    fireEvent.change(name, { target: { value: 'MY_GROQ' } })
    fireEvent.click(button('Save and use its name')); await flush(3)
    expect(fake.fn('envSet').mock.calls).toEqual([['MY_GROQ', KEY]])
    expect(box.value).toBe('use MY_GROQ for this')
    expect(asked()).toBeNull()
    expect(onSend).not.toHaveBeenCalled()
  })

  it('uses the variable that already has this value', async () => {
    const { box, send } = await composer([v('GROQ')], 'GROQ')
    await send(`use ${KEY}`)
    expect(asked()!.textContent).toContain('GROQ')
    fireEvent.click(button('Use its name')); await flush(3)
    expect(fake.fn('envSet')).not.toHaveBeenCalled()
    expect(box.value).toBe('use GROQ')
  })

  it('stays open when Windows won\'t save it', async () => {
    const { box, send } = await composer()
    fake.override({ envSet: () => Promise.resolve({ ok: false, error: 'Windows said no.' }) })
    await send(`use ${KEY}`)
    fireEvent.click(button('Save and use its name')); await flush(3)
    expect(asked()!.textContent).toContain('Windows said no.')
    expect(box.value).toContain(KEY)
  })

  it('looks in text pasted as a block too', async () => {
    const { box, send, onSend } = await composer()
    const pasted = `${'line\n'.repeat(60)}GROQ_API_KEY=${KEY}\n`
    fireEvent.paste(box, { clipboardData: { files: [], getData: () => pasted } }); await flush()
    await send('read this')
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.click(button('Save and use its name')); await flush(3)
    await send('read this')
    expect(onSend.mock.calls[0]![2][0].text).not.toContain(KEY)
  })

  it('says nothing when it\'s turned off', async () => {
    const { send, onSend } = await composer()
    setKeyWarning(false)
    await send(`use ${KEY}`)
    expect(asked()).toBeNull()
    expect(onSend).toHaveBeenCalledTimes(1)
  })
})

describe('a key anywhere else', () => {
  it('holds an answer typed to Claude\'s question', async () => {
    fake.override({ envList: () => Promise.resolve({ ok: true, vars: [] }), envNameOf: () => Promise.resolve(null), envSet: name => Promise.resolve({ ok: true, vars: [v(name)] }) })
    const onResolve = vi.fn()
    const input = { questions: [{ question: 'Which key?', header: 'Key', multiSelect: false, options: [{ label: 'None', description: '' }, { label: 'Later', description: '' }] }] }
    await renderSettled(<><QuestionCard req={{ id: 'r', toolName: 'AskUserQuestion', input } as never} onResolve={onResolve} /><KeyWarningHost /></>)
    const box = screen.getByRole('textbox') as HTMLInputElement
    fireEvent.change(box, { target: { value: KEY } })
    fireEvent.click(button('Send answer')); await flush(3)
    expect(onResolve).not.toHaveBeenCalled()
    fireEvent.click(button('Save and use its name')); await flush(3)
    expect(box.value).toBe('GROQ_API_KEY')
    fireEvent.click(button('Send answer')); await flush()
    expect(JSON.stringify(onResolve.mock.calls)).toContain('GROQ_API_KEY')
    expect(JSON.stringify(onResolve.mock.calls)).not.toContain(KEY)
  })

  it('is on until turned off in Settings > Environment variables', async () => {
    let settings = { ...DEFAULT_SETTINGS }
    fake.override({ getSettings: () => Promise.resolve(settings), updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) }, envList: () => Promise.resolve({ ok: true, vars: [] }) })
    await renderSettled(<SettingsWindow onClose={() => {}} />)
    fireEvent.click(button('Environment variables'))
    const box = screen.getByRole('checkbox', { name: /^Warn before sending a key/ }) as HTMLInputElement
    expect(box.checked).toBe(true)
    fireEvent.click(box); await flush()
    expect(fake.fn('updateSettings').mock.calls).toEqual([[{ keyWarning: false }]])
  })
})
