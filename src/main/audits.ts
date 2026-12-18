import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { atomicWriteText } from './manage/safe-file'
import { defaultSpawn, type ChildLike, type SpawnFn } from './engine/transport'
import { REFUSED, fixArgs, fixPrompt, mayFix, readDenials, readExact, restore, withCurrent } from './audit-fix'
import { USER_AUDIT, type AuditFix, type AuditRecord, type AuditReport, type AuditRow, type AuditRun, type AuditRuns } from '../shared/audit-types'

/** Claude Code's prompt audit and its fixes, run in the background for Settings > Audits. Checked on
 *  2.1.352: unattended it asks nothing, and its last message is the report. Node-only. */

const PROMPT = '/doctor prompt-audit'
const AT_ONCE = 2
/** The global audit took three minutes on Haiku; this only catches one that's stuck. */
const TIMEOUT_MS = 30 * 60_000
const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_IMPORT_DEPTH = 5
/** Instructions files measure close to this against Claude Code's own count. */
const BYTES_PER_TOKEN = 3
/** How much of MEMORY.md Claude Code loads. */
const MEMORY_LINES = 200

const same = (path: string): string => resolve(path).toLowerCase()
const messageOf = (err: unknown): string => err instanceof Error ? err.message : String(err)

function readText(path: string): string | null {
  try {
    const st = statSync(path)
    return st.isFile() && st.size <= MAX_FILE_BYTES ? readFileSync(path, 'utf8') : null
  } catch { return null }
}

/** The files a CLAUDE.md pulls in with @path, outside code. */
function importsOf(text: string, from: string): string[] {
  const prose = text.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ')
  return [...prose.matchAll(/(?:^|\s)@([^\s@]+)/g)].map(m => {
    const path = m[1]!
    if (/^~[\\/]/.test(path)) return join(homedir(), path.slice(2))
    return isAbsolute(path) ? path : join(dirname(from), path)
  })
}

export type InstructionsSize = { tokens: number; biggest: { path: string; tokens: number } | null }

/** Roughly what loads into every chat: a project's own instructions, or with no `cwd` your
 *  global ones. Read from the files, so it starts no Claude process. */
export function instructionsSize(cwd: string | null, claudeDir: string, projectDir: string | null = null): InstructionsSize {
  const seen = new Set<string>()
  const files: Array<{ path: string; tokens: number }> = []
  const count = (path: string, text: string): void => { files.push({ path, tokens: Math.ceil(Buffer.byteLength(text) / BYTES_PER_TOKEN) }) }
  const add = (path: string, depth = 0): void => {
    if (seen.has(same(path))) return
    seen.add(same(path))
    const text = readText(path)
    if (text === null) return
    count(path, text)
    if (depth < MAX_IMPORT_DEPTH) for (const next of importsOf(text, path)) add(next, depth + 1)
  }
  const addRules = (dir: string): void => {
    try { for (const name of readdirSync(dir)) if (/\.md$/i.test(name)) add(join(dir, name)) } catch { /* no rules */ }
  }
  const globalFile = join(claudeDir, 'CLAUDE.md')
  if (cwd === null) {
    add(globalFile)
    addRules(join(claudeDir, 'rules'))
  } else {
    // Your global file counts in its own row, even for a project in your home folder.
    seen.add(same(globalFile))
    for (let dir = cwd; ; dir = dirname(dir)) {
      add(join(dir, 'CLAUDE.md'))
      if (dir === dirname(dir)) break
    }
    add(join(cwd, '.claude', 'CLAUDE.md'))
    add(join(cwd, 'CLAUDE.local.md'))
    if (same(join(cwd, '.claude')) !== same(claudeDir)) addRules(join(cwd, '.claude', 'rules'))
    const memory = projectDir === null ? null : join(projectDir, 'memory', 'MEMORY.md')
    const text = memory === null ? null : readText(memory)
    if (memory !== null && text !== null) count(memory, text.split('\n').slice(0, MEMORY_LINES).join('\n') + '\n')
  }
  return {
    tokens: files.reduce((n, f) => n + f.tokens, 0),
    biggest: files.reduce<InstructionsSize['biggest']>((best, f) => (best === null || f.tokens > best.tokens ? f : best), null)
  }
}

/** Read-only: no file edits and no shell, whatever the user's own rules allow. */
export function auditArgs(claudeDir: string, model: string | null): string[] {
  const settings = { disableAllHooks: true, permissions: { deny: readDenials(claudeDir) } }
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config',
    '--permission-mode', 'default',
    '--disallowedTools', 'Edit,Write,MultiEdit,NotebookEdit,Bash,PowerShell',
    '--settings', JSON.stringify(settings),
    ...(model === null ? [] : ['--model', model])
  ]
}

