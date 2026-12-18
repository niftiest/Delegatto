import type { Catalog } from '../catalog/db'
import type { SideChat, SideTurn } from '../../shared/side-chat'

export type SideAnswer = { ok: true; answer: string } | { ok: false; error: string; cancelled?: true }
type Exchange = { question: string; response: string }

/** What Claude Code takes with a side question, as in the terminal. */
const HISTORY = 10
const MAX_TURNS = 100

/** Each chat's side chat (/btw). Questions are answered one at a time, in order. They're kept
 *  by the chat's session id until the side chat is closed or the chat deleted. */
export class SideChats {
  /** The question each chat is waiting on. */
  private readonly asking = new Map<string, AbortController>()
  private readonly open = new Map<string, SideTurn[]>()
  /** Never reused, so an answer to a closed chat's question can't land on a new one. */
  private lastId = 0

  constructor(private readonly db: Catalog, private readonly deps: {
    ask: (sessionPk: number, question: string, history: Exchange[], signal: AbortSignal) => Promise<SideAnswer>
    onChange: (sessionPk: number) => void
  }) {}

  get(pk: number): SideChat {
    const id = this.sessionId(pk)
    if (id === null) return { turns: [], inProject: false }
    const inProject = this.db.prepare(`
      SELECT 1 FROM side_chats c JOIN sessions s ON s.session_id = c.session_id AND s.kind = 'main'
      WHERE s.project_id = (SELECT project_id FROM sessions WHERE id = ?) LIMIT 1`).get(pk) !== undefined
    return { turns: this.turns(id), inProject }
  }

  ask(pk: number, question: string): void {
    const id = this.sessionId(pk)
    const text = question.trim()
    if (id === null || text === '') return
    const turns = this.turns(id)
    this.lastId = Math.max(this.lastId, ...turns.map(t => t.id)) + 1
    const turn: SideTurn = { id: this.lastId, question: text, state: 'waiting', text: '', at: Date.now() }
    this.save(pk, id, [...turns, turn].slice(-MAX_TURNS))
    void this.next(pk, id)
  }

  /** Gives up on the one being answered. */
  stop(pk: number): void {
    const id = this.sessionId(pk)
    if (id !== null) this.asking.get(id)?.abort()
  }

  /** Takes out one that's still waiting. */
  drop(pk: number, turnId: number): void {
    const id = this.sessionId(pk)
    if (id !== null) this.save(pk, id, this.turns(id).filter(t => t.id !== turnId || t.state !== 'waiting'))
  }

  close(pk: number): void {
    const id = this.sessionId(pk)
    if (id === null) return
    this.save(pk, id, [])
    this.asking.get(id)?.abort()
  }

  private async next(pk: number, id: string): Promise<void> {
    if (this.asking.has(id)) return
    const turns = this.turns(id)
    const turn = turns.find(t => t.state === 'waiting')
    if (turn === undefined) return
    const stop = new AbortController()
    this.asking.set(id, stop)
    this.change(pk, id, turn.id, { state: 'asking', at: Date.now() })
    const history = turns.filter(t => t.state === 'done').slice(-HISTORY).map(t => ({ question: t.question, response: t.text }))
    const r = await this.deps.ask(pk, turn.question, history, stop.signal).catch((err): SideAnswer => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    this.asking.delete(id)
    this.change(pk, id, turn.id, r.ok ? { state: 'done', text: r.answer } : r.cancelled === true ? { state: 'stopped' } : { state: 'failed', text: r.error })
    void this.next(pk, id)
  }

  private change(pk: number, id: string, turnId: number, patch: Partial<SideTurn>): void {
    const turns = this.turns(id)
    // Closed while it was being answered.
    if (turns.some(t => t.id === turnId)) this.save(pk, id, turns.map(t => (t.id === turnId ? { ...t, ...patch } : t)))
  }

  private sessionId(pk: number): string | null {
    return (this.db.prepare("SELECT session_id AS id FROM sessions WHERE id = ? AND kind = 'main'").get(pk) as { id: string } | undefined)?.id ?? null
  }

  private turns(id: string): SideTurn[] {
    const have = this.open.get(id)
    if (have !== undefined) return have
    const row = this.db.prepare('SELECT turns FROM side_chats WHERE session_id = ?').get(id) as { turns: string } | undefined
    let turns: SideTurn[] = []
    try { turns = row === undefined ? [] : JSON.parse(row.turns) as SideTurn[] } catch { /* damaged: start again */ }
    // Delegatto closed before these were answered.
    turns = turns.map(t => (t.state === 'waiting' || t.state === 'asking' ? { ...t, state: 'stopped' } : t))
    this.open.set(id, turns)
    return turns
  }

  private save(pk: number, id: string, turns: SideTurn[]): void {
    this.open.set(id, turns)
    if (turns.length === 0) this.db.prepare('DELETE FROM side_chats WHERE session_id = ?').run(id)
    else this.db.prepare('INSERT INTO side_chats (session_id, turns) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET turns = excluded.turns').run(id, JSON.stringify(turns))
    this.deps.onChange(pk)
  }
}
