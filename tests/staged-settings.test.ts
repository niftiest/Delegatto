import { describe, expect, it } from 'vitest'
import { stagedSettingsEdits } from '../src/renderer/lib'
import type { RenderItem } from '../src/shared/types'

const tool = (id: string, input: unknown, text: string | null): RenderItem =>
  ({ kind: 'tool', uuid: 'u' + id, toolUseId: id, name: 'Edit', input, subagentToolUseId: null, result: text === null ? null : { text, isError: false } })

describe('settings edits Claude Code 2.1.350 holds for review', () => {
  it('finds each staged edit and the file it was for', () => {
    const items: RenderItem[] = [
      tool('a', { file_path: 'C:/p/.claude/settings.json' }, 'C:/p/.claude/settings.json was NOT modified. Changes to Claude Code settings files made without the owner of this computer approving them in person are held for their review; the owner applies or discards them with /settings-review, and the change takes effect only if they accept it. Do not retry the edit or try to make the same change another way.'),
      tool('b', { file_path: 'C:/p/src/x.ts' }, 'The file was updated.'),
      tool('c', { file_path: 'C:/p/.claude/settings.local.json' }, null),
      tool('d', {}, 'Staged for your review — not applied until you accept it in /settings-review.'),
      // A cloud session can't take the approval at all: nothing to review here.
      tool('e', { file_path: 'x' }, 'x was NOT modified. A change to a Claude Code settings file applies only when a person approves it at the computer that Claude Code runs on, and a cloud session cannot take that approval. The /settings-review command does not run in a cloud session.')
    ]
    expect(stagedSettingsEdits(items)).toEqual([
      { toolUseId: 'a', path: 'C:/p/.claude/settings.json' },
      { toolUseId: 'd', path: null }
    ])
  })

  it('ignores the same words in other output, such as a file or command output that quotes them', () => {
    const quote = 'the tool result says "applies or discards them with /settings-review" and Delegatto opens the terminal'
    const other = (id: string, name: string, input: unknown): RenderItem =>
      ({ kind: 'tool', uuid: 'u' + id, toolUseId: id, name, input, subagentToolUseId: null, result: { text: quote, isError: false } })
    expect(stagedSettingsEdits([
      other('r', 'Read', { file_path: 'C:/notes/audit.md' }),
      other('b', 'Bash', { command: 'sed -n 1,12p audit.md' }),
      other('g', 'Grep', { pattern: 'settings-review' }),
      other('w', 'Write', { file_path: 'C:/notes/audit.md' })
    ])).toEqual([])
  })
})
