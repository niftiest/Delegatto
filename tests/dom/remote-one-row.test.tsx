// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import type { RemoteChat } from '../../src/shared/remote-chats'
import type { AppSettings } from '../../src/shared/shell-types'
import type { SyncChatInfo, TakeOverOutcome } from '../../src/shared/sync-types'

const plant = channel(1, 'PlantPal'), shop = channel(2, 'Shop')
const remote = (id: string, over: Partial<RemoteChat> = {}): RemoteChat => ({ id: `session_${id}`, title: `Remote ${id}`, place: 'shop · dev', detail: '', state: 'idle', connected: true, lastEventAt: '2026-12-18T08:00:00Z', local: null, ...over })
const here = { pk: 11, dirName: plant.dirName }
const INFO: SyncChatInfo = { synced: true, elsewhere: null, conflict: null, pendingSecrets: 0, codeNote: null }
const PAUSED: SyncChatInfo = { ...INFO, paused: { from: 'OFFICE', uploadedAt: 5, code: 'OFFICE has 2 changed files that aren’t on GitHub.' } }

let list: RemoteChat[]
let info: SyncChatInfo
let outcome: TakeOverOutcome
beforeEach(() => { window.localStorage.clear(); info = PAUSED; outcome = { ok: true }; list = [remote('A', { title: 'Water', detail: 'Watered the fern', state: 'working', local: here })] })
async function openApp(over: Partial<AppSettings> = {}): Promise<void> {
  fake.override({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, remoteChats: true, remotePage: 'off', ...over }),
    listChannels: () => Promise.resolve([plant, shop]),
    listSessions: id => Promise.resolve([id === 1 ? session(11, 'Water schedule') : session(22, 'Invoices')]),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    remoteChats: () => Promise.resolve({ ok: true, value: list }),
    remoteMetas: () => Promise.resolve([]),
    syncChatInfo: () => Promise.resolve(info),
    syncTakeOver: () => Promise.resolve(outcome)
  })
  await renderSettled(<App />)
  await flush()
}
const look = async (): Promise<void> => { await act(async () => { window.dispatchEvent(new Event('focus')) }); await flush() }
const names = (): string[] => [...document.querySelectorAll('.nav .ch-name')].map(e => e.textContent!)
const row = (name: string): HTMLElement => screen.getByText(name, { selector: '.ch-name' }).closest<HTMLElement>('.ch')!
const bar = (): HTMLElement | null => screen.queryByRole('status', { name: 'In use on another PC' })
const page = (): Element | null => document.querySelector('.remote-view:not(.away) webview')
const openCopy = async (): Promise<void> => {
  fireEvent.click(row('PlantPal')); await flush()
  fireEvent.click(screen.getByRole('button', { name: 'Switch to: Local Session' })); await flush()
}

