import { describe, it, expect } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { upsertProject, upsertSession } from '../src/main/catalog/repos'
import { addMember, createRoom, getRoom, listPosts } from '../src/main/catalog/rooms'
import { RoomService } from '../src/main/rooms/service'
import { parseTags, recapFor } from '../src/main/rooms/format'
import type { RoomMember, RoomPost } from '../src/shared/rooms'

function setup(opts: { folderOk?: (pk: number) => boolean } = {}) {
  const db = openCatalog(':memory:')
  const pa = upsertProject(db, 'D--GIT-brand')
  const pb = upsertProject(db, 'D--GIT-site')
  const sa = upsertSession(db, { projectId: pa, sessionId: 'a1', kind: 'main', filePath: '/f/a1.jsonl', fileSize: 1, fileMtimeMs: 1 })
  const sb = upsertSession(db, { projectId: pb, sessionId: 'b1', kind: 'main', filePath: '/f/b1.jsonl', fileSize: 1, fileMtimeMs: 1 })
  const room = createRoom(db, { name: 'launch', purpose: 'Ship the site', dropDir: 'D:\\drop' })
  const a = addMember(db, room, { projectId: pa, sessionPk: sa, tag: 'designer', role: 'logos and colors' })
  const b = addMember(db, room, { projectId: pb, sessionPk: sb, tag: 'webdev', role: 'the website' })
  const sent: Array<{ pk: number; text: string }> = []
  let clock = 1000
  const service = new RoomService({
    db, send: (pk, text) => { sent.push({ pk, text }) }, folderOk: opts.folderOk ?? (() => true), notify: () => {}, now: () => ++clock,
    projectName: id => (id === pa ? 'brand' : 'site'), cwdOf: id => (id === pa ? 'D:\\GIT\\brand' : 'D:\\GIT\\site')
  })
  const systemPosts = (): string[] => listPosts(db, room).filter(p => p.author === 'system').map(p => p.text)
  return { db, room, a, b, sa, sb, sent, service, systemPosts }
}

describe('reading tags', () => {
  const members = [{ id: 1, tag: 'designer' }, { id: 2, tag: 'webdev' }] as RoomMember[]
  it('finds members, @all and unknown tags, ignoring case and code', () => {
    expect(parseTags('@Designer can you and @webdev look', members)).toEqual({ memberIds: [1, 2], all: false, unknown: [] })
    expect(parseTags('@all heads up', members)).toEqual({ memberIds: [], all: true, unknown: [] })
    expect(parseTags('ping @desginer', members)).toEqual({ memberIds: [], all: false, unknown: ['desginer'] })
    expect(parseTags('run `npm i @webdev/x` and mail me@site.com', members)).toEqual({ memberIds: [], all: false, unknown: [] })
    expect(parseTags('@you decide', members)).toEqual({ memberIds: [], all: false, unknown: [] })
  })
})

describe('the recap', () => {
  it('gives one short line per post, newest last', () => {
    const members = [{ id: 1, tag: 'designer' }] as RoomMember[]
    const posts: RoomPost[] = [
      { id: 1, roomId: 1, author: 'user', text: 'start\nmore lines', ts: 1, delivered: [] },
      { id: 2, roomId: 1, author: { memberId: 1 }, text: 'logo done', ts: 2, delivered: [] }
    ]
    expect(recapFor(posts, members)).toBe('@you: start\n@designer: logo done')
    expect(recapFor([], members)).toBe('(nothing new)')
  })
})

