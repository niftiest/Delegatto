import { describe, expect, it } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { setProjectCwd, upsertProject, upsertSession } from '../src/main/catalog/repos'
import { getRoom, listPosts } from '../src/main/catalog/rooms'
import { getSettings, keepGroupChatsOn, updateSettings } from '../src/main/catalog/settings'
import { createRoomsApi } from '../src/main/rooms/rooms-api'
import { RoomService } from '../src/main/rooms/service'

function setup() {
  const db = openCatalog(':memory:')
  const pa = upsertProject(db, 'D--a'); setProjectCwd(db, pa, 'D:\\a')
  const pb = upsertProject(db, 'D--b'); setProjectCwd(db, pb, 'D:\\b')
  const sent: Array<[number, string]> = []
  const restarted: number[] = []
  let n = 0
  const service = new RoomService({ db, send: (pk, text) => { sent.push([pk, text]) }, folderOk: () => true, notify: () => {}, now: () => ++n, projectName: String, cwdOf: () => null })
  const api = createRoomsApi({
    db, service, enabled: () => getSettings(db).groupChats,
    startChat: projectId => ({ ok: true, sessionPk: upsertSession(db, { projectId, sessionId: `c${++n}`, kind: 'main', filePath: `/f/${n}.jsonl`, fileSize: 0, fileMtimeMs: 0 }) }),
    folderOk: () => true, restartChat: pk => { restarted.push(pk) }
  })
  const make = (): number => {
    const r = api.createRoom({ name: 'launch', purpose: '', dropDir: null, members: [{ projectId: pa, tag: 'a', role: '' }, { projectId: pb, tag: 'b', role: '' }] })
    if (!r.ok) throw new Error(r.error)
    return r.roomId
  }
  return { db, api, service, sent, restarted, make }
}

describe('the group chats experiment', () => {
  it('is off until turned on', () => {
    const { db } = setup()
    keepGroupChatsOn(db)
    expect(getSettings(db).groupChats).toBe(false)
    expect(updateSettings(db, { groupChats: true }).groupChats).toBe(true)
  })

  it('stays on for someone who already has a group chat, even after they delete it', () => {
    const t = setup()
    const id = t.make()
    keepGroupChatsOn(t.db)
    t.api.deleteRoom(id)
    keepGroupChatsOn(t.db)
    expect(getSettings(t.db).groupChats).toBe(true)
  })

  it('stays off for someone who turned it off with group chats still there', () => {
    const t = setup()
    t.make()
    updateSettings(t.db, { groupChats: false })
    keepGroupChatsOn(t.db)
    expect(getSettings(t.db).groupChats).toBe(false)
  })

  it('lists and finds no rooms while off, and all of them again when back on', () => {
    const t = setup()
    const id = t.make()
    t.service.post(id, 'user', '@a find the walrus')
    expect([t.api.listRooms(), t.api.searchRooms('walrus')]).toEqual([[], []])
    updateSettings(t.db, { groupChats: true })
    expect(t.api.listRooms().map(r => r.name)).toEqual(['launch'])
    expect(t.api.searchRooms('walrus')).toHaveLength(1)
  })

  it('turning it off pauses the rooms: a working agent\'s post is kept and handed on only after a resume', () => {
    const t = setup()
    updateSettings(t.db, { groupChats: true })
    const id = t.make()
    const [a, b] = t.api.roomMembers(id)
    t.restarted.length = 0
    updateSettings(t.db, { groupChats: false })
    t.api.switched(false)
    expect(getRoom(t.db, id)!.paused).toBe(true)
    // The chats drop (or get back) the room tools at their next message.
    expect(t.restarted).toEqual([a!.sessionPk, b!.sessionPk])
    t.service.post(id, { memberId: a!.id }, '@b your turn')
    expect(t.sent).toEqual([])
    expect(listPosts(t.db, id).map(p => p.text)).toContain('@b your turn')

    updateSettings(t.db, { groupChats: true })
    t.api.switched(true)
    expect(t.sent).toEqual([])
    t.api.resumeRoom(id)
    expect(t.sent.map(([pk]) => pk)).toEqual([b!.sessionPk])
  })
})
