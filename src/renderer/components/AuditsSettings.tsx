import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { USER_AUDIT, type AuditFix, type AuditReport, type AuditRow, type AuditRun, type AuditRuns } from '../../shared/audit-types'
import { AUDIT_FILE_TOKENS, AUDIT_MEMORY_TOKENS, offerAudit, shortPath } from '../recommend'
import { fileDiff } from '../lib'
import type { ProjectChoice } from './ClaudeCodeSettings'
import { DiffLines } from './DiffLines'
import { Markdown } from './Markdown'

const active = (status: string | undefined): boolean => status === 'queued' || status === 'running'

/** Over the banner's limits, and not audited since it was about this size. */
function worthAuditing(row: AuditRow): boolean {
  const heavy = row.tokens >= AUDIT_MEMORY_TOKENS || (row.biggest !== null && row.biggest.tokens >= AUDIT_FILE_TOKENS)
  return heavy && offerAudit({ scope: 'project', memoryTokens: row.tokens, skillsTokens: 0, total: row.tokens, biggest: row.biggest }, row.last ?? undefined, Date.now())
}

function elapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

const price = (usd: number): string => `${usd > 0 && usd < 0.005 ? 'under $0.01' : `$${usd.toFixed(2)}`} at list price`
const about = (tokens: number): string => tokens < 1000 ? `about ${tokens} tokens` : `about ${(tokens / 1000).toFixed(1).replace(/\.0$/, '')}k tokens`

function Step({ run }: { run: AuditRun }) {
  return <div className="audit-step" role="status">{run.kind === 'fix' ? 'Fixing: ' : ''}{run.step ?? 'Working'} · {elapsed(Date.now() - (run.startedAt ?? Date.now()))}</div>
}

/** What a fix changed, and Undo. */
function FixResult({ fix, onUndo }: { fix: AuditFix; onUndo: () => void }) {
  const count = `${fix.files.length} file${fix.files.length === 1 ? '' : 's'}`
  return (
    <div className="audit-fix-result">
      <div className="audit-bar">
        <span className="ms-name">{fix.undone ? 'Fix undone' : fix.files.length === 0 ? 'Nothing changed' : `${fix.complete ? 'Fixed' : 'Partly fixed'}: ${count} changed`}</span>
        <span className="settings-note">{new Date(fix.at).toLocaleString()}{fix.costUsd !== null && ` · ${price(fix.costUsd)}`}</span>
        {!fix.undone && fix.files.length > 0 && <button type="button" className="btn-secondary" onClick={onUndo}>Undo</button>}
      </div>
      {!fix.undone && fix.summary !== '' && <Markdown text={fix.summary} />}
      {!fix.undone && fix.files.map(f => <DiffLines key={f.path} diff={fileDiff(shortPath(f.path), f.before, f.after)} />)}
    </div>
  )
}

/** Settings > Audits: Claude Code's prompt audit for your global instructions and any
 *  project, and the fixes for what it finds, run in the background and out of the chat list. */
