// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush } from './render'
import { ChromeDialog } from '../../src/renderer/components/CommandPanels'
import type { ChromeState } from '../../src/shared/command-panels-types'

const state = (over: Partial<ChromeState> = {}): ChromeState => ({ on: true, installed: true, connected: false, paired: null, browsers: [], reconnectUrl: 'https://clau.de/chrome/reconnect', permissionsUrl: 'https://clau.de/chrome/permissions', ...over })
const open = async (): Promise<void> => { render(<ChromeDialog sessionPk={11} onClose={() => {}} onOpenSettings={() => {}} />); await flush() }
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name })

describe('/chrome', () => {
  beforeEach(() => fake.override({ chromeState: () => Promise.resolve({ ok: true, value: state() }) }))

  it('says Chrome isn’t connected, and reconnects it', async () => {
    fake.override({ chromeReconnect: () => Promise.resolve({ ok: true, value: state({ connected: true }) }) })
    await open()
    expect(screen.getByText('Not connected')).toBeTruthy()
    fireEvent.click(button('Reconnect')); await flush()
    expect(fake.fn('chromeReconnect').mock.calls).toEqual([[11]])
    expect(screen.getByText('Connected')).toBeTruthy()
  })
  it('says what to check when that didn’t work', async () => {
    fake.override({ chromeReconnect: () => Promise.resolve({ ok: true, value: state() }) })
    await open()
    fireEvent.click(button('Reconnect')); await flush()
    expect(screen.getByRole('alert').textContent).toContain('signed in to claude.ai')
  })
  it('picks a browser, and notes when the remembered one is away', async () => {
    const browsers = [{ id: 'd1', name: 'Browser 1', platform: 'Windows', current: false }]
    fake.override({
      chromeState: () => Promise.resolve({ ok: true, value: state({ connected: true, paired: 'HomePC', browsers }) }),
      chromeSelect: () => Promise.resolve({ ok: true, value: state({ connected: true, paired: 'Browser 1', browsers: [{ ...browsers[0]!, current: true }] }) })
    })
    await open()
    expect(screen.getByText(/remembers HomePC/)).toBeTruthy()
    fireEvent.click(button('Use Browser 1')); await flush()
    expect(fake.fn('chromeSelect').mock.calls).toEqual([[11, 'd1']])
    expect(screen.getByText('In use')).toBeTruthy()
    expect(screen.queryByText(/remembers/)).toBeNull()
  })
  it('points to Settings while it’s off for chats', async () => {
    fake.override({ chromeState: () => Promise.resolve({ ok: true, value: state({ on: false }) }) })
    await open()
    expect(button('Open Settings')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
  })
})
