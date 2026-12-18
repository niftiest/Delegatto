import type { RemoteChat } from '../../shared/remote-chats'
import { plainPreview, relativeTime, resolveIconValue, type ResolvedIcon } from '../lib'
import type { RemoteRowActions, RemoteShown } from '../remote-list'
import { ChannelAvatar } from './ChannelAvatar'
import { StateRing } from './StateRing'

const DOING = { working: 'Working', waiting: 'Waiting for you', idle: 'Idle' } as const

/** The project it's in, or claude.ai. */
export const remoteProject = (place: string): string => place.split(' · ')[0] || 'claude.ai'
/** The user's, or initials: of the name they gave it, else of its project. */
export const remoteIcon = (chat: Pick<RemoteChat, 'title' | 'place' | 'icon' | 'ownTitle'>): ResolvedIcon =>
  resolveIconValue(chat.icon ?? { kind: 'initials' }, chat.place === '' || chat.ownTitle !== undefined ? chat.title : remoteProject(chat.place))

/** A plug pulled out. */
export function OfflineMark() {
  return (
    <svg className="offline-mark" viewBox="0 0 16 16" role="img" aria-label="Offline" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5.5 2v2.5M10.5 2v2.5M4 4.5h8v2.2a4 4 0 0 1-8 0zM8 10.7V14M2 14 14 2" />
    </svg>
  )
}

/** A remote session in the list, looking like a project there. */
export function RemoteRow({ chat, offline, selectedId, onSelect, onMenu }: RemoteShown & RemoteRowActions) {
  const doing = offline ? 'Offline' : DOING[chat.state]
  const said = chat.detail === '' ? null : plainPreview(chat.detail)
  return (
    <div className={`ch room-row${offline ? ' offline' : ''}`} role="option" tabIndex={0} aria-selected={chat.id === selectedId} title={chat.place === '' ? chat.title : `${chat.title}\n${chat.place}`}
      onClick={() => onSelect(chat)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(chat) } }}
      onContextMenu={e => { e.preventDefault(); onMenu(chat, e.clientX, e.clientY) }}>
      <span className="ch-avatar-wrap">
        <ChannelAvatar icon={remoteIcon(chat)} />
        <StateRing state={!offline && chat.state !== 'idle' ? chat.state : undefined} />
        {offline && <span className="ch-offline" title="Offline"><OfflineMark /></span>}
      </span>
      <div className="ch-body">
        <div className="ch-top"><span className="ch-name">{chat.title}</span><time className="ch-time">{relativeTime(chat.lastEventAt)}</time></div>
        <div className="ch-preview">{offline ? [doing, said ?? chat.place].filter(s => s !== '').join(' · ') : said === null ? [doing, chat.place].filter(s => s !== '').join(' · ') : chat.state === 'waiting' ? `${doing}: ${said}` : said}</div>
      </div>
    </div>
  )
}
