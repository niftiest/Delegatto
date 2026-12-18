import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { openCatalog } from '../src/main/catalog/db'
import { setProjectCwd, upsertProject, upsertSession } from '../src/main/catalog/repos'
import { CombineService, PART_CHARS, missingFrom, splitText } from '../src/main/combine'
import type { RenderItem } from '../src/shared/types'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'combine-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))
const tick = (ms = 5): Promise<void> => new Promise(r => setTimeout(r, ms))
async function until(ok: () => boolean): Promise<void> { for (let i = 0; i < 400; i++) { if (ok()) return; await tick() } throw new Error('never happened') }

type Msg = { role: 'user' | 'assistant'; text: string; rewound?: boolean }
const u = (text: string): Msg => ({ role: 'user', text })
const a = (text: string): Msg => ({ role: 'assistant', text })
const row = (m: Msg): string => JSON.stringify({ type: m.role, message: { role: m.role, content: m.role === 'user' ? m.text : [{ type: 'text', text: m.text }] } }) + '\n'

/** Answers each request: 'extract', 'merge' or 'check', told apart by its system prompt. */
type Reply = (kind: string, input: string) => string | { error: string }

function setup(chats: Msg[][], reply: Reply = (kind, input) => kind === 'check' ? 'NOTHING MISSING' : `notes(${kind}:${input.length})`) {
  const db = openCatalog(':memory:')
  const project = upsertProject(db, 'proj'); setProjectCwd(db, project, root)
  const dir = join(root, 'projects', 'proj'); mkdirSync(dir, { recursive: true })
  const files = new Map<number, string>(), items = new Map<number, RenderItem[]>()
  const pks = chats.map((msgs, i) => {
    const path = join(dir, `chat${i}.jsonl`)
    writeFileSync(path, msgs.map(row).join(''))
    const pk = upsertSession(db, { projectId: project, sessionId: `chat${i}`, kind: 'main', filePath: path, fileSize: 1, fileMtimeMs: 0, title: `Chat ${i}`, lastTs: `2026-01-0${i + 1}` } as never)
    db.prepare('UPDATE sessions SET title = ?, last_ts = ?, message_count = ? WHERE id = ?').run(`Chat ${i}`, `2026-01-0${i + 1}`, msgs.length, pk)
    files.set(pk, path)
    items.set(pk, msgs.filter(m => !m.rewound).map((m, n) => ({ kind: 'text', uuid: `${i}-${n}`, role: m.role, ts: null, model: null, text: m.text })))
    return pk
  })
  const asked: Array<{ kind: string; input: string; args: string[] }> = [], told: string[] = [], deleted: number[] = [], killed: number[] = []
  const on = { busy: new Set<number>(), lands: true, tellError: null as string | null, deleteError: new Map<number, string>(), duringTell: () => {} }
  const make = (): CombineService => new CombineService({
    db, storePath: join(root, 'combine.json'), claudeBin: () => 'claude', model: () => 'haiku', now: () => new Date(2026, 0, 9, 10, 30).getTime(),
    transcript: async pk => items.get(pk)!,
    busy: pk => on.busy.has(pk) ? 'It’s working right now.' : null,
    tell: async (pk, text) => { told.push(text); if (on.lands) appendFileSync(files.get(pk)!, row(u(text))); on.duringTell(); return on.tellError },
    deleteChat: async pk => { const e = on.deleteError.get(pk); if (e !== undefined) return e; deleted.push(pk); rmSync(files.get(pk)!); db.prepare('DELETE FROM sessions WHERE id = ?').run(pk); return null },
    spawnFn: (_bin, args) => {
      const c = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: () => { killed.push(1); c.emit('close', null) } })
      let input = ''
      c.stdin.on('data', d => { input += String(d) })
      c.stdin.on('end', () => {
        const system = args[args.indexOf('--system-prompt') + 1]!
        const kind = /omissions/.test(system) ? 'check' : /several sets of notes/.test(system) ? 'merge' : 'extract'
        asked.push({ kind, input, args })
        const r = reply(kind, input)
        if (r === 'HANG') return
        c.stdout.write(JSON.stringify(typeof r === 'string' ? { type: 'result', is_error: false, result: r, total_cost_usd: 0.01 } : { type: 'result', is_error: true, result: r.error }))
        setTimeout(() => c.emit('close', 0), 2)
      })
      return c as never
    }
  })
  const s = make()
  const run = (): NonNullable<ReturnType<CombineService['runs']>[number]> => s.runs()[project]!
  return { db, s, make, project, pks, files, items, asked, told, deleted, killed, on, run, dir }
}

