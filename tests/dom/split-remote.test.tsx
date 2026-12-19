// @vitest-environment happy-dom
import { FIT_CSS, REMOTE_BAR_CSS, REMOTE_RAIL_CSS } from '../../src/shared/claude-page-fit'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { SplitApp } from '../../src/renderer/SplitApp'
import { SlotPicker } from '../../src/renderer/components/SlotPicker'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import type { RemoteChat } from '../../src/shared/remote-chats'
import type { AppSettings } from '../../src/shared/shell-types'
import type { SavedPanel, SplitPane, SplitState } from '../../src/shared/split-view'

const plant = channel(1, 'PlantPal')
const ledger = channel(2, 'LedgerLite')
const remote = (id: string, over: Partial<RemoteChat> = {}): RemoteChat => ({ id: `session_${id}`, title: `Remote ${id}`, place: 'orchard · dev', detail: '', state: 'idle', connected: true, lastEventAt: '2026-12-18T08:00:00Z', local: null, ...over })
const A = { remoteId: 'session_A', title: 'Remote A' }
const B = { remoteId: 'session_B', title: 'Remote B' }
const here = { sessionPk: 11, projectDir: plant.dirName }
const MIXED: SplitState = { layout: 'thirds', ratios: {}, bounds: null, maximized: false, minimized: false, open: true, panes: [A, here, B] }

let answer: { ok: true; value: RemoteChat[] } | { ok: false; error: string }
let settings: AppSettings
const signIn = (): void => window.localStorage.setItem('cc.claudeWeb.signedIn', '1')
beforeEach(() => {
  window.localStorage.clear()
  signIn()
  answer = { ok: true, value: [remote('A'), remote('B'), remote('C')] }
  settings = { ...DEFAULT_SETTINGS, remoteChats: true, remotePage: 'off' }
})

function setUp(saved: SavedPanel[] = [], split: SplitState | null = null): void {
  fake.override({
    getSettings: () => Promise.resolve(settings),
    updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) },
    splitViewGet: () => Promise.resolve(split),
    savedPanels: () => Promise.resolve(saved),
    listChannels: () => Promise.resolve([plant, ledger]),
    listSessions: id => Promise.resolve([session(id === 1 ? 11 : 22, id === 1 ? 'Water schedule' : 'Invoices')]),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    remoteChats: () => Promise.resolve(answer),
    splitViewSwap: () => Promise.resolve(),
    splitViewOpen: () => Promise.resolve(),
    splitViewSetPane: () => Promise.resolve()
  })
}
const pane = (i: number): HTMLElement => document.querySelector<HTMLElement>(`[data-pane="${i}"]`)!
const page = (i: number): HTMLElement | null => pane(i).querySelector<HTMLElement>('webview')
async function mountSplit(state = MIXED): Promise<void> {
  setUp([], state)
  await renderSettled(<SplitApp />)
  await flush(5)
}
async function mainSends(state: SplitState): Promise<void> {
  await act(async () => { fake.emit('onSplitViewChanged', state) })
  await flush()
}
const panes = (...p: SplitPane[]): SplitState => ({ ...MIXED, panes: p })

