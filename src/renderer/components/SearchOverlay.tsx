import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import type { ChannelRow, ChatTitleHit, SearchHit } from '../../shared/types'
import { groupSearchHits, parseSnippet, relativeTime, resolveChannelName, type SearchResultGroup } from '../lib'
import type { RoomPostHit, RoomSummary } from '../../shared/rooms'

const MAX_PROJECTS = 6
const MAX_CHATS = 8

/** Where a picked search result should land in its chat, if anywhere in particular. */
export type SearchJump = { uuid: string; seq: number }

/** Projects whose name holds the query, as the chat list names them. */
export function matchingProjects(channels: ChannelRow[], query: string, max = MAX_PROJECTS): ChannelRow[] {
  const q = query.trim().toLowerCase()
  if (q === '') return []
  return channels.filter(c => resolveChannelName(c.meta, c.cwd, c.dirName).toLowerCase().includes(q)).slice(0, max)
}

/** Where `query` is in `text`, around its first match, split for highlighting. */
export function markedExcerpt(text: string, query: string, around = 60): Array<{ text: string; marked: boolean }> {
  const q = query.trim().toLowerCase()
  const at = q === '' ? -1 : text.toLowerCase().indexOf(q)
  if (at < 0) return [{ text: text.slice(0, around * 2), marked: false }]
  const start = Math.max(0, at - around)
  const end = Math.min(text.length, at + q.length + around)
  return [
    { text: (start > 0 ? '…' : '') + text.slice(start, at), marked: false },
    { text: text.slice(at, at + q.length), marked: true },
    { text: text.slice(at + q.length, end) + (end < text.length ? '…' : ''), marked: false }
  ].filter(seg => seg.text.length > 0)
}

/** One row the arrow keys can land on, in the order the window shows them. */
type Row =
  | { kind: 'project'; channel: ChannelRow }
  | { kind: 'room'; room: RoomSummary }
  | { kind: 'chat'; chat: ChatTitleHit }
  | { kind: 'hit'; group: number; hit: number }
  | { kind: 'roomHit'; hit: RoomPostHit }

/** Ctrl/Cmd+K: search everything. "Projects / Chats" on top match by name and just open them;
 *  "Chat history" below matches what was said, and goes to that message in its chat. Snippets
 *  are rendered as React text nodes via parseSnippet, never as raw HTML, so untrusted message
 *  text can't inject markup. */
