// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { AppDialogHost } from '../../src/renderer/components/AppDialog'
import { App } from '../../src/renderer/App'
import { SettingsWindow } from '../../src/renderer/components/SettingsWindow'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { CLAUDE_TOO_OLD, END_REMOTE_TEXT, type RemoteChat } from '../../src/shared/remote-chats'
import { FIT_CSS, REMOTE_BAR_CSS, REMOTE_RAIL_CSS, BOX_READY, boxHas, OPEN_RAIL, CHANGE_MODE, COMPACT, pickChoice, READ_CHOICES, SESSION_CONTROLS, NOTICE_SHOWN, PRESS_NOTICE } from '../../src/shared/claude-page-fit'

const plant = channel(1, 'PlantPal')
const remote = (id: string, over: Partial<RemoteChat> = {}): RemoteChat => ({ id: `session_${id}`, title: `Remote ${id}`, place: 'app · dev', detail: '', state: 'idle', connected: true, lastEventAt: '2026-12-18T08:00:00Z', local: null, ...over })

let answer: { ok: true; value: RemoteChat[] } | { ok: false; error: string }
const CONTROLS = { model: 'Opus 5.5', effort: 'Medium', mode: 'Bypass permissions', change: 'Switch to Auto', context: '43%', busy: false }
async function openApp(on = true, remotePage: 'ask' | 'on' | 'off' = 'off'): Promise<void> {
  let settings = { ...DEFAULT_SETTINGS, remoteChats: on, remotePage }
  fake.override({
    getSettings: () => Promise.resolve(settings),
    updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) },
    listChannels: () => Promise.resolve([plant]),
    listSessions: () => Promise.resolve([session(11, 'Water schedule')]),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    remoteChats: () => Promise.resolve(answer)
  })
  await renderSettled(<><App /><AppDialogHost /></>)
  await flush()
}
const view = (): HTMLElement | null => document.querySelector('webview')
const row = (name: string): HTMLElement => screen.getByRole('option', { name: new RegExp(name) })

beforeEach(() => { window.localStorage.clear(); answer = { ok: true, value: [remote('A', { state: 'waiting' }), remote('B', { connected: false })] } })
afterEach(() => { vi.useRealTimers() })

