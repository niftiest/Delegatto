import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ShelvesContext } from './Shelf'

/** A `<details>` whose contents exist only while it's open. A long chat holds hundreds of
 *  closed cards, and their diffs and colored code would otherwise all sit in memory. */
export function LazyDetails({ id, className, defaultOpen = false, summary, summaryClass, children }: {
  /** Names it within its chat, which remembers whether it's open while it isn't drawn. */
  id: string
  className?: string
  defaultOpen?: boolean
  summary: ReactNode
  summaryClass?: string
  children: () => ReactNode
}) {
  const cards = useContext(ShelvesContext)?.cards
  const [open, setOpen] = useState(cards?.get(id) ?? defaultOpen)
  const [built, setBuilt] = useState(open)
  const lastDefault = useRef(defaultOpen)
  useEffect(() => { // the setting changed: it applies to every card
    if (lastDefault.current === defaultOpen) return
    lastDefault.current = defaultOpen
    setOpen(defaultOpen)
  }, [defaultOpen])
  return (
    <details className={className} open={open} onToggle={e => {
      const now = e.currentTarget.open
      setOpen(now); setBuilt(now)
      if (now === defaultOpen) cards?.delete(id); else cards?.set(id, now)
    }}>
      {/* The click comes before the browser opens it, so it never opens empty. */}
      <summary className={summaryClass} onClick={() => setBuilt(true)}>{summary}</summary>
      {(built || open) && children()}
    </details>
  )
}
