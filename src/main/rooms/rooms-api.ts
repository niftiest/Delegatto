import { basename } from 'node:path'
import type { Catalog } from '../catalog/db'
import { addMember, createRoom, deleteRoom, getMember, listMembers, listPosts, listRooms, removeMember, searchRoomPosts } from '../catalog/rooms'
import { RESERVED_TAGS, type RoomMemberView, type RoomPost, type RoomPostHit, type RoomSummary } from '../../shared/rooms'
import type { RoomService } from './service'

export type NewMember = { projectId: number; tag: string; role: string }
export type RoomsResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string }

export type RoomsApiDeps = {
  db: Catalog
  service: RoomService
  /** Group chats are turned on in Settings > Experimental features. */
  enabled(): boolean
  /** Starts a new chat in a project, for one member: its own chat in its own folder. */
  startChat(projectId: number): { ok: true; sessionPk: number } | { ok: false; error: string }
  /** The folder exists (and can be worked in). */
  folderOk(cwd: string): boolean
  /** The member's chat starts again on its next message, so it learns about (or loses) the room's tools. */
  restartChat(sessionPk: number): void
}

const TAG = /^[a-z0-9][a-z0-9-]{0,23}$/

function projectOf(db: Catalog, projectId: number): { dirName: string; cwd: string | null } | null {
  const row = db.prepare('SELECT dir_name AS dirName, cwd FROM projects WHERE id = ?').get(projectId) as { dirName: string; cwd: string | null } | undefined
  return row ?? null
}

/** A member's tag as typed, made lowercase; or why it can't be one. */
function checkTag(raw: string, taken: string[]): { tag: string } | { error: string } {
  const tag = raw.trim().replace(/^@/, '').toLowerCase()
  if ((RESERVED_TAGS as readonly string[]).includes(tag)) return { error: `@${tag} is kept for the room itself; pick another tag.` }
  if (!TAG.test(tag)) return { error: `"${raw.trim()}" can't be a tag: use up to 24 letters, digits or dashes, like designer or web-dev.` }
  if (taken.includes(tag)) return { error: `@${tag} is used twice; each member needs its own tag.` }
  return { tag }
}

/** What the window can do with group chats. Plain functions over the catalog and the room
 *  service, so they're tested without Electron; engine-ipc registers them. */
