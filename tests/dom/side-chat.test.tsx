// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { SplitApp } from '../../src/renderer/SplitApp'
import { KeyWarningHost } from '../../src/renderer/components/KeyWarning'
import { forgetAllowedKeys, setKeyWarning } from '../../src/renderer/key-check'
import type { SideChat, SideTurn } from '../../src/shared/side-chat'
import type { ProjectSettings } from '../../src/shared/project-options'

const plant = channel(1, 'PlantPal')
const chat = session(11, 'Water schedule')
const KEY = ['gs', 'k_', 'Qw8Zt2Lm9Xc4Vb7Nn1Rk5Jh3Gf6Ds0PaQw8Zt2Lm9Xc4Vb7N'].join('')
const turn = (id: number, state: SideTurn['state'], text = ''): SideTurn => ({ id, question: `question ${id}`, state, text, at: Date.now() })

let side: SideChat
let saved: ProjectSettings
beforeEach(() => { setKeyWarning(true); forgetAllowedKeys(); window.localStorage.clear() })

function wire(turns: SideTurn[], settings: ProjectSettings): void {
  side = { turns, inProject: turns.length > 0 }
  saved = { ...settings }
  fake.override({
    listChannels: () => Promise.resolve([plant]),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    // Opens the chat at once, as after an update.
    takeResumedChat: () => Promise.resolve({ projectDir: plant.dirName, sessionPk: 11 } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    listSessions: () => Promise.resolve([chat]),
    sideChat: () => Promise.resolve(side),
    getProjectSettings: () => Promise.resolve(saved),
    setProjectSettings: (_pk, patch) => { saved = { ...saved, ...patch } as ProjectSettings; return Promise.resolve(saved) }
  })
}
async function mainWindow(turns: SideTurn[] = [], settings: ProjectSettings = { filesExpanded: true }): Promise<void> {
  wire(turns, settings)
  await renderSettled(<><App /><KeyWarningHost /></>)
  await flush(12)
}
async function splitWindow(turns: SideTurn[] = []): Promise<void> {
  wire(turns, {})
  fake.override({ splitViewGet: () => Promise.resolve({
    layout: 'halves', ratios: {}, bounds: null, maximized: false, minimized: false, open: true,
    panes: [{ sessionPk: 11, projectDir: plant.dirName }, null]
  }) })
  await renderSettled(<><SplitApp /><KeyWarningHost /></>)
  await flush(5)
}
async function mainHas(turns: SideTurn[]): Promise<void> {
  side = { turns, inProject: turns.length > 0 }
  await act(async () => { fake.emit('onSideChatChanged', 11) })
  await flush()
}
async function type(box: HTMLTextAreaElement, text: string): Promise<void> {
  fireEvent.change(box, { target: { value: text, selectionStart: text.length, selectionEnd: text.length } }); await flush()
  fireEvent.keyDown(box, { key: 'Enter' }); await flush(5)
}
const main = (): HTMLTextAreaElement => document.querySelector<HTMLTextAreaElement>('.composer-input')!
const panel = (): HTMLElement | null => screen.queryByRole('complementary', { name: 'Side chat' })
const strip = (): HTMLElement | null => screen.queryByRole('button', { name: /^Open side chat/ })
const box = (): HTMLTextAreaElement => within(panel()!).getByRole('textbox') as HTMLTextAreaElement
const files = (): boolean => document.querySelector('.crail:not(.side-panel)') !== null

describe('the side chat in the main window', () => {
  it('isn\'t there until /btw is used', async () => {
    await mainWindow()
    expect(files()).toBe(true)
    expect(panel()).toBeNull(); expect(strip()).toBeNull()
  })

  it('/btw opens it in place of Files, and asks', async () => {
    await mainWindow()
    await type(main(), '/btw why this?')
    expect(fake.fn('sideAsk').mock.calls).toEqual([[11, 'why this?']])
    expect(panel()).not.toBeNull()
    expect(files()).toBe(false)
    expect(document.activeElement).toBe(box())
    // Files' own choice is kept for when it's closed.
    expect(saved).toMatchObject({ sideExpanded: true, filesExpanded: true })
  })

  it('/btw on its own only opens it', async () => {
    await mainWindow()
    await type(main(), '/btw')
    expect(panel()).not.toBeNull()
    expect(fake.fn('sideAsk')).not.toHaveBeenCalled()
  })

  it('starts collapsed, and opens the way the project left it', async () => {
    await mainWindow([turn(1, 'done', 'because')])
    expect(panel()).toBeNull()
    expect(files()).toBe(true)
    fireEvent.click(strip()!); await flush()
    expect(panel()!.textContent).toContain('because')
    expect(saved.sideExpanded).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse side chat' })); await flush()
    expect(saved.sideExpanded).toBe(false)
    expect(strip()).not.toBeNull()
    expect(files()).toBe(true)
  })

  it('is open again for a project that left it open', async () => {
    await mainWindow([turn(1, 'done', 'because')], { filesExpanded: true, sideExpanded: true })
    expect(panel()).not.toBeNull()
    expect(files()).toBe(false)
  })

  it('opening Files collapses it', async () => {
    await mainWindow([turn(1, 'done', 'because')], { filesExpanded: false, sideExpanded: true })
    fireEvent.click(document.querySelector('.crail-collapsed:not(.side-strip) .crail-strip-expand')!); await flush()
    expect(files()).toBe(true)
    expect(panel()).toBeNull()
    expect(saved).toMatchObject({ sideExpanded: false, filesExpanded: true })
  })

  it('takes follow-ups while it\'s answering; a waiting one can be taken out, and Esc stops the answer', async () => {
    await mainWindow([turn(1, 'asking')], { sideExpanded: true })
    await type(box(), 'and then?')
    expect(fake.fn('sideAsk').mock.calls).toEqual([[11, 'and then?']])
    expect(box().value).toBe('')
    await mainHas([turn(1, 'asking'), turn(2, 'waiting')])
    fireEvent.click(screen.getByRole('button', { name: 'Don\'t ask this' }))
    expect(fake.fn('sideDrop').mock.calls).toEqual([[11, 2]])
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(fake.fn('sideStop')).toHaveBeenCalledTimes(1)
    expect(fake.fn('interrupt')).not.toHaveBeenCalled()
  })

  it('✕ ends it, and Files comes back', async () => {
    await mainWindow([turn(1, 'done', 'because')], { filesExpanded: true, sideExpanded: true })
    fireEvent.click(screen.getByRole('button', { name: 'End this side chat' })); await flush()
    expect(fake.fn('sideClose').mock.calls).toEqual([[11]])
    await mainHas([])
    expect(panel()).toBeNull(); expect(strip()).toBeNull()
    expect(files()).toBe(true)
  })

  it('holds a follow-up with a key in it', async () => {
    await mainWindow([turn(1, 'done', 'ok')], { sideExpanded: true })
    await type(box(), `use ${KEY}`)
    expect(screen.getByRole('alertdialog').textContent).toContain('Groq')
    fireEvent.click(screen.getByRole('button', { name: 'Edit message' })); await flush()
    expect(fake.fn('sideAsk')).not.toHaveBeenCalled()
    expect(box().value).toBe(`use ${KEY}`)
  })
})

describe('the side chat in a split pane', () => {
  afterEach(() => { vi.restoreAllMocks() })
  it.each([[900, true], [500, false]])('a pane %ipx wide makes room for it: %s', async (width, room) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
    await splitWindow([turn(1, 'done', 'because')])
    expect(document.querySelector('[data-pane="0"]')!.classList.contains('side-room')).toBe(room)
  })

  it('opens over the pane, and collapses to a tab', async () => {
    await splitWindow()
    expect(panel()).toBeNull()
    await type(main(), '/btw why?')
    expect(document.querySelector('[data-pane="0"]')!.contains(panel())).toBe(true)
    await mainHas([turn(1, 'done', 'because')])
    fireEvent.click(screen.getByRole('button', { name: 'Collapse side chat' })); await flush()
    expect(panel()).toBeNull()
    expect(strip()!.textContent).toContain('/btw')
  })
})
