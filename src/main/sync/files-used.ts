import { posix, win32 } from 'node:path'
import { readRows } from './transcript'

/** Which files a chat used. Sync brings the chat's messages to another PC, but not the files they
 *  talk about, so this is how the other PC (and Claude there) finds out what isn't there. It's
 *  read from the synced transcript itself, whose paths are already rewritten for this PC. */

export const LOG_FILES_TOOL = 'mcp__delegatto-files__log_files'

export type FileUsed = {
  path: string
  /** `logged`: Claude recorded it, such as one a command made. */
  how: 'changed' | 'read' | 'logged'
  note: string | null
  /** The PC it was last used on. */
  device: string | null
  at: number | null
}

const CHANGES = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/** Where a command says to put its output, when that's a full path. Quoted, or without spaces. */
const WRITES = /(?:(?<![<>=\-])>>?|(?:^|\s)(?:-o|--output|-OutFile|-FilePath))\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"'`;|&()<>]+))/gi
const FULL_PATH = /^(?:[A-Za-z]:[\\/]|\/[A-Za-z]\/)[^$%*?]+$/
const IN_TEMP = /[\\/]te?mp[\\/]/i

type Block = { type?: unknown; id?: unknown; name?: unknown; input?: unknown; tool_use_id?: unknown; is_error?: unknown }

function absolute(path: string, root: string): string {
  const windows = /^[A-Za-z]:/.test(root) || root.startsWith('\\\\')
  // A Git Bash path, /c/work, is C:\work.
  if (windows) path = path.replace(/^\/([A-Za-z])(?=\/|$)/, (_m, drive: string) => `${drive.toUpperCase()}:`)
  const kind = windows ? win32 : posix
  return kind.isAbsolute(path) ? path : kind.resolve(root, path)
}

function filesOf(name: string, input: Record<string, unknown>): Array<{ path: string; how: FileUsed['how']; note: string | null }> {
  if (name === LOG_FILES_TOOL) {
    const files = Array.isArray(input.files) ? input.files as Array<{ path?: unknown; note?: unknown } | null> : []
    return files.flatMap(f => (typeof f?.path === 'string' && f.path.trim() !== ''
      ? [{ path: f.path.trim(), how: 'logged' as const, note: typeof f.note === 'string' && f.note.trim() !== '' ? f.note.trim() : null }] : []))
  }
  if (name === 'Bash' || name === 'PowerShell') {
    const command = typeof input.command === 'string' ? input.command : ''
    return [...command.matchAll(WRITES)].map(m => m[1] ?? m[2] ?? m[3] ?? '')
      .filter(path => FULL_PATH.test(path) && !IN_TEMP.test(path)).map(path => ({ path, how: 'changed' as const, note: null }))
  }
  const how = CHANGES.has(name) ? 'changed' as const : name === 'Read' ? 'read' as const : null
  const path = input.file_path ?? input.notebook_path
  return how !== null && typeof path === 'string' && path !== '' ? [{ path, how, note: null }] : []
}

/** In the order they were last used. `deviceAt` names the PC a row (counted from 0) came from. */
export async function readFilesUsed(file: string, root: string, deviceAt: (row: number) => string | null): Promise<FileUsed[]> {
  const calls = new Map<string, Array<FileUsed>>()
  let row = -1
  for await (const { text } of readRows(file)) {
    row++
    const call = text.includes('"tool_use"') && (text.includes('_path"') || text.includes('"command"') || text.includes(LOG_FILES_TOOL))
    if (!call && !(calls.size > 0 && text.includes('"is_error":true'))) continue
    let v: { timestamp?: unknown; message?: { content?: unknown } }
    try { v = JSON.parse(text) as typeof v } catch { continue }
    if (!Array.isArray(v.message?.content)) continue
    const at = typeof v.timestamp === 'string' ? Date.parse(v.timestamp) : NaN
    for (const b of v.message.content as Array<Block | null>) {
      if (b?.type === 'tool_result' && b.is_error === true) calls.delete(String(b.tool_use_id))
      if (b?.type !== 'tool_use' || typeof b.name !== 'string' || typeof b.input !== 'object' || b.input === null) continue
      const found = filesOf(b.name, b.input as Record<string, unknown>)
      if (found.length > 0) {
        calls.set(String(b.id), found.map(f => ({ ...f, path: absolute(f.path, root), device: deviceAt(row), at: Number.isNaN(at) ? null : at })))
      }
    }
  }
  const byPath = new Map<string, FileUsed>()
  for (const f of [...calls.values()].flat()) {
    const key = f.path.replace(/\\/g, '/').toLowerCase()
    const before = byPath.get(key)
    byPath.delete(key)
    // Reading a file afterwards doesn't undo that the chat made it.
    byPath.set(key, { ...f, note: f.note ?? before?.note ?? null, how: f.how === 'read' ? before?.how ?? 'read' : f.how })
  }
  return [...byPath.values()]
}
