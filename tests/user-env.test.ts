import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { childEnv, setEnvOverlay } from '../src/main/engine/transport'
import { UserEnv, powershellArgs, type EnvRequest, type EnvState } from '../src/main/user-env'

afterEach(() => setEnvOverlay({}))

/** Stands in for the registry. */
function setup(vars: Record<string, string>, opts: { env?: NodeJS.ProcessEnv; machine?: Record<string, string> } = {}) {
  const reg = new Map(Object.entries(vars))
  const asked: EnvRequest[] = []
  let changed = 0, told = 0
  const run = async (q: EnvRequest): Promise<EnvState> => {
    asked.push(q)
    const key = [...reg.keys()].find(k => k.toLowerCase() === q.name?.toLowerCase()) ?? q.name!
    if (q.op === 'set') reg.set(key, q.value!)
    if (q.op === 'delete') reg.delete(key)
    return { vars: [...reg].map(([name, value]) => ({ name, value, expanded: value.replace('%U%', 'me') })), machine: opts.machine?.[q.name ?? ''] ?? null }
  }
  const env = new UserEnv({ run, env: opts.env ?? { ...vars }, onChanged: () => { changed++ }, broadcast: () => { told++ } })
  return { env, reg, asked, changed: () => changed, told: () => told }
}

describe('the list', () => {
  it('names the variables in order, without their values', async () => {
    const { env } = setup({ ZED: 'secret', Path: 'C:\\x', api_key: 'shh' })
    const r = await env.list()
    expect(r).toEqual({ ok: true, vars: [{ name: 'api_key', locked: false, afterRestart: false }, { name: 'Path', locked: true, afterRestart: false }, { name: 'ZED', locked: false, afterRestart: false }] })
    expect(JSON.stringify(r)).not.toContain('shh')
    expect(await env.reveal('API_KEY')).toBe('shh')
    expect(await env.reveal('nope')).toBeNull()
    expect(await env.nameOf('shh')).toBe('api_key')
    expect(await env.nameOf('SHH')).toBeNull()
  })
  it('gives chats what was added in Windows since the app started, once', async () => {
    const s = setup({ OLD: '1', NEW: '2' }, { env: { OLD: 'mine' } })
    await s.env.list(); await s.env.list()
    expect(childEnv({ OLD: 'mine' })).toMatchObject({ OLD: 'mine', NEW: '2' })
    expect(s.changed()).toBe(1)
  })
})

describe('changed in Windows while Delegatto runs', () => {
  it('chats get an edit, a new one and a deletion, and nothing happens without a change', async () => {
    const s = setup({ KEY: 'old', GONE: '1', BOTH: 'mine', STAY: 'x' }, { machine: { BOTH: 'all' } })
    await s.env.list()
    expect(s.changed()).toBe(0)
    s.reg.set('KEY', 'new'); s.reg.set('ADDED', '1'); s.reg.delete('GONE'); s.reg.delete('BOTH')
    await s.env.list(); await s.env.list()
    const env = childEnv({ KEY: 'old', GONE: '1', BOTH: 'mine', STAY: 'x' })
    expect(env).toMatchObject({ KEY: 'new', ADDED: '1', BOTH: 'all', STAY: 'x' })
    expect(env.GONE).toBeUndefined()
    expect(s.changed()).toBe(1)
  })
  it('one changed there is noticed even when another is being saved here', async () => {
    const s = setup({ KEY: 'old' })
    await s.env.list()
    s.reg.set('KEY', 'new')
    await s.env.set('OTHER', '1')
    expect(childEnv({ KEY: 'old' })).toMatchObject({ KEY: 'new', OTHER: '1' })
    await s.env.list()
    expect(s.changed()).toBe(1)
  })
  it('leaves a value Delegatto was started with that Windows never had', async () => {
    const s = setup({ KEY: 'windows' }, { env: { KEY: 'from the shell' } })
    await s.env.list(); await s.env.list()
    expect(childEnv({ KEY: 'from the shell' }).KEY).toBe('from the shell')
  })
  it('a burst of announcements is read once', async () => {
    const s = setup({ KEY: 'old' })
    await s.env.list()
    const before = s.asked.length
    s.reg.set('KEY', 'new')
    for (let i = 0; i < 5; i++) s.env.mayHaveChanged(10)
    await new Promise(r => setTimeout(r, 60))
    expect(s.asked.length).toBe(before + 1)
    expect(childEnv({ KEY: 'old' }).KEY).toBe('new')
    s.env.mayHaveChanged(10); s.env.dispose()
    await new Promise(r => setTimeout(r, 40))
    expect(s.asked.length).toBe(before + 1)
  })
})

