// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { GroupedNav } from '../../src/renderer/components/GroupedNav'
import { RoomsSection } from '../../src/renderer/components/Nav'
import { ProjectOptions } from '../../src/renderer/components/ProjectOptions'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { channel, session } from './render'
import type { NavSection } from '../../src/renderer/lib'

beforeEach(() => window.localStorage.clear())

describe('the chat list remembers which sections are shut', () => {
  const today: NavSection = { kind: 'time', bucket: 'today', title: 'Today', channels: [channel(1, 'Alpha')] }
  const nav = () => render(<GroupedNav sections={[today]} selectedId={null} unread={new Set()} syncStates={new Map()} onSelect={() => {}} onContextMenu={() => {}} />)

  it('keeps a time section shut after the window reloads', () => {
    const first = nav()
    fireEvent.click(screen.getByRole('button', { name: /Today/ }))
    expect(screen.getByRole('button', { name: /Today/ }).getAttribute('aria-expanded')).toBe('false')
    first.unmount()
    nav()
    expect(screen.getByRole('button', { name: /Today/ }).getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps Group chats shut too', () => {
    const rooms = () => render(<RoomsSection rooms={[]} selectedRoomId={null} onSelectRoom={() => {}} onNewRoom={() => {}} />)
    const first = rooms()
    fireEvent.click(screen.getByRole('button', { name: /Group chats/ }))
    first.unmount()
    rooms()
    expect(screen.getByRole('button', { name: /Group chats/ }).getAttribute('aria-expanded')).toBe('false')
  })
})

describe('Send now for one project', () => {
  it('follows Settings until the project chooses, then keeps its own choice', () => {
    const onChange = vi.fn()
    const view = (chat: object, always: boolean) => render(
      <ProjectOptions settings={{ ...DEFAULT_SETTINGS, alwaysSendNow: always }} chat={chat} onChange={onChange} onOpenSettings={() => {}} session={session(1)} sessions={[session(1)]}
        onOpenChat={() => {}} onFork={() => {}} summary="" sync={null} onSync={() => {}}><span /></ProjectOptions>)
    const first = view({}, true)
    fireEvent.click(screen.getByRole('button', { name: 'Project options' }))
    const sw = screen.getByRole('switch', { name: 'Messages interrupt Claude' })
    expect(sw.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith({ alwaysSendNow: false })
    first.unmount()
    view({ alwaysSendNow: false }, true)
    fireEvent.click(screen.getByRole('button', { name: 'Project options' }))
    expect(screen.getByRole('switch', { name: 'Messages interrupt Claude' }).getAttribute('aria-checked')).toBe('false')
  })
})
