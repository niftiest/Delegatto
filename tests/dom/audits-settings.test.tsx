// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import type { AuditReport } from '../../src/shared/audit-types'
import { AuditsSettings } from '../../src/renderer/components/AuditsSettings'

const big = { tokens: 12_000, biggest: { path: 'C:\\big\\CLAUDE.md', tokens: 12_000 } }
const projects = [{ dirName: 'b', cwd: 'C:\\big', name: 'Big' }, { dirName: 's', cwd: 'C:\\small', name: 'Small' }, { dirName: 'd', cwd: 'C:\\done', name: 'Done' }]
const last = { at: Date.now() - 1000, tokens: 12_000, costUsd: 0.2, durationMs: 61_000 }

const report: AuditReport = { at: last.at, report: '## Findings\n\nTwo things.', fix: null }
const fix = { at: last.at + 1, auditAt: last.at, complete: true, undone: false, summary: 'Cut one line.', costUsd: 0.1, durationMs: 5000,
  files: [{ path: 'C:\\done\\CLAUDE.md', before: 'keep\ngone\n', after: 'keep\n' }] }

async function open(shown: AuditReport = report): Promise<void> {
  fake.override({
    auditRows: () => Promise.resolve([
      { key: 'user', ...big, last: null, fix: null }, { key: 'C:\\small', tokens: 50, biggest: null, last: null, fix: null },
      { key: 'C:\\big', ...big, last: null, fix: null }, { key: 'C:\\done', ...big, last, fix: null }
    ]),
    auditReport: () => Promise.resolve(shown)
  })
  await renderSettled(<AuditsSettings projects={projects} />)
}
async function openReport(shown: AuditReport = report): Promise<void> {
  await open(shown)
  const done = screen.getAllByTestId('audit-row').find(r => r.textContent!.includes('Done'))!
  fireEvent.click(within(done).getByText('View report'))
  await flush()
}

describe('Settings > Audits', () => {
  it('lists the biggest first and audits only what needs it', async () => {
    await open()
    expect(screen.getAllByTestId('audit-row').map(r => r.querySelector('.ms-name')!.textContent)).toEqual(['Your global instructions', 'Big', 'Done', 'Small'])
    expect(screen.getAllByText('Worth auditing')).toHaveLength(2)
    fireEvent.click(screen.getByText('Audit 2 that need it'))
    expect(fake.fn('auditStart').mock.calls).toEqual([[['user', 'C:\\big']]])
  })

  it('shows how many are done and what each is doing, and can stop them', async () => {
    await open()
    await act(async () => fake.emit('onAuditsChanged', {
      user: { kind: 'audit', status: 'done', step: null, startedAt: 1, error: null },
      'C:\\big': { kind: 'audit', status: 'running', step: 'Reading CLAUDE.md', startedAt: Date.now(), error: null }
    }))
    await flush()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1')
    expect(screen.getByText('1 of 2 done')).toBeTruthy()
    expect(screen.getByText(/Reading CLAUDE\.md/)).toBeTruthy()
    // What's running comes first, wherever its size would put it.
    expect(screen.getAllByTestId('audit-row')[0]!.querySelector('.ms-name')!.textContent).toBe('Big')
    fireEvent.click(screen.getByText('Stop all'))
    expect(fake.fn('auditStop').mock.calls).toEqual([[['C:\\big']]])
  })

  it('fixes a report here, in the background, with your note', async () => {
    await openReport()
    expect(screen.getByText('Two things.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note for Claude'), { target: { value: 'Keep the tests rule' } })
    fireEvent.click(screen.getByText('Fix these'))
    expect(fake.fn('auditFix').mock.calls).toEqual([['C:\\done', 'Keep the tests rule']])
    expect(fake.fn('newChat').mock.calls).toEqual([])
    await act(async () => fake.emit('onAuditsChanged', { 'C:\\done': { kind: 'fix', status: 'running', step: 'Editing CLAUDE.md', startedAt: Date.now(), error: null } }))
    await flush()
    expect(screen.getByText(/Editing CLAUDE\.md/)).toBeTruthy()
    expect(screen.queryByText('Fix these')).toBeNull()
  })

  it('shows what a fix changed, and can undo it', async () => {
    await openReport({ ...report, fix })
    expect(screen.getByText('Cut one line.')).toBeTruthy()
    expect(document.querySelector('.perm-diff-line.removed')!.textContent).toBe('- gone')
    expect(screen.queryByText('Fix these')).toBeNull()
    fake.override({ auditUndo: () => Promise.resolve(['C:\\done\\CLAUDE.md']) })
    fireEvent.click(screen.getByText('Undo'))
    await flush()
    expect(screen.getByText(/changed since/)).toBeTruthy()
  })

  it('offers the fix again once it is undone, unfinished, or about an older report', async () => {
    for (const other of [{ undone: true }, { complete: false }, { auditAt: 1 }]) {
      await openReport({ ...report, fix: { ...fix, ...other } })
      expect(screen.getAllByText('Fix these').length).toBeGreaterThan(0)
      cleanup()
    }
  })
})
