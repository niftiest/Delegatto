import type { LiveEvent } from '../../shared/engine-types'

type Waiting = { skipTurns: number; posted: boolean; lastText: string }

/** A member answering a group chat post in plain words, without the room_post tool (asked to
 *  use no tools, say), leaves its answer in its own chat where the room never sees it. This
 *  notices that: once the turn the room started ends with something said and nothing posted,
 *  `event` hands back the last thing said, to post for the member. */
export class RoomReplyRelay {
  private readonly waiting = new Map<number, Waiting>()

  /** The room just handed this chat a post. `turnRunning`: the chat was mid-turn, so that turn
   *  ends first, and the post is answered in the one after it. */
  delivered(sessionPk: number, turnRunning: boolean): void {
    const was = this.waiting.get(sessionPk)
    this.waiting.set(sessionPk, { skipTurns: turnRunning ? 1 : 0, posted: was?.posted ?? false, lastText: was?.lastText ?? '' })
  }

  /** The member posted with the tool: its answer is in the room already. */
  posted(sessionPk: number): void {
    const w = this.waiting.get(sessionPk)
    if (w !== undefined) w.posted = true
  }

  /** Follows the chat's events; returns text to post for the member when a turn ends, or null. */
  event(sessionPk: number, e: LiveEvent): string | null {
    const w = this.waiting.get(sessionPk)
    if (w === undefined) return null
    if (e.kind === 'assistant') {
      const text = e.blocks.map(b => (b.type === 'text' ? String((b as { text?: unknown }).text ?? '') : '')).join('').trim()
      if (text.length > 0) w.lastText = text
      return null
    }
    if (e.kind === 'exit') { this.waiting.delete(sessionPk); return null }
    if (e.kind !== 'result') return null
    if (w.skipTurns > 0) {
      w.skipTurns -= 1
      w.posted = false
      w.lastText = ''
      return null
    }
    this.waiting.delete(sessionPk)
    if (w.posted || e.isError || e.interrupted === true || w.lastText.length === 0) return null
    return w.lastText
  }
}
