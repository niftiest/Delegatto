import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { UserText } from '../src/renderer/components/Markdown'
import { userTextParts } from '../src/renderer/lib'
import type { ClaudeCommand } from '../src/shared/claude-info-types'

vi.mock('../src/renderer/api', () => ({ api: { openLink: () => Promise.resolve() } }))

const cmd = (name: string, source: ClaudeCommand['source'], aliases: string[] = []): ClaudeCommand =>
  ({ name, description: '', argumentHint: '', aliases, source, plugin: null })
const commands = [
  cmd('compact', 'builtin'),
  cmd('deep-research', 'plugin'),
  cmd('humanizer', 'user'),
  cmd('superpowers:brainstorming', 'plugin', ['brainstorming'])
]

describe('skills and commands named anywhere in a sent message', () => {
  it('chips a known skill mid-sentence, leaving a trailing period as text', () => {
    expect(userTextParts('Anything else? use the /deep-research skill.', commands)).toEqual([
      { text: 'Anything else? use the ' },
      { chip: 'deep-research', kind: 'skill' },
      { text: ' skill.' }
    ])
    expect(userTextParts('then run /humanizer.', commands)).toEqual([
      { text: 'then run ' }, { chip: 'humanizer', kind: 'skill' }, { text: '.' }
    ])
  })

  it("marks Claude Code's own commands as commands, and installed ones as skills", () => {
    expect(userTextParts('/compact then /brainstorming', commands)).toEqual([
      { chip: 'compact', kind: 'command' }, { text: ' then ' }, { chip: 'brainstorming', kind: 'skill' }
    ])
  })

  it('leaves unknown names and paths as text', () => {
    expect(userTextParts('see /usr/bin and /nope', commands)).toEqual([{ text: 'see /usr/bin and /nope' }])
  })

  it('before the command list arrives, still chips a leading one', () => {
    expect(userTextParts('/humanizer fix this', null)).toEqual([{ chip: 'humanizer', kind: 'skill' }, { text: ' fix this' }])
    expect(userTextParts('use /humanizer', null)).toEqual([{ text: 'use /humanizer' }])
  })

  it('renders skill and command chips with their own classes', () => {
    const out = renderToStaticMarkup(<UserText text="/compact and use the /deep-research skill" commands={commands} />)
    expect(out).toContain('<span class="skill-chip command-chip" title="/compact">compact</span>')
    expect(out).toContain('<span class="skill-chip" title="/deep-research">deep-research</span>')
    expect(out).toContain(' skill')
  })
})