describe('the room service', () => {
  it('delivers a tagged post to that agent only, with the briefing the first time', () => {
    const t = setup()
    t.service.post(t.room, 'user', '@designer make a logo')
    expect(t.sent.map(s => s.pk)).toEqual([t.sa])
    expect(t.sent[0]!.text).toContain('<room-message room="#launch" from="@you">')
    expect(t.sent[0]!.text).toContain('@webdev')
    expect(t.sent[0]!.text).toContain('D:\\drop')
    t.service.post(t.room, 'user', '@designer bigger please')
    expect(t.sent[1]!.text).not.toContain('Members:')
    expect(listPosts(t.db, t.room).map(p => p.delivered)).toEqual([[t.a], [t.a]])
  })

  it("doesn't deliver an untagged agent post", () => {
    const t = setup()
    t.service.post(t.room, { memberId: t.a }, 'logo v2 done')
    expect(t.sent).toEqual([])
  })

  it('sends @all to everyone but its author', () => {
    const t = setup()
    t.service.post(t.room, 'user', '@all hello')
    expect(t.sent.map(s => s.pk)).toEqual([t.sa, t.sb])
    t.service.post(t.room, { memberId: t.a }, '@all done')
    expect(t.sent.slice(2).map(s => s.pk)).toEqual([t.sb])
  })

  it('pauses after 6 handoffs between agents, holds the next, and sends it on resume', () => {
    const t = setup()
    for (let i = 0; i < 6; i++) t.service.post(t.room, { memberId: i % 2 === 0 ? t.a : t.b }, i % 2 === 0 ? '@webdev over to you' : '@designer back to you')
    expect(t.sent).toHaveLength(6)
    expect(getRoom(t.db, t.room)?.paused).toBe(true)
    expect(t.systemPosts()).toEqual(['Paused after 6 handoffs between agents with no word from you. Resume to let them continue.'])
    t.service.post(t.room, { memberId: t.a }, '@webdev one more')
    expect(t.sent).toHaveLength(6)
    t.service.resume(t.room)
    expect(t.sent).toHaveLength(7)
    expect(t.sent[6]!.pk).toBe(t.sb)
    expect(getRoom(t.db, t.room)).toMatchObject({ paused: false, agentStreak: 0 })
  })

  it('resumes when the user posts in a paused room: what was held goes first, then the new post', () => {
    const t = setup()
    for (let i = 0; i < 6; i++) t.service.post(t.room, { memberId: i % 2 === 0 ? t.a : t.b }, i % 2 === 0 ? '@webdev over to you' : '@designer back to you')
    t.service.post(t.room, { memberId: t.a }, '@webdev held one')
    expect(t.sent).toHaveLength(6)
    t.service.post(t.room, 'user', '@designer are you there?')
    expect(getRoom(t.db, t.room)).toMatchObject({ paused: false, agentStreak: 0 })
    expect(t.sent.slice(6).map(s => [s.pk, s.text.split('\n')[1]])).toEqual([[t.sb, '@webdev held one'], [t.sa, '@designer are you there?']])
  })

  it("sends the user's untagged post to whoever spoke last, and says so when no one has yet", () => {
    const t = setup()
    t.service.post(t.room, 'user', 'anyone there?')
    expect(t.sent).toHaveLength(0)
    expect(t.systemPosts()).toEqual(['No one was tagged, so no one got this. Tag @designer, @webdev or @all.'])
    t.service.post(t.room, { memberId: t.b }, 'Site build is up. @you have a look?')
    const reply = t.service.post(t.room, 'user', 'looks good, ship it')
    expect(t.sent.map(s => s.pk)).toEqual([t.sb])
    expect(reply?.delivered).toEqual([t.b])
    // A tag still decides; an agent's own untagged post still reaches no one.
    t.service.post(t.room, { memberId: t.a }, 'logo done')
    expect(t.sent).toHaveLength(1)
  })

  it('tells agents how untagged and @all posts reach them', () => {
    const t = setup()
    t.service.post(t.room, 'user', '@designer start')
    expect(t.sent[0]!.text).toMatch(/no tag goes to whoever posted last/)
    expect(t.sent[0]!.text).toMatch(/@all.*only the member whose role covers it does the work/)
  })

  it('starts the count again when the user posts', () => {
    const t = setup()
    for (let i = 0; i < 5; i++) t.service.post(t.room, { memberId: t.a }, '@webdev next')
    t.service.post(t.room, 'user', 'keep going')
    for (let i = 0; i < 5; i++) t.service.post(t.room, { memberId: t.a }, '@webdev next')
    expect(getRoom(t.db, t.room)?.paused).toBe(false)
  })

  it('says when a tag matches no one', () => {
    const t = setup()
    t.service.post(t.room, 'user', '@desginer make a logo')
    expect(t.sent).toEqual([])
    expect(t.systemPosts()).toEqual(['No one here is tagged @desginer.'])
  })

  it("skips a member whose folder is missing, and says so", () => {
    const t = setup({ folderOk: pk => pk !== t_sa })
    let t_sa = -1
    t_sa = t.sa
    t.service.post(t.room, 'user', '@all hello')
    expect(t.sent.map(s => s.pk)).toEqual([t.sb])
    expect(t.systemPosts()).toEqual(["@designer's folder is missing, so it didn't get this."])
  })

  it('recaps what the agent missed since its last delivery', () => {
    const t = setup()
    t.service.post(t.room, 'user', '@designer start')
    t.service.post(t.room, { memberId: t.b }, 'site skeleton is up')
    t.service.post(t.room, 'user', 'nice')
    t.service.post(t.room, 'user', '@designer now the favicon')
    const text = t.sent.filter(s => s.pk === t.sa).at(-1)!.text
    expect(text).toContain('@webdev: site skeleton is up\n@you: nice')
    expect(text).not.toContain('@you: @designer start')
  })
})
