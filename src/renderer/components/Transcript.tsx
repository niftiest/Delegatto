import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, useState, useSyncExternalStore } from 'react'
import { rememberMessageTexts } from '../message-text'
import type { RenderItem } from '../../shared/types'
import type { PermissionRequest } from '../../shared/engine-types'
import type { ChannelIcon } from '../../shared/shell-types'
import { ClaudeAvatar } from './ClaudeAvatar'
import { ToolCard } from './ToolCard'
import { LazyDetails } from './LazyDetails'
import { Shelf, Shelves, ShelvesContext, startsShelf } from './Shelf'
import { ChatImage } from './ChatImage'
import { Markdown, UserText } from './Markdown'
import type { ClaudeCommand } from '../../shared/claude-info-types'
import { PermissionCard } from './PermissionCard'
import { parseQuestions } from '../question-form'
import type { Elicitation, ElicitationAnswer } from '../../shared/engine-types'
import { ElicitationCard, QuestionCard } from './QuestionCard'
import { PlanApprovalCard } from './PlanApprovalCard'
import { groupToolRuns, toolRunSummary, thoughtRuns, thoughtsLabel, stableItemKeys, groupIntoTurns, hideAnsweredCommands,userMessageParts, shouldScrollToBottom, followAfterScroll, resumableInterrupt, scrollAnchor, anchorDrift, type ScrollAnchor, isPlanApproval, isQuestion, formatStamp, localDayKey, dayDividerLabel, type LivePreview, toolImagesForTexts } from '../lib'
import { PinBadge, PinnedMessages } from './PinBadge'
import { hideClearedLimitNotices, limitCleared } from '../usage-limit'

const NO_PINS: ReadonlySet<string> = new Set()
const INITIALS: ChannelIcon = { kind: 'initials' }

type ResolvePermission = (id: string, decision: 'allow' | 'allow_always' | 'allow_folder' | 'allow_auto' | 'deny', editedInput?: unknown, denyMessage?: string) => void

/** How long the view stays on a message it just went to, unless the reader moves it. */
const JUMP_HOLD_MS = 1200

/** How long after clicking a card's header a change of height is put down to that card. */
const CARD_OPEN_MS = 400
/** How long the chat can go on moving after the reader turns the wheel or presses a key. */
const INPUT_MS = 500
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Tab'])
/** How far above the end the reader has to be before the jump button shows. */
const JUMP_BUTTON_GAP = 200

/** What a `!` command printed, folded to one line until it's opened: in the chat it's a
 *  record of what ran, and a long one would bury the conversation. */
function ShellOutput({ uuid, text }: { uuid: string; text: string }) {
  const lines = text.split('\n')
  const first = lines.find(l => l.trim() !== '')?.trim() ?? ''
  return (
    <div className="bubble-claude shell-output-card" data-msg={uuid}>
      <PinBadge uuid={uuid} />
      <LazyDetails id={`shell:${uuid}`} summaryClass="shell-output-summary" summary={<>
        <span className="shell-output-label">Output · {lines.length === 1 ? '1 line' : `${lines.length.toLocaleString('en-US')} lines`}</span>
        <span className="shell-output-preview">{first}</span>
      </>}>
        {() => <pre className="shell-output">{text}</pre>}
      </LazyDetails>
    </div>
  )
}

