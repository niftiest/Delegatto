import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Design } from '../../shared/designs'

/** The designs on the user's claude.ai account, to put one in the message. */
export function DesignPicker({ onPick, onOpen }: {
  onPick: (design: Design) => void
  /** Shows it beside the chat, where there's room for that. */
  onOpen?: (design: Design) => void
}) {
  const [list, setList] = useState<Design[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [looking, setLooking] = useState(true)
  const [query, setQuery] = useState('')
  const look = (refresh: boolean): void => {
    setLooking(true); setError(null)
    void api.designs(refresh).then(r => { if (r.ok) setList(r.value); else setError(r.error) })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLooking(false))
  }
  useEffect(() => { look(false) }, [])
  const found = (list ?? []).filter(d => d.title.toLowerCase().includes(query.trim().toLowerCase()))
  const group = (title: string, rows: Design[]) => rows.length > 0 && (
    <div className="design-list-group">
      <div className="design-list-title">{title}</div>
      {rows.map(d => (
        <div key={d.url} className="design-line">
        <button type="button" className="design-row" title="Put it in the message" onClick={() => onPick(d)}>
          <span className="design-row-name">{d.title}</span>
          {d.updatedAt !== '' && <span className="nav-sub">{new Date(d.updatedAt).toLocaleDateString()}</span>}
        </button>
        {onOpen !== undefined && <button type="button" className="btn-link design-open" aria-label={`Open ${d.title}`} title="Open beside the chat" onClick={() => onOpen(d)}>Open</button>}
        </div>
      ))}
    </div>
  )
  return (
    <>
      <input type="search" className="field-input" autoFocus placeholder="Search your designs" aria-label="Search your designs" value={query} onChange={e => setQuery(e.target.value)} />
      <div className="design-list" aria-busy={looking}>
        {looking && <div className="settings-note" role="status">Looking for your designs…</div>}
        {error !== null && <div className="cc-err" role="alert">{error}</div>}
        {!looking && error === null && list?.length === 0 && <div className="settings-note">No designs yet. Make one on claude.ai, or type /design and what you want.</div>}
        {!looking && list !== null && list.length > 0 && found.length === 0 && <div className="settings-note">No designs match.</div>}
        {!looking && group('Designs', found.filter(d => d.design))}
        {!looking && group('Other pages', found.filter(d => !d.design))}
      </div>
      <div className="env-foot">
        <span className="settings-note">From your claude.ai account. Looking uses a very small Haiku request.</span>
        <button type="button" className="btn-secondary" disabled={looking} onClick={() => look(true)}>Refresh</button>
      </div>
    </>
  )
}