describe('a project in use over Remote Control, with a copy here', () => {
  it('is one row, which says what it is doing there and opens it there', async () => {
    await openApp()
    expect(names().sort()).toEqual(['PlantPal', 'Shop'])
    expect(within(row('PlantPal')).getByRole('img', { name: 'In use on another PC' })).toBeTruthy()
    expect(within(row('PlantPal')).getByRole('img', { name: 'Working' })).toBeTruthy()
    expect(row('PlantPal').querySelector('.ch-preview')!.textContent).toBe('Watered the fern')
    fireEvent.click(row('PlantPal')); await flush()
    expect(page()!.getAttribute('src')).toBe('https://claude.ai/code/session_A')
    expect(row('PlantPal').getAttribute('aria-selected')).toBe('true')
  })

  it("opens the copy here first for someone who prefers that, with the session a click away", async () => {
    await openApp({ remoteOpens: 'local' })
    fireEvent.click(row('PlantPal')); await flush()
    expect(page()).toBeNull()
    expect(bar()).toBeTruthy()
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Switch to: Remote Session' })); await flush()
    expect(page()!.getAttribute('src')).toBe('https://claude.ai/code/session_A')
  })

  it('keeps a session without a copy here, and a second one of the same project, as rows of their own', async () => {
    list = [...list, remote('B'), remote('C', { local: { pk: 12, dirName: plant.dirName }, lastEventAt: '2026-12-17T08:00:00Z' })]
    await openApp()
    expect(names().sort()).toEqual(['PlantPal', 'Remote B', 'Remote C', 'Shop'])
  })

  it('goes back to the copy here once it is offline', async () => {
    await openApp()
    list = []
    await look()
    expect(names().sort()).toEqual(['PlantPal', 'Shop'])
    fireEvent.click(row('PlantPal')); await flush()
    expect(page()).toBeNull()
    expect(bar()).toBeNull()
  })

  it('says over the message box that the copy here is paused, and leads back to the session', async () => {
    await openApp()
    await openCopy()
    expect(bar()!.textContent).toContain('In use on OFFICE. Syncing to this PC is paused.')
    expect(bar()!.textContent).toContain('OFFICE has 2 changed files that aren’t on GitHub.')
    expect(document.querySelector<HTMLTextAreaElement>('.composer-input')!.disabled || document.querySelector<HTMLTextAreaElement>('.composer-input')!.readOnly).toBe(true)
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Switch to: Remote Session' })); await flush()
    expect(page()).toBeTruthy()
  })

  it('switches back and forth from the header, keeping the remote page loaded', async () => {
    await openApp()
    await openCopy()
    const loaded = document.querySelector('.remote-view webview')
    expect(loaded).toBeTruthy()
    const toRemote = (): HTMLElement => screen.getAllByRole('button', { name: 'Switch to: Remote Session' }).find(b => b.closest('.in-use') === null)!
    fireEvent.click(toRemote()); await flush()
    expect(page()).toBe(loaded)
    fireEvent.click(screen.getByRole('button', { name: 'Switch to: Local Session' })); await flush()
    expect(page()).toBeNull()
    expect(toRemote()).toBeTruthy()
  })

  it('still leads back from another chat of the project, and once the chat moved here', async () => {
    list = [{ ...list[0]!, movedHere: true, local: { pk: 99, dirName: plant.dirName } }]; info = INFO
    await openApp()
    fireEvent.click(row('PlantPal')); await flush()
    expect(bar()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Switch to: Remote Session' })); await flush()
    expect(page()!.getAttribute('src')).toBe('https://claude.ai/code/session_A')
  })

  it('offers no switch in a project that is only here', async () => {
    await openApp()
    fireEvent.click(row('Shop')); await flush(5)
    expect(document.querySelector('.chead h1')!.textContent).toBe('Shop')
    expect(screen.queryByRole('button', { name: /Switch to:/ })).toBeNull()
  })

  it('moves here once Claude has finished there', async () => {
    await openApp()
    await openCopy()
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Sync and continue here' })); await flush()
    expect(bar()!.textContent).toContain('Waiting for Claude to finish its reply on OFFICE')
    expect(fake.fn('syncTakeOver')).not.toHaveBeenCalled()
    list = [{ ...list[0]!, state: 'idle', lastEventAt: '2026-12-18T09:00:00Z' }]
    await look()
    expect(fake.fn('syncTakeOver')).toHaveBeenCalledWith(11, '2026-12-18T09:00:00Z', false)
    list = [{ ...list[0]!, movedHere: true }]; info = INFO
    await look()
    expect(bar()).toBeNull()
    expect(names().sort()).toEqual(['PlantPal', 'Shop'])
    fireEvent.click(row('Shop')); await flush()
    fireEvent.click(row('PlantPal')); await flush()
    expect(page()).toBeNull()
  })

  it('stays put when the other PC is behind, and can go on without its messages', async () => {
    list = [{ ...list[0]!, state: 'idle' }]
    outcome = { ok: false, behind: true, error: 'OFFICE hasn’t uploaded its latest messages yet.' }
    await openApp()
    await openCopy()
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Sync and continue here' })); await flush()
    expect(bar()!.textContent).toContain('OFFICE hasn’t uploaded its latest messages yet.')
    outcome = { ok: true }
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Continue without them' })); await flush()
    expect(fake.fn('syncTakeOver')).toHaveBeenLastCalledWith(11, '2026-12-18T08:00:00Z', true)
  })
})
