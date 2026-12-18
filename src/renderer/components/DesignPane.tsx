import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties } from 'react'
import { api } from '../api'
import type { SplitState } from '../../shared/split-view'
import { askInApp } from './AppDialog'
import { paneBus } from '../pane-bus'
import { DESIGN_FIT_CSS } from '../../shared/claude-page-fit'
import type { AppSettings } from '../../shared/shell-types'
import { artifactLink } from '../../shared/designs'
import { bringPageBack, ClaudeBarButton, ClaudePage, ClaudeWebSignIn, useClaudeWebSignedIn, type PageHandle } from './RemoteChats'

/** Opens a claude.ai page beside the chat. `auto` is Claude having just published it, which
 *  doesn't bring back one the user closed. */
export type OpenDesign = (url: string, title: string, auto?: boolean) => void
/** Null where there's no pane for one: links then go to the browser. */
export const OpenDesignContext = createContext<OpenDesign | null>(null)

/** What clicking a link in a chat does: a claude.ai page opens beside it, anything else in the browser. */
export function useOpenLink(): (href: string, text?: string) => void {
  const open = useContext(OpenDesignContext)
  return (href, text = '') => {
    const page = open === null ? null : artifactLink(href)
    if (page === null) void api.openLink(href)
    else open!(page, text === '' || text.includes('://') ? '' : text)
  }
}

interface Page { url: string; title: string }
/** Each is a page of claude.ai's with its own memory. */
const MAX_PAGES = 4

export interface DesignPages {
  /** Every page kept loaded, in the order they were opened: one moved in the document loads again. */
  pages: Page[]
  /** The one beside the chat showing now. */
  shown: string | null
  open: OpenDesign
  close: () => void
}

/** The page beside each chat, for as long as the window is open. */
export function useDesignPages(sessionPk: number | null, enabled: boolean): DesignPages {
  const [state, setState] = useState<{ pages: Page[]; beside: ReadonlyMap<number, string> }>({ pages: [], beside: new Map() })
  const used = useRef<string[]>([])
  const closed = useRef(new Set<string>())
  useEffect(() => { if (!enabled) { used.current = []; closed.current.clear(); setState({ pages: [], beside: new Map() }) } }, [enabled])
  const shown = enabled && sessionPk !== null ? state.beside.get(sessionPk) ?? null : null
  const open = useCallback<OpenDesign>((url, title, auto = false) => {
    if (sessionPk === null) return
    const key = `${sessionPk} ${url}`
    if (auto && closed.current.has(key)) return
    closed.current.delete(key)
    if (!auto) bringPageBack(url)
    used.current = [url, ...used.current.filter(u => u !== url)].slice(0, MAX_PAGES)
    const keep = new Set(used.current)
    setState(was => {
      const pages = was.pages.some(p => p.url === url)
        ? was.pages.map(p => (p.url === url && title !== '' ? { url, title } : p))
        : [...was.pages, { url, title }]
      return { pages: pages.filter(p => keep.has(p.url)), beside: new Map([...was.beside].filter(([, u]) => keep.has(u))).set(sessionPk, url) }
    })
  }, [sessionPk])
  const close = useCallback((): void => {
    if (sessionPk === null || shown === null) return
    closed.current.add(`${sessionPk} ${shown}`)
    setState(was => {
      const beside = new Map(was.beside)
      beside.delete(sessionPk)
      const still = new Set(beside.values())
      used.current = used.current.filter(u => still.has(u))
      return { pages: was.pages.filter(p => still.has(p.url)), beside }
    })
  }, [sessionPk, shown])
  return { pages: state.pages, shown, open, close }
}

/** A design on its way from the main window to the split view. */
const HANDED = 'cc.design.handed'
const HANDED_FOR_MS = 30_000

/** Opens the chat in the split view with its design. False when the user keeps what's there. */
export async function popOutDesign(chat: { sessionPk: number; projectDir: string }, page: { url: string; title: string }, split: SplitState | null): Promise<boolean> {
  const there = split !== null && split.open && split.panes.some(p => p !== null && 'sessionPk' in p && p.sessionPk === chat.sessionPk)
  if (!there && split !== null && split.open && split.panes.some(p => p !== null)) {
    const answer = await askInApp({
      title: 'Replace what the split view shows?', detail: ['The design opens there with this chat. The chats there now stay in the project list.'],
      buttons: [{ label: 'Cancel', kind: 'secondary' }, { label: 'Replace', kind: 'primary' }], defaultIndex: 1, cancelIndex: 0
    })
    if (answer !== 1) return false
  }
  window.localStorage.setItem(HANDED, JSON.stringify({ pk: chat.sessionPk, ...page, at: Date.now() }))
  await (there ? api.splitViewOpen(split.layout, split.panes) : api.splitViewOpen('single', [chat]))
  return true
}

