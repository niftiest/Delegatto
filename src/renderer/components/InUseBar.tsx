import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { RemoteChat } from '../../shared/remote-chats'
import type { SyncChatInfo } from '../../shared/sync-types'

/** The open chat's session on another PC, and how to get to it. */
export interface RemoteUse { chat: RemoteChat; open: () => void; refresh: () => void }

/** Stands over the message box of a chat that's in use on another PC, where writing here as well
 *  would split it in two. */
export function InUseBar({ sessionPk, use, paused, onMoved }: {
  sessionPk: number
  use: RemoteUse
  /** Undefined when this copy isn't synced: nothing said here would reach the other PC. */
  paused: SyncChatInfo['paused']
  onMoved: () => void
}) {
  const [step, setStep] = useState<'waiting' | 'moving' | null>(null)
  const [failed, setFailed] = useState<{ error: string; behind: boolean } | null>(null)
  const { chat } = use
  const from = paused?.from ?? 'another PC'
  const shown = useRef(true)
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])

  const move = async (anyway: boolean): Promise<void> => {
    setStep('moving'); setFailed(null)
    const r = await api.syncTakeOver(sessionPk, chat.lastEventAt, anyway).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    if (!shown.current) return
    setStep(null)
    if (r.ok) onMoved()
    else setFailed({ error: r.error, behind: 'behind' in r && r.behind === true })
  }
  // Claude is left to finish over there, so its whole reply comes along.
  useEffect(() => { if (step === 'waiting' && chat.state === 'idle') void move(false) }, [step, chat.state]) // eslint-disable-line react-hooks/exhaustive-deps

  const says = step === 'waiting'
    ? chat.state === 'waiting' ? `Claude is asking you something on ${from}. Answer it there, and the chat moves here.` : `Waiting for Claude to finish its reply on ${from}…`
    : step === 'moving' ? `Getting the latest messages from ${from}. This can take a minute…`
      : paused === undefined ? `In use on ${from}. This copy isn’t synced with it, so anything said here stays here.`
        : `In use on ${from}. Syncing to this PC is paused.`
  return (
    <div className="composer-lock in-use" role="status" aria-label="In use on another PC">
      <span className="composer-lock-icon" aria-hidden="true">⇄</span>
      <span>
        {says}
        {step === null && paused?.code != null && <> {paused.code}</>}
        {failed !== null && <span className="composer-lock-error"> {failed.error}{failed.behind && ' Continuing without them splits the chat in two.'}</span>}
      </span>
      <span className="composer-lock-actions">
        <button type="button" className="btn-secondary" onClick={use.open}>Switch to: Remote Session</button>
        {step === 'waiting' && <button type="button" className="btn-secondary" onClick={() => setStep(null)}>Cancel</button>}
        {step === null && (paused === undefined
          ? <button type="button" className="btn-secondary" onClick={onMoved}>Continue here anyway</button>
          : <>
              {failed?.behind === true && <button type="button" className="btn-secondary" onClick={() => void move(true)}>Continue without them</button>}
              <button type="button" className="btn-secondary" onClick={() => { setFailed(null); if (chat.state === 'idle') void move(false); else setStep('waiting') }}>{failed === null ? 'Sync and continue here' : 'Try again'}</button>
            </>)}
      </span>
    </div>
  )
}
