import { useEffect, useMemo, useRef, useState } from 'react'
import type { LiveEvent } from '../../shared/engine-types'
import { askAboutKeys, keysToAskAbout } from '../key-check'
import { swapKeys } from '../../shared/find-keys'
import { api } from '../api'
import type { ChannelRow } from '../../shared/types'
import type { Room, RoomMemberView, RoomPost } from '../../shared/rooms'
import { resolveChannelIcon, resolveChannelName, formatStamp } from '../lib'
import { ChannelAvatar } from './ChannelAvatar'

/** What a member's chat is doing, as the group chat says it. */
type Activity = 'thinking' | 'writing' | 'working'

/** The activity an event shows: null when the turn has ended, undefined when it says nothing new. */
function activityOf(e: LiveEvent): Activity | null | undefined {
  if (e.kind === 'result' || e.kind === 'exit') return null
  if (e.kind === 'thinkingDelta') return 'thinking'
  if (e.kind === 'delta') return 'writing'
  if (e.kind === 'init') return 'working'
  if (e.kind === 'assistant') return e.blocks.some(b => b.type === 'tool_use') ? 'working' : undefined
  return undefined
}

/** The `@word` being typed just before the cursor, if any. */
function tagAtCursor(text: string, cursor: number): { start: number; prefix: string } | null {
  const m = /(^|\s)@([a-z0-9-]*)$/i.exec(text.slice(0, cursor))
  return m === null ? null : { start: cursor - m[2]!.length - 1, prefix: m[2]!.toLowerCase() }
}

const timeOf = (ts: number): string => formatStamp(new Date(ts).toISOString())

/** A group chat: the user and Claude agents, each working in its own project, in one conversation. */
/** A post split into paragraphs, each marked when it's addressed to the user (`@you`), so that
 *  part can stand out from the agents talking to each other. Null when nothing is. */
export function partsForYou(text: string): Array<{ text: string; toYou: boolean }> | null {
  const mentions = (t: string): boolean => /(^|[^\w@])@you\b/i.test(t)
  if (!mentions(text)) return null
  return text.split(/\n[ \t]*\n+/).map(t => ({ text: t, toYou: mentions(t) }))
}

/** The text of a post, with `@you` itself picked out. */
function YouText({ text }: { text: string }) {
  return <>{text.split(/(@you\b)/i).map((t, i) => (i % 2 === 1 ? <span key={i} className="room-you-tag">{t}</span> : t))}</>
}

