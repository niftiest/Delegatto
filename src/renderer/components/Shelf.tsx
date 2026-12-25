import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

/** Screens of chat kept drawn above and below the view, so ordinary scrolling never catches up. */
const SCREENS_DRAWN = 2

/** How many are drawn at a time to be measured again, and how long the chat's size has to
 *  have settled first. */
const REMEASURE_BATCH = 15
const REMEASURE_AFTER_MS = 400

type ShelfState = { height: string | null; contents: string; shown: boolean }

/** Watches which parts of one chat are near the view, and remembers what a part that isn't
 *  drawn would otherwise lose: its height, and which cards in it the reader opened. */
export class Shelves {
  readonly states = new Map<string, ShelfState>()
  readonly cards = new Map<string, boolean>()
  private observer: IntersectionObserver | null = null
  private readonly onNear = new Map<Element, (near: boolean) => void>()
  /** Makes a change with the reader's place in the chat held where it is. The chat sets it. */
  holdPlace: (change: () => void) => void = change => change()
  private remeasuring: ReturnType<typeof setTimeout> | null = null
  constructor(private readonly root: () => HTMLElement | null) {}

  watch(el: Element, onNear: (near: boolean) => void): () => void {
    const root = this.root()
    if (root === null || typeof IntersectionObserver === 'undefined') return () => {}
    this.observer ??= new IntersectionObserver(entries => {
      if (root.clientHeight === 0) return // the chat itself is hidden, behind a search
      // Before the next frame, so a part coming near is there as soon as it can be.
      this.holdPlace(() => flushSync(() => { for (const e of entries) this.onNear.get(e.target)?.(e.isIntersecting) }))
    }, { root, rootMargin: `${SCREENS_DRAWN * 100}% 0px` })
    this.onNear.set(el, onNear)
    this.observer.observe(el)
    return () => {
      this.onNear.delete(el)
      this.observer?.unobserve(el)
      if (this.onNear.size === 0) { this.observer?.disconnect(); this.observer = null; this.stopRemeasuring() }
    }
  }

  /** The chat's width, text size or theme changed, so the heights kept for what isn't drawn
   *  are out of date. Draws each for a moment to measure it, a few at a time, nearest the
   *  end first since that's where most reading is. */
  remeasure(): void {
    this.stopRemeasuring()
    let left: Element[] | null = null
    const step = (): void => {
      left ??= [...this.onNear.keys()].filter(el => el.childElementCount === 0)
      const batch = left.splice(-REMEASURE_BATCH).filter(el => this.onNear.has(el) && el.childElementCount === 0)
      this.holdPlace(() => flushSync(() => { for (const el of batch) this.onNear.get(el)!(true) }))
      // Watching it afresh reports it far from the view again, which measures and empties it.
      for (const el of batch) { this.observer?.unobserve(el); this.observer?.observe(el) }
      this.remeasuring = left.length > 0 ? setTimeout(step, 60) : null
    }
    this.remeasuring = setTimeout(step, REMEASURE_AFTER_MS)
  }

  private stopRemeasuring(): void {
    if (this.remeasuring !== null) clearTimeout(this.remeasuring)
    this.remeasuring = null
  }
}

export const ShelvesContext = createContext<Shelves | null>(null)

/** The reader is using it: selecting text across it, or typing in it. */
function inUse(el: HTMLElement): boolean {
  if (el.contains(document.activeElement)) return true
  const selection = window.getSelection()
  return selection !== null && !selection.isCollapsed && selection.containsNode(el, true)
}

/** A stretch of the chat that is only drawn while it's near the view. Further away, an empty
 *  box of exactly its height stands in for it, so the scrollbar and everything around it
 *  stay as they are while a long chat costs no more to show than a short one. */
export function Shelf({ id, contents, wanted = false, children }: {
  /** The same for the same stretch, whatever is added before or after it. */
  id: string
  /** Changes when something that decides the height does, so it's drawn and measured again. */
  contents: string
  /** The chat is about to go to a message in here. */
  wanted?: boolean
  children: () => ReactNode
}) {
  const shelves = useContext(ShelvesContext)
  const box = useRef<HTMLDivElement>(null)
  const known = shelves?.states.get(id)
  const [near, setNear] = useState(known?.shown ?? true)
  const measured = known !== undefined && known.height !== null && known.contents === contents
  const shown = near || wanted || !measured

  useLayoutEffect(() => {
    if (shown) shelves?.states.set(id, { height: measured ? known.height : null, contents, shown: true })
    // Drawn to be measured or gone to: from here on, only being far from the view empties it.
    if (shown && !near) setNear(true)
  })
  useEffect(() => {
    const el = box.current
    if (el === null || shelves === null) return
    return shelves.watch(el, isNear => {
      if (isNear) { setNear(true); return }
      // Already an empty box: it has the height it was given, and nothing to measure.
      if (el.childElementCount === 0 || inUse(el)) return
      // As laid out, in its own pixels whatever the chat's zoom, and to the fraction.
      const height = getComputedStyle(el).height
      if (!height.endsWith('px')) return
      shelves.states.set(id, { height, contents, shown: false })
      setNear(false)
    })
  }, [shelves, id, contents])

  return <div ref={box} className="shelf" style={shown ? undefined : { height: known!.height! }}>{shown && children()}</div>
}

/** Whether a part of the chat starts a new shelf. Going by its key rather than by counting
 *  keeps the shelves the same when older messages arrive above them. */
export function startsShelf(key: string): boolean {
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0
  return hash % 8 === 0
}
