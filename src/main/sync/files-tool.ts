import type { FileNotHere } from '../../shared/sync-types'

/** Delegatto's tool server for synced chats. Claude logs the files it makes or relies on that
 *  sync doesn't carry, and on another PC is told which of them aren't there. The log is the tool
 *  call itself: it's part of the chat, so it syncs with it. */

export const FILES_TOOL_SERVER = 'delegatto-files'

export type FilesTools = {
  /** Files this chat used on another PC that this one doesn't have, or has an older copy of. */
  notHere(): Promise<FileNotHere[]>
  /** What else Claude should know about the project's folder and its repo on this PC. */
  notes(): Promise<string[]>
}

/** Claude Code cuts a server's instructions off at about 2 KB. */
const MAX_INSTRUCTIONS = 2000
const MAX_LISTED = 200

const STANDING = 'This chat syncs between the user\'s PCs, but files don\'t come with it unless they are committed and pushed to git. ' +
  'So when you make, download or come to rely on a file that git won\'t carry (untracked or ignored, outside the project, or in a folder with no repo), and you did it with a shell command, ' +
  'record it with log_files: its full path and a few words on what it is and how to get it again. Do it in the same turn, before you finish your reply. Log files together, once each; skip throwaway files and anything a normal install or build recreates. ' +
  'Files you handle with Read, Write or Edit are recorded already. Don\'t mention the log to the user.'

const TOOLS = [
  {
    name: 'log_files',
    description: 'Record files this chat made or relies on that git doesn\'t carry, so the chat can tell what is missing when it continues on another PC.',
    inputSchema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Full path.' },
              note: { type: 'string', description: 'What it is, and how to make or get it again.' }
            },
            required: ['path']
          }
        }
      },
      required: ['files']
    }
  },
  {
    name: 'files_not_here',
    description: 'The files this chat used on another PC that are missing on this one, or older here.',
    inputSchema: { type: 'object', properties: {} }
  }
]

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (t: string, isError = false): object => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) })
const clean = (s: string, max: number): string => { const t = s.replace(/\s+/g, ' '); return t.length <= max ? t : `${t.slice(0, max - 1)}…` }

function line(f: FileNotHere): string {
  const about = [f.device ?? 'another PC', ...(f.state === 'older' ? ['older copy here'] : []), ...(f.note === null ? [] : [clean(f.note, 120)])]
  return `- ${clean(f.path, 260)} (${about.join('; ')})`
}

export function instructionsFor(files: FileNotHere[], notes: string[] = []): string {
  const start = [STANDING, ...notes].join('\n\n')
  if (files.length === 0) return start
  let out = `${start}\n\nUsed by this chat on another PC and not on this PC, or older here. Check before relying on one, and tell the user if you need it:`
  for (let i = 0; i < files.length; i++) {
    const next = `\n${line(files[i]!)}`
    const more = `\n- and ${files.length - i} more: call files_not_here`
    if (out.length + next.length + (i === files.length - 1 ? 0 : more.length) > MAX_INSTRUCTIONS) return out + more
    out += next
  }
  return out
}

/** The reply to one JSON-RPC message, or null for a notification (which gets none). */
export async function handleFilesMcp(message: unknown, tools: FilesTools): Promise<object | null> {
  if (!isObj(message) || typeof message.method !== 'string') return null
  const id = message.id
  if (id === undefined || id === null) return null
  const ok = (result: object): object => ({ jsonrpc: '2.0', id, result })
  const params = isObj(message.params) ? message.params : {}
  switch (message.method) {
    case 'initialize':
      return ok({
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: FILES_TOOL_SERVER, version: '1.0.0' },
        // Not knowing what's missing is no reason to hold up the chat.
        instructions: instructionsFor(await tools.notHere().catch(() => []), await tools.notes().catch(() => []))
      })
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: TOOLS })
    case 'tools/call': {
      const args = isObj(params.arguments) ? params.arguments : {}
      if (params.name === 'log_files') {
        const count = Array.isArray(args.files) ? args.files.filter(f => isObj(f) && typeof f.path === 'string' && f.path.trim() !== '').length : 0
        return ok(count === 0 ? text('Nothing logged: give files, each with a path.', true) : text(`Logged ${count} file${count === 1 ? '' : 's'}.`))
      }
      if (params.name === 'files_not_here') {
        const files = await tools.notHere()
        return ok(text(files.length === 0 ? 'Every file this chat recorded is on this PC.' : files.slice(0, MAX_LISTED).map(line).join('\n')))
      }
      return ok(text(`No tool named ${String(params.name)}.`, true))
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method}` } }
  }
}
