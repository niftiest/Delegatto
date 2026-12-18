import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { designMessage, parseDesigns, type Design } from '../src/shared/designs'
import { ArtifactGuard, ASKS_REASON } from '../src/main/engine/artifact-guard'
import { DESIGNS_OFF, DesignsService } from '../src/main/designs'
import { Transport, type ChildLike } from '../src/main/engine/transport'
import { SessionPool, type TransportLike } from '../src/main/engine/pool'
import { parsePermissionArgs } from '../src/main/engine/permission-bridge'

const url = (id: string): string => `https://claude.ai/artifact/${id}`
const row = (id: string, listedKind: string, updatedAt = '2026-12-01T00:00:00Z'): object => ({ title: `Title ${id}`, url: url(id), listedKind, updatedAt })

describe('parseDesigns', () => {
  it('puts designs first, newest first, and drops rows it cannot use', () => {
    const list = parseDesigns({ artifacts: [row('p', 'web page, not a Doc'), row('old', 'Design', '2026-01-01T00:00:00Z'), row('new', 'Design'), { title: 'x', url: 'https://evil.example/artifact/a' }, { url: url('untitled') }, 'junk'] })
    expect(list?.map(d => [d.title, d.design])).toEqual([['Title new', true], ['Title old', true], ['Title p', false], ['Untitled', false]])
    expect(parseDesigns({ artifacts: [row('s', 'Design System'), { ...row('u', 'web page'), url: 'https://claude.ai/code/artifact/5fbea6f3-aa' }] })?.map(d => d.design)).toEqual([true, false])
    expect(parseDesigns({ quickstart: {} })).toBeNull()
  })

  it('asks for the build in an empty message, and only names it in a started one', () => {
    const d: Design = { title: 'Landing\n"page"', url: url('a'), kind: 'Design', design: true, updatedAt: '' }
    expect(designMessage(d, true)).toBe(`Build this claude.ai design in this project. Read its files first: "Landing page" ${url('a')}`)
    expect(designMessage(d, false)).toBe(`"Landing page" ${url('a')}`)
  })
})

describe('ArtifactGuard', () => {
  const pre = (tool: string, input: object): [string, object] => ['delegatto-artifact-pre', { tool_name: tool, tool_input: input }]
  const post = (input: object, response: object): [string, object] => ['delegatto-artifact-post', { tool_name: 'Artifact', tool_input: input, tool_response: response }]
  const asks = (g: ArtifactGuard, c: [string, object]): boolean => JSON.stringify(g.answer(c[0], c[1])).includes('"permissionDecision":"ask"')

  it('lets reading through and asks about everything else, named or not', () => {
    const g = new ArtifactGuard(() => true)
    for (const action of ['list', 'read', 'open', 'quickstart']) expect(asks(g, pre('Artifact', { action }))).toBe(false)
    for (const input of [{ action: 'publish' }, { title: 'No action means publish' }, { action: 'delete' }, { action: 'something_new' }]) expect(asks(g, pre('Artifact', input))).toBe(true)
    expect(asks(g, pre('ArtifactComments', { action: 'read' }))).toBe(false)
    expect(asks(g, pre('ArtifactComments', { action: 'reply' }))).toBe(true)
    expect(asks(g, pre('ArtifactData', { action: 'query' }))).toBe(false)
    expect(asks(g, pre('ArtifactData', { action: 'batch' }))).toBe(true)
    expect(asks(g, pre('ArtifactSomethingNew', { action: 'read' }))).toBe(true)
  })

  it('asks once for each artifact a chat publishes, and always before deleting', () => {
    const g = new ArtifactGuard(() => true)
    g.answer(...post({ title: 'New' }, { url: url('a') }))
    expect(asks(g, pre('Artifact', { action: 'publish', url: url('a') }))).toBe(false)
    expect(asks(g, pre('Artifact', { action: 'publish', url: url('b') }))).toBe(true)
    expect(asks(g, pre('Artifact', { action: 'delete', url: url('a') }))).toBe(true)
    g.answer(...post({ action: 'read', url: url('b') }, { url: url('b') }))
    expect(asks(g, pre('Artifact', { action: 'publish', url: url('b') }))).toBe(true)
  })

  it('asks nothing once the user turned asking off, and knows only its own callbacks', () => {
    let ask = false
    const g = new ArtifactGuard(() => ask)
    expect(g.answer(...pre('Artifact', { action: 'publish' }))).toEqual({})
    ask = true
    expect(asks(g, pre('Artifact', { action: 'publish' }))).toBe(true)
    expect(g.answer('other', {})).toBeNull()
  })

  it('offers no "always allow", which the question would ignore', () => {
    expect(parsePermissionArgs({ tool_name: 'Artifact', input: {}, decision_reason: ASKS_REASON }, 'i', 'k').noAlwaysAllow).toBe(true)
  })
})