describe('remote sessions in the split window', () => {
  it('sit next to a project, with the same header and buttons', async () => {
    await mountSplit()
    expect(page(0)!.getAttribute('src')).toBe('https://claude.ai/code/session_A')
    expect(pane(1).querySelector('.composer textarea')).not.toBeNull()
    expect(page(2)!.getAttribute('src')).toBe('https://claude.ai/code/session_B')
    for (const i of [0, 1]) {
      expect(pane(i).querySelector('header.chead-compact .split-pane-grip .split-pane-icon')).not.toBeNull()
      expect(within(pane(i)).getByRole('combobox', { name: 'Chat in this pane' })).toBeTruthy()
      expect(within(pane(i)).getByRole('button', { name: 'Replace this pane' })).toBeTruthy()
      expect(within(pane(i)).getByRole('button', { name: 'Close pane' })).toBeTruthy()
    }
    expect(fake.fn('splitViewSetPane')).not.toHaveBeenCalled()
    expect(fake.fn('setVisibleChats')).toHaveBeenLastCalledWith([11])
    expect(document.querySelector('.split-strip-title')!.textContent).toContain('Remote A')
    expect(screen.getByRole('button', { name: 'Save panel' })).toBeTruthy()
  })

  it('keep their pages when panes swap, empty and come back', async () => {
    await mountSplit()
    const grid = document.querySelector('.split-grid')!
    const moved: Node[] = []
    const seen = new MutationObserver(l => { for (const m of l) moved.push(...m.removedNodes) })
    seen.observe(grid, { childList: true })
    const a = page(0)!, b = page(2)!
    expect(a).not.toBeNull()
    await mainSends(panes(B, here, A))
    expect([page(0), page(2)]).toEqual([b, a])
    await mainSends(panes(B, null, A))
    await mainSends(panes(B, { sessionPk: 22, projectDir: ledger.dirName }, A))
    expect([page(0), page(2)]).toEqual([b, a])
    await flush()
    expect(moved.some(n => n.contains(a) || n.contains(b))).toBe(false)
    seen.disconnect()
  })

  it('can be dragged by the name, closed, and switched to another session', async () => {
    await mountSplit()
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => pane(1))
    const at = (x: number) => ({ pointerId: 4, button: 0, clientX: x, clientY: 20, bubbles: true })
    fireEvent.pointerDown(pane(0).querySelector('.split-pane-grip')!, at(50))
    fireEvent.pointerMove(document, at(400))
    fireEvent.pointerUp(document, at(400))
    expect(fake.fn('splitViewSwap')).toHaveBeenCalledWith(0, 1)
    const pick = within(pane(0)).getByRole('combobox', { name: 'Chat in this pane' })
    // Session B has its own pane.
    expect([...pick.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Remote A', 'Remote C'])
    fireEvent.change(pick, { target: { value: 'session_C' } })
    expect(fake.fn('splitViewSetPane')).toHaveBeenCalledWith(0, { remoteId: 'session_C', title: 'Remote C' })
    fireEvent.click(within(pane(0)).getByRole('button', { name: 'Close pane' }))
    expect(fake.fn('splitViewSetPane')).toHaveBeenLastCalledWith(0, null)
  })

  it('take the focus on a click in the page or Ctrl and a number', async () => {
    await mountSplit()
    fireEvent(page(2)!, new Event('focus'))
    expect(pane(2).classList.contains('focused')).toBe(true)
    fireEvent.keyDown(window, { key: '1', ctrlKey: true })
    expect(pane(0).classList.contains('focused')).toBe(true)
  })

  it("have one bar, with a button in each that gives claude.ai's back", async () => {
    settings = { ...settings, remotePage: 'on' }
    await mountSplit()
    const webs = [0, 2].map(i => {
      const insertCSS = vi.fn(() => Promise.resolve('k'))
      Object.assign(page(i)!, { insertCSS, removeInsertedCSS: () => Promise.resolve(), executeJavaScript: () => Promise.resolve(false) })
      return insertCSS
    })
    await act(async () => { for (const i of [0, 2]) page(i)!.dispatchEvent(new Event('dom-ready')) }); await flush()
    for (const css of webs) expect(css).toHaveBeenLastCalledWith(FIT_CSS + REMOTE_BAR_CSS + REMOTE_RAIL_CSS)
    fireEvent.click(within(pane(0)).getByRole('button', { name: "claude.ai's bar" })); await flush()
    expect(webs[0]).toHaveBeenLastCalledWith(FIT_CSS + REMOTE_RAIL_CSS)
    fireEvent.click(within(pane(0)).getByRole('button', { name: 'Environment panel' })); await flush()
    expect(webs[0]).toHaveBeenLastCalledWith(FIT_CSS)
    expect(webs[1]).toHaveBeenCalledTimes(1)
    expect(within(pane(1)).queryByRole('button', { name: "claude.ai's bar" })).toBeNull()
  })

  it('say so when the session is offline, or the feature is off', async () => {
    answer = { ok: true, value: [remote('A', { connected: false }), remote('B')] }
    await mountSplit()
    expect(within(pane(0)).getByText('Offline')).toBeTruthy()
    expect(within(pane(2)).queryByText('Offline')).toBeNull()
    expect(within(pane(0)).getByText(/^This session is offline/)).toBeTruthy()
    expect(within(pane(2)).queryByText(/^This session is offline/)).toBeNull()
    await act(async () => { fake.emit('onAppSettingsChanged', { ...settings, remoteChats: false }) })
    await flush()
    expect(page(0)).toBeNull()
    expect(within(pane(0)).getByText(/turned off/)).toBeTruthy()
  })
})

describe('picking a remote session for a pane', () => {
  const names = (): string[] => screen.getAllByRole('option').map(r => r.querySelector('.slot-picker-name')!.textContent!)
  async function mount(exclude: string[], count = 1): Promise<ReturnType<typeof vi.fn>> {
    setUp()
    const onDone = vi.fn()
    await renderSettled(<SlotPicker layout="halves" startIndex={0} count={count} channels={[plant]} exclude={exclude} settings={settings} onDone={onDone} onCancel={() => {}} />)
    await flush()
    return onDone
  }

  it('offers the ones online next to the projects, and a run can mix them', async () => {
    answer = { ok: true, value: [remote('A'), remote('B', { connected: false }), remote('C')] }
    const onDone = await mount([], 2)
    expect(names()).toEqual(['Remote A', 'Remote C', 'PlantPal'])
    fireEvent.click(screen.getByText('Remote A')); await flush()
    expect(names()).toEqual(['Remote C', 'PlantPal'])
    fireEvent.click(screen.getByText('PlantPal')); await flush()
    expect(onDone).toHaveBeenCalledWith([A, here])
  })

  it('finds them by name, and leaves out those already shown', async () => {
    await mount(['remote:B'])
    expect(names()).toEqual(['Remote A', 'Remote C', 'PlantPal'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'remote c' } })
    expect(names()).toEqual(['Remote C'])
  })

  it('has none while the feature is off', async () => {
    settings = { ...settings, remoteChats: false }
    await mount([])
    expect(names()).toEqual(['PlantPal'])
    expect(fake.fn('remoteChats')).not.toHaveBeenCalled()
  })
})

