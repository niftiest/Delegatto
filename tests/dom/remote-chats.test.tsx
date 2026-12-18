// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { SettingsWindow } from '../../src/renderer/components/SettingsWindow'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import type { RemoteChat } from '../../src/shared/remote-chats'

const plant = channel(1, 'PlantPal')
const remote = (id: string, over: Partial<RemoteChat> = {}): RemoteChat => ({ id: `session_${id}`, title: `Remote ${id}`, place: 'app · dev', state: 'idle', connected: true, lastEventAt: '2026-12-18T08:00:00Z', local: null, ...over })

let answer: { ok: true; value: RemoteChat[] } | { ok: false; error: string }
async function openApp(on = true): Promise<void> {
  fake.override({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, remoteChats: on }),
    listChannels: () => Promise.resolve([plant]),
    listSessions: () => Promise.resolve([session(11, 'Water schedule')]),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    remoteChats: () => Promise.resolve(answer)
  })
  await renderSettled(<App />)
  await flush()
}
const view = (): HTMLElement | null => document.querySelector('webview')
const row = (name: string): HTMLElement => screen.getByRole('option', { name: new RegExp(name) })

beforeEach(() => { window.localStorage.clear(); answer = { ok: true, value: [remote('A', { state: 'waiting' }), remote('B', { connected: false })] } })
afterEach(() => { vi.useRealTimers() })

describe('Remote Control chats', () => {
  it('are neither asked for nor shown while turned off', async () => {
    await openApp(false)
    expect(screen.queryByText('Remote Control')).toBeNull()
    expect(fake.fn('remoteChats')).not.toHaveBeenCalled()
  })

  it('lists only the ones online, with what they are doing', async () => {
    await openApp()
    expect(row('Remote A').textContent).toContain('Waiting for you')
    expect(screen.queryByText('Remote B')).toBeNull()
    expect(screen.queryByText(/offline/i)).toBeNull()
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
    expect(view()).toBeNull()
  })

  it('has Reload, Open in browser and Close', async () => {
    await openApp()
    fireEvent.click(row('Remote A')); await flush()
    const bar = within(screen.getByRole('region', { name: 'Remote A' }))
    const reload = vi.fn(); (view() as unknown as { reload: () => void }).reload = reload
    fireEvent.click(bar.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalled()
    fireEvent.click(bar.getByRole('button', { name: 'Open in browser' }))
    expect(fake.fn('openLink').mock.calls).toEqual([['https://claude.ai/code/session_A']])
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
    fireEvent.click(row('Remote A')); await flush()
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
    expect(screen.getByText('Found 1 online.')).toBeTruthy()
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
    expect(screen.getByText(/Signed in\./)).toBeTruthy()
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

  it('is a switch in Settings, and says there why nothing is listed', async () => {
    fake.override({ remoteChats: () => Promise.resolve({ ok: false, error: 'Too old.' }) })
    let settings = { ...DEFAULT_SETTINGS }
    fake.override({ getSettings: () => Promise.resolve(settings), updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) } })
    await renderSettled(<SettingsWindow onClose={() => {}} initialSection="experimental" />)
    expect(screen.queryByRole('button', { name: /^Sign / })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: /^Remote Control chats/ })); await flush()
    expect(settings.remoteChats).toBe(true)
    expect(screen.getByText('Too old.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
  })
})
