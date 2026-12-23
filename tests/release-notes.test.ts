import { describe, expect, it } from 'vitest'
import { notesSince, releaseNotes } from '../src/shared/release-notes'

const body = (notes: string): string => `## What's new\r\n\r\n${notes}\r\n\r\n## Downloads\r\n\r\n| File | SHA-256 |\r\n|---|---|\r\n| a.exe | \`00\` |\r\n\r\n**Full Changelog**: https://github.com/niftiest/Delegatto/compare/v1...v2`

describe('releaseNotes', () => {
  it('keeps what changed and leaves out the heading, the downloads and the changelog link', () => {
    expect(releaseNotes(body('- **One.** Text.\r\n- Two'))).toBe('- **One.** Text.\n- Two')
  })

  it('is empty for a release whose notes are not written yet', () => {
    expect(releaseNotes('## Downloads\n\n| File |\n|---|\n\n**Full Changelog**: https://x')).toBe('')
    expect(releaseNotes('**Full Changelog**: https://x')).toBe('')
  })

  it('keeps sections of its own', () => {
    expect(releaseNotes('## What\'s new\n\nA\n\n## Fixes\n\nB\n\n## Downloads\nC')).toBe('A\n\n## Fixes\n\nB')
  })
})

describe('notesSince', () => {
  const release = (tag: string, notes: string, more: object = {}): object => ({ tag_name: tag, body: body(notes), draft: false, prerelease: false, ...more })

  it('gives every version after this one up to the new one, newest first', () => {
    const list = [release('v1.9.0', 'nine'), release('v1.11.0', 'eleven'), release('v1.10.0', 'ten'), release('v1.12.0', 'twelve')]
    expect(notesSince(list, '1.9.0', '1.11.0')).toEqual([{ version: '1.11.0', notes: 'eleven' }, { version: '1.10.0', notes: 'ten' }])
  })

  it('skips drafts and prereleases, and versions with nothing written', () => {
    const list = [release('v1.3.0', 'c', { draft: true }), release('v1.2.1', 'b', { prerelease: true }), { tag_name: 'v1.2.0', body: null }, release('v1.1.0', 'a')]
    expect(notesSince(list, '1.0.0', '1.3.0')).toEqual([{ version: '1.1.0', notes: 'a' }])
  })

  it('refuses an answer that is not a list of releases', () => {
    expect(() => notesSince({ message: 'rate limited' }, '1.0.0', '1.1.0')).toThrow()
  })
})
