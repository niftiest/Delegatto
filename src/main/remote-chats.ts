import { open as openFile, stat } from 'node:fs/promises'
import { bareRemoteId, parseRemoteChats, type LocalCopy, type RemoteChat } from '../shared/remote-chats'
import type { PanelResult } from '../shared/command-panels-types'

/** Long enough to span the window's 30-second refreshes. */
const KEEP_MS = 75_000
/** Pages of 200, newest first. */
const MAX_PAGES = 3
/** Claude Code writes the id again and again as a chat goes on, so the end has it. */
const TAIL_BYTES = 256 * 1024

const TOO_OLD = 'Claude Code on this PC is too old to say which chats are online. Run claude update in a terminal, then refresh.'

export interface ControlPipe { request(subtype: string, body?: object): Promise<unknown>; close(): void }

/** The Remote Control id a transcript was last shared under, without its prefix. */
export async function remoteIdInTranscript(path: string): Promise<string | null> {
  let file
  try { file = await openFile(path, 'r') } catch { return null }
  try {
    const { size } = await file.stat()
    const buffer = Buffer.alloc(Math.min(size, TAIL_BYTES))
    await file.read(buffer, 0, buffer.length, size - buffer.length)
    const ids = [...buffer.toString('utf8').matchAll(/"bridgeSessionId":"([a-z]+_[A-Za-z0-9]+)"/g)]
    return ids.length === 0 ? null : bareRemoteId(ids.at(-1)![1]!)
  } catch { return null } finally { await file.close() }
}

/** Asks Claude Code for the account's Remote Control chats. One process is kept while the list
 *  is being refreshed, since starting one each time costs far more than asking. */
export class RemoteChatsService {
  private pipe: { control: ControlPipe; ready: Promise<unknown> } | null = null
  private asking: Promise<PanelResult<RemoteChat[]>> | null = null
  private cancelClose: (() => void) | null = null
  private readonly seen = new Map<string, { mtimeMs: number; id: string | null }>()

  constructor(private readonly deps: {
    open: () => ControlPipe
    /** Remote Control ids of the chats running on this PC. */
    liveIds: () => string[]
    /** This PC's chats, and their files. */
    chats: () => (LocalCopy & { filePath: string })[]
    after?: (ms: number, run: () => void) => () => void
  }) {}

  list(): Promise<PanelResult<RemoteChat[]>> {
    this.asking ??= this.ask().finally(() => { this.asking = null })
    return this.asking
  }

  dispose(): void {
    this.cancelClose?.()
    this.cancelClose = null
    const pipe = this.pipe
    this.pipe = null
    pipe?.control.close()
  }

  private async ask(): Promise<PanelResult<RemoteChat[]>> {
    this.cancelClose?.()
    try {
      const { control, ready } = this.pipe ??= this.start()
      await ready
      const sessions: unknown[] = []
      let cursor: string | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        const a = await control.request('list_cloud_sessions', cursor === undefined ? {} : { cursor }) as { status?: unknown; message?: unknown; sessions?: unknown; next_cursor?: unknown } | undefined
        if (a?.status !== 'ok') return { ok: false, error: typeof a?.message === 'string' ? a.message : TOO_OLD }
        if (Array.isArray(a.sessions)) sessions.push(...a.sessions as unknown[])
        if (typeof a.next_cursor !== 'string' || a.next_cursor === '') break
        cursor = a.next_cursor
      }
      // Up to 2.1.325 it lists them without this. Reading that as offline would hide every chat.
      const rows = sessions.filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null && (s as Record<string, unknown>).environment_kind === 'bridge')
      if (rows.length > 0 && rows.every(r => r.connection_status === undefined)) return { ok: false, error: TOO_OLD }
      return { ok: true, value: parseRemoteChats({ sessions }, { live: new Set(this.deps.liveIds().map(bareRemoteId)), local: await this.localCopies() }) }
    } catch (err) {
      this.dispose()
      const error = err instanceof Error ? err.message : String(err)
      return { ok: false, error: error.startsWith('Unsupported control request') ? TOO_OLD : error }
    } finally {
      if (this.pipe !== null) this.cancelClose = (this.deps.after ?? later)(KEEP_MS, () => this.dispose())
    }
  }

  private start(): { control: ControlPipe; ready: Promise<unknown> } {
    const control = this.deps.open()
    return { control, ready: control.request('initialize') }
  }

  private async localCopies(): Promise<Map<string, LocalCopy>> {
    const out = new Map<string, LocalCopy>()
    for (const { filePath, pk, dirName } of this.deps.chats()) {
      let mtimeMs: number
      try { mtimeMs = (await stat(filePath)).mtimeMs } catch { continue }
      let known = this.seen.get(filePath)
      if (known?.mtimeMs !== mtimeMs) this.seen.set(filePath, known = { mtimeMs, id: await remoteIdInTranscript(filePath) })
      if (known.id !== null) out.set(known.id, { pk, dirName })
    }
    return out
  }
}

function later(ms: number, run: () => void): () => void {
  const timer = setTimeout(run, ms)
  timer.unref?.()
  return () => clearTimeout(timer)
}
