import { ChannelAvatar } from './ChannelAvatar'
import { RemoteRow } from './RemoteRow'
import type { RemoteRowActions, RemoteShown, RemotesArranged } from '../remote-list'
import type { RemoteChat } from '../../shared/remote-chats'
import { StateRing } from './StateRing'
import type { ActiveChat } from '../../shared/engine-types'
import { RemoteBadge } from './RemoteBadge'
import { useSectionCollapsed } from '../section-collapse'
import type { ProjectSyncState } from '../../shared/sync-types'
import { useEffect, useState } from 'react'
import type { ChannelRow } from '../../shared/types'
import { plainPreview, resolveChannelName, resolveChannelIcon, relativeTime, type NavSection } from '../lib'

function RepoIcon({ repo }: { repo: string }) {
  const label = `Linked to GitHub: ${repo}`
  return (
    <span className="ch-repo" role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true">
        <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
      </svg>
    </span>
  )
}

/** Amber when something in it waits for the user, and then it opens the question. */
function SyncedMark({ state, onReview }: { state: Extract<ProjectSyncState, { kind: 'on' }>; onReview: (projectId: string) => void }) {
  const held = state.held ?? 0
  if (held === 0) return <span className="ch-synced" role="img" aria-label="Syncing across your PCs" title="Syncing across your PCs">⟳</span>
  const says = `${held} likely secret${held === 1 ? ' needs' : 's need'} your review. ${held === 1 ? 'Its chats aren’t' : 'Their chats aren’t'} uploading until you choose.`
  return (
    <button type="button" className="ch-synced held" aria-label={says} title={says}
      onKeyDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onReview(state.projectId) }}>⟳</button>
  )
}

function ChannelItem({ use, channel, selected, unread, remote, active, sync, onReviewSync, showRepo, onSelect, onContextMenu }: {
  /** Its session on another PC, which is what the row is about while that's connected. */
  use: RemoteChat | undefined
  sync: ProjectSyncState | undefined
  onReviewSync: (projectId: string) => void
  channel: ChannelRow
  selected: boolean
  unread: boolean
  remote: boolean
  active: ActiveChat['state'] | undefined
  showRepo: boolean
  onSelect: (channel: ChannelRow) => void
  onContextMenu: (channel: ChannelRow, x: number, y: number) => void
}) {
  const name = resolveChannelName(channel.meta, channel.cwd, channel.dirName)
  const icon = resolveChannelIcon(channel.meta, name)
  return (
    <div className={`ch${unread ? ' unread' : ''}`} role="option" tabIndex={0} title={name} data-channel={channel.id}
      aria-selected={selected}
      onClick={() => onSelect(channel)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(channel) } }}
      onContextMenu={e => { e.preventDefault(); onContextMenu(channel, e.clientX, e.clientY) }}>
      <span className="ch-avatar-wrap">
        <ChannelAvatar icon={icon} />
        <StateRing state={use === undefined ? active : use.state === 'idle' ? undefined : use.state} />
        {use !== undefined ? <RemoteBadge className="rc-badge-nav" says="In use on another PC" /> : remote && <RemoteBadge className="rc-badge-nav" />}
      </span>
      <div className="ch-body">
        <div className="ch-top">
          <span className="ch-name">{name}</span>
          {showRepo && channel.repo != null && <RepoIcon repo={channel.repo} />}
          {sync?.kind === 'on' && <SyncedMark state={sync} onReview={onReviewSync} />}
          {channel.meta.starred && <span className="ch-star" aria-label="Starred" title="Starred">★</span>}
          <time className="ch-time">{relativeTime(use?.lastEventAt ?? channel.lastActivity)}</time>
        </div>
        <div className="ch-preview">
          {(use !== undefined && use.detail !== '' ? plainPreview(use.detail) : null) ?? (channel.preview !== null && channel.preview !== undefined ? plainPreview(channel.preview) : null) ?? `${channel.sessionCount} session${channel.sessionCount === 1 ? '' : 's'}`}
        </div>
      </div>
      {unread && <span className="ch-unread-badge" aria-label="Unread messages" title="Unread messages" />}
    </div>
  )
}

/** One collapsible section (Starred / a named group / Ungrouped). Section
 *  collapse state is purely local UI state (not persisted) -- reopening the
 *  app always shows every section expanded. */
