/** Combining a project's chats into one: notes from the others go into the main chat, their
 *  full text is kept in the project's memory folder, and then they're deleted. */

/** A chat that can be combined. `blocked`: why it can't be, right now. */
export type CombineChat = { pk: number; title: string; lastTs: string | null; messageCount: number; chars: number; blocked: string | null }

export type CombineRun = {
  /** 'ready': the notes are written and checked, and wait for the user. */
  status: 'working' | 'ready' | 'applying' | 'done' | 'failed'
  step: string
  /** Steps finished, of how many. */
  done: number
  total: number
  main: { pk: number; title: string }
  chats: Array<{ pk: number; title: string }>
  notes: string
  /** What the check against the chats added to the notes, if anything. */
  added: string
  costUsd: number
  error: string | null
  /** Chats that were left alone after all, and why. */
  kept: Array<{ title: string; why: string }>
  /** Where the full text of the chats is. */
  folder: string | null
}

/** By project id. */
export type CombineRuns = Record<number, CombineRun>
