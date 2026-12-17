import { spawn } from 'node:child_process'
import type { HookScope } from '../../shared/command-panels-types'

/** Settings edits made by Claude Code itself (`claude edit-hook --json`, written for the VS Code
 *  extension), so its own checks apply: a duplicate or policy-blocked hook is refused, and a
 *  hook's stored headers survive a change. Payloads were worked out against 2.1.351. */

const SOURCE: Record<HookScope, string> = { user: 'userSettings', project: 'projectSettings', local: 'localSettings' }

export type HookEditInput = { op: 'add' | 'remove'; scope: HookScope; event: string; matcher: string | null; hook: Record<string, unknown> }

export function hookEdit(e: HookEditInput): Record<string, unknown> {
  const source = SOURCE[e.scope]
  const where = { event: e.event, source, ...(e.matcher !== null && e.matcher !== '' ? { matcher: e.matcher } : {}) }
  return e.op === 'add' ? { op: 'add', ...where, hook: e.hook } : { op: 'remove', event: e.event, source, target: { ...where, hook: e.hook } }
}

export type CliEditReply = { ok: true } | { ok: false; error: string; code: string | null }

/** The JSON line Claude Code answers with; null when it didn't answer with one (an older
 *  version without the command). */
export function parseCliEditReply(stdout: string): CliEditReply | null {
  const line = stdout.split('\n').find(l => l.trim().startsWith('{'))
  if (line === undefined) return null
  let v: unknown
  try { v = JSON.parse(line) } catch { return null }
  if (typeof v !== 'object' || v === null || typeof (v as { ok?: unknown }).ok !== 'boolean') return null
  const r = v as { ok: boolean; error?: unknown; code?: unknown }
  if (r.ok) return { ok: true }
  const raw = typeof r.error === 'string' ? r.error.replace(/^edit_\w+:\s*/, '') : 'Claude Code refused the change.'
  return { ok: false, error: raw.charAt(0).toUpperCase() + raw.slice(1), code: typeof r.code === 'string' ? r.code : null }
}

/** These commands refuse to run "from an editor started inside a Claude Code session", which
 *  they tell from these variables (set when Delegatto itself was started from a terminal
 *  chat). Everything else is kept, the config folder and keys included. */
export function cliEditEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(env)) {
    if (k === 'CLAUDECODE' || (k.startsWith('CLAUDE_CODE_') && k !== 'CLAUDE_CODE_TMPDIR') || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT') continue
    out[k] = v
  }
  return out
}

/** Runs `claude <command> --json` in `cwd` with `payload` on stdin. Null when this Claude
 *  Code has no such command. */
export function runCliEdit(bin: string, cwd: string, command: 'edit-hook' | 'edit-skill-overrides', payload: object, timeoutMs = 30_000): Promise<CliEditReply | null> {
  return new Promise(resolve => {
    let out = ''
    const child = spawn(bin, [command, '--json'], { cwd, env: cliEditEnv(process.env), windowsHide: true })
    const timer = setTimeout(() => { child.kill(); resolve(null) }, timeoutMs)
    child.stdout.on('data', (d: Buffer) => { out += d.toString('utf8') })
    child.stderr.on('data', () => { /* the same error, in words; stdout has it as JSON */ })
    child.on('error', () => { clearTimeout(timer); resolve(null) })
    child.on('close', () => { clearTimeout(timer); resolve(parseCliEditReply(out)) })
    child.stdin.end(JSON.stringify(payload))
  })
}