describe('changing one', () => {
  it('saves it, and the next chat process has it', async () => {
    const s = setup({})
    expect(await s.env.set(' STRIPE_KEY ', 'sk\r\n')).toMatchObject({ ok: true, vars: [{ name: 'STRIPE_KEY' }] })
    expect(s.reg.get('STRIPE_KEY')).toBe('sk')
    expect(childEnv({ PATH: 'p' }).STRIPE_KEY).toBe('sk')
    expect([s.changed(), s.told()]).toEqual([1, 1])
  })
  it('replaces whatever the case, with what Windows expands it to', async () => {
    const s = setup({ Home_Dir: 'a' })
    await s.env.set('HOME_DIR', 'C:\\%U%')
    const env = childEnv({ Home_Dir: 'a', PATH: 'p' })
    expect(Object.entries(env).filter(([k]) => /home_dir/i.test(k))).toEqual([['Home_Dir', 'C:\\me']])
  })
  it('deletes it, falling back to the one for all users', async () => {
    const s = setup({ A: '1', B: '2' }, { machine: { B: 'all' } })
    await s.env.remove('A'); await s.env.remove('B')
    const env = childEnv({ a: '1', B: '2', PATH: 'p' })
    expect(env.a).toBeUndefined(); expect(env.A).toBeUndefined(); expect(env.B).toBe('all')
  })
  it('refuses bad names, empty values, and the ones other programs depend on', async () => {
    const s = setup({ Path: 'x', 'ODD(x86)': '1' })
    for (const [n, v] of [['', 'x'], ['A=B', 'x'], ['A B', 'x'], ['1A', 'x'], ['A', ''], ['A', 'x\0y'], ['A', 'x'.repeat(33_000)], ['PATH', 'x'], ['temp', 'x']] as const) expect(await s.env.set(n, v), n).toMatchObject({ ok: false })
    expect(await s.env.remove('path')).toMatchObject({ ok: false })
    expect(s.asked.some(q => q.op !== 'list')).toBe(false)
    // One that's already there can have a name a new one couldn't.
    expect(await s.env.set('ODD(x86)', '2')).toMatchObject({ ok: true })
  })
  it('leaves what Delegatto itself runs on until a restart', async () => {
    const s = setup({})
    expect(await s.env.set('CLAUDE_CONFIG_DIR', 'D:\\c')).toMatchObject({ vars: [{ name: 'CLAUDE_CONFIG_DIR', afterRestart: true }] })
    expect(childEnv({ PATH: 'p' }).CLAUDE_CONFIG_DIR).toBeUndefined()
  })
  it('a failure says so without the value', async () => {
    const env = new UserEnv({ env: {}, run: async () => { throw new Error('Command failed: sk-secret') } })
    const r = await env.set('A', 'sk-secret')
    expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain('sk-secret')
  })
})

// The real script, on a registry key of its own.
describe.runIf(process.platform === 'win32')('in the Windows registry', () => {
  const key = `Software\\DelegattoTest-${process.pid}`
  const reg = (...args: string[]): string => execFileSync('reg', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  beforeEach(() => { reg('add', `HKCU\\${key}`, '/v', 'EXP', '/t', 'REG_EXPAND_SZ', '/d', '%SystemRoot%\\a', '/f') })
  afterEach(() => { reg('delete', `HKCU\\${key}`, '/f') })

  it('writes any text, keeps a value\'s type, and puts no value on the command line', async () => {
    const env = new UserEnv({ key, env: { EXP: 'x' }, broadcast: () => {} })
    const odd = 'a"b\'c $x `n %OS% é 你 & | ^'
    expect(await env.set('ODD', odd)).toMatchObject({ ok: true })
    expect(await env.reveal('odd')).toBe(odd)
    await env.set('EXP', '%SystemRoot%\\b')
    expect(await env.reveal('EXP')).toBe('%SystemRoot%\\b')
    expect(reg('query', `HKCU\\${key}`, '/v', 'EXP')).toContain('REG_EXPAND_SZ')
    expect(childEnv({}).EXP!.toLowerCase()).toBe(`${process.env.SystemRoot}\\b`.toLowerCase())
    expect(await env.remove('ODD')).toMatchObject({ ok: true, vars: [{ name: 'EXP' }] })
    expect(powershellArgs().join(' ')).not.toContain(odd)
  }, 30_000)
})
