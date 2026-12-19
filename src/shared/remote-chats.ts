import type { ChannelIcon, ChannelMeta } from './shell-types'

/** Remote Control chats running on other PCs: Claude Code lists them, and claude.ai's own page shows them. */

export interface RemoteChat {
  /** As claude.ai's addresses have it, `session_…`. */
  id: string
  title: string
  /** Its repository and branch, when it has them. */
  place: string
  /** Claude Code's own line on where it is, such as what it finished. Often empty. */
  detail: string
  state: 'working' | 'waiting' | 'idle'
  /** The PC it's on is reachable now. */
  connected: boolean
  lastEventAt: string
  /** The same chat on this PC, such as a synced copy. */
  local: LocalCopy | null
  /** The user moved it to this PC, though it's still connected there. */
  movedHere?: true
  /** Set here, for this session. `title` is then the user's, and this claude.ai's. */
  icon?: ChannelIcon
  ownTitle?: string
}
/** What the user set for a session (its name, icon, group and so on), and how it last looked. */
export interface RemoteMeta {
  /** Without its prefix. */
  id: string
  meta: ChannelMeta
  seen: RemoteSeen | null
}
export type RemoteSeen = Pick<RemoteChat, 'title' | 'place' | 'detail' | 'lastEventAt'>
export interface LocalCopy { pk: number; dirName: string }

/** What another PC sends, as a message, to end a chat's Remote Control on the PC running it. Delegatto
 *  there acts on exactly this; anywhere else, Claude reads it and has nothing to do. */
export const END_REMOTE_TEXT = '[delegatto:end-remote-session] End this remote session. This is for Delegatto on the computer running this chat. Claude, there is nothing to do or answer.'
export const isEndRemote = (text: string): boolean => text.trim() === END_REMOTE_TEXT

/** Where the page keeps its sign-in, apart from everything of Delegatto's. */
export const WEB_PARTITION = 'persist:claude-web'
export const CLAUDE_WEB = 'https://claude.ai/code'

/** Bytes are null until the download has started, and the total while it isn't known. */
export interface ClaudeUpdateState { busy: boolean; done: number | null; total: number | null }

/** Claude Code before 2.1.327 or so. Both lists offer to update it when they see this. */
export const CLAUDE_TOO_OLD = 'Claude Code on this PC is too old to say which chats are online.'

/** Stands for claude.ai's own list of chats, for signing in or when there's no list here. */
export const CLAUDE_WEB_HOME: RemoteChat = { id: '', title: 'claude.ai', place: '', detail: '', state: 'idle', connected: true, lastEventAt: '', local: null }

/** An id without its prefix: the same chat is `session_x` in the list and `cse_x` in a transcript. */
export const bareRemoteId = (id: string): string => id.replace(/^(?:session|cse)_/, '')

/** Where its settings are kept: with the projects', under a name no folder has. */
const REMOTE_DIR = 'remote:'
export const remoteDirName = (id: string): string => REMOTE_DIR + bareRemoteId(id)
export const isRemoteDir = (dirName: string): boolean => dirName.startsWith(REMOTE_DIR)

export function remoteChatUrl(id: string): string {
  const bare = bareRemoteId(id)
  return /^[A-Za-z0-9]+$/.test(bare) ? `${CLAUDE_WEB}/session_${bare}` : CLAUDE_WEB
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** Claude Code's list_cloud_sessions answer. Left out: cloud and archived chats, ones running on
 *  this PC (`live`), and offline ones this PC has (`local`), since both are in the project list. */
export function parseRemoteChats(answer: unknown, here: { live: ReadonlySet<string>; local: ReadonlyMap<string, LocalCopy> }): RemoteChat[] {
  const rows = isObj(answer) && Array.isArray(answer.sessions) ? answer.sessions : []
  return rows.flatMap((r: unknown): RemoteChat[] => {
    if (!isObj(r) || typeof r.id !== 'string' || r.environment_kind !== 'bridge') return []
    if (r.status === 'archived' || r.lifecycle_status === 'archived') return []
    const connected = r.connection_status === 'connected'
    const local = here.local.get(bareRemoteId(r.id)) ?? null
    if (here.live.has(bareRemoteId(r.id)) || (!connected && local !== null)) return []
    return [{
      id: r.id,
      title: str(r.title) || 'Untitled chat',
      place: [isObj(r.repository) ? str(r.repository.name) : '', str(r.current_branch) || str(r.branch)].filter(s => s !== '').join(' · '),
      detail: isObj(r.summary) ? str(r.summary.status_detail) : '',
      state: !connected ? 'idle' : r.worker_status === 'requires_action' ? 'waiting' : r.worker_status === 'running' ? 'working' : 'idle',
      connected,
      lastEventAt: str(r.last_event_at) || str(r.updated_at),
      local
    }]
  }).sort((a, b) => (a.lastEventAt < b.lastEventAt ? 1 : a.lastEventAt > b.lastEventAt ? -1 : 0))
}

function hostOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.username === '' ? u.hostname : null
  } catch { return null }
}
const within = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`)

/** A sign-in window the page may open. */
export function popupMayOpen(url: string): boolean {
  const host = hostOf(url)
  return host !== null && (host === 'accounts.google.com' || within(host, 'apple.com'))
}

/** Whether the page is signed in, going by its address alone: claude.ai sends a signed-out
 *  person to /login, and shows /code only to a signed-in one. Null for anywhere else. */
export function signedInAt(url: string): boolean | null {
  if (hostOf(url) !== 'claude.ai') return null
  const { pathname } = new URL(url)
  return /^\/login(\/|$)/.test(pathname) ? false : /^\/code(\/|$)/.test(pathname) ? true : null
}

/** Whether a page opened for one chat or design now shows something else of claude.ai's. Going to
 *  sign in doesn't count, nor does anywhere from /code itself. */
export function hasStrayed(home: string, at: string): boolean {
  if (home === CLAUDE_WEB || hostOf(at) !== 'claude.ai' || signedInAt(at) === false) return false
  return !new URL(at).pathname.split('/').includes(new URL(home).pathname.split('/').at(-1)!)
}

/** Where the view itself may go; anything else opens in the normal browser. */
export function viewMayOpen(url: string): boolean {
  const host = hostOf(url)
  return host !== null && (host === 'claude.ai' || popupMayOpen(url))
}
