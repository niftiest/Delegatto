import { describe, it, expect } from 'vitest'
import { parseSkillStates } from '../src/main/engine/claude-info'

describe('get_skills_dialog', () => {
  it('reads each skill\'s state and whether something else decides it', () => {
    const raw = { skills: [
      { name: 'humanizer', display_name: 'humanizer', source: 'user', tokens: 900, state: 'name-only', advertised: true, handles: { unqualified_name: 'humanizer' } },
      { name: 'marketing:seo', display_name: 'seo', source: 'plugin', tokens: 100, state: 'on', locked_by: 'plugin' },
      { name: 'odd', state: 'sideways' },
      'junk'
    ] }
    expect(parseSkillStates(raw)).toEqual([
      { name: 'humanizer', source: 'user', state: 'name-only', lockedBy: null, tokens: 900 },
      { name: 'marketing:seo', source: 'plugin', state: 'on', lockedBy: 'plugin', tokens: 100 },
      { name: 'odd', source: '', state: 'on', lockedBy: null, tokens: null }
    ])
    expect(parseSkillStates(null)).toEqual([])
  })
})