describe('remote sessions in the main window', () => {
  const PANEL: SavedPanel = { id: 5, name: 'Morning', layout: 'halves', panes: [here, A] }
  const LOCAL: SavedPanel = { id: 6, name: 'Evening', layout: 'single', panes: [here] }
  const shown = (): string[] => ['Morning', 'Evening'].filter(n => screen.queryByRole('option', { name: new RegExp(n) }) !== null)
  async function mount(saved = [PANEL, LOCAL]): Promise<void> {
    setUp(saved)
    await renderSettled(<App />)
    await flush()
  }
  const lookAgain = async (): Promise<void> => {
    fireEvent.click(screen.getByRole('button', { name: 'Refresh remote sessions' }))
    await flush()
  }

  it('open in a split view from their header', async () => {
    await mount()
    fireEvent.click(screen.getByRole('option', { name: /^Remote A/ })); await flush()
    const view = screen.getByRole('region', { name: 'Remote A' })
    fireEvent.click(within(view).getByRole('button', { name: 'Split view' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'One chat on its own' })); await flush()
    expect(fake.fn('splitViewOpen')).toHaveBeenCalledWith('single', [A])
  })

  it('hide a saved panel while one of its sessions is offline, and bring it back', async () => {
    await mount()
    expect(shown()).toEqual(['Morning', 'Evening'])
    expect(screen.getByRole('option', { name: /Morning/ }).textContent).toContain('PlantPal, Remote A')
    answer = { ok: true, value: [remote('A', { connected: false })] }
    await lookAgain()
    expect(shown()).toEqual(['Evening'])
    answer = { ok: true, value: [] }
    await lookAgain()
    expect(shown()).toEqual(['Evening'])
    answer = { ok: true, value: [remote('A')] }
    await lookAgain()
    expect(shown()).toEqual(['Morning', 'Evening'])
    answer = { ok: false, error: 'No connection.' }
    await lookAgain()
    expect(shown()).toEqual(['Evening'])
  })

  it('hide it while claude.ai needs a sign-in, seen in either window', async () => {
    window.localStorage.setItem('cc.claudeWeb.signedIn', '0')
    await mount()
    expect(shown()).toEqual(['Evening'])
    await act(async () => { signIn(); window.dispatchEvent(new StorageEvent('storage', { key: 'cc.claudeWeb.signedIn' })) })
    expect(shown()).toEqual(['Morning', 'Evening'])
  })

  it('hide it while claude.ai asks to sign in again', async () => {
    settings = { ...settings, remotePage: 'on' }
    await mount()
    fireEvent.click(screen.getByRole('option', { name: /^Remote A/ })); await flush()
    const web = document.querySelector('webview') as HTMLElement & Record<string, unknown>
    let asking = true
    Object.assign(web, { insertCSS: () => Promise.resolve('k'), removeInsertedCSS: () => Promise.resolve(), executeJavaScript: () => Promise.resolve(asking) })
    vi.useFakeTimers()
    try {
      const tick = async (): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(2100) }) }
      await act(async () => { web.dispatchEvent(new Event('dom-ready')) })
      await tick()
      expect(shown()).toEqual(['Evening'])
      asking = false
      await tick()
      expect(shown()).toEqual(['Morning', 'Evening'])
    } finally { vi.useRealTimers() }
  })

  it('hide the whole section when nothing in it can be opened', async () => {
    settings = { ...settings, remoteChats: false }
    await mount([PANEL])
    expect(screen.queryByText('Saved panels')).toBeNull()
  })
})
