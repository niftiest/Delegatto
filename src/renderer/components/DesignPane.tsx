import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties } from 'react'
import { api } from '../api'
import { paneBus } from '../pane-bus'
import { artifactLink } from '../../shared/designs'
import { ClaudePage, ClaudeWebSignIn, useClaudeWebSignedIn, type PageHandle } from './RemoteChats'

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

/** The claude.ai page beside a chat, and the ones other chats have open, out of sight. */
export function DesignPanes({ sessionPk, design, hidden = false, style }: {
  sessionPk: number | null
  design: DesignPages
  /** Something else is where the chat would be. */
  hidden?: boolean
  style?: CSSProperties
}) {
  return design.pages.map(p => (
    <DesignPane key={p.url} page={p} away={hidden || p.url !== design.shown} style={style} onClose={design.close}
      onBuild={() => { if (sessionPk !== null) paneBus.emit(sessionPk, { kind: 'design', design: { url: p.url, title: p.title || 'Design' } }) }} />
  ))
}

function DesignPane({ page, away, style, onBuild, onClose }: { page: Page; away: boolean; style?: CSSProperties; onBuild: () => void; onClose: () => void }) {
  const signedIn = useClaudeWebSignedIn()
  const [signingIn, setSigningIn] = useState(false)
  const view = useRef<PageHandle | null>(null)
  const title = page.title || 'Design'
  return (
    <aside className={`design-pane${away ? ' away' : ''}`} aria-label={title} aria-hidden={away} style={style}>
      <header className="design-head">
        <span className="design-name" title={title}>{title}</span>
        <button type="button" className="btn-primary remote-btn" title="Ask Claude to build this in the chat's project" onClick={onBuild}>Build this</button>
        <button type="button" className="btn-secondary remote-btn" onClick={() => view.current?.reload()}>Reload</button>
        <button type="button" className="btn-secondary remote-btn" onClick={onClose}>Close</button>
      </header>
      {signedIn
        ? <ClaudePage ref={view} url={page.url} />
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
