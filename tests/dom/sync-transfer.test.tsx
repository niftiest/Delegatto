// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { SyncSettings } from '../../src/renderer/components/SyncSettings'
import { api } from '../../src/renderer/api'
import type { SyncProjectRow, SyncTransfer } from '../../src/shared/sync-types'

const ROW: SyncProjectRow = { workingDir: 'C:\\work\\PlantPal', name: 'PlantPal', chats: 2, sizeBytes: 5, github: null, projectId: 'p1', lastSyncAt: null, excludedChats: 0, pendingFindings: [], warnings: [] }
const MOVING: SyncTransfer = { direction: 'download', name: 'PlantPal', index: 1, count: 2, percent: 75, bytes: 3 * 2 ** 20, perSecond: 123 * 1024 }

async function open(busy: boolean): Promise<void> {
  const base = await api.syncStatus()
  fake.override({
    syncStatus: () => Promise.resolve({ ...base, github: { state: 'ready', account: 'me' }, configured: true, repo: 'me/s', projects: [ROW], busy, activity: busy ? 'Checking for changes' : null })
  })
  await renderSettled(<SyncSettings />)
  await flush()
}

afterEach(() => { vi.useRealTimers() })

describe('Settings > Project sync while something is moving', () => {
  it('shows which project, how fast and how far, with a bar', async () => {
    await open(true)
    expect(screen.getByText('Checking for changes…')).toBeTruthy()
    act(() => { fake.emit('onSyncTransfer', MOVING) })
    expect(screen.getByText('Downloading 1 of 2: PlantPal · ↓ 123 KB/s · 3.0 MB · 75%')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('75')
    act(() => { fake.emit('onSyncTransfer', null) })
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('stops showing the old speed once nothing has arrived for a while', async () => {
    await open(true)
    vi.useFakeTimers()
    act(() => { fake.emit('onSyncTransfer', MOVING) })
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(screen.getByText('Downloading 1 of 2: PlantPal · ↓ waiting for GitHub · 3.0 MB · 75%')).toBeTruthy()
  })

  it('has Sync now in plain sight, saying it goes both ways', async () => {
    await open(false)
    const button = screen.getByRole('button', { name: 'Sync now' })
    expect(button.closest('details')).toBeNull()
    expect(screen.getByText('Downloads what’s new from your other PCs, then uploads what’s new here.')).toBeTruthy()
  })

  it('can be pressed during a background check, and only says Syncing once it was', async () => {
    await open(true)
    let finish = (): void => {}
    fake.override({ syncNow: () => new Promise(r => { finish = () => r({ ok: true, downloaded: [], uploaded: [] }) }) })
    const button = screen.getByRole('button', { name: 'Sync now' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    fireEvent.click(button); await flush()
    expect(button.textContent).toBe('Syncing…')
    expect(button.disabled).toBe(true)
    await act(async () => { finish() })
    expect(button.textContent).toBe('Sync now')
  })

  it('says whose folder each one is', async () => {
    await open(true)
    expect(screen.getByText('Folder on this PC: C:\\work\\PlantPal')).toBeTruthy()
    expect(screen.getByText(/Every project that syncs on this PC is listed here/)).toBeTruthy()
  })

  it.each([
    [[], [], 'Up to date: nothing new to download or upload.'],
    [['PlantPal'], [], 'Downloaded what’s new in PlantPal. Nothing to upload.'],
    [[], ['PlantPal', 'Orchard'], 'Uploaded what’s new in PlantPal and Orchard. Nothing to download.'],
    [['PlantPal'], ['A', 'B', 'C'], 'Downloaded what’s new in PlantPal. Uploaded what’s new in A, B and C.']
  ])('says what Sync now moved each way: %j, %j', async (downloaded, uploaded, text) => {
    await open(false)
    fake.override({ syncNow: () => Promise.resolve({ ok: true, downloaded, uploaded }) })
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' })); await flush()
    expect(screen.getByRole('status').textContent).toBe(text)
  })

  it('says the repo is where every project is kept, so it isn’t taken for a project', async () => {
    await open(false)
    expect(screen.getByText(/All your synced projects are kept in one private GitHub repo: me\/s/)).toBeTruthy()
  })
})
