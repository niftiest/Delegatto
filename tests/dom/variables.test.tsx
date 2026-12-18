// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { Composer } from '../../src/renderer/components/Composer'
import { VariablesSettings } from '../../src/renderer/components/VariablesSettings'

const v = (name: string, over = {}) => ({ name, locked: false, afterRestart: false, ...over })
const list = { ok: true as const, vars: [v('OPENAI_KEY'), v('Path', { locked: true }), v('STRIPE_KEY')] }

beforeEach(() => { vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)') })
let nextPk = 900
async function composer(props: object = {}): Promise<{ box: HTMLTextAreaElement; onSend: ReturnType<typeof vi.fn>; onInterrupt: ReturnType<typeof vi.fn> }> {
  fake.override({ envList: () => Promise.resolve(list), envSet: (name: string) => Promise.resolve({ ok: true as const, vars: [...list.vars, v(name)] }) })
  const onSend = vi.fn(), onInterrupt = vi.fn()
  await renderSettled(<Composer sessionPk={nextPk++} running={false} onSend={onSend} onInterrupt={onInterrupt} {...props} />)
  return { box: document.querySelector<HTMLTextAreaElement>('.composer-input')!, onSend, onInterrupt }
}
const openVariables = async (): Promise<void> => {
  fireEvent.click(screen.getByLabelText('Add to message')); fireEvent.click(screen.getByText('Variables')); await flush()
}
const type = (el: Element, value: string): void => { fireEvent.change(el, { target: { value } }) }

describe('variables by the message box', () => {
  it('the + menu lists them, and a click puts the name at the cursor', async () => {
    const { box } = await composer()
    type(box, 'use  please'); box.setSelectionRange(4, 4); fireEvent.select(box)
    await openVariables()
    expect(screen.queryByText('Path')).toBeNull()
    fireEvent.click(screen.getByText('STRIPE_KEY')); await flush()
    expect(box.value).toBe('use STRIPE_KEY please')
    expect(screen.queryByRole('dialog', { name: 'Variables' })).toBeNull()
  })
  it('saves a new one and adds its name, never its value', async () => {
    const { box, onSend } = await composer()
    await openVariables()
    type(screen.getByLabelText('Name'), 'NEW_KEY'); type(screen.getByLabelText('Value'), 'sk-1')
    expect(screen.getByLabelText('Value').getAttribute('type')).toBe('password')
    fireEvent.click(screen.getByText('Save')); await flush()
    expect(fake.fn('envSet').mock.calls).toEqual([['NEW_KEY', 'sk-1']])
    expect(box.value).toBe('NEW_KEY ')
    expect(onSend).not.toHaveBeenCalled()
  })
  it('/variables opens it, even while Claude replies, and Esc only closes it', async () => {
    const { box, onSend, onInterrupt } = await composer({ running: true })
    type(box, '/variables '); fireEvent.keyDown(box, { key: 'Enter' }); await flush()
    expect(screen.getByRole('dialog', { name: 'Variables' })).toBeTruthy()
    expect(box.value).toBe(''); expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' }); await flush()
    expect(screen.queryByRole('dialog', { name: 'Variables' })).toBeNull()
    expect(onInterrupt).not.toHaveBeenCalled()
  })
  it('warns about a key Claude Code would bill to, and about replacing one', async () => {
    await composer()
    await openVariables()
    type(screen.getByLabelText('Name'), 'anthropic_api_key')
    expect(screen.getByText(/instead of your plan/)).toBeTruthy()
    type(screen.getByLabelText('Name'), 'stripe_key')
    expect(screen.getByText(/Replaces the value/)).toBeTruthy()
    type(screen.getByLabelText('Name'), 'bad name')
    expect((screen.getByText('Save') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('attaching files', () => {
  const files = (): File[] => [new File(['x'], 'shot.png', { type: 'image/png' }), new File(['x'], 'my plan.docx', { type: 'application/msword' }), new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })]
  const paths = (): void => { fake.override({ pathForFile: (f: File) => Promise.resolve(`C:\\d\\${f.name}`) }) }
  const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 5)); await flush() } }

  it('from the menu: pictures as pictures, anything else as a path Claude can open', async () => {
    const { box } = await composer(); paths()
    type(box, 'read'); box.setSelectionRange(4, 4); fireEvent.select(box)
    fireEvent.click(screen.getByLabelText('Add to message'))
    expect(screen.getByText('Attach files or photos')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Files to attach'), { target: { files: files() } }); await settle()
    expect(box.value).toBe('read @"C:\\d\\my plan.docx" @C:\\d\\logo.svg ')
    expect(document.querySelectorAll('.composer-thumb')).toHaveLength(1)
  })
  it('dropping or pasting a file does the same', async () => {
    const { box } = await composer(); paths()
    fireEvent.drop(document.querySelector('.composer-box')!, { dataTransfer: { files: [files()[1]], types: ['Files'] } }); await settle()
    expect(box.value).toBe('@"C:\\d\\my plan.docx" ')
    type(box, '')
    fireEvent.paste(box, { clipboardData: { files: [files()[2]], getData: () => '' } }); await settle()
    expect(box.value).toBe('@C:\\d\\logo.svg ')
  })
})

describe('Settings > Environment variables', () => {
  async function open(): Promise<void> {
    fake.override({ envList: () => Promise.resolve(list), envReveal: () => Promise.resolve('sk-9'), envRemove: () => Promise.resolve({ ok: true as const, vars: [v('OPENAI_KEY')] }), envSet: () => Promise.resolve(list) })
    await renderSettled(<VariablesSettings />)
  }
  const row = (name: string): HTMLElement => screen.getAllByTestId('env-row').find(r => r.querySelector('.ms-name')!.textContent === name)!
  const press = (name: string, label: string): void => { fireEvent.click([...row(name).querySelectorAll('button')].find(b => b.textContent === label)!) }

  it('hides values until asked, copies the name, and leaves Path alone', async () => {
    const copied = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    await open()
    expect(document.body.textContent).not.toContain('sk-9')
    press('STRIPE_KEY', 'Show'); await flush()
    expect(row('STRIPE_KEY').textContent).toContain('sk-9')
    press('STRIPE_KEY', 'Copy name'); await flush()
    expect(copied).toHaveBeenCalledWith('STRIPE_KEY')
    expect([...row('Path').querySelectorAll('button')].map(b => b.textContent)).toEqual(['Show', 'Copy name'])
  })
  it('reads them again when you come back to the window', async () => {
    await open()
    fake.override({ envList: () => Promise.resolve({ ok: true as const, vars: [v('FROM_WINDOWS')] }) })
    fireEvent.focus(window); await flush()
    expect(row('FROM_WINDOWS')).toBeTruthy()
  })
  it('edits and, after asking, deletes', async () => {
    await open()
    press('STRIPE_KEY', 'Edit'); await flush()
    type(row('STRIPE_KEY').querySelector('input')!, 'sk-2'); press('STRIPE_KEY', 'Save'); await flush()
    expect(fake.fn('envSet').mock.calls).toEqual([['STRIPE_KEY', 'sk-2']])
    press('STRIPE_KEY', 'Delete'); expect(fake.fn('envRemove').mock.calls).toEqual([])
    press('STRIPE_KEY', 'Yes, delete'); await flush()
    expect(fake.fn('envRemove').mock.calls).toEqual([['STRIPE_KEY']])
    expect(screen.getAllByTestId('env-row')).toHaveLength(1)
  })
})
