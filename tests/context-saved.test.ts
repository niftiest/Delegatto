import { describe, it, expect } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { getSettings } from '../src/main/catalog/settings'
import { InstructionsCache, rememberContextWindow, savedContext } from '../src/main/context-saved'

function freshDb() {
  const db = openCatalog(':memory:')
  db.prepare("INSERT INTO projects (id, dir_name) VALUES (1, 'p')").run()
  db.prepare("INSERT INTO sessions (id, project_id, session_id, kind, file_path, file_size, file_mtime_ms, model, last_usage) VALUES (7, 1, 's', 'main', 'f', 0, 0, 'claude-opus-5-5', ?)")
    .run(JSON.stringify({ id: 'msg_1', counts: [10, 2_000, 800_000, 38_000] }))
  db.prepare("INSERT INTO sessions (id, project_id, session_id, kind, file_path, file_size, file_mtime_ms, model) VALUES (8, 1, 's2', 'main', 'f2', 0, 0, 'claude-opus-5-5')").run()
  return db
}

describe('how full an idle chat is, from its last reply', () => {
  it('is unknown until a live reading has told the context window', () => {
    expect(savedContext(freshDb(), 7)).toBeNull()
  })

  it('adds up the last reply\'s tokens against the window last seen for that chat', () => {
    const db = freshDb()
    rememberContextWindow(db, 7, 'claude-opus-5-5[1m]', 1_000_000)
    expect(savedContext(db, 7)).toEqual({ usedTokens: 840_010, maxTokens: 1_000_000, percent: 84.001, categories: [] })
  })

  it('falls back to the window of the same model seen in another chat', () => {
    const db = freshDb()
    rememberContextWindow(db, 99, 'claude-opus-5-5[1m]', 1_000_000)
    expect(savedContext(db, 7)?.maxTokens).toBe(1_000_000)
  })

  it('is unknown for a chat with no reply yet, and leaves Settings alone', () => {
    const db = freshDb()
    rememberContextWindow(db, 8, 'claude-opus-5-5', 1_000_000)
    expect(savedContext(db, 8)).toBeNull()
    expect(Object.keys(getSettings(db))).not.toContain('contextWindows')
  })
})

describe('the instructions check, per folder', () => {
  it('asks once per folder and reuses the answer for half an hour', async () => {
    let now = 0
    const asked: string[] = []
    const cache = new InstructionsCache(async cwd => { asked.push(cwd); return { memoryFiles: [], skillsTokens: asked.length } }, () => now)
    const [a, b] = await Promise.all([cache.get('D:/p'), cache.get('D:/p')])
    expect(a).toEqual(b)
    expect(asked).toEqual(['D:/p'])
    now = 29 * 60_000
    await cache.get('D:/p')
    expect(asked).toHaveLength(1)
    now = 31 * 60_000
    expect((await cache.get('D:/p'))?.skillsTokens).toBe(2)
  })

  it('does not keep a failed check', async () => {
    let calls = 0
    const cache = new InstructionsCache(async () => { calls++; if (calls === 1) throw new Error('no'); return { memoryFiles: [], skillsTokens: 1 } }, () => 0)
    expect(await cache.get('D:/p')).toBeNull()
    expect(await cache.get('D:/p')).toEqual({ memoryFiles: [], skillsTokens: 1 })
  })
})
