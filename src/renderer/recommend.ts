import type { ContextUsage } from '../shared/project-options'

/** When the chat suggests compacting it, or auditing its project's instructions
 *  (Claude Code's `/doctor prompt-audit`). Pure rules; RecommendBanner shows them. */

/** What a chat is sent to make the changes an audit proposed. */
export function fixAuditPrompt(report: string): string {
  return `This is a prompt audit of the instructions in this folder. Check each finding against the files as they are now, then make the proposed edits one at a time. Ask me about anything the report leaves for me to decide, and don't change anything it doesn't mention.\n\n<audit-report>\n${report}\n</audit-report>`
}

/** How full a chat is before compacting is suggested. */
export const CONTEXT_WARN_PERCENT = 80
/** After "Not now", how much fuller before it's suggested again. */
export const COMPACT_REGROW_POINTS = 5

/** Memory files (CLAUDE.md and its imports) load into every chat; past these sizes an
 *  audit is likely to find something to trim. */
export const AUDIT_MEMORY_TOKENS = 10_000
export const AUDIT_FILE_TOKENS = 5_000
export const AUDIT_SKILLS_TOKENS = 15_000
/** After "Not now", the audit waits this long, or until the instructions grow a quarter. */
export const AUDIT_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000
export const AUDIT_REGROW = 1.25

/** Memory files Claude Code loads in every project: the user's own (~/.claude) and an
 *  admin's managed policy. The rest (CLAUDE.md files in the project, its rules and its
 *  auto-memory) belong to the project. */
const GLOBAL_TYPES = new Set(['User', 'Managed'])

export type AuditScope = 'project' | 'user'

export type InstructionsLoad = {
  scope: AuditScope
  memoryTokens: number
  skillsTokens: number
  total: number
  /** The largest memory file, when one is. */
  biggest: { path: string; tokens: number } | null
}

/** What loads into every chat, when it's big enough to be worth an audit: the project's own
 *  files, or the user's global ones plus the skills listing (skills are mostly installed
 *  for the user, and Claude Code reports them as one total). Kept apart so global weight
 *  is suggested, and put off, once for the app rather than in every project. */
export function heavyInstructions(inst: ContextUsage['instructions'] | null | undefined, scope: AuditScope): InstructionsLoad | null {
  if (inst === undefined || inst === null) return null
  const files = inst.memoryFiles.filter(f => GLOBAL_TYPES.has(f.type) === (scope === 'user'))
  const skillsTokens = scope === 'user' ? inst.skillsTokens : 0
  const memoryTokens = files.reduce((n, f) => n + f.tokens, 0)
  const top = files.reduce<{ path: string; tokens: number } | null>((best, f) => (best === null || f.tokens > best.tokens ? { path: f.path, tokens: f.tokens } : best), null)
  const heavy = memoryTokens >= AUDIT_MEMORY_TOKENS || (top !== null && top.tokens >= AUDIT_FILE_TOKENS) || skillsTokens >= AUDIT_SKILLS_TOKENS
  if (!heavy) return null
  return { scope, memoryTokens, skillsTokens, total: memoryTokens + skillsTokens, biggest: top }
}

export type AuditNudge = { at: number; tokens: number }

/** Whether to suggest the audit, given when it was last put off (or run) and how big the
 *  instructions were then. */
export function offerAudit(load: InstructionsLoad | null, last: AuditNudge | undefined, now: number): boolean {
  if (load === null) return false
  if (last === undefined) return true
  return now - last.at > AUDIT_SNOOZE_MS || load.total >= last.tokens * AUDIT_REGROW
}

/** Whether to suggest compacting: full enough, Claude idle, and fuller than when the user
 *  last said "Not now". */
export function offerCompact(ctx: ContextUsage | null, running: boolean, dismissedAt: number | undefined): boolean {
  if (ctx === null || running || ctx.percent < CONTEXT_WARN_PERCENT) return false
  return dismissedAt === undefined || ctx.percent >= dismissedAt + COMPACT_REGROW_POINTS
}

/** A file's folder and name, for a one-line mention. */
export function shortPath(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).slice(-2).join('/')
}
