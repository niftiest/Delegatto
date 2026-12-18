// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { AuditsSettings } from '../../src/renderer/components/AuditsSettings'

const big = { tokens: 12_000, biggest: { path: 'C:\\big\\CLAUDE.md', tokens: 12_000 } }
const projects = [{ dirName: 'b', cwd: 'C:\\big', name: 'Big' }, { dirName: 's', cwd: 'C:\\small', name: 'Small' }, { dirName: 'd', cwd: 'C:\\done', name: 'Done' }]
const last = { at: Date.now() - 1000, tokens: 12_000, costUsd: 0.2, durationMs: 61_000 }

async function open(onFix = vi.fn()): Promise<typeof onFix> {
  fake.override({
    auditRows: () => Promise.resolve([
      { key: 'user', ...big, last: null }, { key: 'C:\\small', tokens: 50, biggest: null, last: null },
      { key: 'C:\\big', ...big, last: null }, { key: 'C:\\done', ...big, last }
    ]),
    auditReport: () => Promise.resolve('## Findings\n\nTwo things.')
  })
  await renderSettled(<AuditsSettings projects={projects} onFix={onFix} />)
  return onFix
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
      user: { status: 'done', step: null, startedAt: 1, error: null },
      'C:\\big': { status: 'running', step: 'Reading CLAUDE.md', startedAt: Date.now(), error: null }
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

  it('opens the report here, and hands it to a chat to fix', async () => {
    const onFix = await open()
    const done = screen.getAllByTestId('audit-row').find(r => r.textContent!.includes('Done'))!
    fireEvent.click(within(done).getByText('View report'))
    await flush()
    expect(screen.getByText('Two things.')).toBeTruthy()
    fireEvent.click(screen.getByText('Fix these in a chat'))
    expect(onFix).toHaveBeenCalledWith('C:\\done', '## Findings\n\nTwo things.')
  })
})
