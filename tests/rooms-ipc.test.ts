import { describe, it, expect } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { setProjectCwd, upsertProject, upsertSession } from '../src/main/catalog/repos'
import { listPosts } from '../src/main/catalog/rooms'
import { createRoomsApi } from '../src/main/rooms/rooms-api'
import { RoomService } from '../src/main/rooms/service'

function setup(opts: { missing?: string[] } = {}) {
  const db = openCatalog(':memory:')
  const pa = upsertProject(db, 'D--GIT-brand'); setProjectCwd(db, pa, 'D:\\GIT\\brand')
  const pb = upsertProject(db, 'D--GIT-site'); setProjectCwd(db, pb, 'D:\\GIT\\site')
  const sent: Array<[number, string]> = []
  const restarted: number[] = []
  let n = 0
  const service = new RoomService({
    db, send: (pk, text) => { sent.push([pk, text]) }, folderOk: () => true, notify: () => {}, now: () => ++n,
    projectName: id => String(id), cwdOf: () => null
  })
  const api = createRoomsApi({
    db, service, enabled: () => true,
    startChat: projectId => {
      const pk = upsertSession(db, { projectId, sessionId: `chat-${projectId}-${++n}`, kind: 'main', filePath: `/f/${projectId}-${n}.jsonl`, fileSize: 0, fileMtimeMs: 0 })
      return { ok: true, sessionPk: pk }
    },
    folderOk: cwd => !(opts.missing ?? []).includes(cwd),
    restartChat: pk => { restarted.push(pk) }
  })
  return { db, api, pa, pb, sent, restarted }
}

const two = (pa: number, pb: number) => [{ projectId: pa, tag: 'Designer', role: 'logos' }, { projectId: pb, tag: 'webdev', role: 'site' }]

describe('the group chat API', () => {
  it('creates a room with a fresh chat for each member, tags lowercased', () => {
    const t = setup()
    const r = t.api.createRoom({ name: 'launch', purpose: '', dropDir: null, members: two(t.pa, t.pb) })
    expect(r.ok).toBe(true)
    const members = t.api.roomMembers(r.ok ? r.roomId : -1)
    expect(members.map(m => [m.tag, m.projectName, m.cwd])).toEqual([['designer', 'brand', 'D:\\GIT\\brand'], ['webdev', 'site', 'D:\\GIT\\site']])
    expect(new Set(members.map(m => m.sessionPk)).size).toBe(2)
    expect(t.api.listRooms().map(x => x.name)).toEqual(['launch'])
  })

  it('names each member chat after the room and its tag, not after the first post', () => {
    const t = setup()
    const r = t.api.createRoom({ name: 'launch', purpose: '', dropDir: null, members: two(t.pa, t.pb) })
    const roomId = r.ok ? r.roomId : -1
    const titles = () => t.api.roomMembers(roomId).map(m => (t.db.prepare('SELECT custom_title AS c FROM sessions WHERE id = ?').get(m.sessionPk) as { c: string | null }).c)
    expect(titles()).toEqual(['#launch · @designer', '#launch · @webdev'])
    // Chats in a room made before this get their names too.
    t.db.prepare('UPDATE sessions SET custom_title = NULL').run()
    t.api.nameMemberChats()
    expect(titles()).toEqual(['#launch · @designer', '#launch · @webdev'])
  })

  it('refuses bad, reserved or repeated tags, fewer than two members, and a missing folder', () => {
    const t = setup({ missing: ['D:\\GIT\\site'] })
    const err = (members: Array<{ projectId: number; tag: string; role: string }>) => {
      const r = t.api.createRoom({ name: 'x', purpose: '', dropDir: null, members })
      return r.ok ? 'ok' : r.error
    }
    expect(err([{ projectId: t.pa, tag: 'Web Dev!', role: '' }, { projectId: t.pa, tag: 'b', role: '' }])).toMatch(/tag/)
    expect(err([{ projectId: t.pa, tag: 'all', role: '' }, { projectId: t.pa, tag: 'b', role: '' }])).toMatch(/@all/)
    expect(err([{ projectId: t.pa, tag: 'a', role: '' }, { projectId: t.pa, tag: 'A', role: '' }])).toMatch(/twice/)
    expect(err([{ projectId: t.pa, tag: 'a', role: '' }])).toMatch(/two/)
    expect(err([{ projectId: t.pa, tag: 'a', role: '' }, { projectId: t.pb, tag: 'b', role: '' }])).toMatch(/folder/)
    expect(t.api.listRooms()).toEqual([])
    expect(t.api.createRoom({ name: 'the "big" one', purpose: '', dropDir: null, members: two(t.pa, t.pb) })).toMatchObject({ ok: false, error: expect.stringMatching(/quote/) })
  })

  it('deletes a room with its members and posts, and restarts the member chats without the room tools', () => {
    const t = setup()
    const r = t.api.createRoom({ name: 'launch', purpose: '', dropDir: null, members: two(t.pa, t.pb) })
    const roomId = r.ok ? r.roomId : -1
    t.api.postToRoom(roomId, '@designer go')
    const pks = t.api.roomMembers(roomId).map(m => m.sessionPk)
    t.restarted.length = 0
    t.api.deleteRoom(roomId)
    expect(t.api.listRooms()).toEqual([])
    expect(t.api.roomMembers(roomId)).toEqual([])
    expect(listPosts(t.db, roomId)).toEqual([])
    expect(t.restarted.sort()).toEqual(pks.sort())
  })

  it('posts through the service, and restarts a member chat when the members change', () => {
    const t = setup()
    const r = t.api.createRoom({ name: 'launch', purpose: '', dropDir: null, members: two(t.pa, t.pb) })
    const roomId = r.ok ? r.roomId : -1
    t.api.postToRoom(roomId, '@designer go')
    expect(t.sent).toHaveLength(1)
    expect(listPosts(t.db, roomId).map(p => p.text)).toEqual(['@designer go'])
    const added = t.api.addRoomMember(roomId, { projectId: t.pa, tag: 'copy', role: 'words' })
    expect(added.ok).toBe(true)
    const members = t.api.roomMembers(roomId)
    expect(t.restarted.sort()).toEqual(members.map(m => m.sessionPk).sort())
    t.api.removeRoomMember(members[2]!.id)
    expect(t.api.roomMembers(roomId).map(m => m.tag)).toEqual(['designer', 'webdev'])
  })
})