export function stepOf(tool: string, input: unknown): string {
  const path = (input as { file_path?: unknown } | null)?.file_path
  if (tool === 'Read' && typeof path === 'string') {
    const name = path.split(/[\\/]/).pop()!
    return name === 'prompt-audit.md' ? 'Reading Claude Code’s audit guide' : `Reading ${name}`
  }
  if ((tool === 'Edit' || tool === 'Write') && typeof path === 'string') return `Editing ${path.split(/[\\/]/).pop()}`
  if (tool === 'Glob') return 'Looking for instruction files'
  if (tool === 'Grep') return 'Searching the files'
  return 'Working'
}

type Stored = AuditRecord & { report: string; fix?: AuditFix | null }
type Asked = { subtype?: string; tool_name?: string; input?: { file_path?: unknown } }
type Row = { type?: string; is_error?: boolean; result?: unknown; total_cost_usd?: unknown; message?: { content?: unknown }; request_id?: unknown; request?: Asked }
const costOf = (row: Row | null): number | null => typeof row?.total_cost_usd === 'number' ? row.total_cost_usd : null

export class AuditService {
  private readonly stored: Record<string, Stored>
  private state: AuditRuns = {}
  private readonly children = new Map<string, { child: ChildLike; timer: ReturnType<typeof setTimeout>; settle: () => void }>()
  /** What the user added to each waiting fix. */
  private readonly notes = new Map<string, string>()
  private listener: (runs: AuditRuns) => void = () => {}

  constructor(private readonly opts: {
    storePath: string; claudeDir: () => string; claudeBin: () => string; model: () => string | null
    /** A fix or its undo changed instruction files. */
    onFilesChanged?: (key: string) => void
    spawnFn?: SpawnFn; now?: () => number
  }) {
    let saved: unknown = null
    try { saved = JSON.parse(readFileSync(opts.storePath, 'utf8')) } catch { /* none yet */ }
    this.stored = typeof saved === 'object' && saved !== null && !Array.isArray(saved) ? saved as Record<string, Stored> : {}
    // A fix cut off by the app closing never recorded how it left its files.
    for (const s of Object.values(this.stored)) {
      if (s.fix != null && !s.fix.complete && !s.fix.undone && s.fix.files.some(f => f.after === f.before)) s.fix = { ...s.fix, files: withCurrent(s.fix.files).filter(f => f.after !== f.before) }
    }
  }

  onChange(cb: (runs: AuditRuns) => void): void { this.listener = cb }
  runs(): AuditRuns { return this.state }
  /** Waiting or running, so a restart for an update holds off. */
  active(): number { return Object.keys(this.state).filter(k => this.isActive(k)).length }
  report(key: string): AuditReport | null {
    const s = this.stored[key]
    return s === undefined ? null : { at: s.at, report: s.report, fix: this.fixOf(key) }
  }

  rows(projects: Array<{ cwd: string; dirName: string }>): AuditRow[] {
    const claudeDir = this.opts.claudeDir()
    const seen = new Set([same(claudeDir)])
    const row = (key: string, size: InstructionsSize): AuditRow => {
      const s = this.stored[key], fix = this.fixOf(key)
      return {
        key, ...size,
        last: s === undefined ? null : { at: s.at, tokens: s.tokens, costUsd: s.costUsd, durationMs: s.durationMs },
        fix: fix === null ? null : { at: fix.at, files: fix.files.length, undone: fix.undone }
      }
    }
    const out = [row(USER_AUDIT, instructionsSize(null, claudeDir))]
    for (const { cwd, dirName } of projects) {
      if (seen.has(same(cwd)) || !existsSync(cwd)) continue
      seen.add(same(cwd))
      out.push(row(cwd, instructionsSize(cwd, claudeDir, join(claudeDir, 'projects', basename(dirName)))))
    }
    return out
  }

  start(keys: string[]): void { this.enqueue(keys, 'audit') }

  /** Makes the changes the last report proposed. `note`: what the user wants Claude to know. */
  fix(key: string, note: string): void {
    if (this.stored[key] === undefined || this.isActive(key)) return
    this.notes.set(key, note)
    this.enqueue([key], 'fix')
  }

  /** Puts back what the last fix changed. Answers the files it left, changed since by someone else. */
  undo(key: string): string[] {
    const fix = this.fixOf(key)
    if (fix === null || fix.undone) return []
    if (this.isActive(key)) return fix.files.map(f => f.path)
    const left = restore(fix.files)
    this.stored[key]!.fix = { ...fix, undone: left.length === 0 }
    this.save()
    if (left.length < fix.files.length) this.opts.onFilesChanged?.(key)
    return left
  }