export function SearchOverlay({ channels, initialQuery = '', onClose, onOpen, onOpenProject, onOpenRoom = () => {} }: {
  channels: ChannelRow[]
  /** What to search for on opening (/resume <term>). */
  initialQuery?: string
  onClose: () => void
  /** Opens a chat; with `jump`, at that message. */
  onOpen: (sessionPk: number, projectDir: string, jump: SearchJump | null) => void
  onOpenProject: (channel: ChannelRow) => void
  /** Opens a group chat; with `postId`, at that post. */
  onOpenRoom?: (roomId: number, postId: number | null) => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [chats, setChats] = useState<ChatTitleHit[]>([])
  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [roomHits, setRoomHits] = useState<RoomPostHit[]>([])
  useEffect(() => { void api.listRooms().then(setRooms).catch(() => {}) }, [])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const reqId = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  const channelsByDir = useMemo(() => {
    const m = new Map<string, ChannelRow>()
    for (const c of channels) m.set(c.dirName, c)
    return m
  }, [channels])

  const projects = useMemo(() => matchingProjects(channels, query), [channels, query])
  const namedRooms = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '')
    return q === '' ? [] : rooms.filter(r => r.name.toLowerCase().includes(q)).slice(0, MAX_PROJECTS)
  }, [rooms, query])
  const groups = useMemo(() => groupSearchHits(hits, channelsByDir), [hits, channelsByDir])
  const rows = useMemo((): Row[] => [
    ...projects.map(channel => ({ kind: 'project' as const, channel })),
    ...namedRooms.map(room => ({ kind: 'room' as const, room })),
    ...chats.map(chat => ({ kind: 'chat' as const, chat })),
    ...groups.flatMap((g, gi) => g.hits.map((_, hi) => ({ kind: 'hit' as const, group: gi, hit: hi }))),
    ...roomHits.map(hit => ({ kind: 'roomHit' as const, hit }))
  ], [projects, namedRooms, chats, groups, roomHits])

  // Debounced query; drop stale responses so an older query can't overwrite a newer one's results.
  useEffect(() => {
    const q = query.trim()
    if (q === '') { setHits([]); setChats([]); setRoomHits([]); setLoading(false); return }
    const id = ++reqId.current
    setLoading(true)
    const t = setTimeout(() => {
      void Promise.all([api.search(q), api.searchChats(q).catch(() => []), api.searchRooms(q).catch(() => [])]).then(([found, titled, posted]) => {
        if (id !== reqId.current) return // superseded
        setHits(found); setChats(titled.slice(0, MAX_CHATS)); setRoomHits(posted ?? []); setActive(0); setLoading(false)
      }).catch(() => { if (id === reqId.current) { setHits([]); setChats([]); setRoomHits([]); setLoading(false) } })
    }, 150)
    return () => clearTimeout(t)
  }, [query])

  function openRow(row: Row | undefined) {
    if (row === undefined) return
    if (row.kind === 'project') { onOpenProject(row.channel); return }
    if (row.kind === 'room') { onOpenRoom(row.room.id, null); return }
    if (row.kind === 'roomHit') { onOpenRoom(row.hit.roomId, row.hit.postId); return }
    if (row.kind === 'chat') { onOpen(row.chat.sessionPk, row.chat.projectDir, null); return }
    const g = groups[row.group]
    const h = g?.hits[row.hit]
    if (g === undefined || h === undefined) return
    onOpen(g.sessionPk, g.projectDir, h.uuid === null ? null : { uuid: h.uuid, seq: h.seq })
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, Math.max(0, rows.length - 1))); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); return }
    if (e.key === 'Enter') { e.preventDefault(); openRow(rows[active]); return }
  }

  // Keep the row the arrow keys are on in view.
  useEffect(() => {
    document.querySelector('.search-results [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const isActive = (i: number): boolean => i === active
  const named = projects.length + namedRooms.length + chats.length
  const matches = hits.length + roomHits.length
  const roomGroups: Array<{ roomId: number; name: string; hits: RoomPostHit[] }> = []
  for (const h of roomHits) {
    const g = roomGroups.find(x => x.roomId === h.roomId)
    if (g !== undefined) g.hits.push(h); else roomGroups.push({ roomId: h.roomId, name: h.roomName, hits: [h] })
  }
  const nothing = query.trim() !== '' && !loading && rows.length === 0

  // Keys are handled once, on the window: the box and the list both sit inside it.
  return (
    <div className="modal-overlay search-overlay" onClick={onClose} onKeyDown={onKeyDown}>
      <div className="search-box" onClick={e => e.stopPropagation()}>
        <input ref={inputRef} className="search-input" value={query} placeholder="Search projects, chats and everything said in them…"
          onChange={e => setQuery(e.target.value)} aria-label="Search projects, chats and messages" />
        <div className="search-results" role="listbox" aria-label="Search results">
          {query.trim() === '' && <div className="search-hint">Type to search project and chat names, and every message across all your projects.</div>}
          {nothing && <div className="search-hint">No matches.</div>}
          {named > 0 && (
            <div className="search-section">
              <div className="search-section-head">Projects / Chats</div>
              {projects.map((c, i) => (
                <div key={`p${c.id}`} className={isActive(i) ? 'search-hit search-name active' : 'search-hit search-name'}
                  role="option" aria-selected={isActive(i)} onClick={() => onOpenProject(c)} onMouseEnter={() => setActive(i)}>
                  <span className="search-name-kind">Project</span>
                  <span className="search-snippet">{resolveChannelName(c.meta, c.cwd, c.dirName)}</span>
                  {c.archived === true && <span className="search-name-note">archived</span>}
                  {/* The folder tells apart projects with near-identical names. Trimmed from the
                      left, so the end of the path, the part that differs, stays in view. */}
                  {c.cwd !== null && c.cwd.length > 0 && (
                    <span className="search-path" title={c.cwd}><bdi>{c.cwd}</bdi></span>
                  )}
                </div>
              ))}
              {namedRooms.map((r, k) => {
                const i = projects.length + k
                return (
                  <div key={`r${r.id}`} className={isActive(i) ? 'search-hit search-name active' : 'search-hit search-name'}
                    role="option" aria-selected={isActive(i)} onClick={() => onOpenRoom(r.id, null)} onMouseEnter={() => setActive(i)}>
                    <span className="search-name-kind">Group chat</span>
                    <span className="search-snippet">#{r.name}</span>
                    <span className="search-name-note">{r.memberCount} member{r.memberCount === 1 ? '' : 's'}</span>
                  </div>
                )
              })}
              {chats.map((chat, k) => {
                const i = projects.length + namedRooms.length + k
                const project = channelsByDir.get(chat.projectDir)
                return (
                  <div key={`c${chat.sessionPk}`} className={isActive(i) ? 'search-hit search-name active' : 'search-hit search-name'}
                    role="option" aria-selected={isActive(i)} onClick={() => onOpen(chat.sessionPk, chat.projectDir, null)} onMouseEnter={() => setActive(i)}>
                    <span className="search-name-kind">Chat</span>
                    <span className="search-snippet">{chat.title ?? 'Untitled chat'}</span>
                    <span className="search-name-note">{project === undefined ? chat.projectDir : resolveChannelName(project.meta, project.cwd, project.dirName)}</span>
                    <time className="search-hit-time">{relativeTime(chat.lastTs)}</time>
                  </div>
                )
              })}
            </div>
          )}
          {matches > 0 && (
            <div className="search-section">
              <div className="search-section-head">Chat history <span className="search-count">{matches} match{matches === 1 ? '' : 'es'}</span></div>
              {groups.map((g, gi) => (
                <SearchGroup key={g.sessionPk} group={g} first={named + groups.slice(0, gi).reduce((n, x) => n + x.hits.length, 0)}
                  active={active} onHover={setActive}
                  onPick={h => onOpen(g.sessionPk, g.projectDir, h.uuid === null ? null : { uuid: h.uuid, seq: h.seq })} />
              ))}
              {roomGroups.map(g => (
                <div key={`rg${g.roomId}`} className="search-group">
                  <div className="search-group-head">#{g.name}</div>
                  {g.hits.map(h => {
                    const row = named + hits.length + roomHits.indexOf(h)
                    return (
                      <div key={h.postId} className={isActive(row) ? 'search-hit active' : 'search-hit'} role="option" aria-selected={isActive(row)}
                        title="Go to this post" onClick={() => onOpenRoom(h.roomId, h.postId)} onMouseEnter={() => setActive(row)}>
                        <span className="search-snippet">
                          {markedExcerpt(h.text, query).map((seg, i) => seg.marked ? <mark key={i}>{seg.text}</mark> : <span key={i}>{seg.text}</span>)}
                        </span>
                        <time className="search-hit-time">{relativeTime(new Date(h.ts).toISOString())}</time>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function SearchGroup({ group, first, active, onHover, onPick }: {
  group: SearchResultGroup
  /** The row number of this group's first hit, counting every row above it. */
  first: number
  active: number
  onHover: (row: number) => void
  onPick: (hit: SearchHit) => void
}) {
  return (
    <div className="search-group">
      <div className="search-group-head">{group.channelName}</div>
      {group.hits.map((h, hi) => {
        const row = first + hi
        const isActive = row === active
        return (
          // Not keyed by seq: a chat and its subagents each count their messages from 0.
          <div key={hi} className={isActive ? 'search-hit active' : 'search-hit'} role="option" aria-selected={isActive}
            title={h.uuid === null ? 'From a subagent: opens the chat' : 'Go to this message'}
            onClick={() => onPick(h)} onMouseEnter={() => onHover(row)}>
            <span className="search-snippet">
              {parseSnippet(h.snippet).map((seg, i) =>
                seg.marked ? <mark key={i}>{seg.text}</mark> : <span key={i}>{seg.text}</span>)}
            </span>
            <time className="search-hit-time">{relativeTime(h.ts)}</time>
          </div>
        )
      })}
    </div>
  )
}
