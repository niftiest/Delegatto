import { describe, it, expect, vi } from 'vitest'
import { runStartupUpdate, type StartupUpdateDeps } from '../src/main/startup-update'
import type { UpdateState } from '../src/shared/update-types'

function deps(over: Partial<StartupUpdateDeps> & { found?: UpdateState; after?: UpdateState } = {}): StartupUpdateDeps & { reports: string[] } {
  let state: UpdateState = { state: 'idle' }
  const reports: string[] = []
  return {
    reports,
    check: vi.fn(async () => { state = over.found ?? { state: 'none', checkedAt: 1 }; return state }),
    download: vi.fn(async () => { state = over.after ?? { state: 'ready', version: '2.0.0' } }),
    state: () => state,
    install: vi.fn(),
    finishLater: vi.fn(),
    report: (text: string, pct?: number) => { reports.push(pct === undefined ? text : `${text} ${pct}%`) },
    checkMs: 50,
    downloadMs: 50,
    ...over
  }
}

describe('updating while Delegatto starts', () => {
  it('opens as usual when there is nothing new', async () => {
    const d = deps()
    expect(await runStartupUpdate(d)).toBe('continue')
    expect(d.reports).toEqual(['Checking for updates…'])
    expect(d.download).not.toHaveBeenCalled()
  })

  it('downloads and installs a new version before the window shows', async () => {
    const d = deps({ found: { state: 'available', version: '2.0.0', url: null } })
    expect(await runStartupUpdate(d)).toBe('restarting')
    expect(d.reports).toEqual(['Checking for updates…', 'Downloading 2.0.0… 0%', 'Installing 2.0.0…'])
    expect(d.install).toHaveBeenCalled()
  })

  it('opens as usual when the check takes too long or fails', async () => {
    const slow = deps({ check: () => new Promise(() => {}) })
    expect(await runStartupUpdate(slow)).toBe('continue')
    const failing = deps({ check: async () => { throw new Error('offline') } })
    expect(await runStartupUpdate(failing)).toBe('continue')
  })

  it('opens as usual when the update can\'t be downloaded from here', async () => {
    const d = deps({ found: { state: 'available', version: '2.0.0', url: 'x', reason: 'this release has no portable download.' } })
    expect(await runStartupUpdate(d)).toBe('continue')
    expect(d.download).not.toHaveBeenCalled()
  })

  it('lets a slow download finish in the background, to install once nothing is running', async () => {
    const d = deps({ found: { state: 'available', version: '2.0.0', url: null }, download: () => new Promise(() => {}) })
    expect(await runStartupUpdate(d)).toBe('continue')
    expect(d.finishLater).toHaveBeenCalled()
    expect(d.install).not.toHaveBeenCalled()
  })
})
