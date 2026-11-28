import { describe, it, expect } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { upsertProject, upsertSession } from '../src/main/catalog/repos'
import {
  addMember, addPost, createRoom, getRoom, holdDelivery, listMembers, listPosts, listRooms, memberBySession,
  removeMember, setAgentStreak, setPaused, takeHeld, searchRoomPosts } from '../src/main/catalog/rooms'
import { MIGRATIONS } from '../src/main/catalog/schema'

function seed() {
  const db = openCatalog(':memory:')
  const pa = upsertProject(db, 'D--GIT-brand')
  const pb = upsertProject(db, 'D--GIT-site')
  const sa = upsertSession(db, { projectId: pa, sessionId: 'a1', kind: 'main', filePath: '/f/a1.jsonl', fileSize: 1, fileMtimeMs: 1 })
  const sb = upsertSession(db, { projectId: pb, sessionId: 'b1', kind: 'main', filePath: '/f/b1.jsonl', fileSize: 1, fileMtimeMs: 1 })
  return { db, pa, pb, sa, sb }
}

describe('group chat rooms in the catalog', () => {
  it('creates a room and lists it back', () => {
    const { db } = seed()
    const id = createRoom(db, { name: 'launch', purpose: 'Ship the site', dropDir: 'D:\\drop' })
    expect(listRooms(db)).toMatchObject([{ id, name: 'launch', purpose: 'Ship the site', dropDir: 'D:\\drop', paused: false, agentStreak: 0, membersVersion: 0 }])
  })

  it('adds members in order, counts each change, and finds a member by its chat', () => {
    const { db, pa, pb, sa, sb } = seed()
    const room = createRoom(db, { name: 'launch', purpose: '', dropDir: null })
    const m1 = addMember(db, room, { projectId: pa, sessionPk: sa, tag: 'designer', role: 'logos' })
    const m2 = addMember(db, room, { projectId: pb, sessionPk: sb, tag: 'webdev', role: 'site' })
    expect(listMembers(db, room).map(m => [m.id, m.tag, m.role, m.lastPostId, m.briefedVersion])).toEqual([[m1, 'designer', 'logos', 0, 0], [m2, 'webdev', 'site', 0, 0]])
    expect(getRoom(db, room)?.membersVersion).toBe(2)
    expect(memberBySession(db, sb)?.id).toBe(m2)
    removeMember(db, m1)
    expect(listMembers(db, room).map(m => m.tag)).toEqual(['webdev'])
    expect(getRoom(db, room)?.membersVersion).toBe(3)
    expect(memberBySession(db, sa)).toBeNull()
  })

  it('keeps posts with who they went to, and lists the ones after a given post', () => {
    const { db, pa, pb, sa, sb } = seed()
    const room = createRoom(db, { name: 'launch', purpose: '', dropDir: null })
    const m1 = addMember(db, room, { projectId: pa, sessionPk: sa, tag: 'designer', role: '' })
    const m2 = addMember(db, room, { projectId: pb, sessionPk: sb, tag: 'webdev', role: '' })
    const first = addPost(db, room, 'user', 'kick off @all', [m1, m2])
    const second = addPost(db, room, { memberId: m1 }, 'hi @webdev', [m2])
    addPost(db, room, 'system', 'note', [])
    expect(listPosts(db, room).map(p => [p.author, p.text, p.delivered])).toEqual([
      ['user', 'kick off @all', [m1, m2]], [{ memberId: m1 }, 'hi @webdev', [m2]], ['system', 'note', []]
    ])
    expect(listPosts(db, room, first.id).map(p => p.id)).toEqual([second.id, second.id + 1])
  })

  it('holds deliveries for a paused room and hands each back once', () => {
    const { db, pa, sa } = seed()
    const room = createRoom(db, { name: 'launch', purpose: '', dropDir: null })
    const m1 = addMember(db, room, { projectId: pa, sessionPk: sa, tag: 'designer', role: '' })
    const p1 = addPost(db, room, 'user', 'a', [])
    const p2 = addPost(db, room, 'user', 'b', [])
    setPaused(db, room, true)
    setAgentStreak(db, room, 4)
    expect(getRoom(db, room)).toMatchObject({ paused: true, agentStreak: 4 })
    holdDelivery(db, m1, p1.id)
    holdDelivery(db, m1, p2.id)
    expect(takeHeld(db, room)).toEqual([{ memberId: m1, postId: p1.id }, { memberId: m1, postId: p2.id }])
    expect(takeHeld(db, room)).toEqual([])
  })

  it('adds the room tables to an existing catalog without touching what is there', () => {
    const { db } = seed()
    db.prepare("UPDATE meta SET value = '12' WHERE key = 'schema_version'").run()
    db.exec('DROP TABLE room_held; DROP TABLE room_posts; DROP TABLE room_members; DROP TABLE rooms')
    // Re-run the steps past 12 on this database, as openCatalog does for a v12 file.
    const projectsBefore = (db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n
    for (const m of MIGRATIONS) if (m.toVersion > 12) m.apply(db)
    expect(listRooms(db)).toEqual([])
    expect((db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n).toBe(projectsBefore)
  })

  it('finds posts by what they say, ignoring case, with % and _ taken literally', () => {
    const { db } = seed()
    const room = createRoom(db, { name: 'launch', purpose: '', dropDir: null })
    addPost(db, room, 'user', 'The new logo is in the drop folder', [], 10)
    addPost(db, room, 'user', 'about 50% done', [], 20)
    addPost(db, room, 'user', 'about 50 done', [], 30)
    expect(searchRoomPosts(db, 'LOGO')).toEqual([{ roomId: room, roomName: 'launch', postId: expect.any(Number), text: 'The new logo is in the drop folder', ts: 10 }])
    expect(searchRoomPosts(db, '50%').map(h => h.text)).toEqual(['about 50% done'])
    expect(searchRoomPosts(db, '  ')).toEqual([])
  })
})
