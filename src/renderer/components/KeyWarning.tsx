import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { CLAUDE_SIGN_IN_VARS, ENV_NAME, type EnvVar } from '../../shared/env-types'
import type { FoundKey } from '../../shared/find-keys'
import { setKeyWarningHost, type KeyAnswer, type KeyAsk } from '../key-check'

/** Shows the question over everything else in the window, one at a time. */
export function KeyWarningHost() {
  const [ask, setAsk] = useState<KeyAsk | null>(null)
  useEffect(() => {
    setKeyWarningHost(next => setAsk(was => { was?.resolve({ kind: 'edit' }); return next }))
    return () => setKeyWarningHost(null)
  }, [])
  if (ask === null) return null
  return <KeyWarning keys={ask.keys} onAnswer={answer => { setAsk(null); ask.resolve(answer) }} />
}

/** `name` isn't taken: the suggestion, or the suggestion with a number. */
function freeName(suggested: string, taken: ReadonlySet<string>): string {
  if (!taken.has(suggested.toUpperCase())) return suggested
  let n = 2
  while (taken.has(`${suggested}_${n}`.toUpperCase())) n++
  return `${suggested}_${n}`
}

type Row = { key: FoundKey; name: string; saved: boolean }

function KeyWarning({ keys, onAnswer }: { keys: FoundKey[]; onAnswer: (answer: KeyAnswer) => void }) {
  const canSave = navigator.userAgent.includes('Windows')
  const [vars, setVars] = useState<EnvVar[]>([])
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const edit = useRef<HTMLButtonElement>(null)
  // Enter sent the message, so a second one mustn't do anything but go back to it.
  useEffect(() => { edit.current?.focus() }, [])

  useEffect(() => {
    if (!canSave) return
    let alive = true
    void (async () => {
      const [list, held] = await Promise.all([
        api.envList().catch(() => null),
        Promise.all(keys.map(k => api.envNameOf(k.value).catch(() => null)))
      ])
      if (!alive) return
      const known = list?.ok === true ? list.vars : []
      const taken = new Set(known.map(v => v.name.toUpperCase()))
      setVars(known)
      setRows(keys.map((key, i) => {
        const has = held[i] ?? null
        const name = has ?? freeName(key.suggested, taken)
        taken.add(name.toUpperCase())
        return { key, name, saved: has !== null }
      }))
    })()
    return () => { alive = false }
  }, [keys, canSave])

  const close = useRef(onAnswer)
  close.current = onAnswer
  useEffect(() => {
    // Ahead of everything else: behind this, Esc would stop a running turn.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      close.current({ kind: 'edit' })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const existing = (name: string): EnvVar | undefined => vars.find(v => v.name.toLowerCase() === name.trim().toLowerCase())
  const problem = (row: Row): string | null => {
    const name = row.name.trim()
    if (row.saved || name === '') return null
    const at = existing(name)
    if (at?.locked === true) return `${at.name} can’t be changed here, because other programs depend on it.`
    if (at === undefined && !ENV_NAME.test(name)) return 'Use letters, numbers and underscores, starting with a letter or underscore.'
    return (rows ?? []).some(r => r !== row && r.name.trim().toLowerCase() === name.toLowerCase()) ? 'Each needs its own name.' : null
  }
  const ready = rows !== null && rows.every(r => r.name.trim() !== '' && problem(r) === null)
  const allSaved = rows !== null && rows.every(r => r.saved)

  async function swap(): Promise<void> {
    if (rows === null || !ready || busy) return
    setBusy(true)
    setError(null)
    const done = [...rows]
    for (const [i, row] of rows.entries()) {
      if (row.saved) continue
      const r = await api.envSet(row.name.trim(), row.key.value).catch(() => ({ ok: false as const, error: `${row.name.trim()} couldn’t be saved.` }))
      // The ones that did save aren't saved again on another try.
      if (!r.ok) { setRows(done); setError(r.error); setBusy(false); return }
      done[i] = { ...row, saved: true }
    }
    onAnswer({ kind: 'swap', swaps: rows.map(r => ({ value: r.key.value, name: existing(r.name)?.name ?? r.name.trim() })) })
  }

  const one = keys.length === 1
  const thing = !one ? 'keys or passwords' : /password/i.test(keys[0]!.what) ? 'a password' : 'a key'
  return (
    <div className="modal-overlay app-dialog-overlay" role="presentation">
      <form className="modal app-dialog key-warning" role="alertdialog" aria-modal="true" aria-label={`This message looks like it has ${thing} in it`} onSubmit={e => { e.preventDefault(); void swap() }}>
        <h2 className="modal-title">This message looks like it has {thing} in it</h2>
        <p className="app-dialog-detail">
          What you send goes to Anthropic and is kept in this chat’s history.
          {canSave && ` Saved as ${one ? 'an environment variable' : 'environment variables'}, ${one ? 'it stays' : 'they stay'} out of the chat, and Claude can use ${one ? 'it by its name' : 'them by name'}.`}
        </p>
        <div className="key-warning-list">
          {keys.map((key, i) => {
            const row = rows?.[i]
            const name = row?.name ?? ''
            const trouble = row === undefined ? null : problem(row)
            const replaces = row === undefined || row.saved ? undefined : existing(name)
            return (
              <div key={key.value} className="key-warning-row">
                <div className="key-warning-what"><span>{key.what}</span><code>{key.masked}</code></div>
                {row?.saved === true && <div className="settings-note">You already have this as <strong>{row.name}</strong>.</div>}
                {canSave && row?.saved !== true && (
                  <input className="field-input" aria-label={`Variable name for ${key.what}`} placeholder="Variable name" spellCheck={false} autoComplete="off"
                    disabled={row === undefined || busy} value={name}
                    onChange={e => { const next = e.target.value; setRows(prev => prev?.map((r, at) => (at === i ? { ...r, name: next } : r)) ?? null) }} />
                )}
                {trouble !== null && <div className="settings-note">{trouble}</div>}
                {trouble === null && replaces !== undefined && <div className="settings-note">Replaces the value {replaces.name} has now.</div>}
                {CLAUDE_SIGN_IN_VARS.has(name.trim().toUpperCase()) && <div className="cc-err">Claude Code signs in with this itself, so your chats would be billed to it instead of your plan. Use another name.</div>}
              </div>
            )
          })}
        </div>
        {error !== null && <div className="cc-err">{error}</div>}
        <div className="modal-actions">
          <button type="button" ref={edit} className="btn-secondary" onClick={() => onAnswer({ kind: 'edit' })}>Edit message</button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => onAnswer({ kind: 'send' })}>Send anyway</button>
          {canSave && <button type="submit" className="btn-primary" disabled={!ready || busy}>{allSaved ? (one ? 'Use its name' : 'Use their names') : one ? 'Save and use its name' : 'Save and use their names'}</button>}
        </div>
        <p className="settings-note">You can turn this check off in Settings &gt; Environment variables.</p>
      </form>
    </div>
  )
}
