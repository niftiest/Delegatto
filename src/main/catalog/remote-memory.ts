import type { Catalog } from './db'
import { getProjectSettings } from './project-settings'

/** The chats Remote Control was on for, to turn it back on when Delegatto next starts. Claude
 *  Code doesn't keep this: its process has it only while it runs. By session id, since a
 *  chat's number here changes if the list is indexed anew. */
const STORE_KEY = 'remoteControlChats'

function read(db: Catalog): string[] {
  const row = db.prepare('SELECT value FROM settings_kv WHERE key = ?').get(STORE_KEY) as { value: string } | undefined
  try { return row === undefined ? [] : JSON.parse(row.value) as string[] } catch { return [] }
}

const find = (db: Catalog, where: string, value: string | number): { pk: number; id: string } | undefined =>
  db.prepare(`SELECT id AS pk, session_id AS id FROM sessions WHERE kind = 'main' AND ${where} = ?`).get(value) as { pk: number; id: string } | undefined

export function rememberRemote(db: Catalog, sessionPk: number, on: boolean): void {
  const id = find(db, 'id', sessionPk)?.id
  if (id === undefined) return
  const was = read(db)
  if (was.includes(id) === on) return
  db.prepare('INSERT INTO settings_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(STORE_KEY, JSON.stringify(on ? [...was, id] : was.filter(i => i !== id)))
}

/** Those to turn back on: still in the list, in a project the user chose to keep it on in. */
export function rememberedRemotes(db: Catalog): number[] {
  return read(db).flatMap(id => find(db, 'session_id', id)?.pk ?? []).filter(pk => getProjectSettings(db, pk).remoteKeep === true)
}
