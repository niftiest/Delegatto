/** Claude Code stores some transcript rows that were never typed by anyone:
 *  its own context notes for the model, slash-command echoes wrapped in tags,
 *  command output, and compaction summaries. Its terminal UI knows to hide or
 *  reformat them; this does the same for Delegatto's transcript, chat-list
 *  previews and search. Pure and electron-free (the renderer uses it too). */

import { isEndRemote } from '../../shared/remote-chats'

export type SyntheticFlags = { isMeta?: unknown; isCompactSummary?: unknown }

export const COMPACT_LABEL = 'Conversation compacted'

/** What Delegatto's Resume button tells Claude after an interrupt. It goes as a message from
 *  the app (Claude Code saves it as a context note and labels it as not typed by the user), so
 *  it says plainly that the user asked for it. */
export const RESUME_NOTE = 'The user pressed Resume after interrupting you. Carry on with the reply or task that was interrupted, from where it stopped. Don’t repeat what you already wrote or redo steps that are finished.'
export const RESUMED_LABEL = 'Resumed'
export const REMOTE_ENDED_LABEL = 'Remote session ended from another PC'

/** True for a saved row that is Delegatto's resume note, whatever Claude Code put in front of it. */
export function isResumeNote(text: string): boolean {
  return text.includes(RESUME_NOTE)
}

/** What Delegatto tells Claude when a subagent has gone quiet. Also a message from the app. */
const CHECK_START = 'Delegatto noticed that work you started has gone quiet:'
export const CHECKED_LABEL = 'Asked Claude to check on a quiet subagent'
export function checkNote(agents: ReadonlyArray<{ id: string; description: string; doing?: string; minutes: number }>): string {
  const lines = agents.map(a => `- "${a.description}" (agent ${a.id}): nothing new for ${a.minutes} minutes${a.doing !== undefined ? `, last on: ${a.doing.split(/\r?\n/)[0]!.slice(0, 200)}` : ''}`)
  return `${CHECK_START}\n${lines.join('\n')}\nLook now, without waiting on it: its log and output, and whether the processes it started are alive and getting anywhere. If it's waiting on something slow that is really moving, leave it and say so in one line. If it has hung or crashed, stop it and any process it left behind, then start again from where it got to, or tell the user what went wrong.`
}

/** The note in a saved row, without what Claude Code put in front of it, or null. */
export function checkNoteIn(text: string): string | null {
  const at = text.indexOf(CHECK_START)
  return at === -1 ? null : text.slice(at)
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g

function tagContent(text: string, tag: string): string | null {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)
  return m === null ? null : m[1]!
}

/** `<command-name>/x</command-name>…<command-args>y</command-args>` as the user
 *  would have typed it ("/x y"), or null when `text` isn't a command echo. */
export function commandEcho(text: string): string | null {
  const t = text.trimStart()
  if (!t.startsWith('<command-name>') && !t.startsWith('<command-message>')) return null
  const name = tagContent(t, 'command-name')?.trim()
  if (name === undefined || name.length === 0) return null
  const args = tagContent(t, 'command-args')?.trim() ?? ''
  return args.length > 0 ? `${name} ${args}` : name
}

/** What a shell command or local slash command printed, or null when `text`
 *  isn't command output. An empty string means it printed nothing. */
export function commandOutput(text: string): string | null {
  const t = text.trimStart()
  if (!t.startsWith('<local-command-std') && !t.startsWith('<bash-std')) return null
  return ['local-command-stdout', 'local-command-stderr', 'bash-stdout', 'bash-stderr']
    .map(tag => tagContent(t, tag)?.replace(ANSI, '').trim() ?? '')
    .filter(s => s.length > 0)
    .join('\n')
}

/** `<bash-input>x</bash-input>` (a terminal `!x`) as typed, or null. */
export function bashEcho(text: string): string | null {
  const t = text.trimStart()
  if (!t.startsWith('<bash-input>')) return null
  const input = tagContent(t, 'bash-input')
  return input === null ? null : `!${input.trim()}`
}

/** A group chat post Delegatto delivered into a member's chat, or null. */
export function roomMessage(text: string): { room: string; from: string; body: string } | null {
  const m = /^<room-message room="([^"]*)" from="([^"]*)">\r?\n([\s\S]*?)\r?\n<\/room-message>/.exec(text.trimStart())
  return m === null ? null : { room: m[1]!, from: m[2]!, body: m[3]! }
}

/** The text a human would recognise from a stored row, for chat-list previews,
 *  titles and search. Empty for rows that aren't part of the conversation. */
export function displayText(flags: SyntheticFlags, text: string): string {
  if (flags.isMeta === true || flags.isCompactSummary === true) return ''
  if (isEndRemote(text)) return ''
  return roomMessage(text)?.body ?? commandEcho(text) ?? bashEcho(text) ?? commandOutput(text) ?? text
}