class Child extends EventEmitter {
  stdin = new PassThrough(); stdout = new PassThrough(); stderr = new PassThrough(); pid = 1
  kill(): boolean { return true }
}

describe('a chat with artifacts on', () => {
  it('answers the hook Claude Code calls before it publishes', async () => {
    const child = new Child()
    const t = new Transport({ cwd: 'C:\\w', skipPermissions: false }, { claudeBin: 'claude', spawnFn: () => child as unknown as ChildLike, guard: new ArtifactGuard(() => true) })
    t.start()
    child.stdout.write(JSON.stringify({ type: 'control_request', request_id: 'h1', request: { subtype: 'hook_callback', callback_id: 'delegatto-artifact-pre', input: { tool_name: 'Artifact', tool_input: { action: 'publish' } } } }) + '\n')
    await new Promise(r => setImmediate(r))
    const said = JSON.parse(String(child.stdin.read()))
    expect(said.response).toMatchObject({ subtype: 'success', request_id: 'h1', response: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } } })
  })

  it('registers the hook as the chat starts, and only then', () => {
    const started = (hooks?: object): unknown => {
      const calls: unknown[][] = []
      const t: TransportLike = { start() {}, send() {}, interrupt() {}, close() {}, on() {}, onExit() {}, request: (...a) => { calls.push(a); return Promise.resolve({}) }, ...(hooks !== undefined ? { hooks } : {}) }
      new SessionPool({ idleReapMs: () => 1000, transportFactory: () => t }).send('k', { cwd: 'C:\\w', skipPermissions: false }, {})
      return (calls[0]![1] as { hooks?: object }).hooks
    }
    expect(started(new ArtifactGuard(() => true).hooks)).toMatchObject({ PreToolUse: [{ matcher: 'Artifact.*' }], PostToolUse: [{ matcher: 'Artifact.*' }] })
    expect(started()).toBeUndefined()
  })
})

describe('DesignsService', () => {
  const init = (tools: string[]): string => JSON.stringify({ type: 'system', subtype: 'init', tools })
  const listed = (...rows: object[]): string => JSON.stringify({ type: 'user', message: { content: [] }, tool_use_result: { artifacts: rows } })
  const make = (...answers: (string | Error)[]): { service: DesignsService; runs: string[][]; clock: { now: number } } => {
    const runs: string[][] = []; const clock = { now: 0 }
    const run = (args: string[]): Promise<string> => { runs.push(args); const a = answers[Math.min(runs.length, answers.length) - 1]!; return a instanceof Error ? Promise.reject(a) : Promise.resolve(a) }
    return { service: new DesignsService({ run, now: () => clock.now }), runs, clock }
  }

  it('asks Claude Code for the list with no other tools, and keeps the answer a while', async () => {
    const { service, runs, clock } = make([init(['Artifact']), 'not json', listed(row('a', 'Design'))].join('\n'))
    expect(await service.list(false)).toMatchObject({ ok: true, value: [{ title: 'Title a' }] })
    expect(runs[0]!.slice(runs[0]!.indexOf('--tools'), runs[0]!.indexOf('--tools') + 2)).toEqual(['--tools', 'Artifact'])
    expect(runs[0]).toContain('--no-session-persistence')
    await service.list(false)
    expect(runs).toHaveLength(1)
    await service.list(true)
    expect(runs).toHaveLength(2)
    clock.now = 11 * 60_000
    await service.list(false)
    expect(runs).toHaveLength(3)
  })

  it('says why there is none, and asks again next time', async () => {
    const { service, runs } = make(init(['Read']), [init(['Artifact']), JSON.stringify({ type: 'result', is_error: true, result: 'Usage limit reached' })].join('\n'), new Error('timed out'))
    expect(await service.list(false)).toEqual({ ok: false, error: DESIGNS_OFF })
    expect(await service.list(false)).toEqual({ ok: false, error: 'Usage limit reached' })
    expect(await service.list(false)).toEqual({ ok: false, error: 'timed out' })
    expect(runs).toHaveLength(3)
  })
})
