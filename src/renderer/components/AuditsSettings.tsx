import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { USER_AUDIT, type AuditRow, type AuditRuns } from '../../shared/audit-types'
import { AUDIT_FILE_TOKENS, AUDIT_MEMORY_TOKENS, offerAudit, shortPath } from '../recommend'
import type { ProjectChoice } from './ClaudeCodeSettings'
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

const about = (tokens: number): string => tokens < 1000 ? `about ${tokens} tokens` : `about ${(tokens / 1000).toFixed(1).replace(/\.0$/, '')}k tokens`

/** Settings > Audits: Claude Code's prompt audit for your global instructions and any
 *  project, run in the background. The reports stay here, out of the chat list. */
export function AuditsSettings({ projects, onFix }: {
  projects: ProjectChoice[]
  /** Opens a normal chat with the report, to make the changes. Answers an error to show. */
  onFix: (key: string, report: string) => Promise<string | null> | void
}) {
  const [rows, setRows] = useState<AuditRow[] | null>(null)
  const [runs, setRuns] = useState<AuditRuns>({})
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<{ key: string; report: string } | null>(null)
  const [, setTick] = useState(0)

  const folders = JSON.stringify(projects.flatMap(p => p.cwd === null ? [] : [{ cwd: p.cwd, dirName: p.dirName }]))
  const finished = Object.entries(runs).filter(([, r]) => r.status === 'done').map(([k, r]) => `${k} ${r.startedAt}`).join('\n')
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
    if (report !== null) { setError(null); setOpen({ key, report }) }
  }
  async function fix(key: string, report: string): Promise<void> {
    const problem = await onFix(key, report)
    if (typeof problem === 'string') setError(problem)
  }

  if (rows === null) return <p className="settings-note">Measuring each project’s instructions…</p>

  if (open !== null) return (
    <div className="audit-report">
      <div className="audit-bar">
        <button type="button" className="btn-secondary" onClick={() => setOpen(null)}>‹ All audits</button>
        <span className="ms-name">{nameOf(open.key)}</span>
        <button type="button" className="btn-primary" title="Opens a normal chat with this report. It asks before each change."
          onClick={() => { void fix(open.key, open.report) }}>Fix these in a chat</button>
      </div>
      {error !== null && <div className="cc-err">{error}</div>}
      <Markdown text={open.report} />
    </div>
  )

  // What's running or waiting first, so it's in view; then your global ones, then by size.
  const busy = (row: AuditRow): number => Number(active(runs[row.key]?.status))
  const sorted = [...rows].sort((a, b) => busy(b) - busy(a) || Number(b.key === USER_AUDIT) - Number(a.key === USER_AUDIT) || b.tokens - a.tokens)
  const due = sorted.filter(r => worthAuditing(r) && !active(runs[r.key]?.status)).map(r => r.key)
  const batch = Object.values(runs).filter(r => r.status !== 'stopped')
  const over = batch.filter(r => !active(r.status)).length
  const pending = Object.entries(runs).filter(([, r]) => active(r.status)).map(([k]) => k)

  return <>
    <p className="settings-note">
      An audit has Claude read your instructions (CLAUDE.md, rules and skills) and report what to trim or fix. It can’t change any files. Audits run in the background on your default model, two at a time. They use your plan, and don’t appear in the chat list.
    </p>
    {error !== null && <div className="cc-err">{error}</div>}
    <div className="audit-bar">
      <button type="button" className="btn-primary" disabled={due.length === 0} onClick={() => { void api.auditStart(due) }}>
        {due.length === 0 ? (pending.length > 0 ? 'Auditing…' : 'Nothing needs an audit') : `Audit ${due.length} that need${due.length === 1 ? 's' : ''} it`}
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
              {row.last !== null && ` · audited ${new Date(row.last.at).toLocaleDateString()} in ${elapsed(row.last.durationMs)}${row.last.costUsd !== null ? `, $${row.last.costUsd.toFixed(2)} at list price` : ''}`}
            </div>
            {run?.status === 'queued' && <div className="settings-note">Waiting</div>}
            {run?.status === 'running' && <div className="audit-step" role="status">{run.step ?? 'Working'} · {elapsed(Date.now() - (run.startedAt ?? Date.now()))}</div>}
            {run?.status === 'failed' && <div className="cc-err">{run.error}</div>}
          </div>
        )
      })}
    </div>
  </>
}
