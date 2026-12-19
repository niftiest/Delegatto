// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import type { RemoteChat, RemoteMeta } from '../../src/shared/remote-chats'
import type { ChannelMeta } from '../../src/shared/shell-types'

const plant = channel(1, 'PlantPal')
const WORK = { id: 5, name: 'Work', sortOrder: 0, icon: { kind: 'initials' as const } }
const remote = (id: string, over: Partial<RemoteChat> = {}): RemoteChat => ({ id: `session_${id}`, title: `Remote ${id}`, place: 'shop · dev', detail: '', state: 'idle', connected: true, lastEventAt: '2026-12-18T08:00:00Z', local: null, ...over })
const meta = (id: string, over: Partial<ChannelMeta> = {}): RemoteMeta => ({
  id, meta: { dirName: `remote:${id}`, friendlyName: null, starred: false, groupId: null, icon: { kind: 'initials' }, hidden: false, ...over },
  seen: { title: `Remote ${id}`, place: 'shop · dev', detail: 'Fixed the login', lastEventAt: '2026-12-18T08:00:00Z' }
})

let answer: { ok: true; value: RemoteChat[] } | { ok: false; error: string }
let metas: RemoteMeta[]
beforeEach(() => { window.localStorage.clear(); answer = { ok: true, value: [remote('A'), remote('B')] }; metas = [] })
async function openApp(): Promise<void> {
  fake.override({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, remoteChats: true, remotePage: 'off' }),
    listChannels: () => Promise.resolve([plant]),
    listGroups: () => Promise.resolve([WORK]),
    listSessions: () => Promise.resolve([session(11, 'Water schedule')]),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    remoteChats: () => Promise.resolve(answer),
    remoteMetas: () => Promise.resolve(metas)
  })
  await renderSettled(<App />)
  await flush()
}
const says = async (next: RemoteMeta[]): Promise<void> => { await act(async () => { fake.emit('onRemoteMetasChanged', next) }); await flush() }
const row = (name: string): HTMLElement => screen.getByText(name, { selector: '.ch-name' }).closest<HTMLElement>('.ch')!
const under = (title: string): string[] => {
  const head = [...document.querySelectorAll<HTMLElement>('.nav-section')].find(s => s.querySelector('.nav-section-head')?.textContent?.includes(title))
  return head === undefined ? [] : [...head.querySelectorAll('.ch-name')].map(e => e.textContent!)
}
const item = (name: string | RegExp): void => { fireEvent.click(screen.getByRole('menuitem', { name })) }

describe('right-clicking a remote session', () => {
  it("has a project's options, without the ones for folders on this PC", async () => {
    await openApp()
    fireEvent.contextMenu(row('Remote A'))
    expect(within(screen.getByRole('menu', { name: 'Options for Remote A' })).getAllByRole('menuitem').map(e => e.textContent))
      .toEqual(['Rename', 'Favorite', 'Move to group ▸', 'Change icon ▸', 'Hide from list'])
  })

  it('has the letters of the name shown, whatever its folder is called and however it got the name', async () => {
    answer = { ok: true, value: [remote('A', { title: 'Delegatto', place: 'ClaudeCord · dev' })] }
    await openApp()
    expect(row('Delegatto').querySelector('.ch-avatar')!.textContent).toBe('DE')
    await says([meta('A', { friendlyName: 'Plant Shop' })])
    expect(row('Plant Shop').querySelector('.ch-avatar')!.textContent).toBe('PS')
    await says([meta('A')])
    expect(row('Delegatto').querySelector('.ch-avatar')!.textContent).toBe('DE')
  })

  it('saves each choice for that session', async () => {
    await openApp()
    const pick = (...names: (string | RegExp)[]): void => { fireEvent.contextMenu(row('Remote A')); for (const n of names) item(n) }
    pick('Favorite'); expect(fake.fn('setStarred')).toHaveBeenCalledWith('remote:A', true)
    pick('Hide from list'); expect(fake.fn('setChannelHidden')).toHaveBeenCalledWith('remote:A', true)
    pick(/^Move to group/, 'Work'); expect(fake.fn('setChannelGroup')).toHaveBeenCalledWith('remote:A', 5)
    pick('Rename')
    const box = screen.getByDisplayValue('Remote A')
    fireEvent.change(box, { target: { value: 'Shop' } }); fireEvent.keyDown(box, { key: 'Enter' })
    expect(fake.fn('setFriendlyName')).toHaveBeenLastCalledWith('remote:A', 'Shop')
    // Saving claude.ai's own title keeps following it.
    pick('Rename'); fireEvent.keyDown(screen.getByDisplayValue('Remote A'), { key: 'Enter' })
    expect(fake.fn('setFriendlyName')).toHaveBeenLastCalledWith('remote:A', null)
  })

  it('moves it among the projects, and shows it disconnected while offline', async () => {
    await openApp()
    expect(under('Remote Sessions')).toEqual(['Remote A', 'Remote B'])
    await says([meta('A', { groupId: 5 }), meta('B', { starred: true })])
    expect(under('Work')).toEqual(['Remote A'])
    expect(under('Starred')).toEqual(['Remote B'])
    expect(under('Remote Sessions')).toEqual([])
    expect(screen.queryByText(/No chats under Remote Control/)).toBeNull()
    expect(within(row('Remote A')).queryByRole('img', { name: 'Offline' })).toBeNull()
    answer = { ok: true, value: [remote('B', { connected: false })] }
    await act(async () => { window.dispatchEvent(new Event('focus')) }); await flush()
    for (const n of ['Remote A', 'Remote B']) expect(within(row(n)).getByRole('img', { name: 'Offline' })).toBeTruthy()
    expect(row('Remote A').querySelector('.ch-preview')!.textContent).toBe('Offline · Fixed the login')
    fireEvent.click(row('Remote A')); await flush()
    expect(document.querySelector('webview')!.getAttribute('src')).toBe('https://claude.ai/code/session_A')
    const bar = (): HTMLElement | null => screen.queryByText(/^This session is offline/)
    expect(bar()).toBeTruthy()
    answer = { ok: true, value: [remote('A'), remote('B')] }
    await act(async () => { window.dispatchEvent(new Event('focus')) }); await flush()
    expect(bar()).toBeNull()
  })

  it('still lists the ones put somewhere when the list cannot be read', async () => {
    answer = { ok: false, error: 'No internet.' }; metas = [meta('A', { groupId: 5 })]
    await openApp()
    expect(under('Work')).toEqual(['Remote A'])
    expect(within(row('Remote A')).getByRole('img', { name: 'Offline' })).toBeTruthy()
  })

  it('hides it until it is unhidden', async () => {
    metas = [meta('A', { hidden: true })]
    await openApp()
    expect(under('Remote Sessions')).toEqual(['Remote B'])
    fireEvent.click(screen.getByRole('button', { name: /Hidden/ }))
    fireEvent.contextMenu(row('Remote A')); item('Unhide')
    expect(fake.fn('setChannelHidden')).toHaveBeenCalledWith('remote:A', false)
  })

  it('shows a new name and icon in the list and over the session', async () => {
    metas = [meta('A', { friendlyName: 'Shop', icon: { kind: 'emoji', emoji: '🌱' } })]
    await openApp()
    expect(under('Remote Sessions')).toEqual(['Shop', 'Remote B'])
    expect(row('Shop').querySelector('.ch-avatar')!.textContent).toBe('🌱')
    fireEvent.click(row('Shop')); await flush()
    expect(screen.getByRole('heading', { name: 'Shop' })).toBeTruthy()
  })
})
