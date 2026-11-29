// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ProjectOptions } from '../../src/renderer/components/ProjectOptions'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { session } from './render'

function mount(remote: { url: string | null; on: boolean; busy: boolean }) {
  const onRemote = vi.fn(), onOpenLink = vi.fn()
  render(
    <ProjectOptions settings={DEFAULT_SETTINGS} chat={{}} onChange={() => {}} onOpenSettings={() => {}} session={session(1)} sessions={[session(1)]}
      onOpenChat={() => {}} onFork={() => {}} summary="" sync={null} onSync={() => {}} remote={remote} onRemote={onRemote} onOpenLink={onOpenLink}>
      <span />
    </ProjectOptions>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Project options' }))
  return { onRemote, onOpenLink }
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
})