export function RoomView({ roomId, channels, onOpenChat, onDeleted = () => {}, focusPostId = null }: {
  roomId: number
  /** A post to bring into view, picked in search. */
  focusPostId?: number | null
  channels: ChannelRow[]
  /** Opens a member's own chat. */
  onOpenChat: (sessionPk: number, projectId: number) => void
  /** The room was deleted from here. */
  onDeleted?: () => void
}) {
  const [room, setRoom] = useState<Room | null>(null)
  /** The first load has come back, so a missing room really is gone. */
  const [loaded, setLoaded] = useState(false)
  const [members, setMembers] = useState<RoomMemberView[]>([])
  const [posts, setPosts] = useState<RoomPost[]>([])
  /** What each member's chat is doing right now, by its chat: gone once its turn ends. */
  const [activity, setActivity] = useState<ReadonlyMap<number, Activity>>(new Map())
  const working = activity
  const [draft, setDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [cursor, setCursor] = useState(0)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const load = async (): Promise<void> => {
      const [rooms, m, p] = await Promise.all([api.listRooms(), api.roomMembers(roomId), api.roomPosts(roomId)])
      if (!live) return
      setRoom(rooms.find(r => r.id === roomId) ?? null)
      setMembers(m)
      setPosts(p)
      setLoaded(true)
    }
    void load()
    const off = api.onRoomChanged(id => { if (id === roomId) void load() })
    return () => { live = false; off() }
  }, [roomId])

  // What each member is doing: the line above the box, and a dot on its chip.
  const memberPks = members.map(m => m.sessionPk).join(',')
  useEffect(() => {
    let live = true
    const pks = members.map(m => m.sessionPk)
    const put = (pk: number, what: Activity | null): void => setActivity(prev => {
      if ((prev.get(pk) ?? null) === what) return prev
      const next = new Map(prev)
      if (what === null) next.delete(pk); else next.set(pk, what)
      return next
    })
    void Promise.all(pks.map(pk => api.isSessionLive(pk).then(on => [pk, on] as const).catch(() => [pk, false] as const))).then(states => {
      if (!live) return
      for (const [pk, on] of states) if (on) setActivity(prev => (prev.has(pk) ? prev : new Map(prev).set(pk, 'working')))
    })
    const off = api.onEvent((pk, e) => {
      if (!pks.includes(pk)) return
      const what = activityOf(e)
      if (what !== undefined) put(pk, what)
    })
    return () => { live = false; off() }
  }, [memberPks])

  useEffect(() => {
    if (posts.length === 0) return
    const target = focusPostId === null ? null : document.querySelector(`.room-post[data-post="${focusPostId}"]`)
    if (target !== null) target.scrollIntoView?.({ block: 'center' })
    else endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [posts.length, focusPostId])
  // The box only exists once the room has loaded.
  const hasRoom = room !== null
  useEffect(() => { if (hasRoom) boxRef.current?.focus() }, [roomId, hasRoom])

  const byId = useMemo(() => new Map(members.map(m => [m.id, m])), [members])
  const channelOf = (projectId: number): ChannelRow | undefined => channels.find(c => c.id === projectId)
  const typing = tagAtCursor(draft, cursor)
  const suggestions = typing === null ? [] : [...members.map(m => m.tag), 'all'].filter(t => t.startsWith(typing.prefix))

  const complete = (tag: string): void => {
    if (typing === null) return
    const next = `${draft.slice(0, typing.start)}@${tag} ${draft.slice(cursor)}`
    const at = typing.start + tag.length + 2
    setDraft(next)
    setCursor(at)
    requestAnimationFrame(() => { boxRef.current?.setSelectionRange(at, at); boxRef.current?.focus() })
  }
  const send = (): void => {
    const text = draft.trim()
    if (text.length === 0) return
    const keys = keysToAskAbout(text)
    if (keys.length > 0) {
      void askAboutKeys(keys).then(answer => {
        if (answer.kind === 'send') sendAgain.current()
        else if (answer.kind === 'swap') setDraft(d => swapKeys(d, answer.swaps))
        boxRef.current?.focus()
      })
      return
    }
    setDraft('')
    setCursor(0)
    void api.postToRoom(roomId, text)
  }

  const sendAgain = useRef(send)
  sendAgain.current = send

  if (room === null && !loaded) return <div className="room" />
  if (room === null) return <div className="room room-missing"><p className="field-note">This group chat isn’t there anymore.</p></div>

  const tagHint = members.length > 0 ? `Tag ${members.map(m => '@' + m.tag).join(', ')} or @all` : 'Tag a member or @all'
  return (
    <div className="room">
      <header className="chead room-head">
        <div className="chead-main">
          <div className="chead-title-row"><h1>#{room.name}</h1></div>
          {room.purpose.length > 0 && <div className="path">{room.purpose}</div>}
        </div>
        <div className="room-members">
          {members.map(m => (
            <button key={m.id} type="button" className="room-chip" title={`Open @${m.tag}'s chat in ${m.projectName}`}
              onClick={() => onOpenChat(m.sessionPk, m.projectId)}>
              {working.has(m.sessionPk) && <span className="room-chip-dot" aria-label="Working" />}
              <span className="room-chip-tag">@{m.tag}</span>
              {m.role.length > 0 && <span className="room-chip-role"> · {m.role}</span>}
            </button>
          ))}
        </div>
        {room.dropDir !== null && (
          <button type="button" className="btn-secondary room-drop" title={room.dropDir} onClick={() => void api.showInFolder(room.dropDir!)}>Drop folder</button>
        )}
        <button type="button" className="btn-secondary" onClick={() => void (room.paused ? api.resumeRoom(roomId) : api.pauseRoom(roomId))}>
          {room.paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(true)}>Delete</button>
      </header>
      {confirmDelete && (
        <div className="room-paused room-confirm" role="alert">
          <span>Delete #{room.name}? Its posts go; each member's own chat stays.</span>
          <button type="button" className="btn-primary" onClick={() => { setConfirmDelete(false); void api.deleteRoom(roomId).then(onDeleted) }}>Yes, delete</button>
          <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(false)}>Cancel</button>
        </div>
      )}
      {room.paused && (
        <div className="room-paused" role="status">
          <span>Paused: deliveries are held.</span>
          <button type="button" className="btn-secondary" onClick={() => void api.resumeRoom(roomId)}>Resume</button>
        </div>
      )}
      <div className="room-timeline">
        {posts.length === 0 && <p className="field-note room-empty">Nothing here yet. Tag a member to hand them work.</p>}
        {posts.map(p => {
          const from = typeof p.author === 'object' ? byId.get(p.author.memberId) : undefined
          const project = from !== undefined ? channelOf(from.projectId) : undefined
          const projectName = project !== undefined ? resolveChannelName(project.meta, project.cwd, project.dirName) : from?.projectName
          const youParts = p.author === 'user' ? null : partsForYou(p.text)
          // One agent on the left, the rest on the right, and the user in the middle, so a
          // conversation between two of them reads like any chat.
          const side = p.author === 'system' ? 'room-post-system' : p.author === 'user' ? 'room-post-user'
            : from !== undefined && from.id === members[0]?.id ? 'room-post-left' : 'room-post-right'
          const to = p.delivered.map(id => byId.get(id)).filter(m => m !== undefined).map(m => '@' + m.tag)
          return (
            <div key={p.id} data-post={p.id} className={`room-post ${side}${youParts !== null ? ' room-post-has-you' : ''}${p.id === focusPostId ? ' room-post-found' : ''}`}>
              {project !== undefined && projectName !== undefined
                ? <ChannelAvatar icon={resolveChannelIcon(project.meta, projectName)} />
                : <span className="ch-avatar room-avatar" aria-hidden="true">{p.author === 'user' ? 'You' : 'D'}</span>}
              <div className="room-post-body">
                <div className="room-post-meta">
                  <span className="room-post-author">
                    {p.author === 'user' ? 'You' : p.author === 'system' ? 'Delegatto' : from !== undefined ? `@${from.tag}` : 'A former member'}
                    {from !== undefined && projectName !== undefined && <span className="room-post-project"> {projectName}</span>}
                  </span>
                  <time className="room-post-time">{timeOf(p.ts)}</time>
                </div>
                <div className="room-bubble room-post-text">
                  {youParts === null ? p.text : youParts.map((part, i) => (
                    <div key={i} className={part.toYou ? 'room-post-you' : 'room-post-para'}>{part.toYou ? <YouText text={part.text} /> : part.text}</div>
                  ))}
                </div>
                {to.length > 0 && <div className="room-post-to">→ {to.join(', ')}</div>}
              </div>
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
      <div className="composer room-composer">
        <div className="room-activity" role="status">
          {members.filter(m => activity.has(m.sessionPk)).map(m => (
            <span key={m.id} className="room-activity-item">@{m.tag} is {activity.get(m.sessionPk)}<span className="room-activity-dots" aria-hidden="true">…</span></span>
          ))}
        </div>
        {suggestions.length > 0 && (
          <div className="room-suggest" role="listbox" aria-label="Members">
            {suggestions.map(t => (
              <button key={t} type="button" role="option" aria-selected={false} className="room-suggest-item"
                onMouseDown={e => { e.preventDefault(); complete(t) }}>@{t}</button>
            ))}
          </div>
        )}
        <div className="composer-box">
        <textarea ref={boxRef} className="composer-input" aria-label={`Message #${room.name}`} rows={1} value={draft} placeholder={tagHint}
          onChange={e => { setDraft(e.target.value); setCursor(e.target.selectionStart ?? e.target.value.length) }}
          onSelect={e => setCursor(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={e => {
            // Tab or Enter finishes a half-typed @name; Enter sends only once there's none to finish.
            const halfTyped = typing !== null && !suggestions.includes(typing.prefix)
            if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && halfTyped)) && suggestions.length > 0) { e.preventDefault(); complete(suggestions[0]!); return }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
          }} />
          <button type="button" className="composer-send" title="Send" aria-label="Send message" disabled={draft.trim().length === 0} onClick={send}>➤</button>
        </div>
        <div className="composer-hint">{tagHint} · No tag: goes to whoever spoke last · Enter sends · Shift+Enter for a new line</div>
      </div>
    </div>
  )
}
