import { readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { atomicWriteText } from './manage/safe-file'
import type { FixFile } from '../shared/audit-types'

/** Making an audit's changes in the background (Settings > Audits). Claude asks Delegatto
 *  before every edit, which checks the file and keeps its original for Undo. Checked on
 *  2.1.352: `ask` rules win over the user's own `allow` rules. Node-only. */

const MAX_FILE_BYTES = 2 * 1024 * 1024
/** What in ~/.claude is yours to edit. Plugins and Claude's own folders aren't. */
const YOURS = new Set(['rules', 'skills', 'commands', 'agents', 'output-styles'])
export const REFUSED = 'Delegatto only lets this change Markdown instruction files that belong to this audit. Skip it, and mention it in your summary.'

/** Rules for settings the audit and its fix share: no hooks, and no reading your sign-in or chats. */
export function readDenials(claudeDir: string): string[] {
  const root = claudeDir.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d: string) => `/${d.toLowerCase()}`)
  return [`Read(/${root}/.credentials.json)`, `Read(/${root}/projects/**)`]
}

export function fixArgs(claudeDir: string, model: string | null): string[] {
  const settings = { disableAllHooks: true, permissions: { ask: ['Edit', 'Write'], deny: readDenials(claudeDir) } }
  return [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config',
    '--permission-mode', 'default', '--permission-prompt-tool', 'stdio',
    '--tools', 'Read,Edit,Write,Glob,Grep',
    '--settings', JSON.stringify(settings),
    ...(model === null ? [] : ['--model', model])
  ]
}

export function fixPrompt(report: string, note: string, global: boolean): string {
  const scope = global
    ? 'These are the user\'s global instructions, in this folder.'
    : 'Only change files inside this folder. Skip findings about the user\'s global instructions (~/.claude) or a folder above this one, which have their own audits.'
  return `This is a prompt audit of the instructions in this folder. Make the changes it proposes. ${scope}

This runs in the background, so nobody can answer questions. Check each finding against the files as they are now, and skip any that no longer applies. Where the report leaves a choice to the user and their note doesn't settle it, leave that part as it is. Don't change anything the report doesn't mention. Only Markdown files can be changed, and files can't be deleted or moved. If an edit is refused, skip it.

Finish with a short summary for the user in plain language: what you changed in each file, then anything you left for them to decide.
${note.trim() === '' ? '' : `\n<note-from-user>\n${note.trim()}\n</note-from-user>\n`}
<audit-report>
${report}
</audit-report>`
}

const fold = (path: string): string => process.platform === 'win32' ? path.toLowerCase() : path

/** Where a path really is, following links, even when the file doesn't exist yet. */
function real(path: string): string {
  try { return realpathSync.native(path) } catch {
    const up = dirname(path)
    return up === path ? path : join(real(up), basename(path))
  }
}

/** The steps from `root` down to `path`, or null when it isn't inside. */
function inside(root: string, path: string): string[] | null {
  const rel = relative(fold(root), fold(path))
  return rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? null : rel.split(sep)
}

/** Whether a fix of `root` may change this file. `global`: root is ~/.claude itself. */
export function mayFix(path: string, root: string, claudeDir: string, global: boolean): boolean {
  if (path === '' || !/\.md$/i.test(path)) return false
  const at = real(resolve(root, path))
  const base = real(root), home = real(claudeDir)
  const parts = inside(base, at)
  // A colon past the drive names a hidden stream of another file on Windows.
  if (parts === null || !/\.md$/i.test(at) || parts.some(p => p.includes(':'))) return false
  if (global) return parts.length === 1 ? parts[0]!.toLowerCase() === 'claude.md' : YOURS.has(parts[0]!)
  if (inside(home, at) !== null && inside(home, base) === null && fold(home) !== fold(base)) return false
  return !parts.includes('.git') && !parts.includes('node_modules')
}

/** A file's text, null when there's none. Throws when it can't be kept exactly as text. */
export function readExact(path: string): string | null {
  let bytes: Buffer
  try {
    if (statSync(path).size > MAX_FILE_BYTES) throw new Error('That file is too big.')
    bytes = readFileSync(path)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  const text = bytes.toString('utf8')
  if (!Buffer.from(text, 'utf8').equals(bytes)) throw new Error('That file isn’t UTF-8 text.')
  return text
}

/** The files as they are now. One that can't be read keeps what was last seen. */
export function withCurrent(files: FixFile[]): FixFile[] {
  return files.map(f => { try { return { ...f, after: readExact(f.path) } } catch { return f } })
}

/** Puts each file back, except any changed since the fix. Answers the ones left alone. */
export function restore(files: FixFile[]): string[] {
  return files.filter(f => {
    try {
      const now = readExact(f.path)
      if (now === f.before) return false
      if (now !== f.after) return true
      if (f.before === null) rmSync(f.path)
      else atomicWriteText(f.path, f.before)
      return false
    } catch { return true }
  }).map(f => f.path)
}
