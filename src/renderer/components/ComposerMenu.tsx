import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { ClaudeCommand, ClaudeInfo } from '../../shared/claude-info-types'

/** What Claude Code has for this folder (commands and agents), fetched each time `active`
 *  turns true (never just for opening a chat: with no answer kept, a process has to start to
 *  ask). Main keeps the answer, and a running chat's own list replaces it, so asking again
 *  is cheap and picks up skills and plugins added since. */
export function useClaudeInfo(active: boolean, cwd: string | null): ClaudeInfo | 'loading' | 'failed' {
  const [info, setInfo] = useState<ClaudeInfo | 'loading' | 'failed'>('loading')
  useEffect(() => {
    if (!active) return
    let alive = true
    void api.claudeInfo(cwd).then(r => { if (alive) setInfo(i => r.ok ? r.info : i === 'loading' ? 'failed' : i) }).catch(() => { if (alive) setInfo(i => i === 'loading' ? 'failed' : i) })
    return () => { alive = false }
  }, [active, cwd])
  return info
}

/** A folder's skills and commands, fetched once `active` is true and again for another
 *  folder. Null until they arrive, or if asking failed. */
export function useCommandList(active: boolean, cwd: string | null): ClaudeCommand[] | null {
  const [got, setGot] = useState<{ cwd: string | null; commands: ClaudeCommand[] | null } | null>(null)
  const have = got !== null && got.cwd === cwd
  useEffect(() => {
    if (!active || have) return
    let alive = true
    void api.claudeInfo(cwd)
      .then(r => { if (alive) setGot({ cwd, commands: r.ok ? r.info.commands : null }) })
      .catch(() => { if (alive) setGot({ cwd, commands: null }) })
    return () => { alive = false }
  }, [active, cwd, have])
  return have ? got.commands : null
}

/** The project's paths, fetched the first time `active` is true. */
export function useProjectFiles(active: boolean, cwd: string | null): string[] | null {
  const [files, setFiles] = useState<string[] | null>(null)
  const asked = useRef(false)
  useEffect(() => {
    if (!active || asked.current) return
    asked.current = true
    void api.listProjectFiles(cwd).then(setFiles).catch(() => setFiles([]))
  }, [active, cwd])
  return files
}

export type MenuItem = { key: string; primary: string; secondary: string; tag: string | null }

/** The list above the composer. Picks on mousedown so the textarea keeps focus. */
export function CompletionMenu({ label, items, selected, note, onPick, onHover }: {
  label: string
  items: MenuItem[]
  selected: number
  /** Shown in place of the list while there's nothing to pick yet. */
  note: string | null
  onPick: (index: number) => void
  onHover: (index: number) => void
}) {
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    listRef.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <div className="composer-menu" role="listbox" aria-label={label}>
      {note !== null
        ? <div className="composer-menu-note">{note}</div>
        : <ul ref={listRef}>
            {items.map((item, i) => (
              <li key={item.key} role="option" aria-selected={i === selected}
                className={`composer-menu-item${i === selected ? ' selected' : ''}`}
                onMouseEnter={() => onHover(i)}
                onMouseDown={e => { e.preventDefault(); onPick(i) }}>
                <span className="composer-menu-name">{item.primary}</span>
                {item.tag !== null && <span className="composer-menu-tag">{item.tag}</span>}
                <span className="composer-menu-desc">{item.secondary}</span>
              </li>
            ))}
          </ul>}
    </div>
  )
}
