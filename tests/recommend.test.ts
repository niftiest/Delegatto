import { describe, it, expect } from 'vitest'
import { heavyInstructions, offerAudit, offerCompact, shortPath, AUDIT_SNOOZE_MS, CONTEXT_WARN_PERCENT } from '../src/renderer/recommend'
import type { ContextUsage } from '../src/shared/project-options'

const ctx = (over: Partial<ContextUsage> = {}): ContextUsage => ({ usedTokens: 40_000, maxTokens: 1_000_000, percent: 4, categories: [], ...over })
const files = (...tokens: number[]) => tokens.map((t, i) => ({ path: `C:\\p\\file${i}.md`, type: 'Project', tokens: t }))

describe('when a project\'s instructions are worth auditing', () => {
  it('is not without the breakdown, or when everything is small', () => {
    expect(heavyInstructions(null, 'project')).toBeNull()
    expect(heavyInstructions(ctx().instructions, 'project')).toBeNull()
    expect(heavyInstructions({ memoryFiles: files(3000, 2000), skillsTokens: 8000 }, 'project')).toBeNull()
  })

  it('is when the memory files together reach 10k tokens, naming the biggest', () => {
    const load = heavyInstructions({ memoryFiles: files(4000, 4500, 1600), skillsTokens: 2000 }, 'project')
    expect(load).toEqual({ scope: 'project', memoryTokens: 10_100, skillsTokens: 0, total: 10_100, biggest: { path: 'C:\\p\\file1.md', tokens: 4500 } })
  })

  it('is when one memory file alone reaches 5k tokens', () => {
    expect(heavyInstructions({ memoryFiles: files(5200), skillsTokens: 0 }, 'project')).not.toBeNull()
  })

  it('is when the skills listing reaches 15k tokens', () => {
    expect(heavyInstructions({ memoryFiles: [], skillsTokens: 15_000 }, 'user')?.biggest).toBeNull()
    expect(heavyInstructions({ memoryFiles: [], skillsTokens: 15_000 }, 'project')).toBeNull()
  })
})

describe('global and project instructions, kept apart', () => {
  const mixed = { memoryFiles: [
    { path: 'C:\\u\\.claude\\CLAUDE.md', type: 'User', tokens: 2917 },
    { path: 'C:\\u\\.claude\\skills\\humanizer\\SKILL.md', type: 'User', tokens: 10_732 },
    { path: 'C:\\u\\.claude\\projects\\p\\memory\\MEMORY.md', type: 'AutoMem', tokens: 1922 }
  ], skillsTokens: 9962 }

  it('puts the user\'s own files and the skills on the global side', () => {
    expect(heavyInstructions(mixed, 'user')).toEqual({ scope: 'user', memoryTokens: 13_649, skillsTokens: 9962, total: 23_611,
      biggest: { path: 'C:\\u\\.claude\\skills\\humanizer\\SKILL.md', tokens: 10_732 } })
  })

  it('leaves a project with only a small memory of its own alone', () => {
    expect(heavyInstructions(mixed, 'project')).toBeNull()
  })
})

describe('offering the audit again after "Not now"', () => {
  const load = { scope: 'project' as const, memoryTokens: 12_000, skillsTokens: 0, total: 12_000, biggest: null }
  const now = 1_000_000_000_000

  it('offers it when never put off', () => {
    expect(offerAudit(load, undefined, now)).toBe(true)
    expect(offerAudit(null, undefined, now)).toBe(false)
  })

  it('waits 30 days, unless the instructions grow by a quarter', () => {
    expect(offerAudit(load, { at: now - 1000, tokens: 12_000 }, now)).toBe(false)
    expect(offerAudit(load, { at: now - AUDIT_SNOOZE_MS - 1, tokens: 12_000 }, now)).toBe(true)
    expect(offerAudit({ ...load, total: 15_000 }, { at: now - 1000, tokens: 12_000 }, now)).toBe(true)
  })
})

describe('offering to compact', () => {
  it('offers it at 80% full, and only while Claude is idle', () => {
    expect(CONTEXT_WARN_PERCENT).toBe(80)
    expect(offerCompact(ctx({ percent: 79 }), false, undefined)).toBe(false)
    expect(offerCompact(ctx({ percent: 84 }), false, undefined)).toBe(true)
    expect(offerCompact(ctx({ percent: 84 }), true, undefined)).toBe(false)
    expect(offerCompact(null, false, undefined)).toBe(false)
  })

  it('after "Not now", offers it again only 5 points fuller', () => {
    expect(offerCompact(ctx({ percent: 86 }), false, 84)).toBe(false)
    expect(offerCompact(ctx({ percent: 89 }), false, 84)).toBe(true)
  })
})

describe('naming a file briefly', () => {
  it('keeps its folder and name', () => {
    expect(shortPath('C:\\Users\\me\\.claude\\skills\\humanizer\\SKILL.md')).toBe('humanizer/SKILL.md')
    expect(shortPath('/home/me/CLAUDE.md')).toBe('me/CLAUDE.md')
    expect(shortPath('CLAUDE.md')).toBe('CLAUDE.md')
  })
})
