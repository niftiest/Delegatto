import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { api } from '../api'
import type { SideChat, SideTurn } from '../../shared/side-chat'
import { swapKeys } from '../../shared/find-keys'
import { askAboutKeys, keysToAskAbout } from '../key-check'
import { Markdown } from './Markdown'

const NONE: SideChat = { turns: [], inProject: false }

/** The chat's side chat (/btw), as main has it. */
export function useSideChat(sessionPk: number): SideChat {
  const [state, setState] = useState<{ pk: number; chat: SideChat }>({ pk: sessionPk, chat: NONE })
  useEffect(() => {
    let alive = true
    // An answer to an older look mustn't replace a newer one's.
    let latest = 0
    const read = (): void => {
      const mine = ++latest
      void api.sideChat(sessionPk).then(chat => { if (alive && mine === latest) setState({ pk: sessionPk, chat }) }).catch(() => {})
    }
    read()
    // Any chat's, since the project's other chats count too.
    const off = api.onSideChatChanged(read)
    return () => { alive = false; off() }
  }, [sessionPk])
  return state.pk === sessionPk ? state.chat : NONE
}

function Waiting({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <div className="side-waiting" role="status"><span className="side-dots" aria-hidden="true"><i /><i /><i /></span>{Math.max(0, Math.round((now - since) / 1000))}s</div>
}

function Turn({ turn, onDrop }: { turn: SideTurn; onDrop: () => void }) {
  return (
    <div className={`side-turn${turn.state === 'waiting' ? ' queued' : ''}`}>
      <div className="side-q">{turn.question}</div>
      {turn.state === 'waiting' && <div className="side-note">Asked next <button type="button" className="term-prompt-x" aria-label="Don't ask this" title="Don't ask this" onClick={onDrop}>✕</button></div>}
      {turn.state === 'asking' && <Waiting since={turn.at} />}
      {turn.state === 'done' && <div className="side-a"><Markdown text={turn.text} /></div>}
      {turn.state === 'failed' && <div className="cc-err">{turn.text}</div>}
      {turn.state === 'stopped' && <div className="side-note">Stopped</div>}
    </div>
  )
}

/** The side chat open beside the chat. `focusTick` puts the cursor in its box each time it changes. */
export function SideChatPanel({ sessionPk, chat, focusTick, disabled = false, onCollapse, onClose }: {
  sessionPk: number
  chat: SideChat
  focusTick: number
  /** The chat can't be used here, so it can't be asked. */
  disabled?: boolean
  onCollapse: () => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { if (focusTick > 0) box.current?.focus() }, [focusTick])
  const last = chat.turns.at(-1)
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [chat.turns.length, last?.state])
  const asking = chat.turns.some(t => t.state === 'asking')

  const ask = async (): Promise<void> => {
    if (text.trim() === '' || disabled) return
    const keys = keysToAskAbout(text)
    if (keys.length > 0) {
      const answer = await askAboutKeys(keys)
      if (answer.kind === 'swap') setText(t => swapKeys(t, answer.swaps))
      if (answer.kind !== 'send') { box.current?.focus(); return }
    }
    setText('')
    void api.sideAsk(sessionPk, text)
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask() }
    // Stops this answer. The chat's own turn goes on.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (asking) void api.sideStop(sessionPk) }
  }
  return (
    <aside className="crail side-panel" aria-label="Side chat">
      <div className="crail-head">
        <button type="button" className="crail-collapse" title="Collapse" aria-label="Collapse side chat" onClick={onCollapse}>»</button>
        <span className="crail-title">Side chat</span>
        <button type="button" className="crail-view side-close" title="End this side chat" aria-label="End this side chat" onClick={onClose}>✕</button>
      </div>
      <div className="side-turns">
        {chat.turns.length === 0 && <p className="side-note side-empty">Ask about this chat without adding to it. Claude answers from what it knows here and can’t use tools.</p>}
        {chat.turns.map(t => <Turn key={t.id} turn={t} onDrop={() => void api.sideDrop(sessionPk, t.id)} />)}
        <div ref={end} />
      </div>
      <div className="side-foot">
        <textarea ref={box} rows={2} aria-label="Ask in the side chat" placeholder={chat.turns.length === 0 ? 'Ask something…' : 'Follow up…'} value={text} disabled={disabled}
          onChange={e => setText(e.target.value)} onKeyDown={onKey} />
        {asking
          ? <button type="button" className="side-send" title="Stop" aria-label="Stop the side answer" onClick={() => void api.sideStop(sessionPk)}>■</button>
          : <button type="button" className="side-send" title="Ask" aria-label="Ask" disabled={disabled || text.trim() === ''} onClick={() => void ask()}>↑</button>}
      </div>
    </aside>
  )
}

/** The side chat collapsed: a strip, or in a split pane a small tab at its edge. */
export function SideChatStrip({ chat, tab = false, onExpand }: { chat: SideChat; tab?: boolean; onExpand: () => void }) {
  const asking = chat.turns.some(t => t.state === 'asking')
  const label = asking ? 'Open side chat (answering)' : 'Open side chat'
  if (tab) return <button type="button" className="side-tab" title={label} aria-label={label} onClick={onExpand}>« /btw</button>
  return (
    <aside className="crail-collapsed side-strip" aria-label="Side chat (collapsed)">
      <button type="button" className="crail-strip-expand" title={label} aria-label={label} onClick={onExpand}>«</button>
      <div className="crail-strip-div" />
      <button type="button" className="side-strip-name" tabIndex={-1} aria-hidden="true" onClick={onExpand}>Side chat</button>
      {asking && <span className="crail-strip-dot" aria-hidden="true" />}
    </aside>
  )
}

/** Whether a project's side chat is open, with the panel's focus. */
export function useSideOpen(save: (open: boolean) => void): { open: boolean; load: (open: boolean) => void; set: (open: boolean) => void; focusTick: number; focus: () => void } {
  const [open, load] = useState(false)
  const [focusTick, setFocusTick] = useState(0)
  const saveRef = useRef(save)
  saveRef.current = save
  const set = useCallback((next: boolean): void => { load(next); saveRef.current(next) }, [])
  const focus = useCallback((): void => setFocusTick(n => n + 1), [])
  return { open, load, set, focusTick, focus }
}
