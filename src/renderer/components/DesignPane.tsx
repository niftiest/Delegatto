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
  /** The project's designs while none is beside the chat, the last one opened first. */
  blades: Page[]
  open: OpenDesign
  /** Puts it away, and stops listing it until it's opened again. */
  close: () => void
  /** Puts it away for now, with its page still loaded unless `unload`. */
  collapse: (unload?: boolean) => void
}

/** What was opened beside a project's chats, and which of its designs were closed. */
interface Kept { opened: Page[]; closed: string[] }
const MAX_BLADES = 3
const MAX_KEPT = 20
const keptKey = (dirName: string): string => `cc.designs.${dirName}`
function readKept(dirName: string): Kept {
  try { return JSON.parse(window.localStorage.getItem(keptKey(dirName)) ?? '') as Kept } catch { return { opened: [], closed: [] } }
}

/** A project's designs: those opened there before, then those Claude made in its chats. */
function useKeptDesigns(project: { id: number; dirName: string } | null, enabled: boolean): { list: Page[]; opened: (page: Page) => void; closed: (url: string) => void } {
  const id = project?.id ?? null
  const dirName = project?.dirName ?? null
  const [made, setMade] = useState<{ id: number; pages: Page[] } | null>(null)
  const [, changed] = useState(0)
  useEffect(() => {
    if (id === null || !enabled) return
    let current = true
    api.projectDesigns(id).then(pages => { if (current) setMade({ id, pages }) }, () => { /* Those opened before are still listed. */ })
    return () => { current = false }
  }, [id, enabled])
  useEffect(() => {
    // The other window opened or closed one.
    const onStorage = (e: StorageEvent): void => { if (dirName !== null && e.key === keptKey(dirName)) changed(n => n + 1) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [dirName])
  const save = useCallback((change: (was: Kept) => Kept): void => {
    if (dirName === null) return
    window.localStorage.setItem(keptKey(dirName), JSON.stringify(change(readKept(dirName))))
    changed(n => n + 1)
  }, [dirName])
  const opened = useCallback((page: Page): void => save(was => ({
    opened: [{ url: page.url, title: page.title || (was.opened.find(p => p.url === page.url)?.title ?? '') }, ...was.opened.filter(p => p.url !== page.url)].slice(0, MAX_BLADES),
    closed: was.closed.filter(u => u !== page.url)
  })), [save])
  const closed = useCallback((url: string): void => save(was => ({ opened: was.opened.filter(p => p.url !== url), closed: [url, ...was.closed.filter(u => u !== url)].slice(0, MAX_KEPT) })), [save])
  const kept = enabled && dirName !== null ? readKept(dirName) : { opened: [], closed: [] }
  const found = enabled && made !== null && made.id === id ? made.pages : []
  const list = [
    ...kept.opened.map(p => (p.title !== '' ? p : found.find(f => f.url === p.url) ?? p)),
    ...found.filter(f => !kept.closed.includes(f.url) && !kept.opened.some(p => p.url === f.url))
  ].slice(0, MAX_BLADES)
  return { list, opened, closed }
}

/** The page beside each chat, for as long as the window is open. */
export function useDesignPages(sessionPk: number | null, project: { id: number; dirName: string } | null, enabled: boolean): DesignPages {
  const [state, setState] = useState<{ pages: Page[]; beside: ReadonlyMap<number, string> }>({ pages: [], beside: new Map() })
  const { list, opened, closed: noteClosed } = useKeptDesigns(project, enabled)
  const used = useRef<string[]>([])
  /** Put away by hand, so Claude updating one doesn't bring it back. */
  const putAway = useRef(new Set<string>())
  useEffect(() => { if (!enabled) { used.current = []; putAway.current.clear(); setState({ pages: [], beside: new Map() }) } }, [enabled])
  const shown = enabled && sessionPk !== null ? state.beside.get(sessionPk) ?? null : null
  const open = useCallback<OpenDesign>((url, title, auto = false) => {
    if (sessionPk === null) return
    const key = `${sessionPk} ${url}`
    if (auto && putAway.current.has(key)) return
    putAway.current.delete(key)
    if (!auto) bringPageBack(url)
    opened({ url, title })
    used.current = [url, ...used.current.filter(u => u !== url)].slice(0, MAX_PAGES)
    const keep = new Set(used.current)
    setState(was => {
      const pages = was.pages.some(p => p.url === url)
        ? was.pages.map(p => (p.url === url && title !== '' ? { url, title } : p))
        : [...was.pages, { url, title }]
      return { pages: pages.filter(p => keep.has(p.url)), beside: new Map([...was.beside].filter(([, u]) => keep.has(u))).set(sessionPk, url) }
    })
  }, [sessionPk, opened])
  const away = useCallback((unload: boolean): void => {
    if (sessionPk === null || shown === null) return
    putAway.current.add(`${sessionPk} ${shown}`)
    setState(was => {
      const beside = new Map(was.beside)
      beside.delete(sessionPk)
      if (!unload || [...beside.values()].includes(shown)) return { pages: was.pages, beside }
      used.current = used.current.filter(u => u !== shown)
      return { pages: was.pages.filter(p => p.url !== shown), beside }
    })
  }, [sessionPk, shown])
  const collapse = useCallback((unload = false): void => away(unload), [away])
  const close = useCallback((): void => { away(true); if (shown !== null) noteClosed(shown) }, [away, shown, noteClosed])
  return { pages: state.pages, shown, blades: shown === null && sessionPk !== null ? list : [], open, close, collapse }
}

/** The project's designs, collapsed, beside the Files strip. A split pane has a button in its header for it. */
export function DesignStrip({ design }: { design: DesignPages }) {
  const first = design.blades[0]
  if (first === undefined) return null
  const name = (p: Page): string => p.title || 'design'
  return (
    <aside className="crail-collapsed side-strip" aria-label="Design (collapsed)">
      <button type="button" className="crail-strip-expand" title="Expand the design" aria-label="Expand the design" onClick={() => design.open(first.url, first.title)}>«</button>
      <div className="crail-strip-div" />
      {design.blades.map(p => (
        <button key={p.url} type="button" className="side-strip-name design-strip-name" title={`Open ${name(p)}`} aria-label={`Open ${name(p)}`} onClick={() => design.open(p.url, p.title)}>{p.title === '' ? 'Design' : `Design: ${p.title}`}</button>
      ))}
    </aside>
  )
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
    <DesignPane key={p.url} page={p} away={hidden || p.url !== design.shown} style={style} fit={fit} onFit={onFit} onClose={design.close} onCollapse={() => design.collapse()} onPopOut={onPopOut === undefined ? undefined : () => onPopOut(p)}
      onBuild={() => { if (sessionPk !== null) paneBus.emit(sessionPk, { kind: 'design', design: { url: p.url, title: p.title || 'Design' } }) }} />
  ))
}

