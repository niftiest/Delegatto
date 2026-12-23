import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../api'
import type { VersionNotes } from '../../shared/release-notes'
import { Markdown } from './Markdown'

/** What the arrow opens: the new version, what changed since this one, and whether to update now. */
export function UpdateDialog({ version, currentVersion, reason, ready, onUpdate, onClose }: {
  version: string
  currentVersion: string
  /** Why it can't be downloaded from here. The release page is offered instead. */
  reason?: string
  /** False for the moment a background check is running, when an update can't start. */
  ready: boolean
  onUpdate: () => void
  onClose: () => void
}) {
  const [notes, setNotes] = useState<VersionNotes[] | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let gone = false
    setNotes('loading')
    api.updateNotes(version).then(n => { if (!gone) setNotes(n) }, () => { if (!gone) setNotes('failed') })
    return () => { gone = true }
  }, [version])
  useEffect(() => {
    // Ahead of everything else: behind this dialog, Esc would stop a running turn.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return createPortal(
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={`Delegatto ${version} is available`}>
      <div className="modal update-dialog">
        <h2 className="modal-title">Delegatto {version}</h2>
        <p className="settings-note">You have {currentVersion}. {reason !== undefined ? `This version can’t be downloaded from here: ${reason}` : 'Delegatto restarts to finish the update.'}</p>
        <div className="update-notes" role="region" aria-label="What changed" tabIndex={0}>
          {notes === 'loading' ? <p className="update-notes-empty">Loading what changed…</p>
            : notes === 'failed' ? <p className="update-notes-empty">Couldn’t load what changed. You can still update.</p>
              : notes.length === 0 ? <p className="update-notes-empty">No notes for this version yet.</p>
                : notes.map(n => (
                  <section key={n.version}>
                    {(notes.length > 1 || n.version !== version) && <h3 className="update-notes-version">Version {n.version}</h3>}
                    <Markdown text={n.notes} />
                  </section>
                ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Not Now</button>
          {reason !== undefined
            ? <button type="button" className="btn-primary" autoFocus onClick={() => { onClose(); void api.openUpdateDownload() }}>Open the download page</button>
            : <button type="button" className="btn-primary" autoFocus disabled={!ready} onClick={() => { onClose(); onUpdate() }}>Update</button>}
        </div>
      </div>
    </div>,
    document.body
  )
}
