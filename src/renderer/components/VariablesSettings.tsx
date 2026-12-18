import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react'
import { api } from '../api'
import type { Design } from '../../shared/designs'
import { DesignPicker } from './DesignPicker'
import { CLAUDE_SIGN_IN_VARS, ENV_NAME, type EnvResult, type EnvVar } from '../../shared/env-types'

/** Name and Value, with Save. The value is hidden as it's typed. */
function VariableForm({ vars, autoFocus = false, onSaved }: { vars: EnvVar[]; autoFocus?: boolean; onSaved: (name: string, vars: EnvVar[]) => void }) {
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const called = name.trim()
  const existing = vars.find(v => v.name.toLowerCase() === called.toLowerCase())
  const bad = called !== '' && existing === undefined && !ENV_NAME.test(called)
  async function save(e: FormEvent): Promise<void> {
    e.preventDefault()
    setBusy(true)
    const r = await api.envSet(called, value)
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    setName(''); setValue(''); setError(null)
    onSaved(existing?.name ?? called, r.vars)
  }
  return (
    <form className="env-form" onSubmit={e => { void save(e) }}>
      <div className="env-fields">
        <input aria-label="Name" className="question-other" placeholder="Name, such as STRIPE_API_KEY" autoFocus={autoFocus} spellCheck={false} autoComplete="off" value={name} onChange={e => setName(e.target.value)} />
        <input aria-label="Value" className="question-other" type="password" placeholder="Value" autoComplete="new-password" value={value} onChange={e => setValue(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy || called === '' || value === '' || bad || existing?.locked === true}>Save</button>
      </div>
      {bad && <div className="settings-note">Use letters, numbers and underscores, starting with a letter or underscore.</div>}
      {existing?.locked === true && <div className="settings-note">{existing.name} can’t be changed here, because other programs depend on it.</div>}
      {existing?.locked === false && <div className="settings-note">Replaces the value {existing.name} has now.</div>}
      {CLAUDE_SIGN_IN_VARS.has(called.toUpperCase()) && <div className="cc-err">Claude Code signs in with this itself, so your chats would be billed to it instead of your plan. For your own code, use another name.</div>}
      {error !== null && <div className="cc-err">{error}</div>}
    </form>
  )
}

function useVariables(): { vars: EnvVar[] | null; error: string | null; take: (r: EnvResult) => boolean } {
  const [vars, setVars] = useState<EnvVar[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const take = (r: EnvResult): boolean => {
    if (r.ok) { setVars(r.vars); setError(null) } else { setVars(v => v ?? []); setError(r.error) }
    return r.ok
  }
  useEffect(() => {
    let alive = true
    const read = (): void => { void api.envList().then(r => { if (alive) take(r) }).catch(err => { if (alive) take({ ok: false, error: String(err) }) }) }
    read()
    // Back from Windows' own dialog, perhaps.
    window.addEventListener('focus', read)
    return () => { alive = false; window.removeEventListener('focus', read) }
  }, [])
  return { vars, error, take }
}

/** Settings > Environment variables. */
export function VariablesSettings() {
  const { vars, error, take } = useVariables()
  if (vars === null) return <p className="settings-note">Reading your variables…</p>
  return <>
    <p className="settings-note">
      Your Windows user variables. Put an API key here and tell Claude its name, so the key stays out of the chat. Chats get a change from your next message, and other programs when they next start. Windows keeps these as plain text, and a command Claude runs could print one.
    </p>
    {error !== null && <div className="cc-err">{error}</div>}
    <VariableForm vars={vars} onSaved={(_name, next) => { take({ ok: true, vars: next }) }} />
    <div className="ms-list">{vars.map(v => <VariableRow key={v.name} v={v} onResult={take} />)}</div>
  </>
}

function VariableRow({ v, onResult }: { v: EnvVar; onResult: (r: EnvResult) => boolean }) {
  const [shown, setShown] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  const button = (label: string, onClick: () => void, kind = 'btn-secondary'): ReactElement => <button type="button" className={kind} onClick={onClick}>{label}</button>
  return (
    <div className="ms-item" data-testid="env-row">
      <div className="ms-item-head">
        <span className="ms-name">{v.name}</span>
        <span className="mcp-item-actions">
          {confirming ? <>
            {button('Yes, delete', () => { setConfirming(false); void api.envRemove(v.name).then(onResult) }, 'btn-primary')}
            {button('Cancel', () => setConfirming(false))}
          </> : <>
            {button(shown === null ? 'Show' : 'Hide', () => { if (shown !== null) setShown(null); else void api.envReveal(v.name).then(value => setShown(value ?? '')) })}
            {button(copied ? 'Copied' : 'Copy name', () => { void navigator.clipboard.writeText(v.name).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => {}) })}
            {!v.locked && button('Edit', () => setEdit(e => e === null ? '' : null))}
            {!v.locked && button('Delete', () => setConfirming(true))}
          </>}
        </span>
      </div>
      {confirming && <div className="settings-note">Delete {v.name} for every program on this PC?</div>}
      {shown !== null && <div className="env-value">{shown}</div>}
      {v.locked && <div className="settings-note">Other programs depend on this one, so change it in Windows’ own settings.</div>}
      {v.afterRestart && <div className="settings-note">Delegatto uses this itself, so a change takes effect when you restart it.</div>}
      {edit !== null && (
        <form className="env-fields" onSubmit={e => { e.preventDefault(); void api.envSet(v.name, edit).then(r => { if (onResult(r)) { setEdit(null); setShown(null) } }) }}>
          <input aria-label={`New value for ${v.name}`} className="question-other" type="password" autoFocus autoComplete="new-password" placeholder="New value" value={edit} onChange={e => setEdit(e.target.value)} />
          <button type="submit" className="btn-primary" disabled={edit === ''}>Save</button>
        </form>
      )}
    </div>
  )
}

/** The variables over the message box: click one, or save a new one, to put its name in the message. */
export function VariablePicker({ onPick, onOpenSettings }: { onPick: (name: string) => void; onOpenSettings?: () => void }) {
  const { vars, error } = useVariables()
  const list = (vars ?? []).filter(v => !v.locked)
  return <>
    <VariableForm vars={vars ?? []} autoFocus onSaved={onPick} />
    {error !== null && <div className="cc-err">{error}</div>}
    <div className="env-pick">
      {vars === null ? <span className="settings-note">Reading your variables…</span>
        : list.map(v => <button key={v.name} type="button" className="env-chip" title="Put this name in your message" onClick={() => onPick(v.name)}>{v.name}</button>)}
    </div>
    <div className="env-foot">
      <span className="settings-note">Only the name goes in your message.</span>
      {onOpenSettings !== undefined && <button type="button" className="btn-secondary" onClick={onOpenSettings}>Manage in Settings</button>}
    </div>
  </>
}

/** What the + beside the message box is showing. */
export type AddMenuPage = 'menu' | 'variables' | 'designs' | null

/** The + beside the message box: attach files, or use a design or a variable. */
export function AddMenu({ open, onOpen, disabled, variables, designs, onFiles, onPick, onDesign, onOpenDesign, onOpenSettings }: {
  open: AddMenuPage
  onOpen: (next: AddMenuPage) => void
  disabled: boolean
  /** False where Delegatto can't change them (not Windows). */
  variables: boolean
  designs: boolean
  onFiles: (files: File[]) => void
  onPick: (name: string) => void
  onDesign: (design: Design) => void
  onOpenDesign?: (design: Design) => void
  onOpenSettings?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open === null) return
    const onDown = (e: MouseEvent): void => { if (ref.current?.contains(e.target as Node) === false) onOpen(null) }
    // Esc would otherwise reach the message box behind this and stop Claude.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault(); e.stopPropagation()
      onOpen(null)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true) }
  }, [open, onOpen])
  return (
    <div ref={ref} className="add-menu-wrap">
      <button type="button" className="composer-add" aria-label="Add to message" title={designs ? 'Attach files, or use a design or a variable' : 'Attach files, or use a variable'} aria-haspopup="menu" aria-expanded={open !== null}
        disabled={disabled} onClick={() => onOpen(open === null ? 'menu' : null)}>+</button>
      <input ref={fileRef} type="file" multiple hidden aria-label="Files to attach" onChange={e => {
        const files = Array.from(e.target.files ?? [])
        // So the same file can be picked again.
        e.target.value = ''
        if (files.length > 0) onFiles(files)
      }} />
      {open === 'menu' && (
        <div className="add-menu" role="menu">
          <button type="button" role="menuitem" autoFocus onClick={() => { onOpen(null); fileRef.current?.click() }}><span aria-hidden="true">📎</span> Attach files or photos</button>
          {designs && <button type="button" role="menuitem" onClick={() => onOpen('designs')}><span aria-hidden="true">🎨</span> Use a design…</button>}
          {variables && <button type="button" role="menuitem" onClick={() => onOpen('variables')}><span aria-hidden="true">🔑</span> Variables</button>}
        </div>
      )}
      {open === 'designs' && (
        <div className="add-menu add-menu-vars" role="dialog" aria-label="Designs">
          <DesignPicker onPick={d => { onOpen(null); onDesign(d) }} onOpen={onOpenDesign === undefined ? undefined : d => { onOpen(null); onOpenDesign(d) }} />
        </div>
      )}
      {open === 'variables' && (
        <div className="add-menu add-menu-vars" role="dialog" aria-label="Variables">
          <VariablePicker onPick={name => { onOpen(null); onPick(name) }} onOpenSettings={onOpenSettings === undefined ? undefined : () => { onOpen(null); onOpenSettings() }} />
        </div>
      )}
    </div>
  )
}
