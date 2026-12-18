import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AuditService } from '../src/main/audits'
import { fixArgs, mayFix } from '../src/main/audit-fix'

let root: string, claudeDir: string, cwd: string, file: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fixes-'))
  claudeDir = join(root, 'home', '.claude'); cwd = join(root, 'work', 'proj'); file = join(cwd, 'CLAUDE.md')
  mkdirSync(claudeDir, { recursive: true }); mkdirSync(cwd, { recursive: true })
  writeFileSync(file, 'one\r\ntwo\r\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

class FakeChild extends EventEmitter {
  stdout = new PassThrough(); stderr = new PassThrough(); stdin = new PassThrough(); killed = false; sent = ''
  constructor() { super(); this.stdin.on('data', d => { this.sent += String(d) }) }
  kill(): void { this.killed = true }
  say(row: object): void { this.stdout.write(JSON.stringify(row) + '\n') }
  lines(): Array<Record<string, any>> { return this.sent.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l)) }
}
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 5))

function service(): { audits: AuditService; children: FakeChild[]; calls: string[][]; changed: string[] } {
  const children: FakeChild[] = [], calls: string[][] = [], changed: string[] = []
  const audits = new AuditService({
    storePath: join(root, 'audits.json'), claudeDir: () => claudeDir, claudeBin: () => 'claude', model: () => 'haiku', now: () => 1000,
    onFilesChanged: key => { changed.push(key) },
    spawnFn: (_bin, args) => { const c = new FakeChild(); children.push(c); calls.push(args); return c as never }
  })
  return { audits, children, calls, changed }
}
const done = async (child: FakeChild, result: object): Promise<void> => { child.say({ type: 'result', is_error: false, ...result }); await tick(); child.emit('close', 0); await tick() }
async function audited(key = cwd): Promise<ReturnType<typeof service>> {
  const s = service()
  s.audits.start([key]); await done(s.children[0]!, { result: '## Report' })
  return s
}
/** Claude asking to change a file, and what it's told. */
async function ask(child: FakeChild, path: string, tool = 'Edit'): Promise<{ behavior: string; message?: string; updatedInput?: object }> {
  const id = `r${child.lines().length}`
  child.say({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: tool, input: { file_path: path } } })
  await tick()
  return child.lines().find(l => l.response?.request_id === id)!.response.response
}

describe('what a fix may change', () => {
  it('only Markdown inside the project', () => {
    mkdirSync(join(cwd, '.git')); mkdirSync(join(root, 'out'))
    symlinkSync(join(root, 'out'), join(cwd, 'link'), 'junction')
    const may = (p: string): boolean => mayFix(p, cwd, claudeDir, false)
    expect(may(file)).toBe(true)
    expect(may('CLAUDE.md')).toBe(true)
    expect(may(join(cwd, '.claude', 'skills', 'new', 'SKILL.md'))).toBe(true)
    for (const p of [join(cwd, 'a.ts'), join(cwd, '.claude', 'settings.json'), join(cwd, '..', 'CLAUDE.md'), join(root, 'work', 'proj2', 'a.md'),
      join(cwd, 'link', 'a.md'), join(cwd, '.git', 'a.md'), join(cwd, 'node_modules', 'x', 'a.md'), join(cwd, 'a.txt:b.md'), join(claudeDir, 'CLAUDE.md'), '']) expect(may(p), p).toBe(false)
  })
  it('only your own instructions in ~/.claude, and never from a project above it', () => {
    const may = (p: string): boolean => mayFix(join(claudeDir, p), claudeDir, claudeDir, true)
    for (const p of ['CLAUDE.md', 'rules/a.md', 'skills/a/SKILL.md', 'commands/b.md', 'agents/c.md']) expect(may(p), p).toBe(true)
    for (const p of ['projects/p/memory/MEMORY.md', 'plugins/cache/x/SKILL.md', 'settings.json', 'notes.md']) expect(may(p), p).toBe(false)
    expect(mayFix(join(claudeDir, 'CLAUDE.md'), join(root, 'home'), claudeDir, false)).toBe(false)
  })
  it('asks us about every edit, with no shell and no chat left behind', () => {
    const args = fixArgs('/h/.claude', null)
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Edit,Write,Glob,Grep')
    expect(args[args.indexOf('--permission-prompt-tool') + 1]).toBe('stdio')
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('default')
    expect(args).toContain('--no-session-persistence')
    const settings = JSON.parse(args[args.indexOf('--settings') + 1]!)
    expect(settings.permissions.ask).toEqual(['Edit', 'Write'])
    expect(settings.disableAllHooks).toBe(true)
  })
})

