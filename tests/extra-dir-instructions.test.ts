import { describe, it, expect, afterEach } from 'vitest'
import { childEnv, setExtraDirInstructions } from '../src/main/engine/transport'
import { coerce, DEFAULT_SETTINGS } from '../src/main/catalog/settings'

afterEach(() => setExtraDirInstructions(false))

describe('CLAUDE.md from extra folders', () => {
  it('is off unless chosen, and then tells each chat to load it', () => {
    expect(DEFAULT_SETTINGS.extraDirInstructions).toBe(false)
    expect(childEnv({ PATH: 'p' }).CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD).toBeUndefined()
    setExtraDirInstructions(true)
    expect(childEnv({ PATH: 'p' }).CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD).toBe('1')
  })

  it('leaves the user\'s own value alone', () => {
    setExtraDirInstructions(true)
    expect(childEnv({ CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '0' }).CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD).toBe('0')
  })

  it('is a true or false setting', () => {
    expect(coerce('extraDirInstructions', true)).toBe(true)
    expect(coerce('extraDirInstructions', 'yes')).toBeUndefined()
  })
})