describe('nothing is lost', () => {
  it('finds text a record lacks, whatever the line breaks and indents', () => {
    const texts = ['one\n  two', 'three', 'gone', '  ']
    expect(missingFrom('> one\n  two\n\n⏺ three\n', texts)).toEqual(['gone'])
    // Out of order, and repeated, still count as there.
    expect(missingFrom('b a', ['a', 'b', 'a'])).toEqual([])
  })

  it('splits long text between messages without dropping a character', () => {
    const text = Array.from({ length: 50 }, (_, i) => `> message ${i} ${'x'.repeat(i)}`).join('\n\n') + '\n\n' + 'y'.repeat(900)
    const parts = splitText(text, 300)
    expect(parts.join('')).toBe(text)
    expect(parts.every(p => p.length <= 300)).toBe(true)
    expect(parts[1]!.startsWith('> message')).toBe(true)
  })

  it('reads every part of every old chat, and checks the notes against every part again', async () => {
    const long = Array.from({ length: 3 }, (_, i) => a(`${i}`.repeat(PART_CHARS * 0.7)))
    const t = setup([[u('main')], [u('alpha')], long])
    t.s.start(t.project, t.pks[0]!, t.pks.slice(1))
    await until(() => t.run().status === 'ready')
    const read = t.asked.filter(x => x.kind === 'extract').map(x => x.input).join('')
    const checked = t.asked.filter(x => x.kind === 'check').map(x => x.input).join('')
    for (const s of [read, checked]) for (const text of ['alpha', '0'.repeat(1000), '2'.repeat(1000)]) expect(s).toContain(text)
    expect(read).not.toContain('> main')
    expect(t.run()).toMatchObject({ done: t.asked.length, total: t.asked.length, added: '' })
    expect(t.run().costUsd).toBeCloseTo(t.asked.length * 0.01)
    expect([t.told, t.deleted]).toEqual([[], []])
  })

  it('puts what the check finds missing into the notes, word for word', async () => {
    const t = setup([[u('main')], [u('alpha')]], kind => kind === 'check' ? '- The port is 8123.' : 'notes')
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    expect(t.run().notes).toContain('- The port is 8123.')
    expect(t.run().added).toContain('- The port is 8123.')
  })

  it('keeps the whole text of a chat, with what a rewind took off screen, before deleting it', async () => {
    const t = setup([[u('main')], [u('alpha\n  indented'), a('beta'), { ...u('taken back'), rewound: true }]])
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    await t.s.apply(t.project, 'my edited notes')
    expect(t.run()).toMatchObject({ status: 'done', kept: [], error: null })
    expect(t.deleted).toEqual([t.pks[1]])
    const folder = t.run().folder!
    expect(dirname(folder)).toBe(join(t.dir, 'memory', 'combined-chats'))
    const all = readdirSync(folder).map(f => readFileSync(join(folder, f), 'utf8')).join('\n')
    for (const text of ['alpha', 'indented', 'beta', 'taken back', 'my edited notes']) expect(all).toContain(text)
    expect(t.told).toHaveLength(1)
    expect(t.told[0]).toContain('my edited notes')
    expect(t.told[0]).toContain(folder)
  })

  it('saves pictures you sent beside the text', async () => {
    const t = setup([[u('main')], [u('look')]])
    t.items.get(t.pks[1]!)!.push({ kind: 'image', uuid: 'i', role: 'user', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('PNG!').toString('base64') } })
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    await t.s.apply(t.project, 'n')
    const png = readdirSync(t.run().folder!).find(f => f.endsWith('.png'))!
    expect(readFileSync(join(t.run().folder!, png), 'utf8')).toBe('PNG!')
    const record = readdirSync(t.run().folder!).find(f => f.startsWith('01'))!
    expect(readFileSync(join(t.run().folder!, record), 'utf8')).toContain(png)
  })
})