  stop(keys: string[]): void {
    // Everything is marked first, so stopping a running one doesn't start the next.
    const active = keys.filter(k => this.isActive(k))
    for (const key of active) this.set(key, { ...this.state[key]!, status: 'stopped', step: null })
    for (const key of active) {
      const held = this.children.get(key)
      this.release(key)?.kill()
      held?.settle()
    }
    if (active.length > 0) this.listener(this.state)
    this.pump()
  }

  dispose(): void {
    this.listener = () => {}
    this.stop(Object.keys(this.state))
  }

  private isActive(key: string): boolean { return ['queued', 'running'].includes(this.state[key]?.status ?? '') }
  private fixOf(key: string): AuditFix | null {
    const fix = this.stored[key]?.fix ?? null
    return fix !== null && (fix.complete || fix.files.length > 0) ? fix : null
  }
  private folder(key: string): string { return key === USER_AUDIT ? this.opts.claudeDir() : key }
  private now(): number { return (this.opts.now ?? Date.now)() }
  private save(): void { atomicWriteText(this.opts.storePath, JSON.stringify(this.stored)) }
  private set(key: string, run: AuditRun): void {
    this.state = { ...this.state, [key]: run }
    this.listener(this.state)
  }
  private release(key: string): ChildLike | null {
    const held = this.children.get(key)
    if (held === undefined) return null
    clearTimeout(held.timer)
    this.children.delete(key)
    return held.child
  }

  private enqueue(keys: string[], kind: AuditRun['kind']): void {
    if (this.active() === 0) this.state = {}
    for (const key of new Set(keys)) {
      if (this.isActive(key)) continue
      this.set(key, existsSync(this.folder(key))
        ? { kind, status: 'queued', step: null, startedAt: null, error: null }
        : { kind, status: 'failed', step: null, startedAt: null, error: 'That folder no longer exists.' })
    }
    this.pump()
  }

  private pump(): void {
    for (const key of Object.keys(this.state)) {
      if (this.children.size >= AT_ONCE) return
      if (this.state[key]!.status === 'queued') this.run(key, this.state[key]!.kind)
    }
  }

  private saveAudit(key: string, result: Row, text: string, startedAt: number): void {
    this.stored[key] = {
      at: this.now(), tokens: this.rows(key === USER_AUDIT ? [] : [{ cwd: key, dirName: key.replace(/[^A-Za-z0-9]/g, '-') }]).at(-1)!.tokens,
      costUsd: costOf(result), durationMs: this.now() - startedAt, report: text, fix: this.stored[key]?.fix ?? null
    }
    this.save()
  }

  /** One fix's record: answers Claude's requests to edit, keeping each original first. */
  private fixing(key: string, startedAt: number): { answer: (asked: Asked) => object; settle: (result: Row | null, text: string) => void } {
    const root = this.folder(key), auditAt = this.stored[key]!.at
    const earlier = this.stored[key]!.fix ?? null
    // Finishing one that stopped partway still undoes to the files before either.
    let files = earlier !== null && earlier.auditAt === auditAt && !earlier.complete && !earlier.undone
      ? earlier.files.filter(f => { try { return readExact(f.path) === f.after } catch { return false } }) : []
    const record = (over: Partial<AuditFix>): AuditFix =>
      ({ at: this.now(), auditAt, complete: false, undone: false, summary: '', files, costUsd: null, durationMs: this.now() - startedAt, ...over })
    let mine: AuditFix | null = null
    const answer = ({ tool_name: tool, input }: Asked): object => {
      const path = input?.file_path
      if ((tool !== 'Edit' && tool !== 'Write') || typeof path !== 'string' || !mayFix(path, root, this.opts.claudeDir(), key === USER_AUDIT)) return { behavior: 'deny', message: REFUSED }
      const full = resolve(root, path)
      try {
        if (!files.some(f => same(f.path) === same(full))) {
          const before = readExact(full)
          files = [...files, { path: full, before, after: before }]
          this.stored[key]!.fix = mine = record({})
          this.save()
        }
        return { behavior: 'allow', updatedInput: input }
      } catch (err) {
        return { behavior: 'deny', message: `Delegatto couldn’t keep a copy of this file, so it can’t be changed: ${messageOf(err)}` }
      }
    }
    const settle = (result: Row | null, text: string): void => {
      // A later fix, or an undo, has this record now.
      if (mine !== null && this.stored[key]!.fix !== mine) return
      const complete = result !== null && result.is_error !== true
      if (mine === null && !complete) return
      const changed = withCurrent(files).filter(f => f.after !== f.before)
      const before = JSON.stringify(mine?.files.filter(f => f.after !== f.before) ?? [])
      files = changed
      this.stored[key]!.fix = mine = record({ complete, summary: complete ? text : '', costUsd: costOf(result) })
      this.save()
      if (JSON.stringify(changed) !== before) this.opts.onFilesChanged?.(key)
    }
    return { answer, settle }
  }

