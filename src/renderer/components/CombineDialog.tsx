import { useEffect, useState } from 'react'
import { api } from '../api'
import type { CombineChat, CombineRun } from '../../shared/combine-types'

const count = (n: number): string => `${n} chat${n === 1 ? '' : 's'}`
/** Every chat is read twice, and tool calls come on top of what was said. */
const tokensFor = (chars: number): number => Math.round(chars * 0.8)

/** Combines a project's chats into one: pick them, let Claude write and check notes in the
 *  background, read the notes, and only then are the other chats deleted. */
export function CombineDialog({ projectId, name, run, onClose }: {
  projectId: number
  name: string
  /** This project's run, or null before one. */
  run: CombineRun | null
  onClose: () => void
}) {
  const [chats, setChats] = useState<CombineChat[] | null>(null)
  const [main, setMain] = useState<number | null>(null)
  const [left, setLeft] = useState<Set<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [notes, setNotes] = useState(run?.notes ?? '')
  useEffect(() => { setNotes(run?.notes ?? '') }, [run?.notes])
  const picking = run === null
  useEffect(() => {
    if (!picking) return
    void api.combineChats(projectId).then(list => {
      setChats(list)
      setMain(list.reduce<CombineChat | null>((best, c) => (best === null || c.messageCount > best.messageCount ? c : best), null)?.pk ?? null)
    }).catch(() => setChats([]))
  }, [projectId, picking])

  const stuck = run?.status === 'applying'
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !stuck) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stuck, onClose])

  const picked = (chats ?? []).filter(c => c.pk !== main && c.blocked === null && !left.has(c.pk))
  const forget = (): void => { void api.combineDismiss(projectId) }
  const start = (): void => {
    if (main === null) return
    setError(null)
    void api.combineStart(projectId, main, picked.map(c => c.pk)).then(setError)
  }

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !stuck) onClose() }}>
      <div className="modal combine" role="dialog" aria-modal="true" aria-label="Combine chats">
        <h2 className="modal-title">Combine chats in {name}</h2>
        {(error ?? run?.error ?? null) !== null && <div className="modal-error" role="alert">{error ?? run?.error}</div>}

        {run === null && <>
          <p className="combine-text">Claude writes notes from the chats you tick, then checks them against each chat for anything left out. You read the notes before they go to the chat you keep. The others are then deleted.</p>
          {chats !== null && <div className="combine-list">
            <div className="combine-row combine-head" aria-hidden="true"><span>Keep</span><span>Combine</span><span /></div>
            {chats.map(c => (
              <div key={c.pk} className="combine-row">
                <input type="radio" name="combine-main" aria-label={`Keep ${c.title}`} checked={main === c.pk} onChange={() => setMain(c.pk)} />
                <input type="checkbox" aria-label={`Combine ${c.title}`} disabled={main === c.pk || c.blocked !== null}
                  checked={main !== c.pk && c.blocked === null && !left.has(c.pk)}
                  onChange={e => { const on = e.target.checked; setLeft(prev => { const n = new Set(prev); if (on) n.delete(c.pk); else n.add(c.pk); return n }) }} />
                <span className="combine-chat">
                  <span className="combine-title">{c.title}</span>
                  <span className="sess-m"><span>{c.lastTs?.slice(0, 10) ?? '—'}</span><span>{c.messageCount} msg</span>{c.blocked !== null && main !== c.pk && <span>{c.blocked}</span>}</span>
                </span>
              </div>
            ))}
          </div>}
          {picked.length > 0 && <p className="combine-text combine-small">Reading {picked.length === 1 ? 'it' : 'them'} uses roughly {tokensFor(picked.reduce((n, c) => n + c.chars, 0)).toLocaleString('en-US')} tokens. Nothing is deleted yet.</p>}
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary" disabled={main === null || picked.length === 0} onClick={start}>Write notes</button>
          </div>
        </>}

        {(run?.status === 'working' || run?.status === 'applying') && <>
          <p className="combine-text" role="status">{run.step}…</p>
          {run.status === 'working' && <>
            <div className="sync-progress audit-progress" role="progressbar" aria-label="Combining" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done}>
              <div className="sync-progress-fill" style={{ width: `${run.total === 0 ? 0 : (run.done / run.total) * 100}%` }} />
            </div>
            <p className="combine-text combine-small">You can close this and keep working. The list of chats says when the notes are ready.</p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={forget}>Stop</button>
              <button type="button" className="btn-primary" onClick={onClose}>Close</button>
            </div>
          </>}
        </>}

        {run?.status === 'ready' && <>
          <p className="combine-text">These notes go to “{run.main.title}”. Change anything you like first.{run.added !== '' && ' The check found details the first draft left out, and they’re at the end.'}</p>
          <textarea className="field-input combine-notes" aria-label="Notes" value={notes} onChange={e => setNotes(e.target.value)} />
          <p className="combine-text">These move to the Recycle Bin once the notes are in and a word-for-word copy of what was said is saved in the project’s memory folder. Long tool output isn’t in that copy.</p>
          <ul className="combine-gone">{run.chats.map(c => <li key={c.pk}>{c.title}</li>)}</ul>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={forget}>Discard notes</button>
            <button type="button" className="btn-danger" onClick={() => { void api.combineApply(projectId, notes) }}>Add notes and delete {count(run.chats.length)}</button>
          </div>
        </>}

        {run?.status === 'failed' && <>
          <p className="combine-text">Nothing was changed or deleted.</p>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={() => { forget(); onClose() }}>Close</button>
            <button type="button" className="btn-primary" onClick={forget}>Start over</button>
          </div>
        </>}

        {run?.status === 'done' && <>
          <p className="combine-text">{count(run.chats.length - run.kept.length)} combined into “{run.main.title}” and deleted.</p>
          {run.kept.length > 0 && <>
            <p className="combine-text">Not deleted:</p>
            <ul className="combine-gone">{run.kept.map((k, i) => <li key={i}>{k.title}: {k.why}</li>)}</ul>
          </>}
          <div className="modal-actions">
            {run.folder !== null && <button type="button" className="btn-secondary" onClick={() => { void api.showInFolder(run.folder!) }}>Show the saved copy</button>}
            <button type="button" className="btn-primary" onClick={() => { forget(); onClose() }}>Done</button>
          </div>
        </>}
      </div>
    </div>
  )
}
