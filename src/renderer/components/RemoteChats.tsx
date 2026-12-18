import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { CLAUDE_WEB_HOME, remoteChatUrl, WEB_PARTITION, type LocalCopy, type RemoteChat } from '../../shared/remote-chats'
import { useSectionCollapsed } from '../section-collapse'

const EVERY_MS = 30_000

export interface RemoteList {
  /** Null until the first answer. The last good list stays when asking again fails. */
  chats: RemoteChat[] | null
  error: string | null
  refresh: () => void
}

/** Remote Control chats on other PCs, asked for again when the window comes to the front and
 *  every 30 seconds while it's there. */
export function useRemoteChats(enabled: boolean): RemoteList {
  const [chats, setChats] = useState<RemoteChat[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const asked = useRef(0)
  const refresh = useCallback(() => {
    const turn = ++asked.current
    const failed = (message: string): void => { if (turn === asked.current) setError(message) }
    void api.remoteChats().then(r => {
      if (!r.ok) { failed(r.error); return }
      if (turn !== asked.current) return
      setChats(r.value); setError(null)
    }).catch((err: unknown) => failed(err instanceof Error ? err.message : String(err)))
  }, [])
  useEffect(() => {
    if (!enabled) { asked.current++; setChats(null); setError(null); return }
    refresh()
    // Typing in the page counts as being in front, though this document isn't focused then.
    const inFront = (): boolean => document.visibilityState === 'visible' && (document.hasFocus() || document.activeElement?.tagName === 'WEBVIEW')
    const timer = setInterval(() => { if (inFront()) refresh() }, EVERY_MS)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [enabled, refresh])
  return { chats, error, refresh }
}

const DOING = { working: 'Working', waiting: 'Waiting for you', idle: 'Idle' } as const

export function RemoteChatsSection({ list, selectedId, onSelect }: {
  list: RemoteList
  selectedId: string | null
  onSelect: (chat: RemoteChat) => void
}) {
  const [collapsed, setCollapsed] = useSectionCollapsed('remote')
  const [offlineCollapsed, setOfflineCollapsed] = useSectionCollapsed('remote-offline', true)
  const chats = list.chats ?? []
  const online = chats.filter(c => c.connected)
  const offline = chats.filter(c => !c.connected)
  const row = (c: RemoteChat) => {
    const doing = c.connected ? DOING[c.state] : 'Offline'
    return (
      <div key={c.id} className="ch room-row" role="option" tabIndex={0} aria-selected={c.id === selectedId} title={c.title}
        onClick={() => onSelect(c)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(c) } }}>
        <span className="ch-avatar remote-row-mark" data-state={c.connected ? c.state : 'offline'} aria-hidden="true"><span /></span>
        <div className="ch-body">
          <div className="ch-top"><span className="ch-name">{c.title}</span></div>
          <div className="ch-preview">{doing}{c.place !== '' ? ` · ${c.place}` : ''}</div>
        </div>
      </div>
    )
  }
  return (
    <div className="nav-section nav-remote">
      <div className="nav-rooms-head">
        <button type="button" className="nav-section-head" aria-expanded={!collapsed} onClick={() => setCollapsed(c => !c)}>
          <span className={`nav-section-caret${collapsed ? ' collapsed' : ''}`} aria-hidden="true">▾</span>
          <span>Remote Control</span>
          <span className="nav-sub" style={{ marginLeft: 'auto' }}>{online.length}</span>
        </button>
        <button type="button" className="nav-rooms-new" title="Look again" aria-label="Refresh Remote Control chats" onClick={list.refresh}>↻</button>
      </div>
      {!collapsed && (
        <>
          {list.error !== null && (
            <div className="nav-section-empty" role="status">{list.chats !== null ? `This list may be out of date. ${list.error}` : list.error}</div>
          )}
          {list.error === null && list.chats === null && <div className="nav-section-empty">Looking for chats…</div>}
          {list.error === null && list.chats !== null && online.length === 0 && (
            <div className="nav-section-empty">No chats under Remote Control on your other PCs. Type /rc in a chat there to add it.</div>
          )}
          {list.chats?.length !== 0 && list.error === null ? null : (
            <button type="button" className="btn-link remote-home" onClick={() => onSelect(CLAUDE_WEB_HOME)}>Open claude.ai</button>
          )}
          {online.map(row)}
          {offline.length > 0 && (
            <button type="button" className="nav-section-head remote-offline" aria-expanded={!offlineCollapsed} onClick={() => setOfflineCollapsed(c => !c)}>
              <span className={`nav-section-caret${offlineCollapsed ? ' collapsed' : ''}`} aria-hidden="true">▾</span>
              <span>Offline</span>
              <span className="nav-sub" style={{ marginLeft: 'auto' }}>{offline.length}</span>
            </button>
          )}
          {!offlineCollapsed && offline.map(row)}
        </>
      )}
    </div>
  )
}

