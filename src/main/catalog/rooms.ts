import type { Catalog } from './db'
import type { Room, RoomAuthor, RoomMember, RoomPost, RoomPostHit } from '../../shared/rooms'

/** Group chats in the catalog: rooms, their members, their posts, and deliveries held
 *  while a room is paused. Pure storage; RoomService decides who gets what. */

type RoomRow = { id: number; name: string; purpose: string; drop_dir: string | null; paused: number; agent_streak: number; members_version: number; created_at: number }
type MemberRow = { id: number; room_id: number; project_id: number; session_pk: number; tag: string; role: string; briefed_version: number; last_post_id: number }
type PostRow = { id: number; room_id: number; author_kind: string; author_member: number | null; text: string; ts: number; delivered_json: string }

const toRoom = (r: RoomRow): Room => ({
  id: r.id, name: r.name, purpose: r.purpose, dropDir: r.drop_dir, paused: r.paused === 1,
  agentStreak: r.agent_streak, membersVersion: r.members_version, createdAt: r.created_at
})
const toMember = (r: MemberRow): RoomMember => ({
  id: r.id, roomId: r.room_id, projectId: r.project_id, sessionPk: r.session_pk, tag: r.tag, role: r.role,
  briefedVersion: r.briefed_version, lastPostId: r.last_post_id
})
function toPost(r: PostRow): RoomPost {
  let delivered: number[] = []
  try { const parsed: unknown = JSON.parse(r.delivered_json); if (Array.isArray(parsed)) delivered = parsed.filter((n): n is number => typeof n === 'number') } catch { /* none */ }
  const author: RoomAuthor = r.author_kind === 'member' && r.author_member !== null ? { memberId: r.author_member } : r.author_kind === 'system' ? 'system' : 'user'
  return { id: r.id, roomId: r.room_id, author, text: r.text, ts: r.ts, delivered }
}

export function createRoom(db: Catalog, input: { name: string; purpose: string; dropDir: string | null }, now = Date.now()): number {
  return Number(db.prepare('INSERT INTO rooms (name, purpose, drop_dir, created_at) VALUES (?, ?, ?, ?)')
    .run(input.name, input.purpose, input.dropDir, now).lastInsertRowid)
}

export function listRooms(db: Catalog): Room[] {
  return (db.prepare('SELECT * FROM rooms ORDER BY id').all() as RoomRow[]).map(toRoom)
}

export function getRoom(db: Catalog, id: number): Room | null {
  const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as RoomRow | undefined
  return row === undefined ? null : toRoom(row)
}

export function deleteRoom(db: Catalog, id: number): void {
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id)
}

export function addMember(db: Catalog, roomId: number, m: { projectId: number; sessionPk: number; tag: string; role: string }): number {
  return db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO room_members (room_id, project_id, session_pk, tag, role) VALUES (?, ?, ?, ?, ?)')
      .run(roomId, m.projectId, m.sessionPk, m.tag, m.role).lastInsertRowid)
    db.prepare('UPDATE rooms SET members_version = members_version + 1 WHERE id = ?').run(roomId)
    return id
  })()
}

export function removeMember(db: Catalog, memberId: number): void {
  db.transaction(() => {
    const row = db.prepare('SELECT room_id FROM room_members WHERE id = ?').get(memberId) as { room_id: number } | undefined
    if (row === undefined) return
    db.prepare('DELETE FROM room_held WHERE member_id = ?').run(memberId)
    db.prepare('DELETE FROM room_members WHERE id = ?').run(memberId)
    db.prepare('UPDATE rooms SET members_version = members_version + 1 WHERE id = ?').run(row.room_id)
  })()
}

export function listMembers(db: Catalog, roomId: number): RoomMember[] {
  return (db.prepare('SELECT * FROM room_members WHERE room_id = ? ORDER BY id').all(roomId) as MemberRow[]).map(toMember)
}

export function getMember(db: Catalog, memberId: number): RoomMember | null {
  const row = db.prepare('SELECT * FROM room_members WHERE id = ?').get(memberId) as MemberRow | undefined
  return row === undefined ? null : toMember(row)
}

