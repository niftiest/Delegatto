import { bareRemoteId, isRemoteDir, type RemoteChat, type RemoteMeta, type RemoteSeen } from '../../shared/remote-chats'
import type { Catalog } from './db'
import { allChannelMeta } from './metadata'

/** How sessions last looked, so one in a group or a favorite can be shown while it's offline. */
const STORE_KEY = 'remoteSeen'
const lastListed = new WeakMap<Catalog, Map<string, RemoteSeen>>()

function readSeen(db: Catalog): Record<string, RemoteSeen> {
  const row = db.prepare('SELECT value FROM settings_kv WHERE key = ?').get(STORE_KEY) as { value: string } | undefined
  try { return row === undefined ? {} : JSON.parse(row.value) as Record<string, RemoteSeen> } catch { return {} }
}

/** What's set for each session, with how it last looked. */
export function remoteMetas(db: Catalog): RemoteMeta[] {
  const metas = [...allChannelMeta(db)].filter(([dirName]) => isRemoteDir(dirName))
  if (metas.length === 0) return []
  const before = readSeen(db)
  const listed = lastListed.get(db)
  const seen: Record<string, RemoteSeen> = {}
  const out = metas.map(([dirName, meta]): RemoteMeta => {
    const id = dirName.slice(dirName.indexOf(':') + 1)
    const now = listed?.get(id) ?? before[id] ?? null
    if (now !== null) seen[id] = now
    return { id, meta, seen: now }
  })
  const text = JSON.stringify(seen)
  if (text !== JSON.stringify(before)) db.prepare('INSERT INTO settings_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(STORE_KEY, text)
  return out
}

/** Takes in a fresh list. One that's dropped off it keeps its last look. */
export function noteRemoteChats(db: Catalog, chats: RemoteChat[]): void {
  const known = lastListed.get(db) ?? new Map<string, RemoteSeen>()
  for (const { id, title, place, detail, lastEventAt } of chats) known.set(bareRemoteId(id), { title, place, detail, lastEventAt })
  lastListed.set(db, known)
  remoteMetas(db)
}