/** Takes in a design handed over for this chat, as its pane opens or while it's open. */
export function useHandedDesign(sessionPk: number, enabled: boolean, open: OpenDesign): void {
  useEffect(() => {
    if (!enabled) return
    const take = (): void => {
      const raw = window.localStorage.getItem(HANDED)
      if (raw === null) return
      const d = JSON.parse(raw) as { pk: number; url: string; title: string; at: number }
      if (d.pk !== sessionPk) return
      window.localStorage.removeItem(HANDED)
      if (Date.now() - d.at < HANDED_FOR_MS && artifactLink(d.url) === d.url) open(d.url, d.title)
    }
    take()
    window.addEventListener('storage', take)
    return () => window.removeEventListener('storage', take)
  }, [sessionPk, enabled, open])
}

/** The claude.ai page beside a chat, and the ones other chats have open, out of sight. */
export function DesignPanes({ sessionPk, design, hidden = false, style, fit, onFit, onPopOut }: {
  sessionPk: number | null
  design: DesignPages
  /** Something else is where the chat would be. */
  hidden?: boolean
  style?: CSSProperties
  /** Whether Delegatto may adjust claude.ai's pages. */
  fit: AppSettings['remotePage']
  onFit: (choice: 'on' | 'off') => void
  /** Puts the chat and this in a window of their own. */
  onPopOut?: (page: Page) => void
}) {
  return design.pages.map(p => (
    <DesignPane key={p.url} page={p} away={hidden || p.url !== design.shown} style={style} fit={fit} onFit={onFit} onClose={design.close} onPopOut={onPopOut === undefined ? undefined : () => onPopOut(p)}
      onBuild={() => { if (sessionPk !== null) paneBus.emit(sessionPk, { kind: 'design', design: { url: p.url, title: p.title || 'Design' } }) }} />
  ))
}

function DesignPane({ page, away, style, fit, onFit, onBuild, onPopOut, onClose }: { page: Page; away: boolean; style?: CSSProperties; fit: AppSettings['remotePage']; onFit: (choice: 'on' | 'off') => void; onBuild: () => void; onPopOut?: () => void; onClose: () => void }) {
  const signedIn = useClaudeWebSignedIn()
  const [signingIn, setSigningIn] = useState(false)
  /** Claude.ai's own bar, wanted back for now. */
  const [bar, setBar] = useState(false)
  const view = useRef<PageHandle | null>(null)
  const title = page.title || 'Design'
  return (
    <aside className={`design-pane${away ? ' away' : ''}`} aria-label={title} aria-hidden={away} style={style}>
      <header className="design-head">
        <span className="design-name" title={title}>{title}</span>
        <button type="button" className="btn-primary remote-btn" title="Ask Claude to build this in the chat's project" onClick={onBuild}>Build this</button>
        {onPopOut !== undefined && <button type="button" className="btn-secondary remote-btn" title="Open the chat and this design in their own window" onClick={onPopOut}>Pop out</button>}
        {fit === 'on' && signedIn && <ClaudeBarButton shown={bar} onToggle={() => setBar(b => !b)} />}
        <button type="button" className="btn-secondary remote-btn" onClick={() => view.current?.reload()}>Reload</button>
        <button type="button" className="btn-secondary remote-btn" onClick={onClose}>Close</button>
      </header>
      {signedIn && fit === 'ask' && (
        <div className="remote-ask" role="region" aria-label="Fit claude.ai's page">
          <span>Let Delegatto fit claude.ai's pages in? It hides claude.ai's bar here and in Remote Sessions, and a design's own tools, with a button to bring them back. For Remote Sessions it also hides the sidebar, and checks for the sign-in notice. Change it any time in Settings &gt; Experimental.</span>
          <button type="button" className="btn-secondary remote-btn" onClick={() => onFit('off')}>Keep it as it is</button>
          <button type="button" className="btn-primary remote-btn" onClick={() => onFit('on')}>Allow</button>
        </div>
      )}
      {signedIn
        ? <ClaudePage ref={view} url={page.url} subject="design" fitCss={fit === 'on' && !bar ? DESIGN_FIT_CSS : null} />
        : (
          <div className="remote-failed">
            <div>
              <p>Showing this here needs a sign-in to claude.ai, once. Use the account Claude Code uses on this PC.</p>
              <button type="button" className="btn-primary remote-btn" onClick={() => setSigningIn(true)}>Sign in</button>
            </div>
          </div>
        )}
      {signingIn && !away && <ClaudeWebSignIn onClose={() => setSigningIn(false)} />}
    </aside>
  )
}
