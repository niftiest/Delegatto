/** Settings > Audits: Claude Code's prompt audit (`/doctor prompt-audit`), run unattended
 *  and kept out of the chat list. */

/** The audit of your global instructions. Any other key is a project's folder. */
export const USER_AUDIT = 'user'

/** A finished audit, without its report. `tokens`: the instructions' size when it ran. */
export type AuditRecord = { at: number; tokens: number; costUsd: number | null; durationMs: number }

export type AuditRow = {
  key: string
  /** Estimated from the files on disk, so listing costs nothing. */
  tokens: number
  biggest: { path: string; tokens: number } | null
  last: AuditRecord | null
}

export type AuditRun = {
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  /** What it's doing now, such as "Reading CLAUDE.md". */
  step: string | null
  startedAt: number | null
  error: string | null
}

/** This batch by key: what's waiting, running and finished since the audits were last all done. */
export type AuditRuns = Record<string, AuditRun>
