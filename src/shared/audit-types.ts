/** Settings > Audits: Claude Code's prompt audit (`/doctor prompt-audit`) and the fixes for
 *  what it finds, run unattended and kept out of the chat list. */

/** The audit of your global instructions. Any other key is a project's folder. */
export const USER_AUDIT = 'user'

/** A finished audit, without its report. `tokens`: the instructions' size when it ran. */
export type AuditRecord = { at: number; tokens: number; costUsd: number | null; durationMs: number }

/** A file a fix changed. Null when there was no file. */
export type FixFile = { path: string; before: string | null; after: string | null }

export type AuditFix = {
  at: number
  /** The audit it worked from, by that audit's `at`. */
  auditAt: number
  /** False when it was stopped or failed partway. What it changed can still be undone. */
  complete: boolean
  undone: boolean
  /** Claude's own account of it, with anything left for the user to decide. */
  summary: string
  files: FixFile[]
  costUsd: number | null
  durationMs: number
}

export type AuditReport = { at: number; report: string; fix: AuditFix | null }

export type AuditRow = {
  key: string
  /** Estimated from the files on disk, so listing costs nothing. */
  tokens: number
  biggest: { path: string; tokens: number } | null
  last: AuditRecord | null
  /** The latest fix, if one changed anything or finished. */
  fix: { at: number; files: number; undone: boolean } | null
}

export type AuditRun = {
  kind: 'audit' | 'fix'
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  /** What it's doing now, such as "Reading CLAUDE.md". */
  step: string | null
  startedAt: number | null
  error: string | null
}

/** This batch by key: what's waiting, running and finished since the audits were last all done. */
export type AuditRuns = Record<string, AuditRun>
