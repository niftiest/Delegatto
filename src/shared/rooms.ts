/** Group chats ("rooms" in code: "channel" already means a project). The user and two or more
 *  Claude agents, each a chat in its own project folder, post in one shared conversation.
 *  Delegatto carries every post to the agents it tags. */

export type Room = {
  id: number
  name: string
  purpose: string
  /** A plain folder for handing files between agents, or null. */
  dropDir: string | null
  /** Deliveries are held while paused, and sent on resume. */
  paused: boolean
  /** Deliveries in a row caused by agents' posts, with no post from the user in between. */
  agentStreak: number
  /** Goes up with every change of members, so each member is briefed again. */
  membersVersion: number
  createdAt: number
}

export type RoomMember = {
  id: number
  roomId: number
  projectId: number
  /** The member's own chat, in its project folder. */
  sessionPk: number
  /** How it's tagged: `@designer`. Lowercase. */
  tag: string
  /** One line: what it does here. */
  role: string
  /** The room's membersVersion this member was last briefed on. */
  briefedVersion: number
  /** The newest post this member has been given (its recap starts after it). */
  lastPostId: number
}

export type RoomAuthor = 'user' | 'system' | { memberId: number }

export type RoomPost = {
  id: number
  roomId: number
  author: RoomAuthor
  text: string
  ts: number
  /** The members it went to. */
  delivered: number[]
}

/** A post that matched a search. */
export type RoomPostHit = { roomId: number; roomName: string; postId: number; text: string; ts: number }

/** A room as the chat list shows it. */
export type RoomSummary = Room & { memberCount: number }

/** A member as the window shows it. */
export type RoomMemberView = RoomMember & { projectName: string; cwd: string | null }

/** Tags reserved for the room itself. */
export const RESERVED_TAGS = ['all', 'you'] as const

/** After this many deliveries in a row caused by agents, with no word from the user, the room pauses. */
export const AGENT_STREAK_LIMIT = 6