function DesignPane({ page, away, style, fit, onFit, onBuild, onPopOut, onCollapse, onClose }: { page: Page; away: boolean; style?: CSSProperties; fit: AppSettings['remotePage']; onFit: (choice: 'on' | 'off') => void; onBuild: () => void; onPopOut?: () => void; onCollapse: () => void; onClose: () => void }) {
  const signedIn = useClaudeWebSignedIn()
  const [signingIn, setSigningIn] = useState(false)
  /** Claude.ai's own bar, wanted back for now. */
  const [bar, setBar] = useState(false)
  const view = useRef<PageHandle | null>(null)
  const title = page.title || 'Design'
  return (
    <aside className={`design-pane${away ? ' away' : ''}`} aria-label={title} aria-hidden={away} style={style}>
      <header className="design-head">
        <button type="button" className="design-collapse" title="Collapse the design" aria-label="Collapse the design" onClick={onCollapse}>»</button>
        <span className="design-name" title={title}>{title}</span>
        <button type="button" className="btn-primary remote-btn" title="Ask Claude to build this in the chat's project" onClick={onBuild}>Build this</button>
        {onPopOut !== undefined && <button type="button" className="btn-secondary remote-btn" title="Open the chat and this design in their own window" onClick={onPopOut}>Pop out</button>}
        {fit === 'on' && signedIn && <ClaudeBarButton shown={bar} onToggle={() => setBar(b => !b)} />}
        <button type="button" className="btn-secondary remote-btn" onClick={() => view.current?.reload()}>Reload</button>
        <button type="button" className="btn-secondary remote-btn" title="Close it and take it off the side. Its link in the chat opens it again." onClick={onClose}>Close</button>
      </header>
      {signedIn && fit === 'ask' && (
        <div className="remote-ask" role="region" aria-label="Fit claude.ai's page">
          <span>Let Delegatto fit claude.ai's pages in? It hides claude.ai's bar here and in Remote Sessions, and a design's own tools, with a button to bring them back, and gives them your theme's background. For Remote Sessions it also hides the sidebar, and checks for the sign-in notice. Change it any time in Settings &gt; Experimental.</span>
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
