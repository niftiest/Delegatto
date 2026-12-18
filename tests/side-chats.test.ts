import { describe, expect, it } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { upsertProject, upsertSession } from '../src/main/catalog/repos'
import { SideChats, type SideAnswer } from '../src/main/engine/side-chats'

function setup() {
  const db = openCatalog(':memory:')
  const project = upsertProject(db, 'C--p')
  const chat = (id: string, projectId = project): number => upsertSession(db, { projectId, sessionId: id, kind: 'main', filePath: `/f/${id}.jsonl`, fileSize: 1, fileMtimeMs: 1 })
  const a = chat('a'), b = chat('b'), other = chat('x', upsertProject(db, 'C--q'))
  const asked: Array<{ pk: number; question: string; history: unknown[]; signal: AbortSignal; answer: (r: SideAnswer) => void }> = []
  const changed: number[] = []
  const make = (): SideChats => new SideChats(db, {
    ask: (pk, question, history, signal) => new Promise(answer => {
      asked.push({ pk, question, history, signal, answer })
      signal.addEventListener('abort', () => answer({ ok: false, error: '', cancelled: true }))
    }),
    onChange: pk => { changed.push(pk) }
  })
  return { db, a, b, other, asked, changed, make, side: make() }
}
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 0))
const view = (s: SideChats, pk: number): string[] => s.get(pk).turns.map(t => `${t.question}:${t.state}:${t.text}`)

describe('side chats', () => {
  it('answers one at a time, each with what was said before it', async () => {
    const { a, asked, side, changed } = setup()
    side.ask(a, ' one '); side.ask(a, 'two')
    expect(view(side, a)).toEqual(['one:asking:', 'two:waiting:'])
    expect(asked).toHaveLength(1)
    asked[0]!.answer({ ok: true, answer: '1' }); await tick()
    expect(view(side, a)).toEqual(['one:done:1', 'two:asking:'])
    expect(asked[1]!.history).toEqual([{ question: 'one', response: '1' }])
    asked[1]!.answer({ ok: false, error: 'no luck' }); await tick()
    expect(view(side, a)[1]).toBe('two:failed:no luck')
    expect(new Set(changed)).toEqual(new Set([a]))
    side.ask(a, '   ')
    expect(side.get(a).turns).toHaveLength(2)
  })

  it('stops the one being answered and goes on to the next; a waiting one can be dropped', async () => {
    const { a, asked, side } = setup()
    side.ask(a, 'one'); side.ask(a, 'two'); side.ask(a, 'three')
    side.drop(a, side.get(a).turns[1]!.id)
    side.stop(a); await tick()
    expect(asked[0]!.signal.aborted).toBe(true)
    expect(view(side, a)).toEqual(['one:stopped:', 'three:asking:'])
    expect(asked[1]!.history).toEqual([])
  })

  it('is kept across restarts, until it\'s closed', async () => {
    const { a, b, other, asked, side, make, db } = setup()
    side.ask(a, 'one'); asked[0]!.answer({ ok: true, answer: '1' }); await tick()
    side.ask(a, 'two')
    const again = make()
    // Delegatto closed before that answer came.
    expect(view(again, a)).toEqual(['one:done:1', 'two:stopped:'])
    expect([a, b, other].map(pk => again.get(pk).inProject)).toEqual([true, true, false])
    again.ask(a, 'three')
    again.close(a); await tick()
    expect(asked.at(-1)!.signal.aborted).toBe(true)
    expect(again.get(a)).toEqual({ turns: [], inProject: false })
    expect(db.prepare('SELECT COUNT(*) AS n FROM side_chats').get()).toEqual({ n: 0 })
  })

  it('a question asked right after closing isn\'t taken for the one that was stopped', async () => {
    const { a, asked, side } = setup()
    side.ask(a, 'old'); side.close(a); side.ask(a, 'new'); await tick()
    expect(view(side, a)).toEqual(['new:asking:'])
    asked[1]!.answer({ ok: true, answer: 'yes' }); await tick()
    expect(view(side, a)).toEqual(['new:done:yes'])
  })

  it('goes when its chat is deleted', async () => {
    const { db, a, b, asked, side } = setup()
    side.ask(a, 'one'); asked[0]!.answer({ ok: true, answer: '1' }); await tick()
    db.prepare('DELETE FROM sessions WHERE id = ?').run(a)
    expect(side.get(b).inProject).toBe(false)
    expect(side.get(a).turns).toEqual([])
  })

  it('sends only the last ten exchanges back', async () => {
    const { a, asked, side } = setup()
    for (let i = 0; i < 12; i++) { side.ask(a, `q${i}`); asked[i]!.answer({ ok: true, answer: `${i}` }); await tick() }
    side.ask(a, 'last')
    expect(asked.at(-1)!.history).toHaveLength(10)
    expect(side.get(a).turns).toHaveLength(13)
  })
})
