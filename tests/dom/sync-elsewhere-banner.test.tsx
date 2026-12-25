// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SyncChatBanner } from '../../src/renderer/components/SyncChat'
import type { SyncChatInfo } from '../../src/shared/sync-types'

afterEach(cleanup)
const seen = (active: boolean): SyncChatInfo => ({
  synced: true, conflict: null, pendingSecrets: 0, codeNote: null,
  elsewhere: { device: 'LAPTOP', hostname: 'LAPTOP', active, lastSeenAt: Date.now() - 3 * 86_400_000 }
} as SyncChatInfo)

describe('a chat last open on another PC', () => {
  it('says nothing once it is closed there', () => {
    const { container } = render(<SyncChatBanner info={seen(false)} onOpenSettings={() => {}} />)
    expect(container.textContent).toBe('')
  })
  it('still warns while it is open there', () => {
    const { container } = render(<SyncChatBanner info={seen(true)} onOpenSettings={() => {}} />)
    expect(container.textContent).toContain('Open on LAPTOP')
  })
})
