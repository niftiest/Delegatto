import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuditService, auditArgs, instructionsSize, stepOf } from '../src/main/audits'

let root: string, claudeDir: string, cwd: string
/** What the folders above the test's own add: a temp folder can be inside a home with a CLAUDE.md. */
let above = 0
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'audits-'))
  claudeDir = join(root, 'home', '.claude'); cwd = join(root, 'work', 'proj')
  mkdirSync(claudeDir, { recursive: true }); mkdirSync(cwd, { recursive: true })
  above = instructionsSize(cwd, claudeDir).tokens
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const write = (path: string, text: string): void => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text) }

class FakeChild extends EventEmitter {
  stdout = new PassThrough(); stderr = new PassThrough(); stdin = new PassThrough(); killed = false
  kill(): void { this.killed = true; this.emit('close', null) }
  say(row: object): void { this.stdout.write(JSON.stringify(row) + '\n') }
}
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 5))

function service(extra: { storePath?: string } = {}): { audits: AuditService; children: FakeChild[]; calls: Array<{ args: string[]; cwd: string }> } {
  const children: FakeChild[] = [], calls: Array<{ args: string[]; cwd: string }> = []
  const audits = new AuditService({
    storePath: extra.storePath ?? join(root, 'audits.json'), claudeDir: () => claudeDir, claudeBin: () => 'claude', model: () => 'haiku', now: () => 1000,
    spawnFn: (_bin, args, dir) => { const c = new FakeChild(); children.push(c); calls.push({ args, cwd: dir }); return c as never }
  })
  return { audits, children, calls }
}
const finish = async (child: FakeChild, result: object): Promise<void> => { child.say({ type: 'result', ...result }); await tick(); child.emit('close', 0); await tick() }

describe('how big a project\'s instructions are', () => {
  it('counts its files, its rules, what they import and the folders above, but not your global ones', () => {
    write(join(claudeDir, 'CLAUDE.md'), 'g'.repeat(900))
    write(join(cwd, 'CLAUDE.md'), 'see @docs/big.md\n' + 'a'.repeat(283))
    write(join(cwd, 'docs', 'big.md'), 'b'.repeat(60_000))
    write(join(cwd, '.claude', 'rules', 'x.md'), 'c'.repeat(300))
    write(join(root, 'work', 'CLAUDE.md'), 'd'.repeat(600))
    const size = instructionsSize(cwd, claudeDir)
    expect(size.tokens).toBe(above + 100 + 20_000 + 100 + 200)
    expect(size.biggest).toEqual({ path: join(cwd, 'docs', 'big.md'), tokens: 20_000 })
    expect(instructionsSize(null, claudeDir).tokens).toBe(300)
  })
  it('counts each file once, however files import each other, and ignores @ in code', () => {
    write(join(cwd, 'CLAUDE.md'), '@a.md\n@a.md\n`@code.md`\n```\n@code.md\n```\n')
    write(join(cwd, 'a.md'), '@CLAUDE.md ' + 'a'.repeat(289))
    write(join(cwd, 'code.md'), 'x'.repeat(9000))
    expect(instructionsSize(cwd, claudeDir).tokens).toBeLessThan(above + 150)
  })
  it('counts only what loads of Claude\'s auto memory', () => {
    const projectDir = join(claudeDir, 'projects', 'p')
    write(join(projectDir, 'memory', 'MEMORY.md'), 'line\n'.repeat(400))
    write(join(projectDir, 'memory', 'note.md'), 'n'.repeat(9000))
    expect(instructionsSize(cwd, claudeDir, projectDir).tokens).toBe(above + 334)
  })
})

