import { bareRemoteId, type RemoteChat, type RemoteMeta } from '../shared/remote-chats'
import type { ChannelGroup } from '../shared/shell-types'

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
