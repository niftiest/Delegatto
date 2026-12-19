import { useCallback, useEffect, useImperativeHandle, useRef, useState, useMemo, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { api } from '../api'
import { askInApp } from './AppDialog'
import { bareRemoteId, END_REMOTE_TEXT, CLAUDE_TOO_OLD, CLAUDE_WEB, CLAUDE_WEB_HOME, hasStrayed, remoteChatUrl, signedInAt, WEB_PARTITION, type ClaudeUpdateState, type LocalCopy, type RemoteChat, type RemoteMeta } from '../../shared/remote-chats'
import { FIT_CSS, REMOTE_BAR_CSS, REMOTE_RAIL_CSS, BOX_READY, boxHas, OPEN_RAIL, CHANGE_MODE, COMPACT, pickChoice, READ_CHOICES, readChoices, readControls, SESSION_CONTROLS, NOTICE_SHOWN, PRESS_NOTICE, type PageChoices, type PageControls } from '../../shared/claude-page-fit'
import type { AppSettings } from '../../shared/shell-types'
import { dressRemotes, type RemoteRowActions, type RemoteShown } from '../remote-list'
import { OfflineMark, RemoteRow } from './RemoteRow'
import { Switch } from './ProjectOptions'
import { useSectionCollapsed } from '../section-collapse'

const EVERY_MS = 30_000
/** A quick answer still shows that it looked. */
const LOOKING_MS = 600
/** Asks every list showing to look again: the project list's and Settings'. */
const LOOK_AGAIN = 'delegatto:remote-chats'
const lookAgain = (): void => { window.dispatchEvent(new Event(LOOK_AGAIN)) }

/** Chats whose PC is off or whose Claude Code has closed. Hidden for now, kept in case they're wanted later. */
const SHOW_OFFLINE: boolean = false

// Updating Claude Code from either place shows in both.
const NOT_UPDATING: ClaudeUpdateState & { note: string | null } = { busy: false, done: null, total: null, note: null }
let update = NOT_UPDATING
/** Started by the button here, so its own answer ends it. */
let pressed = false
const updateWatchers = new Set<() => void>()
const setUpdate = (next: typeof update): void => { update = next; for (const w of updateWatchers) w() }
const watchUpdate = (w: () => void): (() => void) => { updateWatchers.add(w); return () => { updateWatchers.delete(w) } }
function startUpdate(): void {
  if (update.busy) return
  pressed = true
  setUpdate({ ...NOT_UPDATING, busy: true })
  void api.claudeUpdate()
    .then(r => setUpdate({ ...NOT_UPDATING, note: r.ok ? r.value : `Couldn't update: ${r.error}` }))
    .catch((err: unknown) => setUpdate({ ...NOT_UPDATING, note: `Couldn't update: ${err instanceof Error ? err.message : String(err)}` }))
    .finally(() => { pressed = false; lookAgain() })
}
/** Main says how far it is, for the button and for the update at launch alike. */
function updateMoved(state: ClaudeUpdateState): void {
  if (state.busy) setUpdate({ ...state, note: null })
  else if (!pressed) { setUpdate({ ...NOT_UPDATING, note: update.note }); lookAgain() }
}

const mb = (bytes: number): number => Math.floor(bytes / (1024 * 1024))

function UpdateProgress({ done, total }: ClaudeUpdateState) {
  if (done === null) return <span>Updating Claude Code. This can take a few minutes…</span>
  if (total !== null && done >= total) return <span>Installing Claude Code…</span>
  const percent = total === null ? undefined : Math.floor((done / total) * 100)
  return (
    <>
      <span>{total === null ? `Downloading Claude Code: ${mb(done)} MB so far` : `Downloading Claude Code: ${mb(done)} of ${mb(total)} MB`}</span>
      <span className={`sync-progress remote-update-bar${percent === undefined ? ' busy' : ''}`} role="progressbar" aria-label="Downloading Claude Code" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <i style={percent === undefined ? undefined : { width: `${percent}%` }} />
      </span>
    </>
  )
}

/** Why there's no list, and a button that fixes it when Delegatto can. */
function ListProblem({ error, stale = false }: { error: string; stale?: boolean }) {
  const state = useSyncExternalStore(watchUpdate, () => update)
  const { busy, note } = state
  if (error !== CLAUDE_TOO_OLD) return <span>{stale ? `This list may be out of date. ${error}` : error}</span>
  if (busy) return <UpdateProgress {...state} />
  return (
    <>
      <span>{error}</span>
      {note !== null && note !== '' && <span className="remote-update-note">{note}</span>}
      <button type="button" className="btn-primary remote-btn remote-update" onClick={startUpdate}>Update Claude Code</button>
    </>
  )
}

export interface RemoteList {
  /** Null until the first answer. The last good list stays when asking again fails. */
  chats: RemoteChat[] | null
  /** What the user set for them: already in `chats`, apart from where each goes. */
  metas: RemoteMeta[]
  error: string | null
  /** Looking now because someone asked, and not just keeping up. */
  looking: boolean
  refresh: () => void
}

/** The last answer any list in this window had, so a list opened later can start with it. */
let lastSeen: RemoteChat[] | null = null

/** Remote Control chats on other PCs, asked for again when the window comes to the front and
 *  every 30 seconds while it's there. `fromLast` starts with what another list here last saw. */
export function useRemoteChats(enabled: boolean, fromLast = false): RemoteList {
  const [chats, setChats] = useState<RemoteChat[] | null>(() => (enabled && fromLast ? lastSeen : null))
  const [error, setError] = useState<string | null>(null)
  const [looking, setLooking] = useState(false)
  const asked = useRef(0)
  const lookingSince = useRef(0)
  const ask = useCallback(() => {
    const turn = ++asked.current
    const failed = (message: string): void => { if (turn === asked.current) setError(message) }
    void api.remoteChats().then(r => {
      if (!r.ok) { failed(r.error); return }
      if (turn !== asked.current) return
      lastSeen = r.value
      setChats(r.value); setError(null)
    }).catch((err: unknown) => failed(err instanceof Error ? err.message : String(err)))
      .finally(() => {
        setTimeout(() => { if (turn === asked.current) setLooking(false) }, Math.max(0, lookingSince.current + LOOKING_MS - Date.now()))
      })
  }, [])
  useEffect(() => (enabled ? api.onClaudeUpdateState(updateMoved) : undefined), [enabled])
  useEffect(() => {
    if (!enabled) { asked.current++; setChats(null); setError(null); setLooking(false); return }
    ask()
    // Typing in the page counts as being in front, though this document isn't focused then.
    const inFront = (): boolean => document.visibilityState === 'visible' && (document.hasFocus() || document.activeElement?.tagName === 'WEBVIEW')
    const timer = setInterval(() => { if (inFront()) ask() }, EVERY_MS)
    window.addEventListener('focus', ask)
    const asLooking = (): void => { lookingSince.current = Date.now(); setLooking(true); ask() }
    window.addEventListener(LOOK_AGAIN, asLooking)
    return () => { clearInterval(timer); window.removeEventListener('focus', ask); window.removeEventListener(LOOK_AGAIN, asLooking) }
  }, [enabled, ask])
  const [metas, setMetas] = useState<RemoteMeta[]>([])
  useEffect(() => {
    if (!enabled) return
    void api.remoteMetas().then(setMetas).catch(() => { /* They keep claude.ai's names. */ })
    return api.onRemoteMetasChanged(setMetas)
  }, [enabled])
  const dressed = useMemo(() => (chats === null ? null : dressRemotes(chats, metas)), [chats, metas])
  return { chats: dressed, metas, error, looking, refresh: lookAgain }
}

export function RemoteChatsSection({ list, shown, actions }: {
  list: RemoteList
  /** Those not put in another section. */
  shown: RemoteShown[]
  actions: RemoteRowActions
}) {
  const { onSelect } = actions
  const row = (chat: RemoteChat, offline = false) => <RemoteRow key={chat.id} chat={chat} offline={offline} {...actions} />
  const [collapsed, setCollapsed] = useSectionCollapsed('remote')
  const [offlineCollapsed, setOfflineCollapsed] = useSectionCollapsed('remote-offline', true)
  const chats = list.chats ?? []
  const online = chats.filter(c => c.connected)
  const offline = chats.filter(c => !c.connected)
  return (
    <div className="nav-section nav-remote">
      <div className="nav-rooms-head">
        <button type="button" className="nav-section-head" aria-expanded={!collapsed} onClick={() => setCollapsed(c => !c)}>
          <span className={`nav-section-caret${collapsed ? ' collapsed' : ''}`} aria-hidden="true">▾</span>
          <span>Remote Sessions</span>
          <span className="nav-sub" style={{ marginLeft: 'auto' }}>{shown.length}</span>
        </button>
        <button type="button" className="nav-rooms-new" title="Look again" aria-busy={list.looking} aria-label="Refresh remote sessions" onClick={list.refresh}>↻</button>
      </div>
      {!collapsed && (
        <>
          {list.error !== null && !list.looking && (
            <div className="nav-section-empty" role="status"><ListProblem error={list.error} stale={list.chats !== null} /></div>
          )}
          {(list.looking ? online.length === 0 : list.error === null && list.chats === null) && <div className="nav-section-empty" role="status">Looking for chats…</div>}
          {list.error === null && !list.looking && list.chats !== null && online.length === 0 && (
            <div className="nav-section-empty">No chats under Remote Control on your other PCs. Type /rc in a chat there to add it.</div>
          )}
          {list.error !== null && (
            <button type="button" className="btn-link remote-home" onClick={() => onSelect(CLAUDE_WEB_HOME)}>Open claude.ai</button>
          )}
          {online.length > 0 && shown.length === 0 && <div className="nav-section-empty">All of them are with your projects, or in your favorites, groups or Hidden.</div>}
          {shown.map(s => row(s.chat))}
          {SHOW_OFFLINE && offline.length > 0 && (
            <button type="button" className="nav-section-head remote-offline" aria-expanded={!offlineCollapsed} onClick={() => setOfflineCollapsed(c => !c)}>
              <span className={`nav-section-caret${offlineCollapsed ? ' collapsed' : ''}`} aria-hidden="true">▾</span>
              <span>Offline</span>
              <span className="nav-sub" style={{ marginLeft: 'auto' }}>{offline.length}</span>
            </button>
          )}
          {SHOW_OFFLINE && !offlineCollapsed && offline.map(c => row(c, true))}
        </>
      )}
    </div>
  )
}

/** Whether claude.ai's page was signed in when last seen. */
const SIGNED_IN = 'cc.claudeWeb.signedIn'
/** Its pages that were asking to sign in again when last looked at, by address. */
const ASKING = 'cc.claudeWeb.asking'
const WEB_STATE = 'delegatto:claude-web'
function remember(key: string, value: string): void {
  if (window.localStorage.getItem(key) === value) return
  window.localStorage.setItem(key, value)
  window.dispatchEvent(new Event(WEB_STATE))
}
const rememberSignedIn = (yes: boolean): void => {
  if (yes && !signedInNow()) forgetAsking()
  remember(SIGNED_IN, yes ? '1' : '0')
}
const askingPages = (): string[] => (window.localStorage.getItem(ASKING) ?? '').split(' ').filter(u => u !== '')
const rememberAsking = (url: string, yes: boolean): void => remember(ASKING, [...askingPages().filter(u => u !== url), ...(yes ? [url] : [])].join(' '))
/** After a sign-in, and once Delegatto may no longer look. */
export const forgetAsking = (): void => { if (askingPages().length > 0) remember(ASKING, '') }
// The other window's changes come as storage events.
const watchWeb = (w: () => void): (() => void) => {
  window.addEventListener(WEB_STATE, w); window.addEventListener('storage', w)
  return () => { window.removeEventListener(WEB_STATE, w); window.removeEventListener('storage', w) }
}
const signedInNow = (): boolean => window.localStorage.getItem(SIGNED_IN) === '1'
const webReady = (): boolean => signedInNow() && askingPages().length === 0

/** The sessions that can be opened now, by id without its prefix. Null when none can be known
 *  to: the feature is off, the list couldn't be read, or claude.ai needs a sign-in. */
export function useRemoteOnline(list: RemoteList | null): ReadonlySet<string> | null {
  const ready = useSyncExternalStore(watchWeb, webReady)
  const chats = list !== null && list.error === null && ready ? list.chats : null
  return useMemo(() => (chats === null ? null : new Set(chats.filter(c => c.connected).map(c => bareRemoteId(c.id)))), [chats])
}


/** Settings: what was found or why not, and the page's own sign-in. */
export function RemoteChatsSettings() {
  const list = useRemoteChats(true)
  const online = list.chats?.filter(c => c.connected).length ?? 0
  const found = list.looking || list.chats === null ? 'Looking for chats…' : online === 0 ? 'Found none online. Type /rc in a chat on another PC to add it.' : `Found ${online} online. They're under Remote Sessions in the project list.`
  return (
    <>
      <div className="settings-row">
        <div className="settings-row-label">Chats on your other PCs<span className="settings-hint" role="status">{list.error !== null && !list.looking ? <ListProblem error={list.error} /> : found}</span>
          <span className="settings-hint">This list uses Claude Code's sign-in on this PC, which has to be the same account as your other PCs.</span></div>
        <button type="button" className="btn-secondary" onClick={list.refresh}>Refresh</button>
      </div>
      <ClaudeWebSettings />
    </>
  )
}

/** The sign-in claude.ai's own pages use here, for chats and designs alike. */
export function ClaudeWebSettings() {
  const [note, setNote] = useState<string | null>(null)
  const signedIn = useClaudeWebSignedIn()
  const [signingIn, setSigningIn] = useState(false)
  const signOut = (): void => {
    setNote(null)
    void api.claudeWebSignOut().then(() => { rememberSignedIn(false); setNote('Signed out.') }).catch((err: unknown) => setNote(`Couldn't sign out: ${err instanceof Error ? err.message : String(err)}`))
  }
  return (
    <>
      <div className="settings-row">
        <div className="settings-row-label">claude.ai page<span className="settings-hint">Opening a chat or a design needs a separate sign-in to claude.ai, once. Signing out here leaves your browser and Claude Code signed in.</span>
          {note !== null && <span className="settings-hint" role="status">{note}</span>}</div>
        {signedIn
          ? <button type="button" className="btn-secondary" onClick={signOut}>Sign out</button>
          : <button type="button" className="btn-primary" onClick={() => { setNote(null); setSigningIn(true) }}>Sign in</button>}
      </div>
      {signingIn && (
        <SignInDialog onClose={() => setSigningIn(false)}
          onDone={() => { setSigningIn(false); rememberSignedIn(true); setNote('Signed in.'); lookAgain() }} />
      )}
    </>
  )
}

/** A signed-out person is shown /code for a moment before /login, so being signed in has to last.
 *  Less so after /login, which only lets go of someone who has signed in. */
const SETTLED_MS = 3000
const SETTLED_AFTER_LOGIN_MS = 800

export const useClaudeWebSignedIn = (): boolean => useSyncExternalStore(watchWeb, signedInNow)

/** Claude.ai's sign-in, wherever it's needed. */
export function ClaudeWebSignIn({ onClose }: { onClose: () => void }) {
  return <SignInDialog onClose={onClose} onDone={() => { rememberSignedIn(true); lookAgain(); onClose() }} />
}

/** Claude.ai's sign-in over Settings, gone once it's done. */
function SignInDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const seenLogin = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stop = (): void => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null }
  useEffect(() => stop, [])
  useEffect(() => {
    // Ahead of everything else, or Esc would close Settings behind it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault(); e.stopImmediatePropagation(); onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const page = useRef<PageHandle | null>(null)
  const settle = (): void => {
    stop()
    timer.current = setTimeout(() => { if (page.current?.loading() === true) settle(); else onDone() }, seenLogin.current ? SETTLED_AFTER_LOGIN_MS : SETTLED_MS)
  }
  return (
    <div className="modal-overlay" role="presentation">
      <div className="modal remote-signin" role="dialog" aria-modal="true" aria-label="Sign in to claude.ai">
        <h2 className="modal-title">Sign in to claude.ai</h2>
        <p className="settings-hint">Use the same account as Claude Code here and on your other PCs. This closes by itself once you're signed in.</p>
        <ClaudePage ref={page} url={CLAUDE_WEB} onSignedIn={yes => {
          stop()
          if (yes === false) seenLogin.current = true
          if (yes === true) settle()
        }} />
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={() => page.current?.reload()}>Reload</button>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

/** The parts of Electron's <webview> used here. */
interface WebView extends HTMLElement {
  reload: () => void
  isLoading?: () => boolean
  insertCSS: (css: string) => Promise<string>
  removeInsertedCSS: (key: string) => Promise<void>
  getWebContentsId: () => number
  loadURL: (url: string) => Promise<void>
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  insertText: (text: string) => Promise<void>
  sendInputEvent: (event: { type: 'keyDown' | 'keyUp'; keyCode: string }) => Promise<void>
}
/** What became of a message: 'draft' when the user has one of their own in the box. */
type Said = 'sent' | 'draft' | 'failed'
const SENT_WITHIN_MS = 3000
export interface PageHandle { reload: () => void; loading: () => boolean; run: (script: string) => Promise<unknown>; say: (text: string) => Promise<Said> }
const NOTICE_EVERY_MS = 2000

/** Something already open was picked again: its page goes back to it, if it has gone elsewhere. */
const BRING_BACK = 'delegatto:claude-page-back'
export const bringPageBack = (url: string): void => { window.dispatchEvent(new CustomEvent(BRING_BACK, { detail: url })) }

/** A page of claude.ai's own. Delegatto shows it, and goes by nothing but its address unless the
 *  user allowed more: `fitCss` and `watchNotice`. */
export function ClaudePage({ url, subject, fitCss = null, watchNotice = false, openRail = false, onControls, takeFocus = true, onSignedIn, ref }: {
  url: string
  /** What it's open for. With this, there's a way back when the page goes elsewhere. */
  subject?: 'chat' | 'design'
  /** Styles that fit the page in. */
  fitCss?: string | null
  watchNotice?: boolean
  /** Its side panel is wanted, so claude.ai must have it on. */
  openRail?: boolean
  /** Its model and permissions, looked at along with the notice. */
  onControls?: (controls: PageControls | null) => void
  /** The reminder may take the cursor. Not from another pane being typed in. */
  takeFocus?: boolean
  /** Each time it moves: signed in, signed out, or null for a page that doesn't say. */
  onSignedIn?: (yes: boolean | null) => void
  ref?: Ref<PageHandle>
}) {
  const view = useRef<WebView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  /** Counts the pages it has loaded; each starts out untouched. */
  const [loads, setLoads] = useState(0)
  const [notice, setNotice] = useState<'none' | 'shown' | 'answered'>('none')
  useEffect(() => {
    const el = view.current
    if (el === null || fitCss === null || loads === 0) return
    const key = el.insertCSS(fitCss).catch(() => null)
    return () => { void key.then(k => (k === null ? undefined : el.removeInsertedCSS(k))).catch(() => { /* That page is gone. */ }) }
  }, [fitCss, loads])
  const tidy = subject === 'design' && fitCss !== null
  useEffect(() => {
    const el = view.current
    if (el === null || !tidy || loads === 0) return
    const id = el.getWebContentsId()
    void api.claudeDesignTidy(id, true)
    return () => { void api.claudeDesignTidy(id, false) }
  }, [tidy, loads])
  useEffect(() => {
    const el = view.current
    if (el === null || !watchNotice || loads === 0) { setNotice('none'); return }
    const timer = setInterval(() => {
      void el.executeJavaScript(NOTICE_SHOWN).then(yes => { rememberAsking(url, yes === true); setNotice(was => (yes !== true ? 'none' : was === 'answered' ? was : 'shown')) }).catch(() => { /* Between pages. */ })
    }, NOTICE_EVERY_MS)
    return () => clearInterval(timer)
  }, [watchNotice, loads, url])
  const controls = useRef(onControls)
  controls.current = onControls
  useEffect(() => {
    const el = view.current
    if (el === null || !watchNotice || loads === 0 || controls.current === undefined) { controls.current?.(null); return }
    const look = (): void => { void el.executeJavaScript(SESSION_CONTROLS).then(x => controls.current?.(readControls(x))).catch(() => { /* Between pages. */ }) }
    look()
    const timer = setInterval(look, NOTICE_EVERY_MS)
    return () => clearInterval(timer)
  }, [watchNotice, loads])
  useEffect(() => {
    const el = view.current
    if (el === null || !openRail || loads === 0) return
    void el.executeJavaScript(OPEN_RAIL).catch(() => { /* Between pages. */ })
  }, [openRail, loads])
  const [strayed, setStrayed] = useState(false)
  const goBack = useCallback((): void => { void view.current?.loadURL(url).catch(() => { /* did-fail-load says so. */ }) }, [url])
  useEffect(() => {
    if (!strayed) return
    const back = (e: Event): void => { if ((e as CustomEvent<string>).detail === url) goBack() }
    window.addEventListener(BRING_BACK, back)
    return () => window.removeEventListener(BRING_BACK, back)
  }, [strayed, url, goBack])
  const told = useRef(onSignedIn)
  told.current = onSignedIn
  const line = useRef<Promise<unknown>>(Promise.resolve())
  useImperativeHandle(ref, () => ({ reload: () => { setFailure(null); view.current?.reload() }, loading: () => view.current?.isLoading?.() === true,
    // One at a time: two of them would close each other's menus.
    run: script => (line.current = line.current.then(() => view.current?.executeJavaScript(script, true)).catch(() => null /* Between pages. */)),
    say: async text => {
      const el = view.current
      if (el === null) return 'failed'
      try {
        el.focus()
        const box = await el.executeJavaScript(BOX_READY)
        if (box !== 'ready') return box === 'draft' ? 'draft' : 'failed'
        await el.insertText(text)
        if (await el.executeJavaScript(boxHas(text)) !== true) return 'failed'
        await el.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
        await el.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
        for (let waited = 0; waited < SENT_WITHIN_MS; waited += 200) {
          await new Promise(r => setTimeout(r, 200))
          if (await el.executeJavaScript(boxHas(text)) !== true) return 'sent'
        }
      } catch { /* Between pages. */ }
      return 'failed'
    } }), [])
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
    const went = (e: Event): void => {
      const { url: at, isMainFrame } = e as Event & { url: string; isMainFrame?: boolean }
      if (isMainFrame === false) return
      const signedIn = signedInAt(at)
      if (signedIn !== null) rememberSignedIn(signedIn)
      told.current?.(signedIn)
      setStrayed(subject !== undefined && hasStrayed(url, at))
    }
    const loaded = (): void => setLoads(n => n + 1)
    const heard = { 'dom-ready': loaded, 'did-fail-load': failed, focus: pressed, 'did-navigate': went, 'did-navigate-in-page': went }
    for (const [name, on] of Object.entries(heard)) el.addEventListener(name, on)
    return () => { for (const [name, on] of Object.entries(heard)) el.removeEventListener(name, on) }
  }, [url, subject])
  return (
    <>
      {failure !== null && (
        <div className="remote-failed" role="alert">
          <p>claude.ai couldn’t load ({failure}). Check your internet connection, then press Reload.</p>
        </div>
      )}
      {strayed && (
        <div className="remote-ask" role="status">
          <span>This page has left the {subject}.</span>
          <button type="button" className="btn-primary remote-btn" onClick={goBack}>Back to the {subject}</button>
        </div>
      )}
      {/* React drops a bare `true` on allowpopups, so it's given as text. */}
      <webview ref={el => { view.current = el as WebView | null }} className="remote-page" hidden={failure !== null}
        src={url} partition={WEB_PARTITION} allowpopups={'true' as unknown as boolean} />
      {notice === 'shown' && (
        <div className="remote-notice-cover">
          <div className="modal" role="dialog" aria-label="claude.ai wants you to sign in again">
            <h2 className="modal-title">claude.ai wants you to sign in again</h2>
            <p className="settings-hint">Until you do, Claude may not get the messages you send from this PC.</p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setNotice('answered')}>Not now</button>
              <button type="button" className="btn-primary" autoFocus={takeFocus} onClick={() => { setNotice('answered'); void view.current?.executeJavaScript(PRESS_NOTICE, true).catch(() => { /* Its own button is still there. */ }) }}>Sign in</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/** Each is a page of claude.ai's with its own memory. */
const MAX_PAGES = 6

/** The chats whose pages stay loaded, as tabs do, so going back to one is instant. They keep the
 *  order they were opened in: a page moved in the document loads again. */
export function useRemotePages(enabled: boolean): { pages: RemoteChat[]; open: (chat: RemoteChat) => void; close: (id: string) => void } {
  const [pages, setPages] = useState<RemoteChat[]>([])
  const used = useRef<string[]>([])
  useEffect(() => { if (!enabled) { used.current = []; setPages([]) } }, [enabled])
  const open = useCallback((chat: RemoteChat): void => {
    used.current = [chat.id, ...used.current.filter(id => id !== chat.id)].slice(0, MAX_PAGES)
    const keep = new Set(used.current)
    setPages(was => [...(was.some(p => p.id === chat.id) ? was : [...was, chat])].filter(p => keep.has(p.id)))
  }, [])
  const close = useCallback((id: string): void => {
    used.current = used.current.filter(u => u !== id)
    setPages(was => was.filter(p => p.id !== id))
  }, [])
  return { pages, open, close }
}

/** Claude.ai's own bar is hidden once Delegatto may fit its pages in. This brings it back. */
export function ClaudeBarButton({ shown, className = 'btn-secondary remote-btn', onToggle }: { shown: boolean; className?: string; onToggle: () => void }) {
  return (
    <button type="button" className={className} aria-label="claude.ai's bar" aria-pressed={shown}
      title={shown ? "Hide claude.ai's bar" : "Show claude.ai's bar, for Share and its other options"} onClick={onToggle}>⋯</button>
  )
}

/** How ending a session from here is going: null when it isn't, or is done. */
export type Ending = 'ending' | 'slow' | 'draft' | 'failed' | null
const END_WITHIN_MS = 60_000
const ENDING_TEXT: Record<Exclude<Ending, null>, string> = {
  ending: 'Ending the remote session…',
  slow: 'The PC running this chat hasn’t ended the session. It needs Delegatto 1.29.0 or newer there.',
  draft: 'There’s a message you haven’t sent in the box below. Send or clear it, then end the session.',
  failed: 'Couldn’t tell the PC running this chat to end the session. Reload the page and try again.'
}

/** Ends a session on the PC running it, once the user agrees. The list says when it has gone. */
export function useEndRemote(page: { current: PageHandle | null }, gone: boolean): { ending: Ending; end: () => void } {
  const [ending, setEnding] = useState<Ending>(null)
  useEffect(() => { if (gone) setEnding(null) }, [gone])
  useEffect(() => {
    if (ending !== 'ending') return
    const look = setInterval(lookAgain, 5000)
    const slow = setTimeout(() => setEnding('slow'), END_WITHIN_MS)
    return () => { clearInterval(look); clearTimeout(slow) }
  }, [ending])
  const end = (): void => {
    void askInApp({
      title: 'End this remote session?',
      detail: ['You won’t be able to open this chat from here, or turn Remote Control back on from here. That can only be done at the PC running it.', 'The chat itself stays on that PC. Remote Control goes off even if it was set to stay on.'],
      buttons: [{ label: 'Cancel', kind: 'secondary' }, { label: 'End session', kind: 'primary' }], defaultIndex: 1, cancelIndex: 0
    }).then(async answer => {
      if (answer !== 1) return
      setEnding('ending')
      const said = await page.current?.say(END_REMOTE_TEXT) ?? 'failed'
      if (said !== 'sent') setEnding(said)
    })
  }
  return { ending, end }
}

/** Project options, for a session: the same controls, worked by claude.ai's own on its page. Remote
 *  Control can only be switched off from here. */
export function SessionOptions({ controls, id, page, onEnd }: { controls: PageControls | null; id: string; page: { current: PageHandle | null }; onEnd: () => void }) {
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<PageChoices | null>(null)
  /** Picked here, until the page says so too. */
  const [picked, setPicked] = useState<{ mode?: string; model?: string; effort?: string }>({})
  const [failed, setFailed] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const ready = controls !== null
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])
  useEffect(() => {
    if (!open || !ready) return
    let gone = false
    setFailed(false)
    void page.current?.run(READ_CHOICES).then(x => { const found = readChoices(x); if (!gone && found !== null) setChoices(found) })
    return () => { gone = true }
  }, [open, ready, page])
  useEffect(() => setPicked({}), [controls?.mode, controls?.model, controls?.effort])
  if (controls === null) return null
  const { model, effort, mode, change, context, busy } = controls
  const run = (script: string, pick: typeof picked = {}): void => {
    setFailed(false)
    setPicked(was => ({ ...was, ...pick }))
    void page.current?.run(script).then(done => { if (done !== true) { setPicked({}); setFailed(true) } })
  }
  const other = change === null ? null : change.replace(/^Switch to /, '')
  // Until its menu has been read, and for anything not in it, the page's own words are the one choice.
  const models = choices?.models ?? []
  const modelNow = picked.model ?? models.find(m => m.label === model)?.id ?? model ?? ''
  const efforts = choices?.efforts ?? []
  const effortNow = picked.effort ?? effort ?? ''
  const url = remoteChatUrl(id)
  return (
    <div className="project-options" ref={root}>
      <button type="button" className="chead-term session-options" aria-expanded={open} title={[mode, model].filter(x => x !== null).join(' · ')} onClick={() => setOpen(o => !o)}>Session options</button>
      {open && (
        <div className="mcp-pop project-options-pop" role="dialog" aria-label="Session options">
          <div className="project-controls">
            {mode !== null && (
              <label className="project-option">
                <span>Mode</span>
                <select className="chead-select" value={picked.mode ?? mode} title="What Claude can do without asking. claude.ai offers these for a remote session." onChange={e => { if (e.target.value === other) run(CHANGE_MODE, { mode: other }) }}>
                  <option value={mode}>{mode}</option>
                  {other !== null && other !== mode && <option value={other}>{other}</option>}
                </select>
              </label>
            )}
            {model !== null && (
              <label className="project-option">
                <span>Model</span>
                <select className="chead-select" value={modelNow} onChange={e => run(pickChoice('model', e.target.value), { model: e.target.value })}>
                  {models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                  {!models.some(m => m.id === modelNow) && <option value={modelNow}>{model}</option>}
                </select>
              </label>
            )}
            {effort !== null && (
              <label className="project-option">
                <span>Effort</span>
                <select className="chead-select" value={effortNow} onChange={e => run(pickChoice('effort', e.target.value), { effort: e.target.value })}>
                  {efforts.map(v => <option key={v} value={v}>{v}</option>)}
                  {!efforts.includes(effortNow) && <option value={effortNow}>{effortNow}</option>}
                </select>
              </label>
            )}
            {context !== null && (
              <div className="project-option" title="How full Claude's context is in this session"><span>Context used</span><span className="chead-cost">{context}</span></div>
            )}
          </div>
          {failed && <div className="project-remote-note" role="status">claude.ai didn't take that. Try again in a moment.</div>}
          {context !== null && (
            <button type="button" className="project-options-link" disabled={busy} title={busy ? 'Available when Claude finishes this turn' : 'Sums up the conversation so far, to free up context'} onClick={() => run(COMPACT)}>Compact this session</button>
          )}
          <div className="project-remote">
            <Switch label="Remote Control for this chat" on onChange={() => { setOpen(false); onEnd() }} />
            <div className="project-remote-link">
              <button type="button" className="project-options-link" onClick={() => { void api.openLink(url) }}>Open on claude.ai</button>
              <button type="button" className="project-options-link" onClick={() => { void navigator.clipboard?.writeText(url) }}>Copy link</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** The question about adjusting the page while it's unanswered, then the page. */
export function RemotePage({ id, offline = false, fit, bar, rail, onFit, onControls, ending = null, shown = true, takeFocus, ref }: {
  id: string
  ending?: Ending
  /** Its PC can't be reached now. */
  offline?: boolean
  /** Whether Delegatto may adjust the page. */
  fit: AppSettings['remotePage']
  /** Claude.ai's own bar, wanted back for now. */
  bar: boolean
  /** Claude.ai's side panel, with the session's environment and outputs. */
  rail: boolean
  onControls?: (controls: PageControls | null) => void
  onFit: (choice: 'on' | 'off') => void
  shown?: boolean
  takeFocus?: boolean
  ref?: Ref<PageHandle>
}) {
  return (
    <>
      {offline && (
        <div className="remote-ask remote-offline-bar" role="status">
          <OfflineMark /><span>This session is offline. You can read it, but Claude can't answer until Claude Code is open in it again on its PC.</span>
        </div>
      )}
      {ending !== null && !offline && <div className="remote-ask" role="status"><span>{ENDING_TEXT[ending]}</span></div>}
      {fit === 'ask' && (
        <div className="remote-ask" role="region" aria-label="Fit claude.ai's page">
          <span>Let Delegatto fit this page in? It hides claude.ai's sidebar and bar, with a button to bring the bar back, matches it to your theme, and puts the session's mode, model and context in Session options above. To do that it reads the labels under the message box and the list in the model menu, and it checks for one notice, so it can tell you when claude.ai wants you to sign in again. Change it any time in Settings &gt; Experimental.</span>
          <button type="button" className="btn-secondary remote-btn" onClick={() => onFit('off')}>Keep it as it is</button>
          <button type="button" className="btn-primary remote-btn" onClick={() => onFit('on')}>Allow</button>
        </div>
      )}
      {/* Claude.ai's home page keeps its sidebar: there, it's the only list of chats. */}
      <ClaudePage ref={ref} url={remoteChatUrl(id)} subject="chat" fitCss={fit !== 'on' || id === '' ? null : FIT_CSS + (bar ? '' : REMOTE_BAR_CSS) + (rail ? '' : REMOTE_RAIL_CSS)} watchNotice={fit === 'on' && shown}
        openRail={fit === 'on' && id !== '' && rail} onControls={id === '' ? undefined : onControls} takeFocus={takeFocus} />
    </>
  )
}

/** Claude.ai's page for a chat, in the chat area. */
export function RemoteChatView({ chat, offline, away, copy, here, tools, fit, onFit, onOpenCopy, onClose }: {
  chat: RemoteChat
  offline: boolean
  /** Loaded, but something else is in the chat area. */
  away: boolean
  /** More for its header. */
  tools?: ReactNode
  fit: AppSettings['remotePage']
  onFit: (choice: 'on' | 'off') => void
  /** This PC's copy, once the chat has gone offline. */
  copy: LocalCopy | null
  /** This PC's copy while the chat is online, where it waits. */
  here: LocalCopy | null
  onOpenCopy: (copy: LocalCopy) => void
  onClose: () => void
}) {
  const page = useRef<PageHandle | null>(null)
  const [bar, setBar] = useState(false)
  const [rail, setRail] = useState(false)
  const [controls, setControls] = useState<PageControls | null>(null)
  const fitted = fit === 'on' && chat.id !== ''
  const { ending, end } = useEndRemote(page, offline)
  return (
    <section className={`remote-view${away ? ' away' : ''}`} aria-label={chat.title} aria-hidden={away}>
      <header className="chead">
        <div className="chead-main">
          <div className="chead-title-row"><h1>{chat.title}</h1></div>
          <div className="path">On claude.ai{chat.place !== '' ? ` · ${chat.place}` : ''}</div>
        </div>
        {copy !== null && <button type="button" className="btn-primary remote-btn" onClick={() => onOpenCopy(copy)}>Continue in the copy on this PC</button>}
        {here !== null && <button type="button" className="btn-secondary remote-btn" title="This PC’s copy of the chat, and the project’s other chats" onClick={() => onOpenCopy(here)}>Switch to: Local Session</button>}
        {tools}
        {fitted && !bar && <SessionOptions controls={offline ? null : controls} id={chat.id} page={page} onEnd={end} />}
        {fitted && <ClaudeBarButton shown={bar} onToggle={() => setBar(b => !b)} />}
        <button type="button" className="btn-secondary remote-btn" onClick={() => page.current?.reload()}>Reload</button>
        <button type="button" className="btn-secondary remote-btn" onClick={onClose}>Close</button>
      </header>
      <div className="remote-body">
        <div className="remote-body-page">
          <RemotePage ref={page} id={chat.id} offline={offline} fit={fit} bar={bar} rail={rail} onFit={onFit} onControls={setControls} ending={ending} shown={!away} />
        </div>
        {fitted && (
          <aside className="crail-collapsed side-strip" aria-label="Environment">
            <button type="button" className="crail-strip-expand" aria-expanded={rail} title={rail ? 'Hide the environment panel' : 'Show the environment panel'} aria-label={rail ? 'Hide the environment panel' : 'Show the environment panel'} onClick={() => setRail(r => !r)}>{rail ? '»' : '«'}</button>
            <div className="crail-strip-div" />
            <button type="button" className="side-strip-name" title="The session's environment and outputs" onClick={() => setRail(r => !r)}>Environment</button>
          </aside>
        )}
      </div>
    </section>
  )
}