/** The room member whose chat this is, if any. */
export function memberBySession(db: Catalog, sessionPk: number): RoomMember | null {
  const row = db.prepare('SELECT * FROM room_members WHERE session_pk = ? ORDER BY id LIMIT 1').get(sessionPk) as MemberRow | undefined
  return row === undefined ? null : toMember(row)
}

export function addPost(db: Catalog, roomId: number, author: RoomAuthor, text: string, delivered: number[], now = Date.now()): RoomPost {
  const kind = author === 'user' || author === 'system' ? author : 'member'
  const member = typeof author === 'object' ? author.memberId : null
  const id = Number(db.prepare('INSERT INTO room_posts (room_id, author_kind, author_member, text, ts, delivered_json) VALUES (?, ?, ?, ?, ?, ?)')
    .run(roomId, kind, member, text, now, JSON.stringify(delivered)).lastInsertRowid)
  return { id, roomId, author, text, ts: now, delivered }
}

/** Who a post went to, once deliveries are worked out after it's stored. */
export function setDelivered(db: Catalog, postId: number, delivered: number[]): void {
  db.prepare('UPDATE room_posts SET delivered_json = ? WHERE id = ?').run(JSON.stringify(delivered), postId)
}

export function getPost(db: Catalog, postId: number): RoomPost | null {
  const row = db.prepare('SELECT * FROM room_posts WHERE id = ?').get(postId) as PostRow | undefined
  return row === undefined ? null : toPost(row)
}

/** The room's posts after `afterId`, oldest first: the newest `limit` of them. */
export function listPosts(db: Catalog, roomId: number, afterId = 0, limit = 500): RoomPost[] {
  const rows = db.prepare('SELECT * FROM (SELECT * FROM room_posts WHERE room_id = ? AND id > ? ORDER BY id DESC LIMIT ?) ORDER BY id')
    .all(roomId, afterId, limit) as PostRow[]
  return rows.map(toPost)
}

export function setPaused(db: Catalog, roomId: number, paused: boolean): void {
  db.prepare('UPDATE rooms SET paused = ? WHERE id = ?').run(paused ? 1 : 0, roomId)
}

export function setAgentStreak(db: Catalog, roomId: number, n: number): void {
  db.prepare('UPDATE rooms SET agent_streak = ? WHERE id = ?').run(n, roomId)
}

export function markBriefed(db: Catalog, memberId: number, version: number): void {
  db.prepare('UPDATE room_members SET briefed_version = ? WHERE id = ?').run(version, memberId)
}

export function markDelivered(db: Catalog, memberId: number, postId: number): void {
  db.prepare('UPDATE room_members SET last_post_id = MAX(last_post_id, ?) WHERE id = ?').run(postId, memberId)
}

export function holdDelivery(db: Catalog, memberId: number, postId: number): void {
  db.prepare('INSERT OR IGNORE INTO room_held (member_id, post_id) VALUES (?, ?)').run(memberId, postId)
}

/** The room's held deliveries, oldest post first, removed as they're taken. */
export function takeHeld(db: Catalog, roomId: number): Array<{ memberId: number; postId: number }> {
  return db.transaction(() => {
    const rows = db.prepare(`SELECT h.member_id AS memberId, h.post_id AS postId FROM room_held h
      JOIN room_members m ON m.id = h.member_id WHERE m.room_id = ? ORDER BY h.post_id, h.member_id`).all(roomId) as Array<{ memberId: number; postId: number }>
    db.prepare('DELETE FROM room_held WHERE member_id IN (SELECT id FROM room_members WHERE room_id = ?)').run(roomId)
    return rows
  })()
}

/** Posts holding `query` (any case; `%` and `_` mean themselves), newest first. */
export function searchRoomPosts(db: Catalog, query: string, limit = 20): RoomPostHit[] {
  const q = query.trim()
  if (q === '') return []
  const like = `%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`
  return db.prepare(`SELECT p.room_id AS roomId, r.name AS roomName, p.id AS postId, p.text, p.ts
    FROM room_posts p JOIN rooms r ON r.id = p.room_id
    WHERE p.text LIKE ? ESCAPE '\\' ORDER BY p.id DESC LIMIT ?`).all(like, limit) as RoomPostHit[]
}
