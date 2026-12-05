import type { Room, RoomMember, RoomPost } from '../../shared/rooms'

/** What a group chat sends an agent: the post, a recap of what it missed, and (when the
 *  members changed) who's who. Plain text built from the room's log, so it costs nothing. */

const RECAP_LINE = 160

/** Who's tagged in a post. Tags inside `code` and parts of e-mail addresses don't count;
 *  `@you` is the user, who reads the room anyway. */
export function parseTags(text: string, members: RoomMember[]): { memberIds: number[]; all: boolean; unknown: string[] } {
  const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ')
  const memberIds: number[] = []
  const unknown: string[] = []
  let all = false
  for (const m of plain.matchAll(/(^|[^\w@./])@([a-z0-9][a-z0-9-]{0,23})(?![\w-])/gi)) {
    const tag = m[2]!.toLowerCase()
    if (tag === 'all') { all = true; continue }
    if (tag === 'you') continue
    const member = members.find(x => x.tag === tag)
    if (member !== undefined) { if (!memberIds.includes(member.id)) memberIds.push(member.id) }
    else if (!unknown.includes(tag)) unknown.push(tag)
  }
  return { memberIds, all, unknown }
}

export function authorLabel(post: Pick<RoomPost, 'author'>, members: RoomMember[]): string {
  if (post.author === 'user') return '@you'
  if (post.author === 'system') return '(note)'
  const id = post.author.memberId
  const m = members.find(x => x.id === id)
  return m === undefined ? '@someone' : `@${m.tag}`
}

/** One line per post, newest last; the last `max` of them. */
export function recapFor(posts: RoomPost[], members: RoomMember[], max = 20): string {
  if (posts.length === 0) return '(nothing new)'
  return posts.slice(-max).map(p => {
    const first = p.text.trim().split('\n')[0] ?? ''
    const line = first.length > RECAP_LINE ? `${first.slice(0, RECAP_LINE - 1)}…` : first
    return `${authorLabel(p, members)}: ${line}`
  }).join('\n')
}

/** Who's in the room and how to work together, for one member. */
export function briefingFor(room: Room, members: RoomMember[], self: RoomMember,
  projectName: (projectId: number) => string, cwdOf: (projectId: number) => string | null): string {
  const lines = [
    `You're @${self.tag} in the group chat #${room.name}${room.purpose.trim().length > 0 ? `: ${room.purpose.trim()}` : ''}.`,
    'Members:',
    ...members.map(m => {
      const where = cwdOf(m.projectId) ?? projectName(m.projectId)
      return `- @${m.tag}${m.id === self.id ? ' (you)' : ''}: ${m.role.trim().length > 0 ? m.role.trim() : projectName(m.projectId)}, in ${where}`
    }),
    '- @you: the user, who leads.'
  ]
  if (room.dropDir !== null && room.dropDir.length > 0) lines.push(`Drop folder for handing files over: ${room.dropDir}`)
  lines.push(
    'How to work together:',
    '- Post with the room_post tool. Tag @member to hand work over or ask for something, @all for everyone (sparingly), @you when you need a decision.',
    '- Every @tag in a post gets it and has to act on it, so when you only mention someone, name them without the @ ("b said ok").',
    '- Keep posts short: status, handoffs, questions. Do the real work in your own folder.',
    '- When you finish something, post a one-line update. Your untagged posts reach no one but show in the room.',
    "- A post from the user with no tag goes to whoever posted last, so treat it as a reply to that post.",
    '- When a post goes to everyone (@all), only the member whose role covers it does the work; the others acknowledge in a line or stay quiet.',
    '- room_recent shows the latest posts if you need more than the recap.'
  )
  return lines.join('\n')
}

/** The message an agent's chat receives for one post. */
export function deliveryText(room: Room, post: RoomPost, from: string, recap: string, briefing: string | null): string {
  const parts = [
    `<room-message room="#${room.name}" from="${from}">`,
    post.text,
    '</room-message>'
  ]
  if (briefing !== null) parts.push('', briefing)
  parts.push(
    '',
    `Recent in #${room.name} since your last turn:`,
    recap,
    '',
    'Reply in the group chat with the room_post tool. Tag @member to hand work over, @you for the user. If you answer without the tool, your reply is posted there for you.'
  )
  return parts.join('\n')
}
