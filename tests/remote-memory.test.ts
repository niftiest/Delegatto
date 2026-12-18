import { describe, expect, it } from 'vitest'
import { updateProjectSettings } from '../src/main/catalog/project-settings'
import { openCatalog } from '../src/main/catalog/db'
import { rememberedRemotes, rememberRemote } from '../src/main/catalog/remote-memory'
import { restoreRemotes } from '../src/main/engine/remote-restore'

function catalog() {
  const db = openCatalog(':memory:')
  db.exec("INSERT INTO projects (id, dir_name) VALUES (1, 'p')")
  const add = (pk: number, id: string): void => { db.prepare("INSERT INTO sessions (id, project_id, session_id, kind, file_path) VALUES (?, 1, ?, 'main', ?)").run(pk, id, `${id}.jsonl`) }
  add(1, 'a'); add(2, 'b')
  updateProjectSettings(db, 1, { remoteKeep: true })
  return { db, add }
}

describe('which chats had Remote Control on', () => {
  it('is kept per chat until it is turned off', () => {
    const { db } = catalog()
    expect(rememberedRemotes(db)).toEqual([])
    rememberRemote(db, 1, true); rememberRemote(db, 2, true); rememberRemote(db, 1, true)
    expect(rememberedRemotes(db)).toEqual([1, 2])
    rememberRemote(db, 1, false)
    expect(rememberedRemotes(db)).toEqual([2])
  })

  it('is only for projects the user chose to keep it on in, as chosen now', () => {
    const { db } = catalog()
    rememberRemote(db, 1, true)
    updateProjectSettings(db, 1, { remoteKeep: false })
    expect(rememberedRemotes(db)).toEqual([])
    updateProjectSettings(db, 1, { remoteKeep: undefined })
    expect(rememberedRemotes(db)).toEqual([])
    updateProjectSettings(db, 1, { remoteKeep: true })
    expect(rememberedRemotes(db)).toEqual([1])
  })

  it('follows the chat when the list is indexed again, and skips a deleted one', () => {
    const { db, add } = catalog()
    rememberRemote(db, 1, true); rememberRemote(db, 2, true)
    db.exec('DELETE FROM sessions'); add(7, 'a')
    expect(rememberedRemotes(db)).toEqual([7])
  })
})

describe('turning Remote Control back on after a start', () => {
  function setUp(refusals: Record<number, number> = {}) {
    let remembered = [1, 2]
    const on = new Set<number>(), tried: number[] = [], waits: number[] = []
    const left = { ...refusals }
    const run = (stop?: () => boolean) => restoreRemotes({
      remembered: () => remembered, isOn: pk => on.has(pk), stopped: stop ?? (() => false),
      turnOn: pk => { tried.push(pk); if ((left[pk] ?? 0) > 0) { left[pk]!--; return Promise.resolve({ ok: false }) } on.add(pk); return Promise.resolve({ ok: true }) },
      wait: ms => { waits.push(ms); return Promise.resolve() }
    })
    return { run, on, tried, waits, forget: (pk: number) => { remembered = remembered.filter(p => p !== pk) } }
  }

  it('does each remembered chat once', async () => {
    const s = setUp(); await s.run()
    expect(s.tried).toEqual([1, 2])
    expect(s.waits).toHaveLength(1)
  })

  it('tries again for one that fails, as with no network yet, and gives up in the end', async () => {
    const s = setUp({ 2: 1 }); await s.run()
    expect(s.tried).toEqual([1, 2, 2])
    const never = setUp({ 1: 99, 2: 99 }); await never.run()
    expect(never.tried.length).toBeGreaterThan(4)
    expect(never.tried.length).toBeLessThan(20)
  })

  it('leaves one turned on or off by hand meanwhile, and stops when Delegatto closes', async () => {
    const s = setUp(); s.on.add(1); s.forget(2); await s.run()
    expect(s.tried).toEqual([])
    const closing = setUp(); await closing.run(() => true)
    expect(closing.tried).toEqual([])
  })
})