describe('fixing what an audit found', () => {
  it('sends the report and your note, keeps what changed, and puts it back', async () => {
    const s = await audited()
    s.audits.fix(cwd, 'Keep the second line.')
    const child = s.children[1]!
    await tick()
    expect(s.audits.runs()[cwd]).toMatchObject({ kind: 'fix', status: 'running' })
    const prompt = child.lines()[0]!.message.content[0].text as string
    expect(prompt).toContain('## Report'); expect(prompt).toContain('Keep the second line.')

    expect((await ask(child, file)).behavior).toBe('allow')
    writeFileSync(file, 'one\r\n')
    const added = join(cwd, '.claude', 'rules', 'x.md')
    expect((await ask(child, added, 'Write')).behavior).toBe('allow')
    mkdirSync(join(added, '..'), { recursive: true }); writeFileSync(added, 'new')
    expect((await ask(child, join(cwd, 'a.ts'))).behavior).toBe('deny')
    expect((await ask(child, file, 'Read')).behavior).toBe('deny')
    await done(child, { result: 'Cut a line.', total_cost_usd: 0.1 })

    expect(s.changed).toEqual([cwd])
    const { fix } = service().audits.report(cwd)!
    expect(fix).toMatchObject({ complete: true, undone: false, summary: 'Cut a line.', costUsd: 0.1, auditAt: 1000 })
    expect(fix!.files).toEqual([{ path: file, before: 'one\r\ntwo\r\n', after: 'one\r\n' }, { path: added, before: null, after: 'new' }])
    expect(s.audits.rows([{ cwd, dirName: 'p' }]).find(r => r.key === cwd)!.fix).toEqual({ at: 1000, files: 2, undone: false })

    expect(s.audits.undo(cwd)).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe('one\r\ntwo\r\n')
    expect(existsSync(added)).toBe(false)
    expect(s.audits.report(cwd)!.fix!.undone).toBe(true)
    expect(s.changed).toEqual([cwd, cwd])
  })

  it('stays finished when the process reports its exit a second time', async () => {
    const s = await audited()
    s.audits.fix(cwd, ''); await ask(s.children[1]!, file); writeFileSync(file, 'x'); await done(s.children[1]!, { result: 'ok', total_cost_usd: 0.1 })
    writeFileSync(file, 'mine')
    s.children[1]!.emit('close', 0)
    expect(s.audits.report(cwd)!.fix).toMatchObject({ complete: true, summary: 'ok', costUsd: 0.1, files: [{ after: 'x' }] })
  })

  it('leaves a file you changed since, and says which', async () => {
    const s = await audited()
    s.audits.fix(cwd, ''); await ask(s.children[1]!, file); writeFileSync(file, 'one'); await done(s.children[1]!, { result: 'ok' })
    writeFileSync(file, 'mine')
    expect(s.audits.undo(cwd)).toEqual([file])
    expect(readFileSync(file, 'utf8')).toBe('mine')
    expect(s.audits.report(cwd)!.fix!.undone).toBe(false)
  })

  it('keeps what a stopped fix had already changed, even a write that lands late', async () => {
    const s = await audited()
    s.audits.fix(cwd, ''); await ask(s.children[1]!, file); writeFileSync(file, 'half')
    s.audits.stop([cwd])
    expect(s.children[1]!.killed).toBe(true)
    expect(s.audits.report(cwd)!.fix!.files[0]!.after).toBe('half')
    writeFileSync(file, 'half and more'); s.children[1]!.emit('close', null)
    const { fix } = s.audits.report(cwd)!
    expect(fix).toMatchObject({ complete: false, files: [{ path: file, before: 'one\r\ntwo\r\n', after: 'half and more' }] })
    s.audits.undo(cwd)
    expect(readFileSync(file, 'utf8')).toBe('one\r\ntwo\r\n')
  })

  it('can still undo one that was cut off by the app closing', async () => {
    const s = await audited()
    s.audits.fix(cwd, ''); await ask(s.children[1]!, file); writeFileSync(file, 'half')
    const later = service().audits
    expect(later.report(cwd)!.fix).toMatchObject({ complete: false, files: [{ after: 'half' }] })
    expect(later.undo(cwd)).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe('one\r\ntwo\r\n')
  })

  it('finishing a partial fix still undoes to the original', async () => {
    const s = await audited()
    s.audits.fix(cwd, ''); await ask(s.children[1]!, file); writeFileSync(file, 'half'); await done(s.children[1]!, { is_error: true, result: 'Usage limit' })
    expect(s.audits.runs()[cwd]).toMatchObject({ kind: 'fix', status: 'failed', error: 'Usage limit' })
    s.audits.fix(cwd, ''); await ask(s.children[2]!, file); writeFileSync(file, 'whole'); await done(s.children[2]!, { result: 'ok' })
    expect(s.audits.report(cwd)!.fix!.files).toEqual([{ path: file, before: 'one\r\ntwo\r\n', after: 'whole' }])
  })

  it('a new audit keeps the undo, and a failed fix that changed nothing leaves no record', async () => {
    const s = await audited()
    s.audits.fix(cwd, ''); await done(s.children[1]!, { is_error: true, result: 'Not logged in' })
    expect(s.audits.report(cwd)!.fix).toBeNull()
    expect(s.changed).toEqual([])
    s.audits.fix(cwd, ''); await ask(s.children[2]!, file); writeFileSync(file, 'x'); await done(s.children[2]!, { result: 'ok' })
    s.audits.start([cwd]); await done(s.children[3]!, { result: 'second' })
    expect(s.audits.report(cwd)).toMatchObject({ report: 'second', fix: { complete: true, files: [{ after: 'x' }] } })
  })

  it('does nothing without a report, and won\'t undo while it\'s running', async () => {
    const s = service()
    s.audits.fix(cwd, '')
    expect(s.children).toHaveLength(0)
    const t = await audited()
    t.audits.fix(cwd, ''); await ask(t.children[1]!, file); writeFileSync(file, 'x')
    expect(t.audits.undo(cwd)).toEqual([file])
    expect(readFileSync(file, 'utf8')).toBe('x')
  })
})