export function Transcript({ pendingToolIds, groupToolCalls = true, items: allItems, hasMore, loadingOlder, loading, onReachTop, permissionRequests, onResolvePermission, elicitations = [], onAnswerElicitation, onOpenLink, livePreview, liveThinking = null, sending = false, savedTextOnly = false, showToolCalls = true, showThinking = true, onAtBottomChange, fileMissing = false, claudeIcon = INITIALS, scrollToBottomSignal, thinkingExpanded = false, toolCardsExpanded = false, jumpTo = null, onJumped, pinnedUuids = NO_PINS, onResume, commands = null }: {
  items: RenderItem[]
  hasMore: boolean
  loadingOlder: boolean
  /** True while the very first page of this session is still in flight. Lets
   *  us tell "nothing has loaded yet" apart from "this session is genuinely
   *  empty" instead of flashing an incorrect empty state on a slow IPC round trip. */
  loading: boolean
  onReachTop: () => void
  /** Pending permission/plan-approval requests for the open session (Plan 2
   *  Task 9), rendered inline after the messages — they block the turn. */
  permissionRequests?: PermissionRequest[]
  onResolvePermission?: ResolvePermission
  /** Transient "assistant is typing" preview (Plan 2 Task 10) accumulated from
   *  live engine:event deltas, rendered after the messages while a turn streams. */
  /** What MCP servers are asking the user. */
  elicitations?: Elicitation[]
  onAnswerElicitation?: (requestId: string, answer: ElicitationAnswer) => void
  onOpenLink?: (url: string) => void
  livePreview?: LivePreview | null
  /** Claude's thinking so far, while it's still thinking. */
  liveThinking?: string | null
  /** A message of the user's is on its way and isn't in `items` yet. */
  sending?: boolean
  /** The transcript has gone, and this is the text the catalog saved of it. */
  savedTextOnly?: boolean
  /** When false, tool-call cards are dropped from the transcript (Appearance
   *  setting "Show tool calls") -- for readers who only want the conversation. */
  showToolCalls?: boolean
  /** Claude's thoughts in the chat. Hidden here, like tool calls, so turning them back on needs no reload. */
  showThinking?: boolean
  /** Collapse each run of tool calls and thoughts into one line. */
  groupToolCalls?: boolean
  /** Reports whether the view is pinned near the bottom (following live) vs
   *  scrolled up (reading history). App uses this to skip the disruptive
   *  background-sync reload while the user is reading older messages. */
  onAtBottomChange?: (atBottom: boolean) => void
  /** The session's transcript file was removed from disk (Claude Code's
   *  cleanupPeriodDays) though the catalog still has it -- show an archived
   *  message instead of the misleading "no messages". */
  fileMissing?: boolean
  /** App-wide avatar for Claude's turns (Settings → Appearance). */
  claudeIcon?: ChannelIcon
  /** Changes (any new value) request an imperative jump to the absolute bottom
   *  -- App bumps it when the user sends a message so the view catches up even
   *  if they were scrolled up reading history. */
  scrollToBottomSignal?: number
  /** Thinking blocks / tool cards start open (Settings → Appearance). */
  thinkingExpanded?: boolean
  toolCardsExpanded?: boolean
  /** Tool calls in the running turn still waiting for a result. */
  pendingToolIds?: ReadonlySet<string>
  /** A message to scroll to and flash, once it's among `items`. */
  jumpTo?: string | null
  onJumped?: () => void
  /** The chat's pinned messages: each gets a small pin at its top right. */
  pinnedUuids?: ReadonlySet<string>
  /** Set while Claude can be asked to carry on after an interrupt: the latest one gets a Resume button. */
  onResume?: () => void
  /** The folder's skills and commands, so a sent message can show the ones it names as chips. */
  commands?: ClaudeCommand[] | null
}) {
  const pending = permissionRequests ?? []
  const preview = livePreview ?? null
  // Filter tool cards out here (not upstream) so the durable render model is
  // untouched and toggling the setting re-shows them without a reload.
  const limitClearedAt = useSyncExternalStore(limitCleared.subscribe, limitCleared.get)
  const items = useMemo(() => {
    const shown = hideClearedLimitNotices(hideAnsweredCommands(allItems), limitClearedAt)
    return showToolCalls && showThinking ? shown : shown.filter(it => (showToolCalls || it.kind !== 'tool') && (showThinking || it.kind !== 'thinking'))
  }, [allItems, showToolCalls, showThinking, limitClearedAt])
  // Worked out before tool cards are filtered out, so a hidden tool's screenshot still shows.
  const toolImages = useMemo(() => toolImagesForTexts(allItems), [allItems])
  // The interrupt that can be resumed. Once pressed, its button goes at once, before the
  // note Claude Code saves arrives as a "Resumed" marker.
  const [resumedFrom, setResumedFrom] = useState<string | null>(null)
  const resumable = useMemo(() => resumableInterrupt(allItems), [allItems])
  const resumeAt = onResume !== undefined && resumable !== resumedFrom ? resumable : null
  // For the right-click menu's Copy Message.
  useMemo(() => rememberMessageTexts(allItems), [allItems])
  const parentRef = useRef<HTMLDivElement>(null)
  const [shelves] = useState(() => new Shelves(() => parentRef.current))
  // Stable React keys so a loadOlder prepend reconciles the existing message
  // DOM in place (no remount), which is what keeps the scroll-preservation
  // below correct. A single message uuid can emit several RenderItems (a text
  // item + a tool item from one turn), so uuid alone isn't unique;
  // stableItemKeys appends a per-uuid run counter that survives a prepend.
  const itemKeys = useMemo(() => stableItemKeys(items), [items])
  // Group the flat list into user/Claude turns so the transcript reads as a
  // back-and-forth; keys still come from itemKeys[startIndex + i] so a
  // loadOlder prepend reconciles in place (scroll preservation below relies on it).
  const turns = useMemo(() => groupIntoTurns(items), [items])

  // Day dividers: the label to render *before* each turn, or null
  // if that turn is on the same local day as the previous dated turn. Turns with
  // no timestamp (e.g. a tool-only turn) inherit the running day and never force
  // a divider, so a dateless turn between two same-day turns doesn't split them.
  const dividers = useMemo(() => {
    let prevKey: number | null = null
    return turns.map(turn => {
      const first = firstTs(turn.items)
      const key = localDayKey(first)
      if (key === null || key === prevKey) return null
      prevKey = key
      return dayDividerLabel(first)
    })
  }, [turns])

  // Chat scroll behaviour (no virtualizer: every message has its place in the
  // column, and a Shelf empties the ones far from the view, so a plain flowing column scrolls as one, which is
  // exactly what a chat wants; a virtualizer boxed each message into its own
  // scroll region). This component is remounted (key={session.id} in App) on
  // every session switch, so neither ref carries stale geometry across sessions.
  // Following the end of the chat, or reading further up. Only scrolling changes this:
  // content growing below doesn't, however far it grows, so a message taller than the
  // gap can't make the chat look as if the reader left.
  const BOTTOM_MARGIN = 80
  const following = useRef(true)
  const lastScrollTop = useRef(0)
  const contentRef = useRef<HTMLDivElement>(null)
  const openedCardAt = useRef(0)
  const [showJump, setShowJump] = useState(false)
  const gapBelow = (el: HTMLElement): number => el.scrollHeight - el.scrollTop - el.clientHeight
  const reportAtBottom = (): void => {
    onAtBottomChange?.(following.current)
    const el = parentRef.current
    setShowJump(el !== null && !following.current && gapBelow(el) > JUMP_BUTTON_GAP)
  }
  const jumpToEnd = (): void => {
    const el = parentRef.current
    if (el === null) return
    releaseJump()
    following.current = true
    el.scrollTop = el.scrollHeight
    reportAtBottom()
  }

  const scrolledToBottom = useRef(false)

  // Reading further up, the message at the top of the view stays exactly where it is,
  // whatever changes above it: an older page arriving, a day divider or the "scroll up"
  // row going away, two turns joining into one, or a picture above decoding late. The
  // chat's height alone can't tell those apart, so hold on to a message instead.
  // (The browser's own scroll anchoring is off for the chat, so the two don't add up.)
  const anchor = useRef<{ at: ScrollAnchor; node: HTMLElement } | null>(null)
  const recordAnchor = (): void => {
    const el = parentRef.current
    if (el === null) return
    let picked: HTMLElement | null = null
    function* boxes() {
      for (const node of el!.querySelectorAll<HTMLElement>('[data-msg]')) {
        picked = node
        const r = node.getBoundingClientRect()
        yield { msg: node.dataset.msg ?? '', top: r.top, bottom: r.bottom }
      }
    }
    const at = scrollAnchor(boxes(), el.getBoundingClientRect().top)
    anchor.current = at === null || picked === null ? null : { at, node: picked }
  }
  const restoreAnchor = (): void => {
    const el = parentRef.current
    const a = anchor.current
    if (el === null || a === null) return
    // A turn that joined the one above it is drawn afresh, so look the message up again.
    const node = a.node.isConnected ? a.node : el.querySelector<HTMLElement>(`[data-msg="${CSS.escape(a.at.msg)}"]`)
    if (node === null) return
    const move = anchorDrift(a.at, node.getBoundingClientRect().top - el.getBoundingClientRect().top)
    if (move !== 0) {
      el.scrollTop += move
      lastScrollTop.current = el.scrollTop
    }
    anchor.current = { at: a.at, node }
  }

  // Noted right before the change, not at the last scroll: the reader may have moved since.
  // Until they do, the same place holds for every change, or rounding would add up.
  const heldPlace = useRef<{ top: number; anchor: typeof anchor.current } | null>(null)
  shelves.holdPlace = change => {
    const el = parentRef.current
    const held = el !== null && scrolledToBottom.current && !holdingJump()
    if (held && !following.current) {
      if (heldPlace.current?.top === el.scrollTop) anchor.current = heldPlace.current.anchor
      else recordAnchor()
    }
    change()
    if (!held) return
    if (following.current) el.scrollTop = el.scrollHeight
    else {
      restoreAnchor()
      // Dropped into a stretch that wasn't drawn yet, the first message found was one further
      // down. Now that it's drawn, hold on to what the reader is looking at.
      const offScreen = anchor.current !== null && anchor.current.at.offset >= el.clientHeight
      if (offScreen) recordAnchor()
      heldPlace.current = { top: el.scrollTop, anchor: anchor.current }
    }
  }

  useLayoutEffect(() => {
    const el = parentRef.current
    if (el === null) return
    if (shouldScrollToBottom(scrolledToBottom.current, items.length)) {
      // First non-empty render of this session: land on the newest message.
      el.scrollTop = el.scrollHeight
      scrolledToBottom.current = true
      following.current = true
    } else if (following.current) {
      if (!holdingJump()) el.scrollTop = el.scrollHeight
    } else if (!holdingJump()) {
      restoreAnchor()
    }
    reportAtBottom()
  }, [items])

  // The height a message ends up with often isn't known when it's added: a picture
  // has none until it decodes, and text reflows as fonts and highlighting land. So
  // follow the height itself, as well as the chat's own box getting shorter when the
  // composer grows. This runs before the frame is painted, so nothing shows cut off.
  const hasStream = items.length > 0 || pending.length > 0 || elicitations.length > 0 || preview !== null || liveThinking !== null || sending
  useEffect(() => {
    const el = parentRef.current
    const content = contentRef.current
    if (el === null || content === null) return
    const observer = new ResizeObserver(() => {
      if (el.clientHeight === 0) return
      if (holdingJump()) { reportAtBottom(); return }
      const openedCard = Date.now() - openedCardAt.current < CARD_OPEN_MS
      if (!following.current) {
        // Something above changed height. A card the reader just opened grows from where
        // they clicked, so it moves nothing they're reading; anything else is held still.
        if (openedCard) { recordAnchor(); heldPlace.current = null }
        else restoreAnchor()
        reportAtBottom()
        return
      }
      // Opening a card to read it stays put, rather than scrolling its top out of view.
      if (openedCard) {
        following.current = gapBelow(el) < BOTTOM_MARGIN
        reportAtBottom()
        return
      }
      el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    observer.observe(content)
    return () => observer.disconnect()
  }, [hasStream])

  // Whatever changes how tall messages are makes the heights kept for the ones not drawn stale.
  useEffect(() => {
    const content = contentRef.current
    if (content === null) return
    const look = (): string => {
      const { theme, density } = document.documentElement.dataset
      return `${getComputedStyle(content).width}|${getComputedStyle(content).fontFamily}|${theme}|${density}`
    }
    let last = look()
    const check = (): void => {
      if (parentRef.current?.clientHeight === 0) return // hidden behind a search
      const now = look()
      if (now !== last) { last = now; shelves.remeasure() }
    }
    const width = new ResizeObserver(check)
    width.observe(content)
    const theme = new MutationObserver(check)
    theme.observe(document.documentElement, { attributes: true })
    return () => { width.disconnect(); theme.disconnect() }
  }, [hasStream, shelves])

  // If a page renders shorter than the viewport, the container never becomes
  // scrollable and the user can't scroll-to-top to pull the next page — so
  // pull it proactively until content fills the viewport or hasMore is false.
  useLayoutEffect(() => {
    const el = parentRef.current
    if (el === null || loadingOlder || !hasMore || holdingJump()) return
    if (el.scrollHeight <= el.clientHeight) onReachTop()
  }, [items, hasMore, loadingOlder, onReachTop])

  // The browser moves the chat up by itself when its end gets shorter: Claude's thinking
  // or typing going away, or the message box changing size. A reply arriving before that
  // is reported here makes it look like a reader who scrolled up. So a move up is only
  // theirs if they did something, or if nothing changed size since the last one.
  const lastInput = useRef(0)
  const holdingMouse = useRef(false)
  const lastSize = useRef('')
  const noteInput = (): void => { lastInput.current = Date.now() }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (SCROLL_KEYS.has(e.key)) noteInput() }
    // Letting go of the scrollbar isn't reported, so the next move without a button says so.
    const onMove = (e: MouseEvent): void => { if (holdingMouse.current && e.buttons === 0) { holdingMouse.current = false; noteInput() } }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousemove', onMove, true)
    window.addEventListener('mouseup', onMove, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousemove', onMove, true)
      window.removeEventListener('mouseup', onMove, true)
    }
  }, [])

  function handleScroll() {
    const el = parentRef.current
    if (el === null) return
    const size = `${el.scrollHeight}|${el.clientHeight}`
    const byReader = holdingMouse.current || Date.now() - lastInput.current < INPUT_MS || size === lastSize.current
    lastSize.current = size
    if (following.current && !byReader && el.scrollTop < lastScrollTop.current && gapBelow(el) > 1 && !holdingJump()) {
      el.scrollTop = el.scrollHeight
    }
    following.current = followAfterScroll(following.current, el.scrollTop, lastScrollTop.current, gapBelow(el), BOTTOM_MARGIN)
    lastScrollTop.current = el.scrollTop
    recordAnchor()
    reportAtBottom()
    if (loadingOlder || !hasMore || holdingJump()) return
    if (el.scrollTop < 240) onReachTop()
  }

  // Going to one message. Runs after the layout effects above, which keep the reading
  // position across a prepend, and stops them holding the view at the bottom. For a
  // moment it then stays on the message: rendering above it still moves things, and
  // landing near the top of what's loaded mustn't pull in another page and shift it.
  const jumpHold = useRef<{ timer: ReturnType<typeof setInterval>; until: number } | null>(null)
  const releaseJump = (): void => {
    if (jumpHold.current !== null) clearInterval(jumpHold.current.timer)
    jumpHold.current = null
  }
  useEffect(() => releaseJump, [])
  useEffect(() => {
    if (jumpTo === null) return
    const uuid = jumpTo
    const find = (): Element | null => parentRef.current?.querySelector(`[data-msg="${CSS.escape(uuid)}"]`) ?? null
    onJumped?.()
    const first = find()
    if (first === null) return
    following.current = false
    releaseJump()
    const center = (): void => { find()?.scrollIntoView({ block: 'center' }) }
    center()
    first.classList.remove('jump-flash')
    void (first as HTMLElement).offsetWidth // restart the animation on a second visit
    first.classList.add('jump-flash')
    const until = Date.now() + JUMP_HOLD_MS
    const timer = setInterval(() => {
      if (Date.now() >= until) { releaseJump(); return }
      center()
    }, 120)
    jumpHold.current = { timer, until }
    setTimeout(() => find()?.classList.remove('jump-flash'), 2200)
  }, [jumpTo])
  const holdingJump = (): boolean => jumpHold.current !== null && Date.now() < jumpHold.current.until

  // Imperative jump to the absolute bottom on demand (App bumps the signal when
  // the user sends). Re-arms follow so the just-sent turn — which lands a beat
  // later via the live stream — appends pinned to the bottom rather than off
  // screen. Skips the initial mount (the first-render effect already lands at
  // the bottom) so it never fights scroll restoration on a session switch.
  const didMountScroll = useRef(false)
  useLayoutEffect(() => {
    if (!didMountScroll.current) { didMountScroll.current = true; return }
    const el = parentRef.current
    if (el === null) return
    following.current = true
    el.scrollTop = el.scrollHeight
    reportAtBottom()
  }, [scrollToBottomSignal])

  // Kept as it was unless something in it changed. Each word of a reply being written, and
  // each step of a subagent, renders this component again, and going through every message
  // each time is what made a long chat slow to scroll and type in.
  const drawnTurns = useMemo(() => turns.map((turn, ti) => {
    const keyAt = (li: number): string => itemKeys[turn.startIndex + li]!
    const ts = formatStamp(firstTs(turn.items))
    /** Some of the turn's items, from `from` up to `to`, drawn only while they're near the view. */
    const shelf = (from: number, to: number, draw: () => ReactNode): ReactNode => (
      <Shelf key={keyAt(from)} id={keyAt(from)} contents={`${to - from}:${groupToolCalls}:${thinkingExpanded}:${toolCardsExpanded}`}
        wanted={jumpTo !== null && turn.items.slice(from, to).some(it => it.uuid === jumpTo)}>{draw}</Shelf>
    )
    const divider = dividers[ti]
    const dayDivider = divider !== null && divider !== undefined
      ? <div key={`day:${keyAt(0)}`} className="day-divider"><span>{divider}</span></div>
      : null

    if (turn.role === 'notice') {
      return (
        <Fragment key={keyAt(0)}>
          {dayDivider}
          {shelf(0, turn.items.length, () => <div className="turn-notice">
            {turn.items.map((it, li) => (
              it.kind === 'notice'
                ? <Fragment key={keyAt(li)}>
                    <LazyDetails id={keyAt(li)} className="notice-card" summaryClass="notice-summary" summary={<>
                        <span className="notice-badge" aria-hidden="true">⚙</span>
                        <span className="notice-headline">{it.label ?? noticeHeadline(it.text)}</span>
                        {ts && <time className="notice-time">{ts}</time>}
                      </>}>
                      {() => <pre className="notice-body">{it.text}</pre>}
                    </LazyDetails>
                    {it.uuid === resumeAt && (
                      <button type="button" className="notice-resume" title="Claude carries on from where it stopped"
                        onClick={() => { setResumedFrom(it.uuid); onResume?.() }}>Resume</button>
                    )}
                  </Fragment>
                : null
            ))}
          </div>)}
        </Fragment>
      )
    }

    if (turn.role === 'user') {
      return (
        <Fragment key={keyAt(0)}>
          {dayDivider}
          {shelf(0, turn.items.length, () => <div className="turn-user">
            <div className="turn-user-col">
              <div className="turn-meta">
                {ts && <time className="turn-time">{ts}</time>}
                <span className="turn-author">You</span>
              </div>
              {userMessageParts(turn.items).map(part => (
                <div key={keyAt(part.first)} className="turn-user-msg">
                  {part.images.length > 0 && (
                    <div className="turn-user-images">
                      {part.images.map(li => {
                        const it = turn.items[li]!
                        return it.kind === 'image' ? <ChatImage key={keyAt(li)} source={it.source} /> : null
                      })}
                    </div>
                  )}
                  {part.texts.map(li => {
                    const it = turn.items[li]!
                    return it.kind === 'text' ? <div key={keyAt(li)} className="bubble-me txt" data-msg={it.uuid}><PinBadge uuid={it.uuid} /><UserText text={it.text} commands={commands} /></div> : null
                  })}
                </div>
              ))}
            </div>
          </div>)}
        </Fragment>
      )
    }

    return (
      <Fragment key={keyAt(0)}>
        {dayDivider}
        <div className="turn">
          <ClaudeAvatar icon={claudeIcon} size={28} />
          <div className="turn-body">
            <div className="turn-meta">
              <span className="turn-author claude">Claude</span>
              {ts && <time className="turn-time">{ts}</time>}
            </div>
            {(() => {
              // Thoughts in a row open and close as one. Its key is the first thought's, so
              // one that's open stays open as more arrive.
              const renderThoughts = (indices: number[]): ReactNode => {
                const texts = indices.flatMap(i => { const it = turn.items[i]!; return it.kind === 'thinking' ? [it.text] : [] })
                return (
                  <LazyDetails key={keyAt(indices[0]!)} id={keyAt(indices[0]!)} className="turn-thinking" defaultOpen={thinkingExpanded}
                    summaryClass="thinking" summary={<>✳ {thoughtsLabel(texts)}</>}>
                    {() => texts.map((text, i) => <div key={i} className="txt think-body">{text}</div>)}
                  </LazyDetails>
                )
              }
              const renderItem = (it: RenderItem, k: string): ReactNode => {
                if (it.kind === 'text') {
                  const seen = toolImages.get(it)
                  const body = it.literal === true
                    ? <ShellOutput key={k} uuid={it.uuid} text={it.text} />
                    : <Markdown key={k} text={it.text} className="bubble-claude" anchor={it.uuid} />
                  if (seen === undefined) return body
                  // Small icons on the bubble's bottom-right edge, as the user's own pictures are.
                  return (
                    <div key={k} className="claude-msg">
                      {body}
                      <div className="turn-tool-images" aria-label="What Claude looked at">
                        {seen.map((source, i) => <ChatImage key={i} source={source} />)}
                      </div>
                    </div>
                  )
                }
                if (it.kind === 'tool') return <ToolCard key={k} item={it} defaultOpen={toolCardsExpanded} pending={pendingToolIds?.has(it.toolUseId) ?? false} />
                if (it.kind === 'image') return <ChatImage key={k} source={it.source} />
                return null
              }
              const renderRun = (indices: number[]): ReactNode[] => thoughtRuns(indices, turn.items).map(run =>
                turn.items[run[0]!]!.kind === 'thinking' ? renderThoughts(run) : renderItem(turn.items[run[0]!]!, keyAt(run[0]!)))
              type Part = ReturnType<typeof groupToolRuns>[number]
              const renderPart = (part: Part): ReactNode => {
                if (part.group === 'thoughts') return renderThoughts(part.indices)
                if (!part.group) return renderRun([part.index])
                const run = part.indices.map(i => turn.items[i]!)
                return (
                  <LazyDetails key={keyAt(part.indices[0]!)} id={`run:${keyAt(part.indices[0]!)}`} className="tool-run" defaultOpen={toolCardsExpanded}
                    summaryClass="tool-run-summary" summary={toolRunSummary(run)}>
                    {() => <div className="tool-run-body">{renderRun(part.indices)}</div>}
                  </LazyDetails>
                )
              }
              const parts: Part[] = groupToolCalls ? groupToolRuns(turn.items)
                : thoughtRuns(turn.items.map((_, li) => li), turn.items).map(run => run.length > 1 ? { group: 'thoughts', indices: run } : { group: false, index: run[0]! })
              const startOf = (part: Part): number => part.group === false ? part.index : part.indices[0]!
              // A turn can run to hundreds of messages, so it's shelved in stretches.
              const stretches: Part[][] = []
              for (const part of parts) {
                if (stretches.length === 0 || startsShelf(keyAt(startOf(part)))) stretches.push([part])
                else stretches[stretches.length - 1]!.push(part)
              }
              return stretches.map((stretch, i) => {
                const next = stretches[i + 1]
                return shelf(startOf(stretch[0]!), next === undefined ? turn.items.length : startOf(next[0]!),
                  () => stretch.map(part => <Fragment key={keyAt(startOf(part))}>{renderPart(part)}</Fragment>))
              })
            })()}
          </div>
        </div>
      </Fragment>
    )
  }),
  [turns, itemKeys, dividers, toolImages, resumeAt, onResume, commands, claudeIcon, thinkingExpanded, toolCardsExpanded, groupToolCalls, pendingToolIds, jumpTo])

  if (!hasStream) {
    if (fileMissing) {
      return (
        <div className="empty transcript-archived">
          <div className="transcript-archived-title">Transcript no longer on disk</div>
          <p>Claude Code deletes chat transcripts older than its <code>cleanupPeriodDays</code> (30 days by
            default), so this conversation’s file is gone. Its cost and metadata are still recorded here.</p>
          <p>To keep future transcripts longer, raise <code>cleanupPeriodDays</code> in your Claude Code settings.</p>
        </div>
      )
    }
    return <div className="empty" style={{ flex: 1 }}>{loading ? 'Loading…' : 'No messages in this session.'}</div>
  }

  return (
    <PinnedMessages.Provider value={pinnedUuids}>
    <ShelvesContext.Provider value={shelves}>
    <div className="stream" ref={parentRef} onScroll={handleScroll} onKeyDown={releaseJump}
      onWheel={e => { releaseJump(); if (!e.ctrlKey) noteInput() }} onTouchMove={noteInput}
      onMouseDown={() => { releaseJump(); holdingMouse.current = true }}
      onClickCapture={e => { if ((e.target as Element).closest('summary') !== null) openedCardAt.current = Date.now() }}>
      <div className="stream-content" ref={contentRef}>
      {savedTextOnly && <div className="saved-text-note">This chat's transcript no longer exists. This is the text Delegatto saved of it, without tool calls or their output.</div>}
      {hasMore && <div className="empty">{loadingOlder ? 'Loading earlier messages…' : 'Scroll up for earlier messages'}</div>}
      {drawnTurns}
      {sending && (
        <div className="turn-user">
          <div className="turn-user-col">
            <div className="turn-meta"><span className="turn-author">You</span></div>
            <div className="bubble-me bubble-sending" role="status">Sending message…</div>
          </div>
        </div>
      )}
      {liveThinking !== null && (
        <div className="turn">
          <ClaudeAvatar icon={claudeIcon} size={28} />
          <div className="turn-body">
            <div className="turn-meta">
              <span className="turn-author claude">Claude</span>
              <span className="live-typing-dot" aria-hidden="true">●</span>
              <span className="turn-typing">thinking</span>
            </div>
            <details className="turn-thinking" open={thinkingExpanded || undefined}>
              <summary className="thinking">✳ thinking · {liveThinking.length} chars</summary>
              <div className="txt think-body">{liveThinking}</div>
            </details>
          </div>
        </div>
      )}
      {preview !== null && (
        <div className="turn">
          <ClaudeAvatar icon={claudeIcon} size={28} />
          <div className="turn-body">
            <div className="turn-meta">
              <span className="turn-author claude">Claude</span>
              <span className="live-typing-dot" aria-hidden="true">●</span>
              <span className="turn-typing">typing</span>
            </div>
            <div className="bubble-claude streaming"><Markdown text={preview.text} highlight={false} /><span className="stream-caret" aria-hidden="true">▍</span></div>
          </div>
        </div>
      )}
      {(pending.length > 0 || elicitations.length > 0) && (
        <div className="turn">
          <ClaudeAvatar icon={claudeIcon} size={28} />
          <div className="turn-body perm-stack">
            {elicitations.map(request => (
              <ElicitationCard key={request.requestId} request={request}
                onAnswer={(id, answer) => onAnswerElicitation?.(id, answer)} onOpenLink={url => onOpenLink?.(url)} />
            ))}
            {pending.map(req => (
              isPlanApproval(req.tool)
                ? <PlanApprovalCard key={req.id} req={req}
                    onResolve={(id, decision, editedInput, denyMessage) => onResolvePermission?.(id, decision, editedInput, denyMessage)} />
                : isQuestion(req.tool) && parseQuestions(req.input) !== null
                ? <QuestionCard key={req.id} req={req}
                    onResolve={(id, decision, editedInput, denyMessage) => onResolvePermission?.(id, decision, editedInput, denyMessage)} />
                : <PermissionCard key={req.id} req={req}
                    onResolve={(id, decision, editedInput, denyMessage) => onResolvePermission?.(id, decision, editedInput, denyMessage)} />
            ))}
          </div>
        </div>
      )}
      </div>
      {showJump && (
        <div className="jump-latest">
          <button type="button" onClick={jumpToEnd}>↓ Jump to bottom</button>
        </div>
      )}
    </div>
    </ShelvesContext.Provider>
    </PinnedMessages.Provider>
  )
}

/** A one-line label for a collapsed background-task notice: the wrapper's
 *  <summary> if it has one, otherwise a generic fallback. */
function noticeHeadline(text: string): string {
  const m = /<summary>([\s\S]*?)<\/summary>/.exec(text)
  const summary = m?.[1]?.trim()
  return summary && summary.length > 0 ? summary : 'Background task update'
}

/** First timestamp in a turn: text/thinking/notice items carry `ts`; tool/image don't. */
function firstTs(items: RenderItem[]): string | null {
  for (const it of items) if ((it.kind === 'text' || it.kind === 'thinking' || it.kind === 'notice') && it.ts) return it.ts
  return null
}