describe('running an audit', () => {
  it('saves no chat, can\'t change files, and can\'t read your sign-in', () => {
    const args = auditArgs('C:\\Users\\A B\\.claude', 'haiku')
    expect(args).toContain('--no-session-persistence')
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('default')
    expect(args[args.indexOf('--model') + 1]).toBe('haiku')
    for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell']) expect(args[args.indexOf('--disallowedTools') + 1]!.split(',')).toContain(tool)
    const settings = JSON.parse(args[args.indexOf('--settings') + 1]!)
    expect(settings.disableAllHooks).toBe(true)
    expect(settings.permissions.deny).toContain('Read(//c/Users/A B/.claude/.credentials.json)')
    expect(auditArgs('/h/.claude', null)).not.toContain('--model')
  })

  it('runs two at a time, shows each step, and keeps the report', async () => {
    write(join(cwd, 'CLAUDE.md'), 'a'.repeat(300))
    const { audits, children, calls } = service()
    const other = join(root, 'other'); mkdirSync(other)
    audits.start(['user', cwd, other, cwd])
    expect(calls.map(c => c.cwd)).toEqual([claudeDir, cwd])
    expect(audits.runs()[other]!.status).toBe('queued')
    expect(audits.active()).toBe(3)
    children[1]!.say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'C:\\p\\CLAUDE.md' } }] } })
    await tick()
    expect(audits.runs()[cwd]).toMatchObject({ status: 'running', step: 'Reading CLAUDE.md' })
    await finish(children[1]!, { subtype: 'success', is_error: false, result: '## Report', total_cost_usd: 0.2 })
    expect(audits.runs()[cwd]!.status).toBe('done')
    expect(calls[2]!.cwd).toBe(other)
    // A new service reads it back, as after a restart.
    const later = service().audits
    expect(later.report(cwd)).toEqual({ at: 1000, report: '## Report', fix: null })
    expect(later.rows([{ cwd, dirName: 'p' }]).find(r => r.key === cwd)!.last).toEqual({ at: 1000, tokens: above + 100, costUsd: 0.2, durationMs: 0 })
  })

  it('says why one failed, and keeps the last good report', async () => {
    const { audits, children } = service()
    audits.start([cwd]); await finish(children[0]!, { subtype: 'success', is_error: false, result: 'good' })
    audits.start([cwd]); await finish(children[1]!, { subtype: 'success', is_error: true, result: 'Not logged in' })
    expect(audits.runs()[cwd]).toMatchObject({ status: 'failed', error: 'Not logged in' })
    audits.start([cwd]); await finish(children[2]!, { subtype: 'success', is_error: false, result: 'Unknown command: /doctor' })
    expect(audits.runs()[cwd]!.status).toBe('failed')
    audits.start([cwd]); children[3]!.stderr.write('boom'); await tick(); children[3]!.emit('close', 1); await tick()
    expect(audits.runs()[cwd]).toMatchObject({ status: 'failed', error: 'boom' })
    expect(audits.report(cwd)!.report).toBe('good')
  })

  it('stops what is running and what is waiting', () => {
    const { audits, children } = service()
    const dirs = ['a', 'b', 'c'].map(n => { const d = join(root, n); mkdirSync(d); return d })
    audits.start(dirs)
    audits.stop(dirs)
    expect(dirs.map(d => audits.runs()[d]!.status)).toEqual(['stopped', 'stopped', 'stopped'])
    expect(children).toHaveLength(2)
    expect(audits.active()).toBe(0)
    expect(children.every(c => c.killed)).toBe(true)
  })

  it('starts a fresh count once the last batch is over, and won\'t audit a folder that is gone', async () => {
    const { audits, children } = service()
    audits.start([cwd]); await finish(children[0]!, { subtype: 'success', is_error: false, result: 'x' })
    audits.start(['user'])
    expect(Object.keys(audits.runs())).toEqual(['user'])
    audits.start([join(root, 'gone')])
    expect(audits.runs()[join(root, 'gone')]).toMatchObject({ status: 'failed' })
  })
})

describe('the rows', () => {
  it('puts your global instructions first and skips folders that are gone or repeated', () => {
    const { audits } = service()
    const rows = audits.rows([{ cwd, dirName: 'p' }, { cwd: cwd.toUpperCase(), dirName: 'P' }, { cwd: join(root, 'gone'), dirName: 'g' }, { cwd: claudeDir, dirName: 'c' }])
    expect(rows.map(r => r.key)).toEqual(['user', cwd])
  })
})

describe('stepOf', () => {
  it('names what the audit is doing', () => {
    expect(stepOf('Glob', { pattern: '**/*.md' })).toBe('Looking for instruction files')
    expect(stepOf('Grep', {})).toBe('Searching the files')
    expect(stepOf('Read', { file_path: '/x/shared/prompt-audit.md' })).toBe('Reading Claude Code’s audit guide')
  })
})