export function AuditsSettings({ projects }: { projects: ProjectChoice[] }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null)
  const [runs, setRuns] = useState<AuditRuns>({})
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<({ key: string } & AuditReport) | null>(null)
  const [note, setNote] = useState('')
  const [, setTick] = useState(0)

  // A fix or a new audit of the open report finishing changes what it shows.
  // Before the rows below, which measure every folder first.
  const openKey = open?.key ?? null
  useEffect(() => {
    if (openKey === null || active(runs[openKey]?.status)) return
    let alive = true
    void api.auditReport(openKey).then(r => { if (alive && r !== null) setOpen(o => o?.key === openKey ? { key: openKey, ...r } : o) })
    return () => { alive = false }
  }, [openKey, runs])
  const folders = JSON.stringify(projects.flatMap(p => p.cwd === null ? [] : [{ cwd: p.cwd, dirName: p.dirName }]))
  const finished = Object.entries(runs).filter(([, r]) => !active(r.status)).map(([k, r]) => `${k} ${r.kind} ${r.startedAt}`).join('\n')
  useEffect(() => {
    let alive = true
    void api.auditRows(JSON.parse(folders) as Array<{ cwd: string; dirName: string }>)
      .then(r => { if (alive) setRows(r) }).catch(err => { if (alive) { setRows([]); setError(String(err)) } })
    return () => { alive = false }
  }, [folders, finished])
  useEffect(() => {
    let heard = false
    const off = api.onAuditsChanged(r => { heard = true; setRuns(r) })
    void api.auditRuns().then(r => { if (!heard) setRuns(r) })
    return () => { heard = true; off() }
  }, [])
  const running = Object.values(runs).some(r => r.status === 'running')
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setTick(n => n + 1), 1000)
    return () => clearInterval(t)
  }, [running])

  const names = useMemo(() => new Map(projects.map(p => [p.cwd, p.name])), [projects])
  const nameOf = (key: string): string => key === USER_AUDIT ? 'Your global instructions' : names.get(key) ?? shortPath(key)

  async function view(key: string): Promise<void> {
    const report = await api.auditReport(key)
    if (report !== null) { setError(null); setNote(''); setOpen({ key, ...report }) }
  }
  async function undo(key: string): Promise<void> {
    const left = await api.auditUndo(key)
    setError(left.length === 0 ? null : `Not undone, because ${left.length === 1 ? 'it has' : 'they have'} changed since: ${left.map(shortPath).join(', ')}`)
    const [report, next] = await Promise.all([api.auditReport(key), api.auditRows(JSON.parse(folders) as Array<{ cwd: string; dirName: string }>)])
    if (report !== null) setOpen(o => o?.key === key ? { key, ...report } : o)
    setRows(next)
  }

  if (rows === null) return <p className="settings-note">Measuring each project’s instructions…</p>

  if (open !== null) {
    const run = runs[open.key]
    const { fix } = open
    // Done once, for this report. An older report's fix stays here for its Undo.
    const settled = fix !== null && fix.auditAt === open.at && fix.complete && !fix.undone
    return (
      <div className="audit-report">
        <div className="audit-bar">
          <button type="button" className="btn-secondary" onClick={() => { setError(null); setOpen(null) }}>‹ All audits</button>
          <span className="ms-name">{nameOf(open.key)}</span>
          {active(run?.status) && <button type="button" className="btn-secondary" onClick={() => { void api.auditStop([open.key]) }}>Stop</button>}
        </div>
        {error !== null && <div className="cc-err">{error}</div>}
        {run?.status === 'failed' && <div className="cc-err">{run.error}</div>}
        {run?.status === 'queued' && <div className="settings-note">Waiting</div>}
        {run?.status === 'running' && <Step run={run} />}
        {!active(run?.status) && fix !== null && <FixResult fix={fix} onUndo={() => { void undo(open.key) }} />}
        {!active(run?.status) && !settled && (
          <div className="audit-fix">
            <textarea aria-label="Note for Claude" rows={2} value={note} onChange={e => setNote(e.target.value)}
              placeholder="Anything to tell Claude first, such as answers to what the report asks (optional)" />
            <button type="button" className="btn-primary" title="Runs in the background. You can see each change here and undo it."
              onClick={() => { setError(null); void api.auditFix(open.key, note) }}>Fix these</button>
          </div>
        )}
        <Markdown text={open.report} />
      </div>
    )
  }

  // What's running or waiting first, so it's in view; then your global ones, then by size.
  const busy = (row: AuditRow): number => Number(active(runs[row.key]?.status))
  const sorted = [...rows].sort((a, b) => busy(b) - busy(a) || Number(b.key === USER_AUDIT) - Number(a.key === USER_AUDIT) || b.tokens - a.tokens)
  const due = sorted.filter(r => worthAuditing(r) && !active(runs[r.key]?.status)).map(r => r.key)
  const batch = Object.values(runs).filter(r => r.status !== 'stopped')
  const over = batch.filter(r => !active(r.status)).length
  const pending = Object.entries(runs).filter(([, r]) => active(r.status)).map(([k]) => k)

  return <>
    <p className="settings-note">
      An audit has Claude read your instructions (CLAUDE.md, rules and skills) and report what to trim or fix. It changes nothing until you open the report and choose Fix these, and you can undo that. Both run in the background on your default model, two at a time. They use your plan and don’t appear in the chat list.
    </p>
    {error !== null && <div className="cc-err">{error}</div>}
    <div className="audit-bar">
      <button type="button" className="btn-primary" disabled={due.length === 0} onClick={() => { void api.auditStart(due) }}>
        {due.length === 0 ? (pending.length > 0 ? 'Working…' : 'Nothing needs an audit') : `Audit ${due.length} that need${due.length === 1 ? 's' : ''} it`}
      </button>
      {pending.length > 0 && <button type="button" className="btn-secondary" onClick={() => { void api.auditStop(pending) }}>Stop all</button>}
      {pending.length > 0 && <span className="settings-note">{over} of {batch.length} done</span>}
    </div>
    {pending.length > 0 && (
      <div className="sync-progress audit-progress" role="progressbar" aria-label="Audits" aria-valuemin={0} aria-valuemax={batch.length} aria-valuenow={over}>
        <i style={{ width: `${(over / batch.length) * 100}%` }} />
      </div>
    )}
    <div className="ms-list">
      {sorted.map(row => {
        const run = runs[row.key]
        return (
          <div key={row.key} className="ms-item" data-testid="audit-row">
            <div className="ms-item-head">
              <span className="ms-name">{nameOf(row.key)}</span>
              {worthAuditing(row) && !active(run?.status) && <span className="ms-badge">Worth auditing</span>}
              <span className="mcp-item-actions">
                {row.last !== null && <button type="button" className="btn-secondary" onClick={() => { void view(row.key) }}>View report</button>}
                {active(run?.status)
                  ? <button type="button" className="btn-secondary" onClick={() => { void api.auditStop([row.key]) }}>Stop</button>
                  : <button type="button" className="btn-secondary" onClick={() => { void api.auditStart([row.key]) }}>{row.last === null ? 'Audit' : 'Audit again'}</button>}
              </span>
            </div>
            <div className="settings-note">
              {row.tokens === 0 ? 'No instructions files' : about(row.tokens)}
              {row.last !== null && ` · audited ${new Date(row.last.at).toLocaleDateString()} in ${elapsed(row.last.durationMs)}${row.last.costUsd !== null ? `, ${price(row.last.costUsd)}` : ''}`}
              {row.fix !== null && (row.fix.undone ? ' · fix undone' : ` · fix changed ${row.fix.files} file${row.fix.files === 1 ? '' : 's'}`)}
            </div>
            {run?.status === 'queued' && <div className="settings-note">Waiting</div>}
            {run?.status === 'running' && <Step run={run} />}
            {run?.status === 'failed' && <div className="cc-err">{run.error}</div>}
          </div>
        )
      })}
    </div>
  </>
}