export function createRoomsApi(deps: RoomsApiDeps) {
  const { db } = deps
  const memberCheck = (members: NewMember[], taken: string[]): RoomsResult<{ members: NewMember[] }> => {
    const out: NewMember[] = []
    const tags = [...taken]
    for (const m of members) {
      const t = checkTag(m.tag, tags)
      if ('error' in t) return { ok: false, error: t.error }
      const project = projectOf(db, m.projectId)
      if (project === null) return { ok: false, error: 'That project is no longer in the list.' }
      if (project.cwd === null || !deps.folderOk(project.cwd)) return { ok: false, error: `@${t.tag}'s project folder is missing.` }
      tags.push(t.tag)
      out.push({ projectId: m.projectId, tag: t.tag, role: m.role.trim() })
    }
    return { ok: true, members: out }
  }
  const restartAll = (roomId: number): void => { for (const m of listMembers(db, roomId)) deps.restartChat(m.sessionPk) }
  /** A member's chat is named for the room and its tag ("#launch · @designer"), so the project's
   *  chat list doesn't name it after the first post. A name the user gave it stays. */
  const nameChat = (roomName: string, sessionPk: number, tag: string): void => {
    db.prepare('UPDATE sessions SET custom_title = ? WHERE id = ? AND (custom_title IS NULL OR custom_title = \'\')').run(`#${roomName} · @${tag}`, sessionPk)
  }

  return {
    /** Names the member chats of rooms made before they were named. */
    nameMemberChats(): void {
      for (const room of listRooms(db)) for (const m of listMembers(db, room.id)) nameChat(room.name, m.sessionPk, m.tag)
    },

    /** The setting was switched. Off pauses every room, so posts from agents still working are
     *  kept instead of handed on; back on, each stays paused until the user resumes it. */
    switched(on: boolean): void {
      for (const room of listRooms(db)) {
        if (!on && !room.paused) deps.service.pause(room.id)
        restartAll(room.id)
      }
    },

    searchRooms(query: string): RoomPostHit[] {
      return deps.enabled() ? searchRoomPosts(db, query) : []
    },

    listRooms(): RoomSummary[] {
      if (!deps.enabled()) return []
      return listRooms(db).map(r => ({ ...r, memberCount: listMembers(db, r.id).length }))
    },

    createRoom(input: { name: string; purpose: string; dropDir: string | null; members: NewMember[] }): RoomsResult<{ roomId: number }> {
      const name = input.name.trim().replace(/^#/, '')
      if (name.length === 0) return { ok: false, error: 'Give the group chat a name.' }
      if (name.includes('"')) return { ok: false, error: 'A group chat name can\'t have a double quote in it.' }
      if (input.members.length < 2) return { ok: false, error: 'A group chat needs at least two members.' }
      if (input.dropDir !== null && input.dropDir.trim().length > 0 && !deps.folderOk(input.dropDir.trim())) return { ok: false, error: "The drop folder doesn't exist." }
      const checked = memberCheck(input.members, [])
      if (!checked.ok) return checked
      const roomId = createRoom(db, { name, purpose: input.purpose.trim(), dropDir: input.dropDir?.trim() || null })
      for (const m of checked.members) {
        const chat = deps.startChat(m.projectId)
        if (!chat.ok) { deleteRoom(db, roomId); return { ok: false, error: chat.error } }
        addMember(db, roomId, { projectId: m.projectId, sessionPk: chat.sessionPk, tag: m.tag, role: m.role })
        nameChat(name, chat.sessionPk, m.tag)
      }
      return { ok: true, roomId }
    },

    roomMembers(roomId: number): RoomMemberView[] {
      return listMembers(db, roomId).map(m => {
        const p = projectOf(db, m.projectId)
        return { ...m, projectName: p?.cwd != null ? basename(p.cwd) : p?.dirName ?? '?', cwd: p?.cwd ?? null }
      })
    },

    addRoomMember(roomId: number, m: NewMember): RoomsResult<{ memberId: number }> {
      const checked = memberCheck([m], listMembers(db, roomId).map(x => x.tag))
      if (!checked.ok) return checked
      const one = checked.members[0]!
      const chat = deps.startChat(one.projectId)
      if (!chat.ok) return chat
      const memberId = addMember(db, roomId, { projectId: one.projectId, sessionPk: chat.sessionPk, tag: one.tag, role: one.role })
      const room = listRooms(db).find(r => r.id === roomId)
      if (room !== undefined) nameChat(room.name, chat.sessionPk, one.tag)
      restartAll(roomId)
      return { ok: true, memberId }
    },

    removeRoomMember(memberId: number): void {
      const member = getMember(db, memberId)
      if (member === null) return
      removeMember(db, memberId)
      deps.restartChat(member.sessionPk)
      restartAll(member.roomId)
    },

    roomPosts(roomId: number): RoomPost[] {
      return listPosts(db, roomId)
    },

    postToRoom(roomId: number, text: string): void {
      if (text.trim().length > 0) deps.service.post(roomId, 'user', text.trim())
    },

    /** Deletes the room with its members and posts. The members' own chats stay, without the room tools. */
    deleteRoom(roomId: number): void {
      const members = listMembers(db, roomId)
      db.transaction(() => {
        db.prepare('DELETE FROM room_held WHERE member_id IN (SELECT id FROM room_members WHERE room_id = ?)').run(roomId)
        db.prepare('DELETE FROM room_posts WHERE room_id = ?').run(roomId)
        db.prepare('DELETE FROM room_members WHERE room_id = ?').run(roomId)
        deleteRoom(db, roomId)
      })()
      for (const m of members) deps.restartChat(m.sessionPk)
    },

    pauseRoom(roomId: number): void { deps.service.pause(roomId) },
    resumeRoom(roomId: number): void { deps.service.resume(roomId) }
  }
}

export type RoomsApi = ReturnType<typeof createRoomsApi>
