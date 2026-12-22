// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import './fake-api'
import { SyncChatBanner } from '../../src/renderer/components/SyncChat'
import type { FileNotHere, SyncChatInfo } from '../../src/shared/sync-types'

const info = (filesNotHere: FileNotHere[]): SyncChatInfo => ({ synced: true, elsewhere: null, conflict: null, pendingSecrets: 0, codeNote: null, filesNotHere })
const file = (path: string, state: FileNotHere['state'] = 'missing', note: string | null = null): FileNotHere => ({ path, state, note, device: 'Laptop' })

describe('the banner about files on another PC', () => {
  it('counts them, and lists them when asked', () => {
    render(<SyncChatBanner info={info([file('C:\\a.db', 'missing', 'the data'), file('C:\\b.txt', 'older')])} onOpenSettings={() => {}} />)
    expect(screen.getByText('1 file this chat used on Laptop isn’t on this PC, and 1 more is older here. Claude is told which.')).toBeTruthy()
    expect(screen.queryByText('C:\\a.db')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText('C:\\a.db').parentElement!.textContent).toBe('C:\\a.db: the data')
    expect(screen.getByText('C:\\b.txt').parentElement!.textContent).toBe('C:\\b.txt (older here)')
  })

  it('stays away when everything is here', () => {
    const { container } = render(<SyncChatBanner info={info([])} onOpenSettings={() => {}} />)
    expect(container.innerHTML).toBe('')
  })
})
