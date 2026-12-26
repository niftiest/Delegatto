import { useEffect, useState } from 'react'
import { api } from '../api'
import { transferLabel, type SyncTransfer } from '../../shared/sync-types'

const STALLED_MS = 8000

export type TransferNow = { transfer: SyncTransfer; stalled: boolean }

/** What sync is moving to or from GitHub right now. Git goes quiet when the connection does, so
 *  after a while without news it counts as stalled and the last speed is no longer shown. */
export function useSyncTransfer(): TransferNow | null {
  const [transfer, setTransfer] = useState<SyncTransfer | null>(null)
  const [stalled, setStalled] = useState(false)
  useEffect(() => {
    let heard = false
    void api.syncTransfer().then(t => { if (!heard) setTransfer(t) }).catch(() => {})
    return api.onSyncTransfer(t => { heard = true; setTransfer(t) })
  }, [])
  useEffect(() => {
    setStalled(false)
    if (transfer === null || transfer.percent === 100) return
    const timer = setTimeout(() => setStalled(true), STALLED_MS)
    return () => clearTimeout(timer)
  }, [transfer])
  return transfer === null ? null : { transfer, stalled }
}

/** "Downloading 1 of 2: Name · ↓ 123 KB/s · 12.3 MB · 75%" over a bar. */
export function SyncTransferBar({ now }: { now: TransferNow }) {
  const { percent } = now.transfer
  return (
    <div className="sync-transfer">
      <span className="settings-note">{transferLabel(now.transfer, now.stalled)}</span>
      <ProgressBar fraction={percent === null ? null : percent / 100} />
    </div>
  )
}

/** A fraction from 0 to 1, or null when there's no way to tell how far along it is. */
export function ProgressBar({ fraction }: { fraction: number | null }) {
  return (
    <div className={`sync-progress${fraction === null ? ' busy' : ''}`} role="progressbar" aria-label="Sync progress"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}>
      <i style={fraction === null ? undefined : { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }} />
    </div>
  )
}
