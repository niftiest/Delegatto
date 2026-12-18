import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../api'
import type { ChannelRow } from '../../shared/types'
import { isRemotePane, panelUsable, savedPanelFor, type SavedPanel } from '../../shared/split-view'
import { bareRemoteId } from '../../shared/remote-chats'
import { clampMenuPosition, resolveChannelName } from '../lib'
import { useSectionCollapsed } from '../section-collapse'
import { askInApp } from './AppDialog'
import { LayoutGlyph } from './LayoutMenu'
import { useRemoteOnline, type RemoteList } from './RemoteChats'
import { useSplitState } from './SplitLauncher'

const failed = (err: unknown): void => console.error('Changing the saved panels failed', err)

/** The saved panels as main has them, or null until it has said. */
export function useSavedPanels(): SavedPanel[] | null {
  const [panels, setPanels] = useState<SavedPanel[] | null>(null)
  useEffect(() => {
    let heard = false
    const off = api.onSavedPanelsChanged(p => { heard = true; setPanels(p) })
    void api.savedPanels().then(p => { if (!heard) setPanels(p) }).catch(() => {})
    return off
  }, [])
  return panels
}

/** One box for a panel's name. Enter saves and Esc cancels, and goes no further: behind this,
 *  Esc would stop a running turn. */
function PanelName({ initial, onSave, onCancel }: { initial: string; onSave: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial)
  const submit = (e: FormEvent): void => { e.preventDefault(); if (name.trim() !== '') onSave(name.trim()) }
  return (
    <form className="panel-name" onSubmit={submit}>
      <input className="ctx-rename-input" aria-label="Panel name" autoFocus maxLength={80} spellCheck={false} value={name}
        onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} />
      <div className="modal-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={name.trim() === ''}>Save</button>
      </div>
    </form>
  )
}

/** Closes a menu or box on a click outside it or Esc, ahead of everything else. */
function useDismiss(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => { if (!ref.current?.contains(e.target as Node)) closeRef.current() }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      closeRef.current()
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true) }
  }, [open, ref])
}

/** In the split window's strip: Save panel, for a setup that isn't saved yet. */
export function SavePanel({ suggested }: { suggested: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, open, () => setOpen(false))
  return (
    <div className="save-panel" ref={ref}>
      <button type="button" className="save-panel-btn" aria-expanded={open} title="Keep these projects and this layout in the main window's list" onClick={() => setOpen(o => !o)}>Save panel</button>
      {open && (
        <div className="save-panel-pop">
          <PanelName initial={suggested} onCancel={() => setOpen(false)} onSave={name => { setOpen(false); void api.savedPanelSave(name).catch(failed) }} />
        </div>
      )}
    </div>
  )
}

function PanelMenu({ panel, x, y, onClose }: { panel: SavedPanel; x: number; y: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [renaming, setRenaming] = useState(false)
  const [pos, setPos] = useState({ x, y })
  useLayoutEffect(() => {
    if (ref.current === null) return
    const { width, height } = ref.current.getBoundingClientRect()
    setPos(clampMenuPosition(x, y, width, height, window.innerWidth, window.innerHeight))
  }, [x, y, renaming])
  useDismiss(ref, true, onClose)
  const remove = async (): Promise<void> => {
    onClose()
    const answer = await askInApp({
      title: `Delete "${panel.name}"?`,
      detail: ['This removes the saved panel. Its projects and chats stay.'],
      buttons: [{ label: 'Cancel', kind: 'secondary' }, { label: 'Delete', kind: 'danger' }],
      defaultIndex: 0, cancelIndex: 0
    })
    if (answer === 1) await api.savedPanelDelete(panel.id)
  }
  return (
    <div ref={ref} className="ctx-menu" style={{ left: pos.x, top: pos.y }} role="menu" aria-label={`Options for ${panel.name}`}>
      {renaming ? (
        <div className="ctx-rename-wrap">
          <PanelName initial={panel.name} onCancel={onClose} onSave={name => { onClose(); void api.savedPanelRename(panel.id, name).catch(failed) }} />
        </div>
      ) : <>
        <button type="button" className="ctx-item" role="menuitem" onClick={() => setRenaming(true)}>Rename</button>
        <button type="button" className="ctx-item ctx-danger" role="menuitem" onClick={() => void remove().catch(failed)}>Delete…</button>
      </>}
    </div>
  )
}

/** The saved panels, at the top of the chat list once there are any. One with a remote session
 *  that can't be reached now is left out until it can. */
export function SavedPanels({ channels, remote = null }: { channels: ChannelRow[]; remote?: RemoteList | null }) {
  const online = useRemoteOnline(remote)
  const panels = (useSavedPanels() ?? []).filter(p => panelUsable(p, online))
  const split = useSplitState()
  const [collapsed, setCollapsed] = useSectionCollapsed('panels')
  const [menu, setMenu] = useState<{ panel: SavedPanel; x: number; y: number } | null>(null)
  if (panels.length === 0) return null
  const open = split !== null && split.open ? savedPanelFor(panels, split) : null
  const names = (panel: SavedPanel): string => panel.panes.map(p => {
    if (isRemotePane(p)) return remote?.chats?.find(c => bareRemoteId(c.id) === bareRemoteId(p.remoteId))?.title ?? p.title
    const c = channels.find(x => x.dirName === p.projectDir)
    return c === undefined ? 'Deleted project' : resolveChannelName(c.meta, c.cwd, c.dirName)
  }).join(', ')
  const show = (panel: SavedPanel): void => void api.savedPanelOpen(panel.id).catch(failed)
  return (
    <div className="nav-section nav-panels">
      <button type="button" className="nav-section-head" aria-expanded={!collapsed} onClick={() => setCollapsed(c => !c)}>
        <span className={`nav-section-caret${collapsed ? ' collapsed' : ''}`} aria-hidden="true">▾</span>
        <span>Saved panels</span>
        <span className="nav-sub" style={{ marginLeft: 'auto' }}>{panels.length}</span>
      </button>
      {!collapsed && panels.map(p => (
        <div key={p.id} className="ch panel-row" role="option" tabIndex={0} aria-selected={p.id === open?.id} title={names(p)}
          onClick={() => show(p)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(p) } }}
          onContextMenu={e => { e.preventDefault(); setMenu({ panel: p, x: e.clientX, y: e.clientY }) }}>
          <span className="ch-avatar panel-row-glyph" aria-hidden="true"><LayoutGlyph layout={p.layout} /></span>
          <div className="ch-body">
            <div className="ch-top"><span className="ch-name">{p.name}</span></div>
            <div className="ch-preview">{names(p)}</div>
          </div>
        </div>
      ))}
      {menu !== null && <PanelMenu panel={menu.panel} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}
    </div>
  )
}
