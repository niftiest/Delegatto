import type { Catalog } from '../catalog/db'
import {
  addPost, getMember, getPost, getRoom, holdDelivery, listMembers, listPosts, markBriefed, markDelivered,
  setAgentStreak, setDelivered, setPaused, takeHeld
} from '../catalog/rooms'
import { AGENT_STREAK_LIMIT, type RoomAuthor, type RoomMember, type RoomPost } from '../../shared/rooms'
import { authorLabel, briefingFor, deliveryText, parseTags, recapFor } from './format'

export type RoomServiceDeps = {
  db: Catalog
  /** Sends app-sent text into a member's chat (queued if it's mid-reply, started if closed). */
  send(sessionPk: number, text: string): void
  /** False when the member's project folder is gone, so its chat can't run. */
  folderOk(sessionPk: number): boolean
  /** The room's posts or state changed. */
  notify(roomId: number): void
  now(): number
  projectName(projectId: number): string
  cwdOf(projectId: number): string | null
}

/** Decides who gets each post in a group chat, and hands it to them: tags, @all, the recap
 *  and briefing, the pause, and the guard against agents handing work back and forth
 *  without end. */
export class RoomService {
  constructor(private readonly deps: RoomServiceDeps) {}

  post(roomId: number, author: RoomAuthor, text: string): RoomPost | null {
    const { db } = this.deps
    // The user posting is the word from them a pause waits for: what was held goes out first.
    if (author === 'user' && getRoom(db, roomId)?.paused === true) this.resume(roomId)
    const room = getRoom(db, roomId)
    if (room === null) return null
    const members = listMembers(db, roomId)
    const post = addPost(db, roomId, author, text, [], this.deps.now())
    const authorId = typeof author === 'object' ? author.memberId : null
    const tags = parseTags(text, members)
    let targets = members.filter(m => m.id !== authorId && (tags.all || tags.memberIds.includes(m.id)))
    // The user answering with no tag is answering whoever spoke last, as in a conversation.
    const untagged = !tags.all && tags.memberIds.length === 0 && tags.unknown.length === 0
    if (author === 'user' && untagged) {
      const last = this.lastSpeaker(roomId, post.id, members)
      if (last !== null) targets = [last]
      else this.note(roomId, `No one was tagged, so no one got this. Tag ${[...members.map(m => `@${m.tag}`), '@all'].join(', ').replace(/, (@all)$/, ' or $1')}.`)
    }

    for (const tag of tags.unknown) this.note(roomId, `No one here is tagged @${tag}.`)
    if (author === 'user') setAgentStreak(db, roomId, 0)

    let streak = room.agentStreak
    if (authorId !== null && targets.length > 0) streak += 1
    if (authorId !== null) setAgentStreak(db, roomId, streak)

    const delivered: number[] = []
    for (const m of targets) {
      if (room.paused) { holdDelivery(db, m.id, post.id); continue }
      if (this.deliver(m, post)) delivered.push(m.id)
    }
    setDelivered(db, post.id, delivered)

    if (!room.paused && streak >= AGENT_STREAK_LIMIT) {
      setPaused(db, roomId, true)
      this.note(roomId, `Paused after ${AGENT_STREAK_LIMIT} handoffs between agents with no word from you. Resume to let them continue.`)
    }
    this.deps.notify(roomId)
    return { ...post, delivered }
  }

  /** The member who posted most recently before `beforePostId`, if any still in the room. */
  private lastSpeaker(roomId: number, beforePostId: number, members: RoomMember[]): RoomMember | null {
    const earlier = listPosts(this.deps.db, roomId).filter(p => p.id < beforePostId)
    for (let i = earlier.length - 1; i >= 0; i--) {
      const author = earlier[i]!.author
      if (typeof author !== 'object') continue
      const member = members.find(m => m.id === author.memberId)
      if (member !== undefined) return member
    }
    return null
  }

  pause(roomId: number): void {
    setPaused(this.deps.db, roomId, true)
    this.deps.notify(roomId)
  }

  /** Sends what was held, oldest first, and starts the handoff count again. */
  resume(roomId: number): void {
    const { db } = this.deps
    setPaused(db, roomId, false)
    setAgentStreak(db, roomId, 0)
    for (const held of takeHeld(db, roomId)) {
      const member = getMember(db, held.memberId)
      const post = getPost(db, held.postId)
      if (member === null || post === null) continue
      if (this.deliver(member, post)) setDelivered(db, post.id, [...new Set([...post.delivered, member.id])])
    }
    this.deps.notify(roomId)
  }

  /** Gives one member one post, with its recap and, if the members changed, the briefing. */
  private deliver(member: RoomMember, post: RoomPost): boolean {
    const { db } = this.deps
    if (!this.deps.folderOk(member.sessionPk)) {
      this.note(post.roomId, `@${member.tag}'s folder is missing, so it didn't get this.`)
      return false
    }
    const room = getRoom(db, post.roomId)
    if (room === null) return false
    const members = listMembers(db, post.roomId)
    const self = members.find(m => m.id === member.id) ?? member
    const missed = listPosts(db, post.roomId, self.lastPostId).filter(p => p.id < post.id)
    const briefing = self.briefedVersion < room.membersVersion
      ? briefingFor(room, members, self, this.deps.projectName, this.deps.cwdOf)
      : null
    this.deps.send(self.sessionPk, deliveryText(room, post, authorLabel(post, members), recapFor(missed, members), briefing))
    markDelivered(db, self.id, post.id)
    if (briefing !== null) markBriefed(db, self.id, room.membersVersion)
    return true
  }

  private note(roomId: number, text: string): void {
    addPost(this.deps.db, roomId, 'system', text, [], this.deps.now())
  }
}
