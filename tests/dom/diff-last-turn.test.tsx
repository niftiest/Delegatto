// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { renderSettled } from './render'
import { DiffDialog } from '../../src/renderer/components/CommandPanels'

describe('/diff, last turn', () => {
  it('shows what Claude edited since the last message', async () => {
    fake.override({ workspaceDiff: () => Promise.resolve({ ok: true, value: { files: [], added: 0, removed: 0, baseBranch: null, skipped: [] } }) })
    const edits = [{ toolUseId: 't1', tool: 'Edit', diff: { path: 'a.ts', lines: [{ kind: 'removed' as const, text: 'x' }, { kind: 'added' as const, text: 'y' }], hiddenLines: 0 } }]
    await renderSettled(<DiffDialog sessionPk={1} turnEdits={edits} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Last turn' }))
    expect(screen.getByText('1 edit in the last turn')).toBeTruthy()
    expect(document.querySelectorAll('.turn-edits .perm-diff-line')).toHaveLength(2)
  })
})