describe('what stops a delete', () => {
  const ready = async (t: ReturnType<typeof setup>): Promise<void> => {
    t.s.start(t.project, t.pks[0]!, t.pks.slice(1))
    await until(() => t.run().status === 'ready')
  }
  const three = (): ReturnType<typeof setup> => setup([[u('main')], [u('alpha')], [u('beta')]])

  it('a failed step: nothing is sent or deleted', async () => {
    const t = setup([[u('main')], [u('alpha')]], kind => kind === 'check' ? { error: 'Usage limit reached' } : 'notes')
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'failed')
    expect(t.run().error).toContain('Usage limit reached')
    await t.s.apply(t.project, 'n')
    expect([t.told, t.deleted]).toEqual([[], []])
  })

  it('a chat that changed since its notes were written', async () => {
    const t = three(); await ready(t)
    appendFileSync(t.files.get(t.pks[1]!)!, row(u('one more thing')))
    await t.s.apply(t.project, 'n')
    expect([t.told, t.deleted]).toEqual([[], []])
    expect(t.run()).toMatchObject({ status: 'ready' })
    expect(t.run().error).toContain('Chat 1')
  })

  it('a chat that changes while the main chat reads the notes is kept, and the others go', async () => {
    const t = three(); await ready(t)
    t.on.duringTell = () => appendFileSync(t.files.get(t.pks[1]!)!, row(u('late')))
    await t.s.apply(t.project, 'n')
    expect(t.deleted).toEqual([t.pks[2]])
    expect(t.run().status).toBe('done')
    expect(t.run().kept.map(k => k.title)).toEqual(['Chat 1'])
  })

  it('notes that never reached the main chat', async () => {
    const t = three(); await ready(t)
    t.on.lands = false; t.on.tellError = 'Not signed in'
    await t.s.apply(t.project, 'n')
    expect(t.deleted).toEqual([])
    expect(t.run()).toMatchObject({ status: 'ready', error: expect.stringContaining('Not signed in') })
  })

  it('a chat that’s busy, or one the delete itself refuses', async () => {
    const t = three(); await ready(t)
    t.on.busy.add(t.pks[1]!)
    await t.s.apply(t.project, 'n')
    expect([t.told, t.deleted]).toEqual([[], []])
    t.on.busy.clear(); t.on.deleteError.set(t.pks[1]!, 'In use')
    await t.s.apply(t.project, 'n')
    expect(t.deleted).toEqual([t.pks[2]])
    expect(t.run().kept).toEqual([{ title: 'Chat 1', why: 'In use' }])
  })

  it('a main chat from another project, or a group chat’s member', async () => {
    const t = three()
    const other = upsertProject(t.db, 'other')
    const stray = upsertSession(t.db, { projectId: other, sessionId: 's', kind: 'main', filePath: join(root, 's.jsonl'), fileSize: 0, fileMtimeMs: 0 } as never)
    expect(() => t.s.start(t.project, stray, [t.pks[1]!])).toThrow()
    expect(() => t.s.start(t.project, t.pks[0]!, [stray])).toThrow()
    t.db.prepare("INSERT INTO rooms (id, name, purpose, created_at) VALUES (1, 'r', '', 0)").run()
    t.db.prepare("INSERT INTO room_members (room_id, project_id, session_pk, tag, role) VALUES (1, ?, ?, 'a', '')").run(t.project, t.pks[1])
    expect(t.s.chats(t.project).find(c => c.pk === t.pks[1])!.blocked).toMatch(/group chat/)
    expect(() => t.s.start(t.project, t.pks[0]!, [t.pks[1]!])).toThrow(/group chat/)
  })
})

describe('a run', () => {
  it('stops when asked, with its Claude processes', async () => {
    const t = setup([[u('main')], [u('alpha')]], () => 'HANG')
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.asked.length === 1)
    expect(t.s.active()).toBe(1)
    t.s.dismiss(t.project)
    await tick(20)
    expect([t.s.runs(), t.killed.length, t.s.active()]).toEqual([{}, 1, 0])
  })

  it('keeps finished notes across a restart', async () => {
    const t = setup([[u('main')], [u('alpha')]])
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    const again = t.make()
    expect(again.runs()[t.project]).toMatchObject({ status: 'ready', notes: t.run().notes })
    again.dismiss(t.project)
    expect(t.make().runs()).toEqual({})
  })

  it('doesn’t send the same notes twice when a delete is tried again after the app closed', async () => {
    const t = setup([[u('main')], [u('alpha')]])
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    const notes = t.run().notes
    const store = join(root, 'combine.json')
    let cut = ''
    t.on.duringTell = () => { cut = readFileSync(store, 'utf8') }
    await t.s.apply(t.project, notes)
    // As if it had closed right after the notes landed.
    const t2 = setup([[u('x')], [u('alpha')]])
    writeFileSync(store, cut)
    expect(JSON.parse(cut)[0].run.folder).toBeTruthy()
    appendFileSync(t2.files.get(t2.pks[0]!)!, row(u(t.told[0]!)))
    const s2 = t2.make()
    expect(s2.runs()[t2.project]!.status).toBe('ready')
    await s2.apply(t2.project, notes)
    expect(t2.told).toEqual([])
    expect(t2.deleted).toEqual([t2.pks[1]])
  })

  it('needs no Claude for chats with nothing in them', async () => {
    const t = setup([[u('main')], []])
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    expect(t.asked).toEqual([])
    await t.s.apply(t.project, '')
    expect([t.told, t.deleted]).toEqual([[], [t.pks[1]]])
  })

  it('gives Claude no tools, no hooks and no saved session', async () => {
    const t = setup([[u('main')], [u('alpha')]])
    t.s.start(t.project, t.pks[0]!, [t.pks[1]!])
    await until(() => t.run().status === 'ready')
    const { args } = t.asked[0]!
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--no-session-persistence')
    expect(args.join(' ')).toContain('"disableAllHooks":true')
  })
})

it('numbers each chat the same in the notes and in its saved file', async () => {
  const t = setup([[u('main')], [u('alpha')], [u('beta')]])
  t.s.start(t.project, t.pks[0]!, t.pks.slice(1))
  await until(() => t.run().status === 'ready')
  expect(t.asked.find(x => x.input.includes('> beta'))!.input).toContain('saved chat 02 of 02')
  await t.s.apply(t.project, 'n')
  expect(readdirSync(t.run().folder!).sort()).toEqual(['01 Chat 1.txt', '02 Chat 2.txt', 'notes.txt'])
})
