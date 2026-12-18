// @vitest-environment happy-dom
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { App } from '../../src/renderer/App'
import { AppDialogHost } from '../../src/renderer/components/AppDialog'
import type { ProjectSettings } from '../../src/shared/project-options'
import { fake } from './fake-api'
import { ProjectOptions } from '../../src/renderer/components/ProjectOptions'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { channel, flush, renderSettled, session } from './render'

function mount(remote: { url: string | null; on: boolean; busy: boolean }, chat: ProjectSettings = {}) {
  const onRemote = vi.fn(), onOpenLink = vi.fn(), onChange = vi.fn()
  render(
    <ProjectOptions settings={DEFAULT_SETTINGS} chat={chat} onChange={onChange} onOpenSettings={() => {}} session={session(1)} sessions={[session(1)]}
      onOpenChat={() => {}} onFork={() => {}} summary="" sync={null} onSync={() => {}} remote={remote} onRemote={onRemote} onOpenLink={onOpenLink}>
      <span />
    </ProjectOptions>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Project options' }))
  return { onRemote, onOpenLink, onChange }
}

describe('Remote Control in Project options', () => {
  it('turns on from its switch', () => {
    const { onRemote } = mount({ url: null, on: false, busy: false })
    const toggle = screen.getByRole('switch', { name: 'Remote Control for this chat' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(onRemote).toHaveBeenCalledWith(true)
  })

  it('shows the claude.ai link while on, and turns off', () => {
    const { onRemote, onOpenLink } = mount({ url: 'https://claude.ai/code/session_abc', on: true, busy: false })
    fireEvent.click(screen.getByRole('button', { name: 'Open on claude.ai' }))
    expect(onOpenLink).toHaveBeenCalledWith('https://claude.ai/code/session_abc')
    fireEvent.click(screen.getByRole('switch', { name: 'Remote Control for this chat' }))
    expect(onRemote).toHaveBeenCalledWith(false)
  })

  it('waits while it connects', () => {
    const { onRemote } = mount({ url: null, on: false, busy: true })
    fireEvent.click(screen.getByRole('switch', { name: 'Remote Control for this chat' }))
    expect(onRemote).not.toHaveBeenCalled()
    expect(screen.getByText('Connecting…')).toBeTruthy()
  })

  it("has the project's choice about restarts, once it's on or chosen", () => {
    const label = 'Turn it back on when Delegatto restarts'
    mount({ url: null, on: false, busy: false })
    expect(screen.queryByRole('switch', { name: label })).toBeNull()
    cleanup()
    const { onChange } = mount({ url: null, on: true, busy: false }, { remoteKeep: true })
    expect(screen.getByRole('switch', { name: label }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('switch', { name: label }))
    expect(onChange).toHaveBeenCalledWith({ remoteKeep: false })
    cleanup()
    mount({ url: null, on: false, busy: false }, { remoteKeep: false })
    expect(screen.getByRole('switch', { name: label }).getAttribute('aria-checked')).toBe('false')
  })
})

describe('turning Remote Control on', () => {
  let kept: ProjectSettings
  beforeEach(() => { kept = {} })
  async function open(): Promise<void> {
    fake.override({
      listChannels: () => Promise.resolve([channel(1, 'PlantPal')]),
      listSessions: () => Promise.resolve([session(11, 'Water schedule')]),
      loadTranscript: () => Promise.resolve({ items: [], oldestSeq: 0, hasMore: false }),
      retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
      githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
      takeResumedChat: () => Promise.resolve(null),
      getProjectSettings: () => Promise.resolve(kept),
      setProjectSettings: (_pk: number, patch: ProjectSettings) => { kept = { ...kept, ...patch }; return Promise.resolve(kept) }
    })
    await renderSettled(<><App /><AppDialogHost /></>); await flush(5)
    fireEvent.click(screen.getAllByText('PlantPal')[0]!); await flush(5)
    fireEvent.click(screen.getByRole('button', { name: 'Project options' })); await flush()
  }
  const toggle = async (): Promise<void> => { fireEvent.click(screen.getByRole('switch', { name: 'Remote Control for this chat' })); await flush(5) }
  const answer = async (name: string): Promise<void> => { fireEvent.click(screen.getByRole('button', { name })); await flush(5) }

  it('asks whether to keep it on, and the project remembers the answer', async () => {
    await open(); await toggle()
    expect(screen.getByText('Keep Remote Control on in this project?')).toBeTruthy()
    expect(fake.fn('setRemoteControl')).not.toHaveBeenCalled()
    await answer('Keep it on')
    expect(kept.remoteKeep).toBe(true)
    expect(fake.fn('setRemoteControl')).toHaveBeenCalledWith(11, true)
    await toggle()
    expect(fake.fn('setRemoteControl')).toHaveBeenLastCalledWith(11, false)
    await toggle()
    expect(screen.queryByText('Keep Remote Control on in this project?')).toBeNull()
    expect(fake.fn('setRemoteControl')).toHaveBeenLastCalledWith(11, true)
  })

  it('can be for just this time', async () => {
    await open(); await toggle(); await answer('Just this time')
    expect(kept.remoteKeep).toBe(false)
    expect(fake.fn('setRemoteControl')).toHaveBeenCalledWith(11, true)
  })

  it('leaves it off when the question is canceled', async () => {
    await open(); await toggle(); await answer('Cancel')
    expect(kept.remoteKeep).toBeUndefined()
    expect(fake.fn('setRemoteControl')).not.toHaveBeenCalled()
  })
})
