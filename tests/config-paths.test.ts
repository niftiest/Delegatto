import { describe, it, expect, afterEach } from 'vitest'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { claudeHome, claudeJsonPath } from '../src/main/indexer/discover'
import { defaultPaths } from '../src/main/manage/paths'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

describe('where Claude Code keeps things', () => {
  it('follows CLAUDE_CONFIG_DIR for its folder and .claude.json', () => {
    delete process.env.CLAUDE_CONFIG_DIR
    expect(claudeHome()).toBe(join(homedir(), '.claude'))
    expect(claudeJsonPath()).toBe(join(homedir(), '.claude.json'))
    process.env.CLAUDE_CONFIG_DIR = 'C:\\cfg'
    expect(claudeHome()).toBe('C:\\cfg')
    expect(claudeJsonPath()).toBe(join('C:\\cfg', '.claude.json'))
  })

  it('follows CLAUDE_CODE_TMPDIR for its temp folder', () => {
    delete process.env.CLAUDE_CODE_TMPDIR
    expect(defaultPaths().tempClaudeDir).toBe(join(tmpdir(), 'claude'))
    process.env.CLAUDE_CODE_TMPDIR = 'C:\\t'
    expect(defaultPaths().tempClaudeDir).toBe(join('C:\\t', 'claude'))
  })
})
