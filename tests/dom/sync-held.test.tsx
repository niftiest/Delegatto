// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { api } from '../../src/renderer/api'
import type { SecretFinding, SyncProjectRow } from '../../src/shared/sync-types'

const plant = channel(1, 'PlantPal')
const FINDING: SecretFinding = { fingerprint: 'f1', rule: 'Password or key', confidence: 'possible', masked: 'hT7…w4v', context: 'password = hT7…w4v', sessionIds: ['s1'], files: [], count: 1 }

beforeEach(() => { window.localStorage.clear() })
async function openApp(findings: SecretFinding[]): Promise<void> {
  const base = await api.syncStatus()
  const row: SyncProjectRow = { workingDir: plant.cwd!, name: 'PlantPal', chats: 2, sizeBytes: 5, github: null, projectId: 'p1', lastSyncAt: null, excludedChats: 0, pendingFindings: findings, warnings: [] }
  fake.override({
    getSettings: () => Promise.resolve(DEFAULT_SETTINGS),
    listChannels: () => Promise.resolve([plant]),
    listSessions: () => Promise.resolve([session(11, 'Water schedule')]),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    syncStatus: () => Promise.resolve({ ...base, github: { state: 'ready', account: 'me' }, configured: true, repo: 'me/s', projects: [row] })
  })
  await renderSettled(<App />)
  await flush()
}

describe("a synced project's mark", () => {
  it('says when chats are waiting for an answer, and opens the question', async () => {
    await openApp([FINDING])
    const mark = screen.getByRole('button', { name: /1 likely secret needs your review/ })
    expect(mark.classList.contains('held')).toBe(true)
    fireEvent.click(mark); await flush()
    expect(screen.getByText('New likely secrets in PlantPal')).toBeTruthy()
  })

  it('only says it syncs the rest of the time', async () => {
    await openApp([])
    expect(screen.getByRole('img', { name: 'Syncing across your PCs' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /likely secret/ })).toBeNull()
  })
})
