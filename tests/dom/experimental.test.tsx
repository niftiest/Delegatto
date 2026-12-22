// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { api } from '../../src/renderer/api'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { SettingsWindow } from '../../src/renderer/components/SettingsWindow'

describe('Settings > Experimental', () => {
  it('turns group chats on and off', async () => {
    let settings = { ...DEFAULT_SETTINGS }
    fake.override({
      getSettings: () => Promise.resolve(settings),
      updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) }
    })
    await renderSettled(<SettingsWindow onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Experimental' }))
    const box = screen.getByRole('checkbox', { name: /^Group chats/ }) as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    await flush()
    expect(fake.fn('updateSettings').mock.calls).toEqual([[{ groupChats: true }]])
    expect(box.checked).toBe(true)
  })

  it('keeps GitHub repos for projects locked until sync is on', async () => {
    let settings = { ...DEFAULT_SETTINGS }
    fake.override({
      getSettings: () => Promise.resolve(settings),
      updateSettings: p => { settings = { ...settings, ...p }; return Promise.resolve(settings) }
    })
    await renderSettled(<SettingsWindow onClose={() => {}} initialSection="experimental" />)
    const box = (): HTMLInputElement => screen.getByRole('checkbox', { name: /^GitHub repos for synced projects/ })
    expect(box().disabled).toBe(true)
    const off = await api.syncStatus()
    fake.emit('onSyncChanged', { ...off, configured: true })
    await flush()
    expect(box().disabled).toBe(false)
    expect(box().checked).toBe(false)
    fireEvent.click(box())
    await flush()
    expect(settings.projectRepos).toBe(true)
  })
})