/** Settings: what was found or why not, and the page's own sign-in. Delegatto doesn't look
 *  at whether it's signed in, so both buttons are always there. */
export function RemoteChatsSettings({ onSignIn }: { onSignIn?: () => void }) {
  const list = useRemoteChats(true)
  const [note, setNote] = useState<string | null>(null)
  const signOut = (): void => {
    setNote(null)
    void api.claudeWebSignOut().then(() => setNote('Signed out.')).catch((err: unknown) => setNote(`Couldn't sign out: ${err instanceof Error ? err.message : String(err)}`))
  }
  const online = list.chats?.filter(c => c.connected).length ?? 0
  const found = list.chats === null ? 'Looking for chats…' : `Found ${online} online and ${list.chats.length - online} offline.`
  return (
    <>
      <div className="settings-row">
        <div className="settings-row-label">Chats on your other PCs<span className="settings-hint" role="status">{list.error ?? found}</span>
          <span className="settings-hint">This list uses Claude Code's sign-in on this PC, which has to be the same account as your other PCs.</span></div>
        <button type="button" className="btn-secondary" onClick={list.refresh}>Refresh</button>
      </div>
      <div className="settings-row">
        <div className="settings-row-label">claude.ai page<span className="settings-hint">Opening a chat needs a separate sign-in to claude.ai, once. Signing out here leaves your browser and Claude Code signed in.</span>
          {note !== null && <span className="settings-hint" role="status">{note}</span>}</div>
        {onSignIn !== undefined && <button type="button" className="btn-primary" onClick={onSignIn}>Sign in</button>}
        <button type="button" className="btn-secondary" onClick={signOut}>Sign out</button>
      </div>
    </>
  )
}

/** The parts of Electron's <webview> used here. */
interface WebView extends HTMLElement { reload: () => void }

/** claude.ai's own page for a chat. Delegatto shows it and reads nothing from it. */
export function RemoteChatView({ chat, copy, onOpenCopy, onClose }: {
  chat: RemoteChat
  /** This PC's copy, once the chat has gone offline. */
  copy: LocalCopy | null
  onOpenCopy: (copy: LocalCopy) => void
  onClose: () => void
}) {
  const view = useRef<WebView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const url = remoteChatUrl(chat.id)
  useEffect(() => {
    const el = view.current
    if (el === null) return
    const failed = (e: Event): void => {
      const { errorCode, errorDescription, isMainFrame } = e as Event & { errorCode: number; errorDescription: string; isMainFrame: boolean }
      // -3 is a load another one replaced, as signing in does.
      if (isMainFrame && errorCode !== -3) setFailure(errorDescription || `error ${errorCode}`)
    }
    // A click in the page never reaches this document, where menus listen for one to close.
    const pressed = (): void => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) }
    el.addEventListener('did-fail-load', failed)
    el.addEventListener('focus', pressed)
    return () => { el.removeEventListener('did-fail-load', failed); el.removeEventListener('focus', pressed) }
  }, [])
  const reload = (): void => { setFailure(null); view.current?.reload() }
  const openInBrowser = (): void => { void api.openLink(url) }
  return (
    <section className="remote-view" aria-label={chat.title}>
      <header className="chead">
        <div className="chead-main">
          <div className="chead-title-row"><h1>{chat.title}</h1></div>
          <div className="path">On claude.ai{chat.place !== '' ? ` · ${chat.place}` : ''}</div>
        </div>
        {copy !== null && <button type="button" className="btn-primary remote-btn" onClick={() => onOpenCopy(copy)}>Continue in the copy on this PC</button>}
        <button type="button" className="btn-secondary remote-btn" onClick={reload}>Reload</button>
        <button type="button" className="btn-secondary remote-btn" onClick={openInBrowser}>Open in browser</button>
        <button type="button" className="btn-secondary remote-btn" onClick={onClose}>Close</button>
      </header>
      {failure !== null && (
        <div className="remote-failed" role="alert">
          <p>claude.ai couldn’t load ({failure}). Check your internet connection, then press Reload.</p>
        </div>
      )}
      {/* React drops a bare `true` on allowpopups, so it's given as text. */}
      <webview ref={el => { view.current = el as WebView | null }} className="remote-page" hidden={failure !== null}
        src={url} partition={WEB_PARTITION} allowpopups={'true' as unknown as boolean} />
    </section>
  )
}