function Section({ uses, onReviewSync, remotes, remoteActions, reveal, section, selectedId, unread, remote, active, syncStates, showRepos, onSelect, onContextMenu, defaultCollapsed = false }: {
  uses: ReadonlyMap<string, RemoteChat>
  onReviewSync: (projectId: string) => void
  /** Remote sessions put here, below the projects. */
  remotes: RemoteShown[]
  remoteActions: RemoteRowActions | null
  syncStates: ReadonlyMap<number, ProjectSyncState>
  reveal: number | null
  showRepos: boolean
  section: NavSection
  selectedId: number | null
  unread: Set<number>
  remote: Set<number>
  active: ReadonlyMap<number, ActiveChat['state']>
  onSelect: (channel: ChannelRow) => void
  onContextMenu: (channel: ChannelRow, x: number, y: number) => void
  defaultCollapsed?: boolean
}) {
  const [collapsed, setCollapsed] = useSectionCollapsed(section.kind === 'group' ? `group:${section.groupId}` : section.kind === 'time' ? `time:${section.bucket}` : section.kind, defaultCollapsed)
  // Can't be brought into view while its section is shut.
  useEffect(() => {
    if (reveal !== null && section.channels.some(c => c.id === reveal)) setCollapsed(false)
  }, [reveal])
  return (
    <div className="nav-section">
      <button type="button" className="nav-section-head" aria-expanded={!collapsed}
        onClick={() => setCollapsed(c => !c)}>
        <span className={`nav-section-caret${collapsed ? ' collapsed' : ''}`} aria-hidden="true">▾</span>
        {section.kind === 'starred' && <span className="nav-section-star" aria-hidden="true">★</span>}
        <span>{section.title}</span>
        <span className="nav-sub" style={{ marginLeft: 'auto' }}>{section.channels.length + remotes.length}</span>
      </button>
      {!collapsed && (
        section.channels.length + remotes.length === 0
          ? <div className="nav-section-empty">No chats here yet.</div>
          : section.channels.map(c => (
            <ChannelItem key={c.id} use={uses.get(c.dirName)} channel={c} selected={c.id === selectedId} unread={unread.has(c.id)} remote={remote.has(c.id)} active={active.get(c.id)} sync={syncStates.get(c.id)} onReviewSync={onReviewSync} showRepo={showRepos}
              onSelect={onSelect} onContextMenu={onContextMenu} />
          ))
      )}
      {!collapsed && remoteActions !== null && remotes.map(r => <RemoteRow key={r.chat.id} {...r} {...remoteActions} />)}
    </div>
  )
}

/** Renders the nav's sectioned model (Plan 3 Task 2): a Starred section
 *  pinning favorites at the top, each user group (in sortOrder) below it,
 *  and an Ungrouped section last -- exactly what `groupChannels`
 *  (src/renderer/lib.ts) computes. Right-clicking a row surfaces
 *  `onContextMenu`, which Nav.tsx wires to ChannelContextMenu. */
const NO_USES: ReadonlyMap<string, RemoteChat> = new Map()

export function GroupedNav({ uses = NO_USES, remotes = null, remoteActions = null, reveal = null, sections, selectedId, unread, remote = new Set<number>(), active = new Map(), syncStates, onReviewSync = () => {}, showRepos = false, onSelect, onContextMenu }: {
  uses?: ReadonlyMap<string, RemoteChat>
  onReviewSync?: (projectId: string) => void
  /** Remote sessions the user put in these sections. */
  remotes?: RemotesArranged | null
  remoteActions?: RemoteRowActions | null
  syncStates: ReadonlyMap<number, ProjectSyncState>
  reveal?: number | null
  /** Show which projects are linked to a GitHub repo: only when the GitHub CLI is ready. */
  showRepos?: boolean
  sections: NavSection[]
  selectedId: number | null
  unread: Set<number>
  remote?: Set<number>
  /** Projects with a chat being worked in. */
  active?: ReadonlyMap<number, ActiveChat['state']>
  onSelect: (channel: ChannelRow) => void
  onContextMenu: (channel: ChannelRow, x: number, y: number) => void
}) {
  // Favorites and Hidden are only there with a project in them, so these may have to make them.
  const shown: NavSection[] = [
    ...(remotes !== null && remotes.starred.length > 0 && !sections.some(s => s.kind === 'starred') ? [{ kind: 'starred' as const, title: 'Starred', channels: [] }] : []),
    ...sections,
    ...(remotes !== null && remotes.hidden.length > 0 && !sections.some(s => s.kind === 'hidden') ? [{ kind: 'hidden' as const, title: 'Hidden', channels: [] }] : [])
  ]
  const here = (s: NavSection): RemoteShown[] => (remotes === null ? [] : s.kind === 'starred' ? remotes.starred : s.kind === 'hidden' ? remotes.hidden : s.kind === 'group' ? remotes.groups.get(s.groupId) ?? [] : [])
  return (
    <>
      {shown.map(s => (
        <Section key={s.kind === 'group' ? `group:${s.groupId}` : s.kind === 'time' ? `time:${s.bucket}` : s.kind}
          uses={uses} remotes={here(s)} remoteActions={remoteActions} reveal={reveal} section={s} selectedId={selectedId} unread={unread} remote={remote} active={active} syncStates={syncStates} onReviewSync={onReviewSync} showRepos={showRepos} onSelect={onSelect} onContextMenu={onContextMenu}
          defaultCollapsed={s.kind === 'hidden' || s.kind === 'archived'} />
      ))}
    </>
  )
}
