import { bareRemoteId, type RemoteChat, type RemoteMeta } from '../shared/remote-chats'
import type { ChannelGroup } from '../shared/shell-types'
import type { ChannelRow } from '../shared/types'

/** One to list, and whether it can't be reached now. */
export interface RemoteShown { chat: RemoteChat; offline: boolean }
export interface RemotesArranged { own: RemoteShown[]; starred: RemoteShown[]; groups: ReadonlyMap<number, RemoteShown[]>; hidden: RemoteShown[] }
export interface RemoteRowActions {
  selectedId: string | null
  onSelect: (chat: RemoteChat) => void
  onMenu: (chat: RemoteChat, x: number, y: number) => void
}

const dressed = (chat: RemoteChat, m: RemoteMeta | undefined): RemoteChat => {
  if (m === undefined) return chat
  const { friendlyName, icon } = m.meta
  return { ...chat, ...(icon.kind !== 'initials' ? { icon } : {}), ...(friendlyName !== null ? { title: friendlyName, ownTitle: chat.title } : {}) }
}

/** The sessions with the names and icons the user gave them. One they put somewhere is kept
 *  after it drops off claude.ai's list, as offline. */
export function dressRemotes(chats: RemoteChat[], metas: RemoteMeta[]): RemoteChat[] {
  if (metas.length === 0) return chats
  const by = new Map(metas.map(m => [m.id, m]))
  const listed = new Set(chats.map(c => bareRemoteId(c.id)))
  const kept = metas.flatMap((m): RemoteChat[] => (m.seen === null || listed.has(m.id) || !(m.meta.starred || m.meta.hidden || m.meta.groupId !== null) ? []
    : [{ id: `session_${m.id}`, ...m.seen, state: 'idle', connected: false, local: null }]))
  return [...chats, ...kept].map(c => dressed(c, by.get(bareRemoteId(c.id))))
}

/** Sessions that are also a project in the list here, through a synced copy. Each such project is one
 *  row, for its newest session: `uses` has that session by folder, and `merged` the ids whose own
 *  row goes. One moved to this PC only loses its row. `chats` is newest first. */
export function remotesInProjects(chats: RemoteChat[], channels: ChannelRow[]): { uses: ReadonlyMap<string, RemoteChat>; merged: ReadonlySet<string> } {
  const listed = new Set(channels.filter(c => !c.meta.hidden && c.archived !== true).map(c => c.dirName))
  const uses = new Map<string, RemoteChat>(), merged = new Set<string>()
  for (const chat of chats) {
    if (!chat.connected || chat.local === null || !listed.has(chat.local.dirName)) continue
    if (chat.movedHere !== true) {
      if (uses.has(chat.local.dirName)) continue
      uses.set(chat.local.dirName, chat)
    }
    merged.add(chat.id)
  }
  return { uses, merged }
}

/** The session that has this chat open on another PC. */
export const remoteUseOf = (chats: RemoteChat[] | null, sessionPk: number): RemoteChat | null =>
  chats?.find(c => c.connected && c.movedHere !== true && c.local?.pk === sessionPk) ?? null

/** The session to switch to from a chat here: its own, or else the newest in its project. One
 *  moved to this PC still counts, as its page is there until it goes offline. */
export const remoteBeside = (chats: RemoteChat[] | null, sessionPk: number, projectDir: string): RemoteChat | null => {
  const mine = chats?.filter(c => c.connected && c.local?.dirName === projectDir) ?? []
  return mine.find(c => c.local?.pk === sessionPk) ?? mine[0] ?? null
}

/** Where each goes: favorites, its group, Hidden, or Remote Sessions, which has only those online.
 *  `looked` is false until the first answer, when nobody knows what's offline. */
export function arrangeRemotes(list: { chats: RemoteChat[] | null; metas: RemoteMeta[] }, groups: ChannelGroup[], looked: boolean): RemotesArranged {
  const by = new Map(list.metas.map(m => [m.id, m.meta]))
  const real = new Set(groups.map(g => g.id))
  const out = { own: [] as RemoteShown[], starred: [] as RemoteShown[], groups: new Map<number, RemoteShown[]>(), hidden: [] as RemoteShown[] }
  for (const chat of list.chats ?? dressRemotes([], list.metas)) {
    const meta = by.get(bareRemoteId(chat.id))
    const one = { chat, offline: looked && !chat.connected }
    if (meta?.hidden === true) out.hidden.push(one)
    else if (meta?.starred === true) out.starred.push(one)
    else if (meta !== undefined && meta.groupId !== null && real.has(meta.groupId)) out.groups.set(meta.groupId, [...out.groups.get(meta.groupId) ?? [], one])
    else if (chat.connected) out.own.push(one)
  }
  return out
}
