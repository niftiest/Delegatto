// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush } from './render'
import { UpdateIcon, UpdatesPanel } from '../../src/renderer/components/UpdatesPanel'
import type { UpdateStatus } from '../../src/shared/update-types'

afterEach(cleanup)
const status = (s: object): UpdateStatus => ({ state: 'available', version: '1.2.0', url: null, currentVersion: '1.0.0', channel: 'installer', justUpdated: false, restartWaiting: null, restartAfterDownload: false, ...s }) as UpdateStatus
const quiet = { chats: [], unsent: false }

async function open(s: object = {}): Promise<ReturnType<typeof vi.fn>> {
  const go = vi.fn(async () => {})
  fake.override({ getUpdateStatus: async () => status(s), updateAndRestart: go, updateRestartWork: async () => quiet })
  render(<UpdateIcon />); await flush()
  fireEvent.click(screen.getByRole('button', { name: /new version/ })); await flush()
  return go
}

describe('the update dialog', () => {
  it('shows the version and what changed, and updates only when asked', async () => {
    fake.override({ updateNotes: async () => [{ version: '1.2.0', notes: '- **Newer** thing' }, { version: '1.1.0', notes: 'Older thing' }] })
    const go = await open()
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('Delegatto 1.2.0')
    expect(dialog.textContent).toContain('You have 1.0.0')
    expect(dialog.querySelector('li strong')?.textContent).toBe('Newer')
    expect(dialog.textContent).toContain('Version 1.1.0')
    expect(go).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Update' })); await flush()
    expect(go).toHaveBeenCalledWith('whenFinished')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('goes away on Not Now, and the arrow stays', async () => {
    fake.override({ updateNotes: async () => [] })
    const go = await open()
    fireEvent.click(screen.getByRole('button', { name: 'Not Now' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(go).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /new version/ })).toBeTruthy()
  })

  it('still updates when the notes cannot be loaded or are not written yet', async () => {
    fake.override({ updateNotes: async () => { throw new Error('offline') } })
    const go = await open()
    expect(screen.getByRole('dialog').textContent).toContain('Couldn’t load what changed')
    fireEvent.click(screen.getByRole('button', { name: 'Update' })); await flush()
    expect(go).toHaveBeenCalled()
    cleanup()
    fake.override({ updateNotes: async () => [] })
    await open()
    expect(screen.getByRole('dialog').textContent).toContain('No notes for this version yet')
  })

  it('stays open through a background check, without loading again', async () => {
    const notes = vi.fn(async () => [])
    fake.override({ updateNotes: notes })
    await open()
    act(() => fake.emit('onUpdateStatus', status({ state: 'checking' }))); await flush()
    expect((screen.getByRole('button', { name: 'Update' }) as HTMLButtonElement).disabled).toBe(true)
    act(() => fake.emit('onUpdateStatus', status({}))); await flush()
    expect((screen.getByRole('button', { name: 'Update' }) as HTMLButtonElement).disabled).toBe(false)
    expect(notes).toHaveBeenCalledTimes(1)
  })

  it('asks before interrupting a chat that is working', async () => {
    fake.override({ updateNotes: async () => [] })
    const go = await open({ state: 'ready' })
    fake.override({ updateRestartWork: async () => ({ chats: ['A chat'], unsent: false }) })
    fireEvent.click(screen.getByRole('button', { name: 'Update' })); await flush()
    expect(go).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog').textContent).toContain('A chat')
  })

  it('offers the download page for a version it cannot download itself', async () => {
    const page = vi.fn(async () => {})
    fake.override({ updateNotes: async () => [], openUpdateDownload: page })
    await open({ reason: 'this release has no portable download.' })
    expect(screen.getByRole('dialog').textContent).toContain('no portable download')
    fireEvent.click(screen.getByRole('button', { name: 'Open the download page' }))
    expect(page).toHaveBeenCalled()
  })
})

describe('Settings > Updates', () => {
  async function panel(found: object): Promise<ReturnType<typeof vi.fn>> {
    const go = vi.fn(async () => {})
    fake.override({
      getUpdateStatus: async () => status({ state: 'none', checkedAt: 1 }), checkForUpdates: async () => { act(() => fake.emit('onUpdateStatus', status(found))); return status(found) },
      updateNotes: async () => [{ version: '1.2.0', notes: 'New thing' }], updateAndRestart: go, updateRestartWork: async () => quiet
    })
    render(<UpdatesPanel autoInstall={false} />); await flush()
    return go
  }

  it('opens the dialog when Check for updates finds one, and not just from opening the tab', async () => {
    const go = await panel({})
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' })); await flush()
    expect(screen.getByRole('dialog').textContent).toContain('New thing')
    expect(go).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Update' })); await flush()
    expect(go).toHaveBeenCalledWith('whenFinished')
  })

  it('opens nothing when there is no new version', async () => {
    await panel({ state: 'none', checkedAt: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' })); await flush()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([['available', 'Update and restart'], ['ready', 'Restart to update']])('shows the dialog first for an update already %s', async (state, name) => {
    const go = await panel({ state })
    act(() => fake.emit('onUpdateStatus', status({ state }))); await flush()
    fireEvent.click(screen.getByRole('button', { name })); await flush()
    expect(go).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Not Now' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(go).not.toHaveBeenCalled()
  })
})