  private run(key: string, kind: AuditRun['kind']): void {
    const startedAt = this.now()
    const claudeDir = this.opts.claudeDir()
    const fixing = kind === 'fix' ? this.fixing(key, startedAt) : null
    let child: ChildLike
    try {
      const args = (kind === 'fix' ? fixArgs : auditArgs)(claudeDir, this.opts.model())
      child = (this.opts.spawnFn ?? defaultSpawn)(this.opts.claudeBin(), args, this.folder(key))
    } catch (err) {
      this.set(key, { kind, status: 'failed', step: null, startedAt, error: messageOf(err) })
      return
    }
    // False once it's stopped, or a later run of the same folder has taken over.
    const current = (): boolean => this.children.get(key)?.child === child
    const got: { result: Row | null } = { result: null }
    /** Records how an unfinished fix left its files. Its originals were saved before each edit. */
    const settle = (): void => { try { fixing?.settle(null, '') } catch { /* read again on the next start */ } }
    const end = (status: 'done' | 'failed', error: string | null): void => {
      if (!current()) return
      this.release(key)
      if (status === 'failed') settle()
      this.set(key, { kind, status, step: null, startedAt, error })
      this.pump()
    }
    const timer = setTimeout(() => { end('failed', 'It took longer than 30 minutes, so it was stopped.'); child.kill() }, TIMEOUT_MS)
    timer.unref?.()
    this.children.set(key, { child, timer, settle })
    this.set(key, { kind, status: 'running', step: 'Starting', startedAt, error: null })

    const onRow = (row: Row): void => {
      if (!current()) return
      if (row.type === 'control_request' && row.request?.subtype === 'can_use_tool') {
        const response = fixing?.answer(row.request) ?? { behavior: 'deny', message: REFUSED }
        child.stdin.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: row.request_id, response } }) + '\n')
        return
      }
      // With its input still open it would wait for another message.
      if (row.type === 'result') { got.result = row; if (kind === 'fix') child.stdin.end(); return }
      if (row.type !== 'assistant' || !Array.isArray(row.message?.content)) return
      for (const part of row.message.content as Array<{ type?: string; name?: string; input?: unknown }>) {
        if (part?.type === 'tool_use') this.set(key, { kind, status: 'running', step: stepOf(part.name ?? '', part.input), startedAt, error: null })
      }
    }
    let buffered = ''
    const decoder = new StringDecoder('utf8')
    child.stdout.on('data', (chunk: Buffer) => {
      buffered += decoder.write(chunk)
      const lines = buffered.split('\n')
      buffered = lines.pop()!
      for (const line of lines) {
        let row: unknown
        try { row = JSON.parse(line) } catch { continue }
        if (typeof row === 'object' && row !== null) onRow(row as Row)
      }
    })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-2000) })

    let ended = false
    const finish = (): void => {
      // Both 'close' and 'exit' end up here. A second look could take the user's own edits for the fix's.
      if (ended) return
      ended = true
      if (!current()) {
        // Stopped: its last edit may have landed after the stop.
        settle()
        if (kind === 'fix') this.listener({ ...this.state })
        return
      }
      const { result } = got
      const text = typeof result?.result === 'string' ? result.result.trim() : ''
      // An older Claude Code has no prompt audit, and answers this as if it had worked.
      if (kind === 'audit' && /^Unknown (?:command|skill)\b/i.test(text)) { end('failed', 'This version of Claude Code has no prompt audit. Update it and try again.'); return }
      if (result === null || result.is_error === true || text === '') { end('failed', text || stderr.trim() || 'Claude Code stopped before it finished.'); return }
      try {
        if (fixing !== null) fixing.settle(result, text)
        else this.saveAudit(key, result, text, startedAt)
        end('done', null)
      } catch (err) {
        end('failed', `The ${kind === 'fix' ? 'result' : 'report'} couldn’t be saved: ${messageOf(err)}`)
      }
    }
    const events = child as unknown as { on(event: string, cb: (arg: unknown) => void): void }
    // 'close' follows the last output; 'exit' can come before it, so it only backs that up.
    events.on('close', finish)
    events.on('exit', () => { setTimeout(finish, 2000).unref?.() })
    events.on('error', err => { end('failed', messageOf(err)) })
    const stdin = child.stdin as unknown as { on(event: 'error', cb: () => void): void }
    stdin.on('error', () => { /* it exited first; its own error says why */ })
    if (kind === 'audit') { child.stdin.end(PROMPT); return }
    const prompt = fixPrompt(this.stored[key]!.report, this.notes.get(key) ?? '', key === USER_AUDIT)
    child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } }) + '\n')
  }
}