describe('Remote Control chats', () => {
  it('are neither asked for nor shown while turned off', async () => {
    await openApp(false)
    expect(screen.queryByText('Remote Sessions')).toBeNull()
    expect(fake.fn('remoteChats')).not.toHaveBeenCalled()
  })

  it('lists only the ones online, with what they are doing', async () => {
    // Claude Code calls the feature Remote Control; the section has its own name.
    await openApp()
    expect(screen.getByText('Remote Sessions')).toBeTruthy()
    expect(row('Remote A').textContent).toContain('Waiting for you')
    expect(screen.queryByText('Remote B')).toBeNull()
    expect(screen.queryByText(/offline/i)).toBeNull()
  })

  it('looks like a project in the list: an icon, how long ago, and a line of what it said', async () => {
    const ago = new Date(Date.now() - 9 * 60_000).toISOString()
    answer = { ok: true, value: [
      remote('A', { detail: 'Fixed the login', place: 'shop · dev', state: 'idle', lastEventAt: ago }),
      remote('C', { detail: '', place: 'shop · dev', state: 'working', lastEventAt: ago })
    ] }
    await openApp()
    const a = row('Remote A')
    expect(a.querySelector('.ch-avatar')!.textContent).toBe('RA')
    expect(a.querySelector('time')!.textContent).toBe('9m')
    expect(a.querySelector('.ch-preview')!.textContent).toBe('Fixed the login')
    expect(a.title).toBe('Remote A\nshop · dev')
    expect(within(a).queryByRole('img', { name: 'Working' })).toBeNull()
    expect(within(row('Remote C')).getByRole('img', { name: 'Working' })).toBeTruthy()
    expect(row('Remote C').querySelector('.ch-preview')!.textContent).toBe('Working · shop · dev')
  })

  it('rings the icon of a project while a chat in it is working, also with the list collapsed', async () => {
    await openApp()
    const plantRow = (): HTMLElement => screen.getByText('PlantPal').closest<HTMLElement>('.ch')!
    expect(within(plantRow()).queryByRole('img', { name: 'Working' })).toBeNull()
    act(() => { fake.emit('onActiveChanged', [{ sessionPk: 11, projectId: plant.id, state: 'working' }]) })
    expect(within(plantRow()).getByRole('img', { name: 'Working' })).toBeTruthy()
    act(() => { fake.emit('onActiveChanged', [{ sessionPk: 11, projectId: plant.id, state: 'working' }, { sessionPk: 12, projectId: plant.id, state: 'waiting' }]) })
    expect(within(plantRow()).getByRole('img', { name: 'Waiting for you' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse chat list' }))
    expect(document.querySelector('.iconrail-item .state-ring[data-state="waiting"]')).not.toBeNull()
    act(() => { fake.emit('onActiveChanged', []) })
    expect(document.querySelector('.state-ring')).toBeNull()
  })

  it('opens one as its page on claude.ai in place of the chat, and a project puts the chat back', async () => {
    await openApp()
    fireEvent.click(row('Remote A')); await flush()
    expect(view()!.getAttribute('src')).toBe('https://claude.ai/code/session_A')
    expect(view()!.getAttribute('partition')).toBe('persist:claude-web')
    expect(view()!.hasAttribute('preload')).toBe(false)
    // Signing in with Google opens a window.
    expect(view()!.getAttribute('allowpopups')).toBe('true')
    expect(row('Remote A').getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByText('PlantPal')); await flush()
    expect(screen.queryByRole('region', { name: 'Remote A' })).toBeNull()
  })

  it('keeps pages loaded while you are elsewhere, like browser tabs', async () => {
    answer = { ok: true, value: [remote('A'), remote('C')] }
    await openApp()
    const all = (): Element[] => [...document.querySelectorAll('webview')]
    const showing = (): string[] => [...document.querySelectorAll('.remote-view:not(.away)')].map(v => v.getAttribute('aria-label')!)
    fireEvent.click(row('Remote A')); await flush()
    const a = all()[0]!
    fireEvent.click(row('Remote C')); await flush()
    expect(showing()).toEqual(['Remote C'])
    const c = all()[1]!
    fireEvent.click(screen.getByText('PlantPal')); await flush()
    expect(showing()).toEqual([])
    fireEvent.click(row('Remote A')); await flush()
    expect(showing()).toEqual(['Remote A'])
    // Moving one in the document would load it again, so they stay in the order they were opened.
    expect(all()).toEqual([a, c])
    fireEvent.click(within(screen.getByRole('region', { name: 'Remote A' })).getByRole('button', { name: 'Close' })); await flush()
    expect(all()).toEqual([c])
    expect(showing()).toEqual([])
  })

  it('lets go of the page unused the longest once many are open', async () => {
    const ids = ['A', 'C', 'D', 'E', 'F', 'G', 'H']
    answer = { ok: true, value: ids.map(i => remote(i)) }
    await openApp()
    for (const i of ['A', 'C', 'A', 'D', 'E', 'F', 'G', 'H']) { fireEvent.click(row(`Remote ${i}`)); await flush() }
    expect([...document.querySelectorAll('webview')].map(v => v.getAttribute('src')!.slice(-1))).toEqual(['A', 'D', 'E', 'F', 'G', 'H'])
  })

  /** Stands in for claude.ai's page, which happy-dom can't load. */
  const page = (): { insertCSS: ReturnType<typeof vi.fn>; removeInsertedCSS: ReturnType<typeof vi.fn>; executeJavaScript: ReturnType<typeof vi.fn>; shown: boolean } => {
    const p = { shown: false, insertCSS: vi.fn(() => Promise.resolve('key')), removeInsertedCSS: vi.fn(() => Promise.resolve()), executeJavaScript: vi.fn((s: string) => Promise.resolve(s === NOTICE_SHOWN ? p.shown : true)) }
    Object.assign(view()!, { insertCSS: p.insertCSS, removeInsertedCSS: p.removeInsertedCSS, executeJavaScript: p.executeJavaScript })
    return p
  }
  const ready = async (): Promise<void> => { act(() => { view()!.dispatchEvent(new Event('dom-ready')) }); await flush() }

  it('leaves the page alone until allowed, and asks once', async () => {
    await openApp(true, 'ask')
    fireEvent.click(row('Remote A')); await flush()
    const p = page(); await ready()
    expect(p.insertCSS).not.toHaveBeenCalled(); expect(p.executeJavaScript).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Keep it as it is' })); await flush()
    expect(fake.fn('updateSettings').mock.calls).toEqual([[{ remotePage: 'off' }]])
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    await ready()
    expect(p.insertCSS).not.toHaveBeenCalled(); expect(p.executeJavaScript).not.toHaveBeenCalled()
  })

  it('once allowed, hides the parts Delegatto already has, after each load', async () => {
    await openApp(true, 'ask')
    fireEvent.click(row('Remote A')); await flush()
    const p = page(); await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Allow' })); await flush()
    expect(fake.fn('updateSettings').mock.calls).toEqual([[{ remotePage: 'on' }]])
    expect(p.insertCSS.mock.calls).toEqual([[FIT_CSS + REMOTE_BAR_CSS + REMOTE_RAIL_CSS]])
    await ready()
    expect(p.insertCSS).toHaveBeenCalledTimes(2)
  })

  it("gives claude.ai's own bar back for its menu and Share, and takes it off again", async () => {
    await openApp(true, 'on')
    fireEvent.click(row('Remote A')); await flush()
    const p = page(); await ready()
    const bar = screen.getByRole('button', { name: "claude.ai's bar" })
    fireEvent.click(bar); await flush()
    expect(bar.getAttribute('aria-pressed')).toBe('true')
    expect(p.removeInsertedCSS).toHaveBeenCalledWith('key')
    expect(p.insertCSS.mock.calls.at(-1)).toEqual([FIT_CSS + REMOTE_RAIL_CSS])
    fireEvent.click(bar); await flush()
    expect(p.insertCSS.mock.calls.at(-1)).toEqual([FIT_CSS + REMOTE_BAR_CSS + REMOTE_RAIL_CSS])
  })

  it("keeps claude.ai's side panel in a blade of its own for each chat, closed to begin with", async () => {
    answer = { ok: true, value: [remote('A'), remote('C')] }
    await openApp(true, 'on')
    fireEvent.click(row('Remote A')); await flush()
    const p = page(); await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Show the environment panel' })); await flush()
    expect(p.insertCSS.mock.calls.at(-1)).toEqual([FIT_CSS + REMOTE_BAR_CSS])
    expect(p.executeJavaScript).toHaveBeenCalledWith(OPEN_RAIL)
    expect(screen.getByRole('button', { name: 'Hide the environment panel' })).toBeTruthy()
    fireEvent.click(row('Remote C')); await flush()
    const shown = document.querySelector<HTMLElement>('.remote-view:not(.away)')!
    expect(within(shown).getByRole('button', { name: 'Show the environment panel' })).toBeTruthy()
  })

  describe('ending one from here', () => {
    const open = async (found: string): Promise<{ insertText: ReturnType<typeof vi.fn>; sendInputEvent: ReturnType<typeof vi.fn> }> => {
      await openApp(true, 'on')
      fireEvent.click(row('Remote A')); await flush()
      const p = page(), keys = { insertText: vi.fn(() => Promise.resolve()), sendInputEvent: vi.fn(() => Promise.resolve()) }
      Object.assign(view()!, keys)
      p.executeJavaScript.mockImplementation((s: string) => Promise.resolve(s === SESSION_CONTROLS ? CONTROLS : s === NOTICE_SHOWN ? false : s === BOX_READY ? found : s === boxHas(END_REMOTE_TEXT) ? keys.sendInputEvent.mock.calls.length === 0 : true))
      await ready()
      fireEvent.click(await screen.findByRole('button', { name: 'Session options' }))
      const on = screen.getByRole('switch', { name: 'Remote Control for this chat' })
      expect(on.getAttribute('aria-checked')).toBe('true')
      fireEvent.click(on); await flush()
      return keys
    }
    it('asks first, then tells the PC running it, and waits for it to go', async () => {
      const keys = await open('ready')
      expect(keys.insertText).not.toHaveBeenCalled()
      expect(await screen.findByText(/can only be done at the PC running it/)).toBeTruthy()
      fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'End this remote session?' })).getByRole('button', { name: 'End session' }))
      await screen.findByText(/Ending the remote session/)
      await vi.waitFor(() => expect(keys.sendInputEvent.mock.calls.map(c => (c as unknown[])[0])).toEqual([{ type: 'keyDown', keyCode: 'Enter' }, { type: 'keyUp', keyCode: 'Enter' }]))
      expect(keys.insertText.mock.calls).toEqual([[END_REMOTE_TEXT]])
      answer = { ok: true, value: [remote('A', { connected: false })] }
      act(() => { window.dispatchEvent(new Event('focus')) }); await flush()
      expect(screen.queryByText(/Ending the remote session/)).toBeNull()
      expect(screen.getByText(/This session is offline/)).toBeTruthy()
    })
    it('leaves a message the user was writing alone', async () => {
      const keys = await open('draft')
      fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'End this remote session?' })).getByRole('button', { name: 'End session' })); await flush()
      expect(await screen.findByText(/a message you haven.t sent/)).toBeTruthy()
      expect(keys.insertText).not.toHaveBeenCalled(); expect(keys.sendInputEvent).not.toHaveBeenCalled()
    })
  })

  it("has Project options' own controls for the session, worked by the page's", async () => {
    await openApp(true, 'on')
    fireEvent.click(row('Remote A')); await flush()
    const p = page(), list = { models: [{ id: 'opus', label: 'Opus 5.5' }, { id: 'haiku', label: 'Haiku 5.5' }], model: 'opus', efforts: ['Low', 'Medium'] }
    let busy = true
    p.executeJavaScript.mockImplementation((s: string) => Promise.resolve(s === SESSION_CONTROLS ? { ...CONTROLS, busy } : s === READ_CHOICES ? list : s === NOTICE_SHOWN ? false : true))
    expect(screen.queryByRole('button', { name: 'Session options' })).toBeNull()
    await ready()
    const button = await screen.findByRole('button', { name: 'Session options' })
    expect(button.title).toBe('Bypass permissions · Opus 5.5')
    expect(p.executeJavaScript).not.toHaveBeenCalledWith(READ_CHOICES, true)
    fireEvent.click(button); await flush()
    const pick = (name: string): HTMLSelectElement => screen.getByRole('combobox', { name })
    const options = (name: string): string[] => [...pick(name).options].map(o => o.text)
    expect([options('Mode'), options('Model'), options('Effort')]).toEqual([['Bypass permissions', 'Auto'], ['Opus 5.5', 'Haiku 5.5'], ['Low', 'Medium']])
    expect([pick('Model').value, pick('Effort').value]).toEqual(['opus', 'Medium'])
    expect(screen.getByText('43%')).toBeTruthy()
    fireEvent.change(pick('Mode'), { target: { value: 'Auto' } }); await flush()
    expect(p.executeJavaScript).toHaveBeenCalledWith(CHANGE_MODE, true)
    fireEvent.change(pick('Model'), { target: { value: 'haiku' } }); await flush()
    expect(p.executeJavaScript).toHaveBeenCalledWith(pickChoice('model', 'haiku'), true)
    expect(pick('Model').value).toBe('haiku')
    fireEvent.change(pick('Effort'), { target: { value: 'Low' } }); await flush()
    expect(p.executeJavaScript).toHaveBeenCalledWith(pickChoice('effort', 'Low'), true)
    const compact = (): HTMLButtonElement => screen.getByRole('button', { name: 'Compact this session' })
    expect(compact().disabled).toBe(true)
    busy = false
    await vi.waitFor(() => expect(compact().disabled).toBe(false), { timeout: 4000 })
    fireEvent.click(compact()); await flush()
    expect(p.executeJavaScript).toHaveBeenCalledWith(COMPACT, true)
  })

  it('goes back to the session when its page went elsewhere and it is picked again', async () => {
    await openApp(true, 'off')
    fireEvent.click(row('Remote A')); await flush()
    const loadURL = vi.fn(() => Promise.resolve())
    Object.assign(view()!, { loadURL })
    act(() => { view()!.dispatchEvent(Object.assign(new Event('did-navigate'), { url: 'https://claude.ai/code' })) })
    expect(screen.getByRole('button', { name: 'Back to the chat' })).toBeTruthy()
    fireEvent.click(row('Remote A')); await flush()
    expect(loadURL.mock.calls).toEqual([['https://claude.ai/code/session_A']])
  })

  it('has no button for that bar while the page is left alone', async () => {
    await openApp(true, 'off')
    fireEvent.click(row('Remote A')); await flush()
    expect(screen.queryByRole('button', { name: "claude.ai's bar" })).toBeNull()
  })

  it("keeps claude.ai's sidebar where it is the only list of chats", async () => {
    answer = { ok: false, error: 'No internet.' }
    await openApp(true, 'on')
    fireEvent.click(screen.getByRole('button', { name: 'Open claude.ai' })); await flush()
    const p = page(); await ready()
    expect(p.insertCSS).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: "claude.ai's bar" })).toBeNull()
  })

  it("puts claude.ai's sign-in notice in front, and presses its button", { timeout: 20_000 }, async () => {
    const wait = (ms: number): Promise<void> => act(() => new Promise<void>(r => setTimeout(r, ms)))
    await openApp(true, 'on')
    fireEvent.click(row('Remote A')); await flush()
    const p = page(); await ready(); await wait(2200)
    const asked = (): HTMLElement | null => screen.queryByRole('dialog', { name: 'claude.ai wants you to sign in again' })
    expect(asked()).toBeNull()
    p.shown = true; await wait(2200)
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Not now' })); await wait(2200)
    expect(asked()).toBeNull()
    // Gone and back is a new one.
    p.shown = false; await wait(2200); p.shown = true; await wait(2200)
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Sign in' })); await flush()
    expect(p.executeJavaScript).toHaveBeenCalledWith(PRESS_NOTICE, true)
    expect(asked()).toBeNull()
  })

  it('has Reload and Close, and nothing that leaves Delegatto', async () => {
    await openApp()
    fireEvent.click(row('Remote A')); await flush()
    const bar = within(screen.getByRole('region', { name: 'Remote A' }))
    const reload = vi.fn(); (view() as unknown as { reload: () => void }).reload = reload
    fireEvent.click(bar.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalled()
    expect(bar.queryByRole('button', { name: /browser/ })).toBeNull()
    fireEvent.click(bar.getByRole('button', { name: 'Close' })); await flush()
    expect(view()).toBeNull()
  })

  it('says when the page will not load, but not for a load that was only replaced', async () => {
    await openApp()
    fireEvent.click(row('Remote A')); await flush()
    const fail = (errorCode: number, isMainFrame = true): void => act(() => { view()!.dispatchEvent(Object.assign(new Event('did-fail-load'), { errorCode, isMainFrame, errorDescription: 'ERR_X' })) })
    fail(-3); fail(-105, false)
    expect(screen.queryByText(/couldn’t load/)).toBeNull()
    fail(-105)
    expect(screen.getByText(/couldn’t load/).textContent).toContain('ERR_X')
  })

  it('offers the copy on this PC once the chat goes offline', async () => {
    const local = { pk: 11, dirName: plant.dirName }
    answer = { ok: true, value: [remote('A', { local })] }
    await openApp()
    fireEvent.click(row('PlantPal')); await flush()
    expect(screen.queryByRole('button', { name: /copy on this PC/ })).toBeNull()
    answer = { ok: true, value: [] }
    await act(async () => { window.dispatchEvent(new Event('focus')) }); await flush()
    fireEvent.click(screen.getByRole('button', { name: /copy on this PC/ })); await flush()
    expect(view()).toBeNull()
  })

  it('keeps the last list when asking fails, and says why', async () => {
    await openApp()
    answer = { ok: false, error: 'Start it outside the session.' }
    await act(async () => { window.dispatchEvent(new Event('focus')) }); await flush()
    expect(row('Remote A')).toBeTruthy()
    expect(screen.getByText(/Start it outside the session/)).toBeTruthy()
  })

  it('closes an open menu when the page is clicked, which the rest of the window never hears of', async () => {
    await openApp()
    fireEvent.click(row('Remote A')); await flush()
    fireEvent.contextMenu(screen.getByText('PlantPal')); await flush()
    expect(screen.getByRole('menu')).toBeTruthy()
    act(() => { view()!.dispatchEvent(new Event('focus')) }); await flush()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('keeps hold of the pointer while the list is resized over the page', async () => {
    await openApp()
    const edge = screen.getByLabelText('Resize channel list')
    const hold = vi.fn(); edge.setPointerCapture = hold
    fireEvent.pointerDown(edge, { pointerId: 7, clientX: 10 })
    expect(hold).toHaveBeenCalledWith(7)
    fireEvent.pointerUp(window)
  })

  it('updates a Claude Code that is too old with one click, and then looks again', async () => {
    const good = answer
    answer = { ok: false, error: CLAUDE_TOO_OLD }
    let finish: (r: { ok: true; value: string }) => void = () => {}
    fake.override({ claudeUpdate: () => new Promise(r => { finish = r }) })
    await openApp()
    expect(screen.getByText(CLAUDE_TOO_OLD)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Update Claude Code' })); await flush()
    expect(screen.getByText(/^Updating Claude Code/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Update Claude Code' })).toBeNull()
    answer = good
    await act(async () => { finish({ ok: true, value: 'Updated' }) }); await flush()
    expect(row('Remote A')).toBeTruthy()
    expect(screen.queryByText(/^Updating Claude Code/)).toBeNull()
  })

  it('shows how far the download is, also for an update started at launch', async () => {
    const good = answer
    answer = { ok: false, error: CLAUDE_TOO_OLD }
    await openApp()
    const said = (p: { busy: boolean; done: number | null; total: number | null }): Promise<void> => act(async () => { fake.emit('onClaudeUpdateState', p) })
    await said({ busy: true, done: null, total: null })
    expect(screen.getByText(/^Updating Claude Code/)).toBeTruthy()
    await said({ busy: true, done: 80_000_000, total: 320_000_000 })
    expect(screen.getByText('Downloading Claude Code: 76 of 305 MB')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Downloading Claude Code' }).getAttribute('aria-valuenow')).toBe('25')
    await said({ busy: true, done: 80_000_000, total: null })
    expect(screen.getByText('Downloading Claude Code: 76 MB so far')).toBeTruthy()
    await said({ busy: true, done: 320_000_000, total: 320_000_000 })
    expect(screen.getByText('Installing Claude Code…')).toBeTruthy()
    answer = good
    await said({ busy: false, done: null, total: null }); await flush()
    expect(row('Remote A')).toBeTruthy()
  })

  it('says why an update failed, or that it changed nothing', async () => {
    answer = { ok: false, error: CLAUDE_TOO_OLD }
    let result: { ok: true; value: string } | { ok: false; error: string } = { ok: false, error: 'No internet' }
    fake.override({ claudeUpdate: () => Promise.resolve(result) })
    await openApp()
    const press = async (): Promise<void> => { fireEvent.click(screen.getByRole('button', { name: 'Update Claude Code' })); await wait(700) }
    await press()
    expect(screen.getByText(/No internet/)).toBeTruthy()
    result = { ok: true, value: 'Claude Code is up to date (2.1.319)' }
    await press()
    expect(screen.getByText(/Claude Code is up to date \(2\.1\.319\)/)).toBeTruthy()
    expect(screen.queryByText(/No internet/)).toBeNull()
  })

  it('shows that it is looking when asked to', async () => {
    await openApp()
    const button = screen.getByRole('button', { name: 'Refresh remote sessions' })
    expect(button.getAttribute('aria-busy')).toBe('false')
    let done: (r: typeof answer) => void = () => {}
    fake.override({ remoteChats: () => new Promise(r => { done = r }) })
    fireEvent.click(button); await flush()
    expect(button.getAttribute('aria-busy')).toBe('true')
    await act(async () => { done(answer) }); await flush()
    // A quick answer would otherwise stop it before anyone could see it.
    expect(button.getAttribute('aria-busy')).toBe('true')
    await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBe('false'), { timeout: 2000 })
  })

  it('says it is looking in place of an old problem', async () => {
    answer = { ok: false, error: 'No internet.' }
    await openApp()
    expect(screen.getByText('No internet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh remote sessions' })); await flush()
    expect(screen.getByText('Looking for chats…')).toBeTruthy()
    expect(screen.queryByText('No internet.')).toBeNull()
    await vi.waitFor(() => expect(screen.getByText('No internet.')).toBeTruthy(), { timeout: 2000 })
    expect(screen.queryByText('Looking for chats…')).toBeNull()
  })

  it('asks again every 30 seconds in front, and not while the window is behind others', async () => {
    const front = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await openApp()
    const asked = (): number => fake.fn('remoteChats').mock.calls.length
    const first = asked()
    act(() => { vi.advanceTimersByTime(30_000) }); await flush()
    expect(asked()).toBe(first + 1)
    front.mockReturnValue(false)
    act(() => { vi.advanceTimersByTime(60_000) }); await flush()
    expect(asked()).toBe(first + 1)
    front.mockRestore()
  })

  it('opens claude.ai itself when there is no list to pick from', async () => {
    answer = { ok: false, error: 'Too old.' }
    await openApp()
    fireEvent.click(screen.getByRole('button', { name: 'Open claude.ai' })); await flush()
    expect(view()!.getAttribute('src')).toBe('https://claude.ai/code')
  })

  const went = (url: string): void => act(() => { view()!.dispatchEvent(Object.assign(new Event('did-navigate'), { url })) })
  const openSettings = async (): Promise<void> => {
    fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Experimental' })); await flush()
  }
  const wait = (ms: number): Promise<void> => act(() => new Promise<void>(r => setTimeout(r, ms)))

  it('signs in from a dialog that closes by itself, and then looks for chats', { timeout: 20_000 }, async () => {
    await openApp()
    await openSettings()
    expect(screen.getByText(/^Found 1 online\. /)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); await flush()
    const dialog = (): HTMLElement | null => screen.queryByRole('dialog', { name: 'Sign in to claude.ai' })
    expect(dialog()!.contains(view())).toBe(true)
    // Claude.ai starts at /code even when signed out, then goes to /login.
    went('https://claude.ai/code'); await wait(300); went('https://claude.ai/login?returnTo=%2Fcode'); await wait(1200)
    expect(dialog()).not.toBeNull()
    went('https://accounts.google.com/signin')
    const asked = fake.fn('remoteChats').mock.calls.length
    went('https://claude.ai/code'); await wait(1200)
    expect(dialog()).toBeNull()
    expect(fake.fn('remoteChats').mock.calls.length).toBeGreaterThan(asked)
    expect(screen.getByText('Signed in.')).toBeTruthy()
    expect(screen.getByText('Looking for chats…')).toBeTruthy()
    await vi.waitFor(() => expect(screen.getByText(/^Found 1 online\. /)).toBeTruthy(), { timeout: 2000 })
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); await flush()
    expect(fake.fn('claudeWebSignOut')).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })

  it('notices a sign-in already there, and one cancelled', { timeout: 20_000 }, async () => {
    await openApp()
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); await flush()
    expect(view()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); await flush()
    // On a slow connection, /login may still be on its way.
    let loading = true
    Object.assign(view()!, { isLoading: () => loading })
    went('https://claude.ai/code'); await wait(3200)
    expect(view()).not.toBeNull()
    loading = false; await wait(3200)
    expect(view()).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })

  it('can stop updating Claude Code at launch, from Settings > Updates', async () => {
    fake.override({ updateSettings: p => Promise.resolve({ ...DEFAULT_SETTINGS, ...p }) })
    await renderSettled(<SettingsWindow onClose={() => {}} initialSection="updates" />)
    const toggle = screen.getByRole('checkbox', { name: /^Update Claude Code when Delegatto starts/ }) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle); await flush()
    expect(fake.fn('updateSettings')).toHaveBeenCalledWith({ updateClaudeOnStart: false })
  })

  it('is a switch in Settings, and says there why nothing is listed', async () => {
    fake.override({ remoteChats: () => Promise.resolve({ ok: false, error: 'Too old.' }) })
    let settings = { ...DEFAULT_SETTINGS }
    fake.override({ getSettings: () => Promise.resolve(settings), updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) } })
    await renderSettled(<SettingsWindow onClose={() => {}} initialSection="experimental" />)
    expect(screen.queryByRole('button', { name: /^Sign / })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: /^Remote Sessions/ })); await flush()
    expect(settings.remoteChats).toBe(true)
    expect(screen.getByText('Too old.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})
