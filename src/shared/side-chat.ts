/** A chat's side chat (/btw): questions answered from what the chat knows, without being part of it. */
export type SideTurn = {
  id: number
  question: string
  state: 'waiting' | 'asking' | 'done' | 'failed' | 'stopped'
  /** The answer, or why there isn't one. Empty until it comes. */
  text: string
  at: number
}
export type SideChat = {
  turns: SideTurn[]
  /** Some chat in this one's project has a side chat, this one or another. */
  inProject: boolean
}
