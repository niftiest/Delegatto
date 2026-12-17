import type { Catalog } from './catalog/db'
import type { ContextUsage } from '../shared/project-options'

/** How full a chat is when it has no process to ask, and what a folder loads into every
 *  chat. Claude Code answers both only from a running process, so an idle chat opened in
 *  Delegatto would otherwise know neither. */

const KEY = 'contextWindows'
const MAX_SESSIONS = 500
type Windows = { sessions: Record<string, number>; models: Record<string, number> }

/** "claude-opus-5-5[1m]" and "claude-opus-5-5" are one model here; the transcript has no suffix. */
const baseModel = (model: string): string => model.replace(/\[[^\]]*\]$/, '')

function load(db: Catalog): Windows {
  const row = db.prepare('SELECT value FROM settings_kv WHERE key = ?').get(KEY) as { value: string } | undefined
  try {
    const v = row === undefined ? null : JSON.parse(row.value) as Partial<Windows>
    return { sessions: v?.sessions ?? {}, models: v?.models ?? {} }
  } catch { return { sessions: {}, models: {} } }
}

/** Notes a chat's context window from a live reading, for when it's idle later. */
export function rememberContextWindow(db: Catalog, sessionPk: number, model: string | null, maxTokens: number): void {
  const w = load(db)
  delete w.sessions[sessionPk]
  w.sessions[sessionPk] = maxTokens
  const keys = Object.keys(w.sessions)
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SESSIONS))) delete w.sessions[k]
  if (model !== null) w.models[baseModel(model)] = maxTokens
  db.prepare('INSERT INTO settings_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(w))
}

/** An idle chat's fullness: its last reply's tokens (what the context held then) against
 *  the window last seen for it, or for its model. Null when either is unknown. */
export function savedContext(db: Catalog, sessionPk: number): ContextUsage | null {
  const row = db.prepare('SELECT model, last_usage AS lastUsage FROM sessions WHERE id = ?').get(sessionPk) as { model: string | null; lastUsage: string | null } | undefined
  if (row?.lastUsage == null) return null
  let counts: unknown
  try { counts = (JSON.parse(row.lastUsage) as { counts?: unknown }).counts } catch { return null }
  if (!Array.isArray(counts) || !counts.every(n => typeof n === 'number')) return null
  const w = load(db)
  const maxTokens = w.sessions[sessionPk] ?? (row.model !== null ? w.models[baseModel(row.model)] : undefined)
  if (maxTokens === undefined || maxTokens <= 0) return null
  const usedTokens = (counts as number[]).reduce((a, b) => a + b, 0)
  return { usedTokens, maxTokens, percent: Math.min(100, (usedTokens / maxTokens) * 100), categories: [] }
}

export type Instructions = NonNullable<ContextUsage['instructions']>

/** A folder's instructions check, kept half an hour: they rarely change, and each check
 *  starts a short Claude Code process. A failed check isn't kept. */
export class InstructionsCache {
  private readonly kept = new Map<string, { at: number; value: Promise<Instructions | null> }>()
  constructor(
    private readonly fetch: (cwd: string) => Promise<Instructions | null>,
    private readonly now: () => number = Date.now,
    private readonly ttlMs = 30 * 60_000
  ) {}

  get(cwd: string): Promise<Instructions | null> {
    const hit = this.kept.get(cwd)
    if (hit !== undefined && this.now() - hit.at < this.ttlMs) return hit.value
    const value = this.fetch(cwd).catch(() => null).then(v => {
      if (v === null) this.kept.delete(cwd)
      return v
    })
    this.kept.set(cwd, { at: this.now(), value })
    return value
  }
}
