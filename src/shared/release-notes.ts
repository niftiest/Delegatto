import { compareVersions } from './semver'

/** What one version changed, as markdown. */
export type VersionNotes = { version: string; notes: string }

/** The part of a GitHub release's text that says what changed, without its "What's new"
 *  heading, the downloads table or the changelog link. Empty until notes are written. */
export function releaseNotes(body: string): string {
  return body.replace(/\r\n/g, '\n')
    .replace(/^## Downloads[ \t]*$[\s\S]*/m, '')
    .replace(/^\*\*Full Changelog\*\*:.*$/m, '')
    .trim()
    .replace(/^## What[’']s new[ \t]*(\n+|$)/i, '')
    .trim()
}

/** What changed after `current`, up to and including `latest`, newest first. `releases` is
 *  GitHub's answer; throws if it isn't a list. */
export function notesSince(releases: unknown, current: string, latest: string): VersionNotes[] {
  if (!Array.isArray(releases)) throw new Error('GitHub sent something unexpected')
  return (releases as { tag_name?: unknown; body?: unknown; draft?: unknown; prerelease?: unknown }[])
    .filter(r => typeof r.tag_name === 'string' && typeof r.body === 'string' && r.draft !== true && r.prerelease !== true)
    .map(r => ({ version: (r.tag_name as string).replace(/^v/i, ''), notes: releaseNotes(r.body as string) }))
    .filter(r => r.notes !== '' && compareVersions(r.version, current) > 0 && compareVersions(r.version, latest) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
}
