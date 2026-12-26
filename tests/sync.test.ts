import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodePath } from '../src/main/manage/paths'
import { realRunner, type Runner } from '../src/main/engine/github'
import { syncOffer, transferLabel, type EnableProgress, type SyncIncoming, type SyncTransfer } from '../src/shared/sync-types'
import { transferReader, type GitProgress } from '../src/main/sync/git'
import { SyncService, type KeyStore, type SyncHub } from '../src/main/sync/service'
import { deriveKey, keyCheck, newKdf, newRecoveryKey, SyncCodec, verifyKeyCheck, WrongKeyError } from '../src/main/sync/crypto'
import { fingerprintOf, redactSecrets, scanText } from '../src/main/sync/secret-scan'
import { readRows, rowKey } from '../src/main/sync/transcript'
import { RenameService } from '../src/main/manage/rename'
import { FakeClaudeTree } from './manage/fake-tree'

// Real git, against a real repo in a temp folder.
vi.setConfig({ testTimeout: 120_000 })

const NO_DECISIONS = { redact: [], allow: [], excludeChats: [] }
const REPO = 'me/delegatto-sync'
// Built in pieces so this file doesn't look like it holds a real key.
const FAKE_KEY = ['sk-ant-api03', 'Qw8Zt2Lm9Xc4Vb7Nn1Rk5Jh3Gf6Ds0Pa'].join('-')

let base: string
let bare: string
let hub: SyncHub & { isPrivate: boolean; created: boolean }

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function memoryKeys(): KeyStore {
  let key: Buffer | null = null
  let recovery: string | null = null
  return {
    load: () => key, loadRecovery: () => recovery, canSave: () => true,
    save: (k, r) => { key = k; recovery = r }, clear: () => { key = null; recovery = null }
  }
}

type Pc = {
  name: string
  tree: FakeClaudeTree
  service: SyncService
  busy: Set<string>
  open: Set<string>
  external: Set<string>
  stopped: string[]
  /** What the chat's process writes on its way out. */
  onStop?: () => void
  dataDir: string
  run: Runner
  titles: Map<string, string>
  incoming: SyncIncoming[][]
  catchUps: Array<{ on: boolean; incoming: string[] }>;
  transfers: Array<SyncTransfer | null>
  keys: ReturnType<typeof memoryKeys>
  projectRepos: boolean
}

/** `again`: the same PC, with Delegatto started over. */
function makePc(name: string, opts: { run?: Runner; again?: Pc; sleep?: (ms: number) => Promise<void> } = {}): Pc {
  const tree = opts.again?.tree ?? new FakeClaudeTree()
  const keys = opts.again?.keys ?? memoryKeys()
  const dataDir = join(base, `${name}-data`)
  mkdirSync(dataDir, { recursive: true })
  const busy = new Set<string>()
  const open = new Set<string>()
  const external = new Set<string>()
  const stopped: string[] = []
  const titles = new Map<string, string>()
  const incoming: SyncIncoming[][] = []
  const transfers: Array<SyncTransfer | null> = []
  const catchUps: Pc['catchUps'] = []
  const run = opts.run ?? realRunner
  const service = new SyncService({
    paths: tree.paths, run, hub, keys, dataDir, hostname: name,
    remoteUrl: () => `file:///${bare.replace(/\\/g, '/')}`,
    credentialArgs: [],
    isChatBusy: id => busy.has(id),
    isChatOpen: id => open.has(id),
    isExternallyLive: id => external.has(id),
    stopChat: id => { stopped.push(id); open.delete(id); pc.onStop?.() },
    afterLocalChange: async () => {},
    sessionPkOf: () => null,
    setChatTitle: (file, title) => { titles.set(file, title) },
    trustFolder: () => {},
    projectRepos: () => pc.projectRepos,
    onChange: () => {},
    onIncoming: list => { incoming.push(list) },
    onTransfer: t => { transfers.push(t) },
    onCatchUp: on => { catchUps.push({ on, incoming: service.incomingChats().map(i => i.sessionId) }) },
    sleep: opts.sleep ?? (() => Promise.resolve())
  })
  const pc: Pc = { name, tree, service, busy, open, external, stopped, dataDir, run, titles, incoming, transfers, catchUps, keys, projectRepos: true }
  return pc
}

function userRow(cwd: string, sessionId: string, text: string): string {
  return JSON.stringify({ type: 'user', uuid: randomUUID(), cwd, sessionId, message: { role: 'user', content: text } })
}

function assistantRow(cwd: string, sessionId: string, text: string): string {
  return JSON.stringify({ type: 'assistant', uuid: randomUUID(), cwd, sessionId, message: { role: 'assistant', content: [{ type: 'text', text }] } })
}

function chatFile(pc: Pc, root: string, sessionId: string): string {
  return join(pc.tree.paths.projectsDir, encodePath(root), `${sessionId}.jsonl`)
}

function linesOf(file: string): string[] {
  return readFileSync(file, 'utf8').split('\n').filter(l => l.length > 0)
}

function textsOf(file: string): string[] {
  return linesOf(file).map(l => {
    const row = JSON.parse(l) as { message?: { content?: unknown } }
    const c = row.message?.content
    return typeof c === 'string' ? c : Array.isArray(c) ? String((c[0] as { text?: string }).text) : ''
  })
}

function repoFiles(): string[] {
  return git(bare, 'ls-tree', '-r', '--name-only', 'main').split('\n').filter(l => l.length > 0)
}

async function ok(p: Promise<{ ok: boolean; error?: string }>): Promise<void> {
  const r = await p
  expect(r.error).toBeUndefined()
  expect(r.ok).toBe(true)
}

/** PC A with one chat opted in, and PC B linked to the repo. */
async function pair(): Promise<{ a: Pc; b: Pc; rootA: string; rootB: string; sid: string; key: string; projectId: string }> {
  const a = makePc('PC-A')
  const b = makePc('PC-B')
  const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
  if (!made.ok) throw new Error(made.error)
  const rootA = a.tree.workDir('App')
  const sid = randomUUID()
  a.tree.addSessionRaw(rootA, sid, userRow(rootA, sid, `work in ${rootA}`), assistantRow(rootA, sid, 'done'))
  await ok(a.service.enableProject(rootA, NO_DECISIONS))
  const linked = await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! })
  if (!linked.ok) throw new Error(linked.error)
  const status = await b.service.status()
  const projectId = status.remoteProjects[0]!.projectId
  const rootB = join(base, 'elsewhere', 'Moved')
  const result = await b.service.linkProject(projectId, rootB)
  if (!result.ok) throw new Error(result.error)
  return { a, b, rootA, rootB, sid, key: made.recoveryKey!, projectId }
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'cc-sync-'))
  bare = join(base, 'remote.git')
  mkdirSync(bare)
  git(bare, 'init', '-q', '--bare', '-b', 'main')
  git(bare, 'config', 'uploadpack.allowFilter', 'true')
  hub = {
    isPrivate: true,
    created: false,
    status: async () => ({ state: 'ready', account: 'me' }),
    async view() { return { exists: hub.created, isPrivate: hub.created ? hub.isPrivate : null } },
    async create() { hub.created = true },
    sizeBytes: async () => 1234,
    async header() {
      try { return git(bare, 'show', 'main:delegatto-sync.json') } catch { return null }
    },
    async privateReposWithFile() {
      const text = await hub.header(REPO)
      return text === null ? [] : [{ repo: REPO, text }]
    }
  }
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

describe('secret scan', () => {
  it('finds known key formats and masks them', () => {
    const found = scanText(JSON.stringify({ text: `my key is ${FAKE_KEY} ok` }))
    expect(found).toHaveLength(1)
    expect(found[0]!.rule).toBe('Anthropic API key')
    expect(found[0]!.confidence).toBe('definite')
    expect(found[0]!.masked).not.toContain('Qw8Zt2')
    expect(found[0]!.context).not.toContain(FAKE_KEY)
  })

  it('calls a keyword match only possible, and skips placeholders', () => {
    expect(scanText('password = "hT7$kQ2zPm9xLw4v"')[0]?.confidence).toBe('possible')
    expect(scanText('password = "your_password_here"')).toHaveLength(0)
    expect(scanText('api_key: process.env.API_KEY_VALUE')).toHaveLength(0)
    expect(scanText('sk-ant-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx')).toHaveLength(0)
  })

  it('leaves code that only fetches a password alone', () => {
    expect(scanText('const password = credentialStore.readPassword(user)')).toHaveLength(0)
    expect(scanText('api_key: Vault4Client.fetchApiKeyFor(name)')).toHaveLength(0)
    expect(scanText(JSON.stringify({ text: 'secret = deriveSharedSecret9(a, b)' }))).toHaveLength(0)
  })

  it('still finds a real value beside such code, in quotes, or the same value on its own', () => {
    expect(scanText('password = readPasswordFrom(x); password = "hT7$kQ2zPm9xLw4v"')).toHaveLength(1)
    expect(scanText('password = "hT7kQ2zPm9xLw4v(8"')).toHaveLength(1)
    expect(scanText('password = hT7kQ2zPm9xLw4v(8) password = hT7kQ2zPm9xLw4v')).toHaveLength(1)
  })

  it('ignores pictures', () => {
    const data = 'A'.repeat(3000) + `${FAKE_KEY.replace(/-/g, '')}`
    expect(scanText(`{"type":"image","source":{"data":"${data}"}}`)).toHaveLength(0)
  })

  it('copes with a picture many megabytes long in one row, and still finds a key beside it', () => {
    const data = 'QUJD'.repeat(4 * 1024 * 1024)
    const found = scanText(`{"type":"image","source":{"data":"${data}"},"note":"${FAKE_KEY}"}`)
    expect(found.map(f => f.rule)).toEqual(['Anthropic API key'])
  })

  it('redacts without breaking the JSON', () => {
    const line = JSON.stringify({ text: `key ${FAKE_KEY}` })
    const out = redactSecrets(line, scanText(line))
    expect(out).not.toContain(FAKE_KEY)
    expect(() => JSON.parse(out) as unknown).not.toThrow()
  })
})

describe('encryption', () => {
  it('round-trips, and refuses a wrong key or a swapped file', async () => {
    const kdf = newKdf()
    const recovery = newRecoveryKey()
    const key = await deriveKey(recovery, kdf)
    expect(await deriveKey(recovery.toLowerCase().replace(/-/g, ' '), kdf)).toEqual(key)
    const codec = new SyncCodec(key)
    const packed = await codec.pack(Buffer.from('hello'), 'a.bin')
    expect((await codec.unpack(packed, 'a.bin')).toString()).toBe('hello')
    expect(packed.includes(Buffer.from('hello'))).toBe(false)
    await expect(codec.unpack(packed, 'b.bin')).rejects.toBeInstanceOf(WrongKeyError)
    const other = new SyncCodec(await deriveKey(newRecoveryKey(), kdf))
    await expect(other.unpack(packed, 'a.bin')).rejects.toBeInstanceOf(WrongKeyError)
    expect(verifyKeyCheck(key, keyCheck(key))).toBe(true)
    expect(verifyKeyCheck(await deriveKey(newRecoveryKey(), kdf), keyCheck(key))).toBe(false)
  })
})

describe('transcript reading', () => {
  it('takes only complete lines', async () => {
    const file = join(base, 'chat.jsonl')
    writeFileSync(file, '{"uuid":"a"}\n{"uuid":"b"}\n{"uuid":"par')
    const rows = []
    for await (const r of readRows(file)) rows.push(r.text)
    expect(rows).toEqual(['{"uuid":"a"}', '{"uuid":"b"}'])
  })

  it('gives a row the same key whatever its paths say', () => {
    expect(rowKey('{"uuid":"x","cwd":"D:\\\\a"}')).toBe(rowKey('{"uuid":"x","cwd":"E:\\\\b"}'))
    expect(rowKey('{"type":"ai-title","aiTitle":"T","cwd":"a"}')).toBe(rowKey('{"type":"ai-title","aiTitle":"T","cwd":"b"}'))
  })
})

describe('setting up', () => {
  it('can sync a brand-new project with nothing in it yet', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: false })
    const folder = join(a.dataDir, 'brand-new')
    mkdirSync(folder, { recursive: true })
    const scan = await a.service.scanProjectFor(folder)
    expect(scan).toMatchObject({ chats: 0, findings: [] })
    await ok(a.service.enableProject(folder, { redact: [], allow: [], excludeChats: [] }))
    const row = (await a.service.status()).projects.find(p => p.name === 'brand-new')
    expect(row?.projectId).not.toBeNull()
  })

  it('finds sync repos on the account and ignores files that only look like one', async () => {
    const a = makePc('PC-A')
    hub.privateReposWithFile = async () => [
      { repo: 'me/real', text: JSON.stringify({ format: 'delegatto-sync', version: 1, encrypted: true, kdf: null, check: null }) },
      { repo: 'me/other-format', text: JSON.stringify({ format: 'something-else', version: 1 }) },
      { repo: 'me/junk', text: 'not json' }
    ]
    await a.service.status()
    await new Promise(r => setTimeout(r, 20))
    const found = await a.service.status()
    expect(found.discoveredRepos).toEqual(['me/real'])
    expect(found.leftSync).toBe(false)
  })

  it('stops offering a repo once linked, and remembers choosing to disconnect', async () => {
    const a = makePc('PC-A')
    hub.privateReposWithFile = async () => [{ repo: 'me/delegatto-sync', text: JSON.stringify({ format: 'delegatto-sync', version: 1 }) }]
    await a.service.status()
    await new Promise(r => setTimeout(r, 20))
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    expect(syncOffer(await a.service.status(), new Set())).toBeNull()
    await a.service.disconnect()
    expect((await a.service.status()).leftSync).toBe(true)
  })

  it('carries on if the look-up fails', async () => {
    const a = makePc('PC-A')
    hub.privateReposWithFile = async () => { throw new Error('offline') }
    expect((await a.service.status()).discoveredRepos).toEqual([])
    await new Promise(r => setTimeout(r, 20))
    expect((await a.service.status()).discoveredRepos).toEqual([])
  })

  it('creates a private repo with a key, and refuses a public one', async () => {
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    expect(made.ok).toBe(true)
    if (made.ok) expect(made.recoveryKey).toMatch(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){4}$/)
    expect(repoFiles()).toEqual(['delegatto-sync.json'])

    hub.isPrivate = false
    const b = makePc('PC-B')
    const linked = await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: 'whatever' })
    expect(linked).toEqual({ ok: false, error: `${REPO} is public. Sync only uses private repositories.` })
  })

  it('refuses a repo that came out public, uploading nothing', async () => {
    hub.isPrivate = false
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    expect(made.ok).toBe(false)
    expect(git(bare, 'for-each-ref')).toBe('')
  })

  it('refuses a wrong recovery key', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const b = makePc('PC-B')
    const linked = await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: newRecoveryKey() })
    expect(linked).toEqual({ ok: false, error: "That recovery key doesn't match this sync repo." })
  })
})

describe('turning sync on', () => {
  it('makes an encrypted repo with no questions when the account has none', async () => {
    const a = makePc('PC-A')
    const r = await a.service.turnOn(null)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.repo).toBe(REPO)
    expect(r.encrypted).toBe(true)
    expect(r.recoveryKey).not.toBeNull()
    expect(a.service.recoveryKey()).toBe(r.recoveryKey)
  })

  it('asks for the key when the account already has a sync repo, then links with it', async () => {
    const a = makePc('PC-A')
    const made = await a.service.turnOn(null)
    const b = makePc('PC-B')
    expect(await b.service.turnOn(null)).toEqual({ ok: false, needsKey: true, repo: REPO })
    expect((await b.service.turnOn(newRecoveryKey())).ok).toBe(false)
    const linked = await b.service.turnOn(made.ok ? made.recoveryKey : null)
    expect(linked.ok).toBe(true)
    expect((await b.service.status()).configured).toBe(true)
  })

  it('lists synced GitHub repos where a PC without the key can read them, and keeps the list current', async () => {
    const a = makePc('PC-A')
    await a.service.turnOn(null)
    const root = a.tree.workDir('Shop')
    mkdirSync(join(root, '.git'), { recursive: true })
    writeFileSync(join(root, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/me/Shop.git\n')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, userRow(root, sid, 'hi'), assistantRow(root, sid, 'done'))
    await ok(a.service.enableProject(root, NO_DECISIONS))
    expect(JSON.parse(git(bare, 'show', 'main:delegatto-sync.json')).repos).toEqual(['me/Shop'])
    expect((await a.service.status()).syncedRepos).toEqual(['me/Shop'])

    // A PC that hasn't linked sees it too, from the header alone.
    const b = makePc('PC-B')
    await b.service.status()
    await new Promise(r => setTimeout(r, 50))
    expect((await b.service.status()).syncedRepos).toEqual(['me/Shop'])

    const projectId = (await a.service.status()).projects.find(p => p.projectId !== null)!.projectId!
    await ok(a.service.removeFromGithub(projectId))
    expect(JSON.parse(git(bare, 'show', 'main:delegatto-sync.json')).repos).toEqual([])
  })
})

describe('the recovery key', () => {
  it('can be shown again on the PC that made it and on a PC linked with it', async () => {
    const { a, b, key } = await pair()
    expect(a.service.recoveryKey()).toBe(key)
    expect(b.service.recoveryKey()).toBe(key)
    expect((await a.service.status()).hasRecoveryKey).toBe(true)
    await ok(b.service.disconnect())
    expect(b.service.recoveryKey()).toBeNull()
  })

  it('keeps the usual form however it was typed when linking', async () => {
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const b = makePc('PC-B')
    const sloppy = made.ok ? made.recoveryKey!.toLowerCase().replace(/-/g, ' ') : ''
    const linked = await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: sloppy })
    expect(linked.ok).toBe(true)
    expect(b.service.recoveryKey()).toBe(made.ok ? made.recoveryKey : null)
  })

  it('has none for a repo that isn\'t encrypted', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: false })
    expect(a.service.recoveryKey()).toBeNull()
  })

  it('can be replaced: chats stay readable, the new key links a PC, and the old key stops working', async () => {
    const { a, b, rootA, sid, key } = await pair()
    const made = await a.service.replaceRecoveryKey()
    expect(made.ok).toBe(true)
    if (!made.ok) return
    expect(made.recoveryKey).not.toBe(key)
    expect(a.service.recoveryKey()).toBe(made.recoveryKey)
    expect(git(bare, 'rev-list', '--count', 'main').trim()).toBe('1')

    // A keeps syncing under the new key.
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'after the new key')}\n`)
    await ok(a.service.syncNow())

    // B still has the old key, and is told what to do instead of failing on every file.
    const stale = await b.service.syncNow()
    expect(stale.ok).toBe(false)
    if (!stale.ok) expect(stale.error).toMatch(/new recovery key/)

    // The old key no longer links; the new one does, and brings the chat with what came after.
    const c = makePc('PC-C')
    expect((await c.service.setupExisting({ name: 'delegatto-sync', recoveryKey: key })).ok).toBe(false)
    expect((await c.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! })).ok).toBe(true)
    const projectId = (await c.service.status()).remoteProjects[0]!.projectId
    const rootC = join(base, 'third', 'App')
    const linked = await c.service.linkProject(projectId, rootC)
    expect(linked.ok).toBe(true)
    expect(textsOf(chatFile(c, rootC, sid))).toContain('after the new key')
  })
})

describe('syncing between two PCs', () => {
  it('brings a chat across with its paths pointed at the new folder', async () => {
    const { b, rootA, rootB, sid } = await pair()
    const file = chatFile(b, rootB, sid)
    expect(existsSync(file)).toBe(true)
    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain(JSON.stringify(rootA).slice(1, -1))
    expect(text).toContain(JSON.stringify(rootB).slice(1, -1))
    expect((JSON.parse(linesOf(file)[0]!) as { cwd: string }).cwd).toBe(rootB)
    expect(existsSync(rootB)).toBe(true)
  })

  it('stores everything encrypted, including names and titles', async () => {
    const { rootA } = await pair()
    for (const name of repoFiles()) {
      const data = git(bare, 'show', `main:${name}`)
      expect(data).not.toContain('done')
      expect(data).not.toContain(rootA.replace(/\\/g, '\\\\'))
      expect(name).not.toContain('App')
    }
  })

  it('uploads only new rows, and never changes a file already uploaded', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    const before = new Map(repoFiles().map(f => [f, git(bare, 'rev-parse', `main:${f}`).trim()]))
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'second')}\n`)
    await ok(a.service.syncNow())

    const after = repoFiles()
    const added = after.filter(f => !before.has(f))
    expect(added).toHaveLength(1)
    expect(added[0]).toMatch(/\/r000001-[0-9a-f]+\.bin$/)
    for (const [f, sha] of before) {
      if (f.endsWith('index.bin') || f.startsWith('catalog/')) continue
      expect(git(bare, 'rev-parse', `main:${f}`).trim()).toBe(sha)
    }

    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid)).at(-1)).toBe('second')
  })

  it('keeps each PC on its own paths in both directions, and uploads no translation', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, `from b in ${rootB}`)}\n`)
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    const last = linesOf(chatFile(a, rootA, sid)).at(-1)!
    expect((JSON.parse(last) as { cwd: string }).cwd).toBe(rootA)
    expect(textsOf(chatFile(a, rootA, sid)).at(-1)).toBe(`from b in ${rootA}`)

    // Nothing comes back the other way: B's copy didn't change and A has nothing new to send.
    const commits = git(bare, 'rev-list', '--count', 'main')
    await ok(a.service.syncNow())
    await ok(b.service.syncNow())
    expect(git(bare, 'rev-list', '--count', 'main')).toBe(commits)
    expect((JSON.parse(linesOf(chatFile(b, rootB, sid)).at(-1)!) as { cwd: string }).cwd).toBe(rootB)
  })

  it('leaves a chat alone while it is mid-turn, and closes an idle one before changing it', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'more')}\n`)
    await ok(a.service.syncNow())

    b.busy.add(sid)
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid))).not.toContain('more')

    b.busy.delete(sid)
    b.open.add(sid)
    await ok(b.service.syncNow())
    expect(b.stopped).toEqual([sid])
    expect(textsOf(chatFile(b, rootB, sid))).toContain('more')
  })

  it('waits for a chat open in a terminal', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'more')}\n`)
    await ok(a.service.syncNow())
    b.external.add(sid)
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid))).not.toContain('more')
    b.external.delete(sid)
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid))).toContain('more')
  })

  it('splits a very long chat so no file nears GitHub\'s limit', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const root = a.tree.workDir('Big')
    const sid = randomUUID()
    const big = 'x'.repeat(1024 * 1024)
    a.tree.addSessionRaw(root, sid, ...Array.from({ length: 40 }, () => userRow(root, sid, big)))
    await ok(a.service.enableProject(root, NO_DECISIONS))
    const chunks = repoFiles().filter(f => /\/r\d+-/.test(f))
    expect(chunks.length).toBe(2)
  })

  it('reports how far a project\'s first sync has got', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const root = a.tree.workDir('Progress')
    for (let i = 0; i < 3; i++) {
      const sid = randomUUID()
      a.tree.addSessionRaw(root, sid, userRow(root, sid, `chat ${i}`), assistantRow(root, sid, 'done'))
    }
    const seen: EnableProgress[] = []
    await ok(a.service.enableProject(root, NO_DECISIONS, p => seen.push(p)))
    expect(seen[0]!.phase).toBe('download')
    const packs = seen.filter(p => p.phase === 'pack')
    expect(packs.map(p => p.done)).toEqual([0, 1, 2, 3])
    expect(packs.every(p => p.total === 3)).toBe(true)
    const uploads = seen.filter(p => p.phase === 'upload')
    expect(uploads[0]!.done).toBe(0)
    expect(uploads.at(-1)!.done).toBe(100)
    expect(seen.findIndex(p => p.phase === 'upload')).toBeGreaterThan(seen.findIndex(p => p.phase === 'pack'))
  })

  it('reads how much git has moved and how fast, even when a line arrives in pieces', () => {
    const got: GitProgress[] = []
    const read = transferReader(p => got.push(p))
    read('Enumerating objects: 5, done.\nWriting objects:  4')
    read('0% (2/5)\rWriting objects:  40% (2/5)\rWriting objects: 100% (5/5), 1.5 KiB | 2.00 MiB/s, done.\n')
    read('remote: Counting objects:  50% (1/2)\rReceiving objects:  83% (5/6), 24.00 MiB | 123.00 KiB/s\r')
    read('Receiving objects:  83% (5/6), 25.00 MiB | 512 bytes/s\r')
    expect(got).toEqual([
      { percent: 40, bytes: 0, perSecond: null },
      { percent: 100, bytes: 1536, perSecond: 2 * 2 ** 20 },
      { percent: 83, bytes: 24 * 2 ** 20, perSecond: 123 * 1024 },
      { percent: 83, bytes: 25 * 2 ** 20, perSecond: 512 }
    ])
  })

  it('puts what is moving in one line', () => {
    const t: SyncTransfer = { direction: 'download', name: 'HotspotProxy', index: 1, count: 2, percent: 75, bytes: 12.25 * 2 ** 20, perSecond: 123 * 1024 }
    expect(transferLabel(t)).toBe('Downloading 1 of 2: HotspotProxy · ↓ 123 KB/s · 12.3 MB · 75%')
    expect(transferLabel({ ...t, direction: 'upload', perSecond: 2.5 * 2 ** 20 })).toBe('Uploading 1 of 2: HotspotProxy · ↑ 2.5 MB/s · 12.3 MB · 75%')
    expect(transferLabel({ ...t, percent: null, bytes: 0, perSecond: null })).toBe('Downloading 1 of 2: HotspotProxy · ↓ starting')
    expect(transferLabel({ ...t, count: 1 })).toBe('Downloading HotspotProxy · ↓ 123 KB/s · 12.3 MB · 75%')
    expect(transferLabel(t, true)).toBe('Downloading 1 of 2: HotspotProxy · ↓ waiting for GitHub · 12.3 MB · 75%')
  })

  it('says which project is moving, one at a time, both ways', async () => {
    git(bare, 'config', 'uploadpack.allowFilter', 'true')
    git(bare, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    if (!made.ok) throw new Error(made.error)
    const roots = ['Alpha', 'Beta'].map(n => a.tree.workDir(n))
    const sids = roots.map(() => randomUUID())
    roots.forEach((root, i) => a.tree.addSessionRaw(root, sids[i]!, userRow(root, sids[i]!, 'one'), assistantRow(root, sids[i]!, 'two')))
    for (const root of roots) await ok(a.service.enableProject(root, NO_DECISIONS))
    expect(a.transfers.find(t => t !== null)).toMatchObject({ direction: 'upload', name: 'Alpha', index: 1, count: 1 })
    expect(a.transfers.some(t => t?.name === 'Alpha' && t.percent === 100)).toBe(true)
    expect(a.transfers.at(-1)).toBeNull()

    const b = makePc('PC-B')
    await ok(b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! }))
    const remote = (await b.service.status()).remoteProjects
    for (const p of remote) {
      b.transfers.length = 0
      expect((await b.service.linkProject(p.projectId, b.tree.workDir(p.name))).ok).toBe(true)
      expect(b.transfers.find(t => t !== null)).toMatchObject({ direction: 'download', name: p.name, index: 1, count: 1 })
    }

    roots.forEach((root, i) => appendFileSync(chatFile(a, root, sids[i]!), userRow(root, sids[i]!, 'three') + '\n'))
    a.transfers.length = 0
    await ok(a.service.syncNow())
    expect(a.transfers.find(t => t !== null)).toMatchObject({ direction: 'upload', name: 'Alpha and Beta', index: 1, count: 1 })
    b.transfers.length = 0
    await ok(b.service.syncNow())
    const down = b.transfers.filter(t => t?.direction === 'download').map(t => `${t!.index} of ${t!.count}`)
    expect([...new Set(down)]).toEqual(['1 of 2', '2 of 2'])
    expect(new Set(b.transfers.filter(t => t?.direction === 'download').map(t => t!.name))).toEqual(new Set(['Alpha', 'Beta']))
    expect(b.service.currentTransfer()).toBeNull()
    for (const [i, p] of ['Alpha', 'Beta'].entries()) expect(linesOf(chatFile(b, b.tree.workDir(p), sids[i]!))).toHaveLength(3)
  })

  it('points paths into Claude’s own folder for the project at this PC’s, whose name follows the project’s folder', async () => {
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const rootA = a.tree.workDir('SockProxy')
    const sid = randomUUID()
    const memoryA = join(a.tree.paths.claudeDir, 'projects', encodePath(rootA), 'memory', 'MEMORY.md')
    a.tree.addSessionRaw(rootA, sid, userRow(rootA, sid, `read ${memoryA} and the code in ${rootA}.`), assistantRow(rootA, sid, 'done'))
    await ok(a.service.enableProject(rootA, NO_DECISIONS))
    const b = makePc('PC-B')
    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.ok ? made.recoveryKey! : '' })
    const projectId = (await b.service.status()).remoteProjects[0]!.projectId
    const rootB = join(base, 'elsewhere', 'HotspotProxy')
    expect((await b.service.linkProject(projectId, rootB)).ok).toBe(true)
    const memoryB = join(b.tree.paths.claudeDir, 'projects', encodePath(rootB), 'memory', 'MEMORY.md')
    const said = textsOf(chatFile(b, rootB, sid)).join('\n')
    expect(said).toContain(`read ${memoryB} and the code in ${rootB}.`)
    expect(said).not.toContain(encodePath(rootA))
  })

  it('reports each step of setting a project up on another PC, counting its chats in', async () => {
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const rootA = a.tree.workDir('Shop')
    for (let i = 0; i < 2; i++) {
      const sid = randomUUID()
      a.tree.addSessionRaw(rootA, sid, userRow(rootA, sid, `chat ${i}`), assistantRow(rootA, sid, 'done'))
    }
    await ok(a.service.enableProject(rootA, NO_DECISIONS))
    const b = makePc('PC-B')
    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.ok ? made.recoveryKey! : '' })
    const projectId = (await b.service.status()).remoteProjects[0]!.projectId
    const rootB = join(base, 'elsewhere', 'Shop')
    const seen: EnableProgress[] = []
    const linked = await b.service.linkProject(projectId, rootB, p => seen.push(p))
    expect(linked.ok).toBe(true)
    expect(seen[0]!.phase).toBe('download')
    const packs = seen.filter(p => p.phase === 'pack')
    expect(packs.map(p => p.done)).toEqual([0, 1, 2])
    expect(packs.every(p => p.total === 2)).toBe(true)
    expect(seen.findIndex(p => p.phase === 'pack')).toBeGreaterThan(seen.findIndex(p => p.phase === 'download'))
    expect(seen.every(p => p.workingDir.toLowerCase() === rootB.toLowerCase())).toBe(true)
  })

  it('waits for a chat’s Claude process to actually exit before adding messages to it', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from A')}\n`)
    await ok(a.service.syncNow())
    // B's app has let go of the process, but the process itself is still closing.
    b.open.add(sid)
    let alive = 3
    const svc = b.service as unknown as { deps: { chatPid?: (id: string) => number | null; processAlive?: (pid: number) => boolean } }
    svc.deps.chatPid = () => 4242
    svc.deps.processAlive = () => alive-- > 0
    await ok(b.service.syncNow())
    expect(b.stopped).toContain(sid)
    expect(alive).toBeLessThan(0)
    expect(textsOf(chatFile(b, rootB, sid))).toContain('from A')
  })

  it('says which chat is getting messages from which PC, counts them in, then lets go', async () => {
    const { a, b, rootA, sid } = await pair()
    for (let i = 0; i < 3; i++) appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, `more ${i}`)}\n`)
    await ok(a.service.syncNow())
    b.incoming.length = 0
    await ok(b.service.syncNow())
    const seen = b.incoming.flat().filter(i => i.sessionId === sid)
    expect(seen[0]).toMatchObject({ phase: 'download', from: 'PC-A' })
    const writes = seen.filter(i => i.phase === 'write')
    expect(writes[0]).toMatchObject({ done: 0, total: 3, from: 'PC-A' })
    expect(writes.at(-1)).toMatchObject({ done: 3, total: 3 })
    expect(b.incoming.at(-1)).toEqual([])
    expect(b.service.incomingChats()).toEqual([])

    // Its own upload isn't news to itself.
    a.incoming.length = 0
    await ok(a.service.syncNow())
    expect(a.incoming.flat()).toEqual([])
  })

  it('stops syncing a project on this PC when it is deleted here, and leaves GitHub alone', async () => {
    const { b, rootB, projectId } = await pair()
    await b.service.projectDeleted(rootB)
    const status = await b.service.status()
    expect(status.projects.some(p => p.projectId === projectId)).toBe(false)
    expect(status.remoteProjects.some(p => p.projectId === projectId)).toBe(true)
  })

  it('does not bring back a chat deleted on this PC, or remove it from the other', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    rmSync(chatFile(b, rootB, sid))
    await ok(b.service.syncNow())
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'still here')}\n`)
    await ok(a.service.syncNow())
    await ok(b.service.syncNow())
    expect(existsSync(chatFile(b, rootB, sid))).toBe(false)
    expect(textsOf(chatFile(a, rootA, sid))).toContain('still here')
  })

  it('syncs project memory and subagent logs, and leaves environment files behind', async () => {
    const a = makePc('PC-A')
    const b = makePc('PC-B')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    if (!made.ok) throw new Error(made.error)
    const root = a.tree.workDir('App')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, userRow(root, sid, 'hi'))
    const dir = join(a.tree.paths.projectsDir, encodePath(root))
    mkdirSync(join(dir, 'memory'), { recursive: true })
    writeFileSync(join(dir, 'memory', 'MEMORY.md'), `notes about ${root}`)
    mkdirSync(join(dir, sid, 'subagents'), { recursive: true })
    writeFileSync(join(dir, sid, 'subagents', 'agent-1.jsonl'), '{"uuid":"s1"}\n')
    const envDir = join(a.tree.paths.claudeDir, 'session-env', sid)
    mkdirSync(envDir, { recursive: true })
    writeFileSync(join(envDir, 'hook.sh'), 'export SECRET=abc')
    await ok(a.service.enableProject(root, NO_DECISIONS))

    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! })
    const rootB = join(base, 'elsewhere', 'App2')
    const id = (await b.service.status()).remoteProjects[0]!.projectId
    const linked = await b.service.linkProject(id, rootB)
    expect(linked.ok).toBe(true)
    const dirB = join(b.tree.paths.projectsDir, encodePath(rootB))
    expect(readFileSync(join(dirB, 'memory', 'MEMORY.md'), 'utf8')).toBe(`notes about ${rootB}`)
    expect(readFileSync(join(dirB, sid, 'subagents', 'agent-1.jsonl'), 'utf8')).toBe('{"uuid":"s1"}\n')
    expect(existsSync(join(b.tree.paths.claudeDir, 'session-env', sid))).toBe(false)
  })

  it('keeps syncing after a project folder is renamed, without treating it as a conflict', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    const renamed = `${rootA}-renamed`
    const rename = new RenameService(a.tree.paths, () => [])
    const result = await rename.execute(await rename.plan(rootA, renamed))
    expect(result.failures).toEqual([])
    await a.service.projectFolderRenamed(encodePath(rootA), encodePath(renamed))
    appendFileSync(chatFile(a, renamed, sid), `${userRow(renamed, sid, 'after the rename')}\n`)
    await ok(a.service.syncNow())
    expect((await a.service.status()).conflicts).toHaveLength(0)
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid)).at(-1)).toBe('after the rename')
    expect((JSON.parse(linesOf(chatFile(b, rootB, sid)).at(-1)!) as { cwd: string }).cwd).toBe(rootB)
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'reply from b')}\n`)
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    expect((JSON.parse(linesOf(chatFile(a, renamed, sid)).at(-1)!) as { cwd: string }).cwd).toBe(renamed)
  })

  it('downloads only the projects this PC chose', async () => {
    const { a, b, projectId } = await pair()
    const other = a.tree.workDir('Other')
    const sid = randomUUID()
    a.tree.addSessionRaw(other, sid, userRow(other, sid, 'other project'))
    await ok(a.service.enableProject(other, NO_DECISIONS))
    await ok(b.service.syncNow())
    const data = readdirSync(join(b.dataDir, 'sync-repo', 'data'))
    expect(data).toEqual([projectId])
    expect((await b.service.status()).remoteProjects.map(p => p.name)).toEqual(['Other'])
  })
})

describe('when a chat changes on two PCs', () => {
  it('notices, and uploads nothing until the user chooses', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from a')}\n`)
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'from b')}\n`)
    await ok(b.service.syncNow())

    const status = await b.service.status()
    expect(status.conflicts).toHaveLength(1)
    expect(status.conflicts[0]).toMatchObject({ sessionId: sid, otherDevice: 'PC-A', localRows: 1, remoteRows: 1 })
    expect(textsOf(chatFile(b, rootB, sid)).at(-1)).toBe('from b')
    await ok(a.service.syncNow())
    expect(textsOf(chatFile(a, rootA, sid))).not.toContain('from b')
  })

  /** What Claude Code writes as a chat's process starts or closes, with nothing said. */
  function closingRows(root: string, sid: string): string {
    return [
      { type: 'bridge-session', sessionId: sid }, { type: 'cost-state', sessionId: sid, total: 1 }, { type: 'last-prompt', leafUuid: randomUUID(), sessionId: sid },
      { type: 'attachment', uuid: randomUUID(), cwd: root, sessionId: sid, attachment: { type: 'hook_success' } },
      { type: 'system', subtype: 'turn_duration', uuid: randomUUID(), cwd: root, sessionId: sid }
    ].map(r => `${JSON.stringify(r)}\n`).join('')
  }

  it('takes the other PC\'s messages when all this PC added was from closing the chat', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from a')}\n`)
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), closingRows(rootB, sid))
    await ok(b.service.syncNow())
    expect((await b.service.status()).conflicts).toHaveLength(0)
    expect(textsOf(chatFile(b, rootB, sid))).toEqual([`work in ${rootB}`, 'done', 'from a'])

    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'from b')}\n`)
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    expect(textsOf(chatFile(a, rootA, sid)).at(-1)).toBe('from b')
  })

  it('keeps this PC\'s messages on top when all the other PC added was from closing the chat', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), closingRows(rootA, sid))
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'from b')}\n${assistantRow(rootB, sid, 'b replied')}\n`)
    await ok(b.service.syncNow())
    expect((await b.service.status()).conflicts).toHaveLength(0)
    expect(textsOf(chatFile(b, rootB, sid)).slice(-2)).toEqual(['from b', 'b replied'])
    await ok(a.service.syncNow())
    expect(textsOf(chatFile(a, rootA, sid)).slice(-2)).toEqual(['from b', 'b replied'])
    expect(linesOf(chatFile(a, rootA, sid)).map(rowKey)).toEqual(linesOf(chatFile(b, rootB, sid)).map(rowKey))
  })

  it('waits for the chat\'s process to close, and counts what it wrote while closing', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from a')}\n`)
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), closingRows(rootB, sid))
    b.open.add(sid)
    b.onStop = () => appendFileSync(chatFile(b, rootB, sid), closingRows(rootB, sid))
    await ok(b.service.syncNow())
    expect(b.stopped).toEqual([sid])
    expect(textsOf(chatFile(b, rootB, sid))).toEqual([`work in ${rootB}`, 'done', 'from a'])
  })

  it('keeps a new name given here when the rest was only from closing the chat', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from a')}\n`)
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), `${JSON.stringify({ type: 'custom-title', customTitle: 'Named on B', sessionId: sid })}\n${closingRows(rootB, sid)}`)
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    expect(readFileSync(chatFile(a, rootA, sid), 'utf8')).toContain('Named on B')
    expect(textsOf(chatFile(b, rootB, sid))).toContain('from a')
  })

  it('still asks when a message typed here was waiting to be sent', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from a')}\n`)
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: 'unsent', timestamp: 't', sessionId: sid })}\n`)
    await ok(b.service.syncNow())
    expect((await b.service.status()).conflicts).toHaveLength(1)
  })

  it('keeps both: the synced version stays, and this PC\'s messages become a linked chat', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from a')}\n`)
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'from b')}\n${assistantRow(rootB, sid, 'b replied')}\n`)
    await ok(b.service.syncNow())

    const r = await b.service.resolveConflict(sid)
    if (!r.ok) throw new Error(r.error)
    expect(textsOf(chatFile(b, rootB, sid))).toEqual([`work in ${rootB}`, 'done', 'from a'])
    const branch = chatFile(b, rootB, r.branchSessionId)
    const rows = linesOf(branch)
    expect(textsOf(branch).slice(0, 4)).toEqual([`work in ${rootB}`, 'done', 'from b', 'b replied'])
    expect(rows.slice(0, 4).every(l => (JSON.parse(l) as { sessionId: string }).sessionId === r.branchSessionId)).toBe(true)
    expect(JSON.parse(rows.at(-1)!)).toMatchObject({ type: 'custom-title', sessionId: r.branchSessionId })
    expect(r.summary).toContain('from b')
    expect(r.summary).toContain('b replied')
    expect(r.summary).toContain('report of separate work')
    expect((await b.service.status()).conflicts).toHaveLength(0)

    // The branch reaches the other PC, and the main chat carries on normally.
    await ok(a.service.syncNow())
    expect(existsSync(chatFile(a, rootA, r.branchSessionId))).toBe(true)
    expect(b.titles.get(branch)).toContain('(from PC-B)')
    await new Promise(done => setTimeout(done, 50))
    expect(a.titles.get(chatFile(a, rootA, r.branchSessionId))).toContain('(from PC-B)')
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'carry on')}\n`)
    await ok(a.service.syncNow())
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid)).at(-1)).toBe('carry on')
    expect((await b.service.status()).conflicts).toHaveLength(0)
  })

  it('a PC that was behind when pushing redoes the sync without losing anything', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    // Another project's change arrives between B's pull and its push.
    const second = randomUUID()
    a.tree.addSessionRaw(rootA, second, userRow(rootA, second, 'new chat on a'))
    const realPull = (b.service as unknown as { git: { pull(): Promise<string | null> } }).git
    const pull = realPull.pull.bind(realPull)
    let once = true
    realPull.pull = async () => {
      const result = await pull()
      if (once) {
        once = false
        await ok(a.service.syncNow())
      }
      return result
    }
    const third = randomUUID()
    b.tree.addSessionRaw(rootB, third, userRow(rootB, third, 'new chat on b'))
    await ok(b.service.syncNow())
    expect(existsSync(chatFile(b, rootB, second))).toBe(true)
    await ok(a.service.syncNow())
    expect(existsSync(chatFile(a, rootA, third))).toBe(true)
    expect(existsSync(chatFile(b, rootB, sid))).toBe(true)
  })

  it('recognises the same chat already on both PCs at first sync', async () => {
    const a = makePc('PC-A')
    const b = makePc('PC-B')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    if (!made.ok) throw new Error(made.error)
    const rootA = a.tree.workDir('App')
    const rootB = b.tree.workDir('App')
    const sid = randomUUID()
    const row1 = userRow(rootA, sid, 'shared')
    a.tree.addSessionRaw(rootA, sid, row1)
    b.tree.addSessionRaw(rootB, sid, row1.split(JSON.stringify(rootA).slice(1, -1)).join(JSON.stringify(rootB).slice(1, -1)))
    await ok(a.service.enableProject(rootA, NO_DECISIONS))
    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! })
    const id = (await b.service.status()).remoteProjects[0]!.projectId
    const linked = await b.service.linkProject(id, rootB)
    expect(linked.ok).toBe(true)
    expect((await b.service.status()).conflicts).toHaveLength(0)
    expect(linesOf(chatFile(b, rootB, sid))).toHaveLength(1)
  })
})

describe('a synced project and its GitHub repo', () => {
  /** Two PCs with a clone each, and a local stand-in for the repo on GitHub. */
  async function clones() {
    const github = join(base, 'app.git')
    mkdirSync(github)
    git(github, 'init', '-q', '--bare', '-b', 'main')
    const { a, b, rootA, rootB, sid } = await pair()
    const linkUp = (root: string): void => {
      git(root, 'config', 'user.email', 't@example.invalid')
      git(root, 'config', 'user.name', 'T')
      git(root, 'config', `url.${github.replace(/\\/g, '/')}.insteadOf`, 'https://github.com/me/app.git')
    }
    git(rootA, 'init', '-q', '-b', 'main')
    git(rootA, 'remote', 'add', 'origin', 'https://github.com/me/app.git')
    linkUp(rootA)
    writeFileSync(join(rootA, 'a.txt'), 'one')
    git(rootA, 'add', '.')
    git(rootA, 'commit', '-qm', 'one')
    git(rootA, 'push', '-qu', 'origin', 'main')
    return { a, b, rootA, rootB, sid, github, linkUp, cloneB: () => {
      mkdirSync(rootB, { recursive: true })
      git(rootB, 'init', '-q', '-b', 'main')
      git(rootB, 'remote', 'add', 'origin', 'https://github.com/me/app.git')
      linkUp(rootB)
      git(rootB, 'pull', '-q', 'origin', 'main')
      git(rootB, 'branch', '-q', '-u', 'origin/main')
    } }
  }
  const workOn = async (pc: Pc, root: string, sid: string, change: () => void): Promise<void> => {
    change()
    appendFileSync(chatFile(pc, root, sid), `${userRow(root, sid, 'more work')}\n`)
    await ok(pc.service.syncNow())
  }
  const commit = (root: string, file: string, text: string, push = true): void => {
    writeFileSync(join(root, file), text)
    git(root, 'add', '.')
    git(root, 'commit', '-qm', file)
    if (push) git(root, 'push', '-q')
  }

  it('says when a synced project has no repo at all', async () => {
    const { a, rootA, sid } = await pair()
    expect((await a.service.chatInfo(sid, rootA)).noRepo).toBe(true)
    a.projectRepos = false
    expect((await a.service.chatInfo(sid, rootA)).noRepo).toBeUndefined()
    a.projectRepos = true
    git(rootA, 'init', '-q')
    git(rootA, 'remote', 'add', 'origin', 'https://github.com/me/app.git')
    expect((await a.service.chatInfo(sid, rootA)).noRepo).toBeUndefined()
  })

  it('brings the folder up to date when the other PC pushed, and keeps changes made here', async () => {
    const { a, b, rootA, rootB, sid, cloneB } = await clones()
    cloneB()
    writeFileSync(join(rootB, 'mine.txt'), 'not committed')
    await workOn(a, rootA, sid, () => commit(rootA, 'b.txt', 'two'))
    await ok(b.service.syncNow())
    expect(readFileSync(join(rootB, 'b.txt'), 'utf8')).toBe('two')
    expect(readFileSync(join(rootB, 'mine.txt'), 'utf8')).toBe('not committed')
    expect((await b.service.chatInfo(sid, rootB)).codeNote).toBe('This folder was brought up to date from GitHub: 1 new commit from PC-A.')
    expect((await b.service.notesFor(sid)).join(' ')).toContain('read files again')
  })

  it('leaves the folder alone when its own changes are in the way, and says so', async () => {
    const { a, b, rootA, rootB, sid, cloneB } = await clones()
    cloneB()
    writeFileSync(join(rootB, 'a.txt'), 'changed here')
    const before = git(rootB, 'rev-parse', 'HEAD')
    await workOn(a, rootA, sid, () => commit(rootA, 'a.txt', 'changed there'))
    await ok(b.service.syncNow())
    expect(readFileSync(join(rootB, 'a.txt'), 'utf8')).toBe('changed here')
    expect(git(rootB, 'rev-parse', 'HEAD')).toBe(before)
    expect((await b.service.chatInfo(sid, rootB)).codeNote).toContain('couldn\u2019t be brought up to date')
  })

  it('waits while a chat in the project is working', async () => {
    const { a, b, rootA, rootB, sid, cloneB } = await clones()
    cloneB()
    await workOn(a, rootA, sid, () => commit(rootA, 'b.txt', 'two'))
    b.busy.add(sid)
    await ok(b.service.syncNow())
    expect(existsSync(join(rootB, 'b.txt'))).toBe(false)
    b.busy.delete(sid)
    await ok(b.service.syncNow())
    expect(existsSync(join(rootB, 'b.txt'))).toBe(true)
  })

  it('does nothing when turned off', async () => {
    const { a, b, rootA, rootB, sid, cloneB } = await clones()
    cloneB()
    b.projectRepos = false
    await workOn(a, rootA, sid, () => commit(rootA, 'b.txt', 'two'))
    await ok(b.service.syncNow())
    expect(existsSync(join(rootB, 'b.txt'))).toBe(false)
  })

  it('says what the other PC has that is not on GitHub', async () => {
    const { a, b, rootA, rootB, sid, cloneB } = await clones()
    cloneB()
    await workOn(a, rootA, sid, () => { commit(rootA, 'b.txt', 'two', false); writeFileSync(join(rootA, 'c.txt'), 'three') })
    await ok(b.service.syncNow())
    expect((await b.service.chatInfo(sid, rootB)).codeNote).toBe('This chat last ran on PC-A, which has 1 commit not pushed and 1 changed file not committed. This folder doesn\u2019t have them.')
  })

  it('tells the other PC a repo now exists once it has been pushed, and whether the folder there is free', async () => {
    const { a, b, rootA, rootB, sid } = await clones()
    await workOn(a, rootA, sid, () => {})
    await ok(b.service.syncNow())
    expect((await b.service.chatInfo(sid, rootB)).repoToGet).toEqual({ repo: 'me/app', folder: rootB, empty: true })
    writeFileSync(join(rootB, 'old.txt'), 'x')
    expect((await b.service.chatInfo(sid, rootB)).repoToGet).toMatchObject({ empty: false })
    expect((await b.service.notesFor(sid)).join(' ')).toContain('me/app')
    expect((await b.service.chatInfo(sid, rootB)).noRepo).toBeUndefined()
  })
})

describe('files a synced chat used on another PC', () => {
  const wrote = (root: string, sid: string, path: string, at: string): string => JSON.stringify({
    type: 'assistant', uuid: randomUUID(), cwd: root, sessionId: sid, timestamp: at,
    message: { role: 'assistant', content: [{ type: 'tool_use', id: randomUUID(), name: 'Write', input: { file_path: path, content: 'x' } }] }
  })

  it('lists those that are not here, and those that are older here', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    mkdirSync(rootB, { recursive: true })
    writeFileSync(join(rootB, 'here.txt'), 'x')
    writeFileSync(join(rootB, 'old.txt'), 'x')
    appendFileSync(chatFile(a, rootA, sid), ['gone.txt', 'here.txt'].map(f => `${wrote(rootA, sid, join(rootA, f), '2020-01-01T00:00:00.000Z')}\n`).join('') +
      `${wrote(rootA, sid, join(rootA, 'old.txt'), '2099-01-01T00:00:00.000Z')}\n`)
    await ok(a.service.syncNow())
    await ok(b.service.syncNow())
    expect((await b.service.filesNotHere(sid)).map(f => [f.path, f.state, f.device])).toEqual([
      [join(rootB, 'old.txt'), 'older', 'PC-A'], [join(rootB, 'gone.txt'), 'missing', 'PC-A']
    ])
    expect((await b.service.chatInfo(sid, rootB)).filesNotHere).toHaveLength(2)
    expect(await a.service.filesNotHere(sid)).toEqual([])
    expect((await a.service.chatInfo(sid, rootA)).filesNotHere).toBeUndefined()
  })

  it('knows which chats are synced, a new one included', async () => {
    const { a, rootA, sid } = await pair()
    expect(a.service.isSynced(sid, rootA)).toBe(true)
    expect(a.service.isSynced(randomUUID(), rootA)).toBe(true)
    expect(a.service.isSynced(randomUUID(), join(base, 'other'))).toBe(false)
  })
})

describe('a chat open over Remote Control', () => {
  /** PC B looks at PC A's chat over Remote Control, and PC A has gone on with it. */
  async function watching() {
    const p = await pair()
    p.b.service.setRemoteLive([p.sid])
    await ok(p.b.service.syncNow())
    appendFileSync(chatFile(p.a, p.rootA, p.sid), `${userRow(p.rootA, p.sid, 'said from the phone')}\n`)
    await ok(p.a.service.syncNow())
    const here = (): string => readFileSync(chatFile(p.b, p.rootB, p.sid), 'utf8')
    const folder = join(p.b.dataDir, 'sync-repo', 'data', p.projectId, 'chats', p.sid)
    return { ...p, here, folder }
  }

  it("isn't downloaded meanwhile, and the rest of the project still is", async () => {
    const { a, b, rootA, rootB, sid, here, folder } = await watching()
    const other = randomUUID()
    a.tree.addSessionRaw(rootA, other, userRow(rootA, other, 'another chat'))
    await ok(a.service.syncNow())
    const before = git(bare, 'rev-parse', 'main')
    await ok(b.service.syncNow())
    expect(here()).not.toContain('said from the phone')
    expect(existsSync(folder)).toBe(false)
    // Neither are its contents, which git would list here as still on GitHub only.
    const missing = git(join(b.dataDir, 'sync-repo'), 'rev-list', '--objects', '--missing=print', '--no-walk', 'origin/main').split('\n').filter(l => l.startsWith('?'))
    expect(missing.length).toBeGreaterThan(0)
    expect(readFileSync(chatFile(b, rootB, other), 'utf8')).toContain('another chat')
    expect(git(bare, 'rev-parse', 'main')).toBe(before)
    expect((await b.service.chatInfo(sid, rootB)).paused).toMatchObject({ from: 'PC-A' })
  })

  it('catches up by itself once the other PC is offline', async () => {
    const { b, rootB, sid, here } = await watching()
    await ok(b.service.syncNow())
    b.service.setRemoteLive([])
    await ok(b.service.syncNow())
    expect(here()).toContain('said from the phone')
    expect((await b.service.chatInfo(sid, rootB)).paused).toBeUndefined()
  })

  it('stays paused over a restart, and loses nothing', async () => {
    const { a, b, rootA, rootB, sid, here } = await watching()
    await ok(b.service.syncNow())
    const again = makePc('PC-B', { again: b })
    await ok(again.service.syncNow())
    expect(here()).not.toContain('said from the phone')
    again.service.setRemoteLive([])
    await ok(again.service.syncNow())
    expect(here()).toContain('said from the phone')
    await ok(a.service.syncNow())
    expect(textsOf(chatFile(a, rootA, sid)).at(-1)).toBe('said from the phone')
    expect(textsOf(chatFile(b, rootB, sid))).toHaveLength(3)
  })

  it('moves here when asked, and stays here though it is still connected there', async () => {
    const { a, b, rootA, rootB, sid, here } = await watching()
    const moving = b.service.takeOver(sid, Date.now(), false)
    // Not before its messages are in, however often the sessions are listed meanwhile.
    b.service.setRemoteLive([sid])
    expect(b.service.movedHere(sid)).toBe(false)
    expect(await moving).toEqual({ ok: true })
    expect(here()).toContain('said from the phone')
    b.service.setRemoteLive([sid])
    expect(b.service.movedHere(sid)).toBe(true)
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'going on here')}\n`)
    await ok(b.service.syncNow())
    a.open.add(sid)
    await ok(a.service.syncNow())
    expect(a.stopped).toEqual([sid])
    expect(readFileSync(chatFile(a, rootA, sid), 'utf8')).toContain('going on here')
    // Once it has gone there, opening it there again is a new start.
    b.service.setRemoteLive([])
    expect(b.service.movedHere(sid)).toBe(false)
  })

  it("doesn't move while the other PC has messages it hasn't uploaded, unless told to", async () => {
    const { b, rootB, sid } = await watching()
    const later = Date.now() + 60 * 60_000
    expect(await b.service.takeOver(sid, later, false)).toMatchObject({ ok: false, behind: true })
    expect((await b.service.chatInfo(sid, rootB)).paused).toBeDefined()
    expect(b.service.movedHere(sid)).toBe(false)
    expect(await b.service.takeOver(sid, later, true)).toEqual({ ok: true })
    expect((await b.service.chatInfo(sid, rootB)).paused).toBeUndefined()
  })

  it('leaves the repo whole when it is rebuilt meanwhile', async () => {
    const { b, rootB, sid, here } = await watching()
    await ok(b.service.syncNow())
    await ok(b.service.startFresh())
    expect(repoFiles().some(f => f.includes(`/chats/${sid}/`))).toBe(true)
    b.service.setRemoteLive([])
    await ok(b.service.syncNow())
    expect(here()).toContain('said from the phone')
    expect(textsOf(chatFile(b, rootB, sid))).toHaveLength(3)
  })

  it('only concerns chats synced here', async () => {
    const { b } = await pair()
    b.service.setRemoteLive([randomUUID()])
    await ok(b.service.syncNow())
  })
})

describe('likely secrets', () => {
  it('scans what tools read, not only what was typed, and lists it before opting in', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const root = a.tree.workDir('App')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, JSON.stringify({ type: 'user', uuid: randomUUID(), sessionId: sid, cwd: root, toolUseResult: { stdout: `API=${FAKE_KEY}` } }))
    const scan = await a.service.scanProjectFor(root)
    expect(scan.findings).toHaveLength(1)
    expect(scan.findings[0]!.sessionIds).toEqual([sid])
    expect(JSON.stringify(scan)).not.toContain(FAKE_KEY)
  })

  it('redacts only the synced copy when asked', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const root = a.tree.workDir('App')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, userRow(root, sid, `key ${FAKE_KEY}`))
    await ok(a.service.enableProject(root, { redact: [fingerprintOf(FAKE_KEY)], allow: [], excludeChats: [] }))
    expect(readFileSync(chatFile(a, root, sid), 'utf8')).toContain(FAKE_KEY)
    const status = await a.service.status()
    expect(status.projects.find(p => p.projectId !== null)!.pendingFindings).toHaveLength(0)
    expect(repoFiles().some(f => /\/r000000-/.test(f))).toBe(true)
  })

  it('holds a chat when a new secret appears, until the user chooses', async () => {
    const { a, b, rootA, rootB, sid, projectId } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, `oops ${FAKE_KEY}`)}\n`)
    await ok(a.service.syncNow())
    const status = await a.service.status()
    expect(status.projects.find(p => p.projectId === projectId)!.pendingFindings).toHaveLength(1)
    await ok(b.service.syncNow())
    expect(readFileSync(chatFile(b, rootB, sid), 'utf8')).not.toContain('oops')

    await ok(a.service.decideFindings(projectId, { redact: [fingerprintOf(FAKE_KEY)], allow: [], excludeChats: [] }))
    await ok(b.service.syncNow())
    const text = readFileSync(chatFile(b, rootB, sid), 'utf8')
    expect(text).toContain('oops')
    expect(text).not.toContain(FAKE_KEY)
    expect(text).toContain('[REDACTED Anthropic API key]')
    expect((await a.service.status()).projects.find(p => p.projectId === projectId)!.pendingFindings).toHaveLength(0)
  })

  it('lets a chat go once what held it is no longer there, and counts it once however often it syncs', async () => {
    const { a, b, rootA, rootB, sid, projectId } = await pair()
    const pending = async () => (await a.service.status()).projects.find(p => p.projectId === projectId)!.pendingFindings
    const file = chatFile(a, rootA, sid)
    const before = readFileSync(file, 'utf8')
    writeFileSync(file, `${before}${userRow(rootA, sid, `oops ${FAKE_KEY}`)}\n`)
    await ok(a.service.syncNow())
    await ok(a.service.syncNow())
    expect((await pending()).map(f => f.count)).toEqual([1])
    // A chat in the middle of a reply isn't looked at, so what's known about it stands.
    a.busy.add(sid)
    await ok(a.service.syncNow())
    expect(await pending()).toHaveLength(1)
    a.busy.clear()
    writeFileSync(file, `${before}${userRow(rootA, sid, 'nothing to see')}\n`)
    await ok(a.service.syncNow())
    expect(await pending()).toHaveLength(0)
    await ok(b.service.syncNow())
    expect(readFileSync(chatFile(b, rootB, sid), 'utf8')).toContain('nothing to see')
  })

  it('leaves out a chat the user excluded', async () => {
    const a = makePc('PC-A')
    await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    const root = a.tree.workDir('App')
    const keep = randomUUID()
    const leave = randomUUID()
    a.tree.addSessionRaw(root, keep, userRow(root, keep, 'fine'))
    a.tree.addSessionRaw(root, leave, userRow(root, leave, `key ${FAKE_KEY}`))
    await ok(a.service.enableProject(root, { redact: [], allow: [], excludeChats: [leave] }))
    const files = repoFiles()
    expect(files.some(f => f.includes(keep))).toBe(true)
    expect(files.some(f => f.includes(leave))).toBe(false)
  })
})

describe('other PCs and project code', () => {
  it('shows which PC has a chat open, by name, and when it was last seen', async () => {
    const { a, b, sid, rootB } = await pair()
    a.service.chatsOpened([sid])
    await a.service.syncNow()
    await b.service.tick()
    await b.service.tick()
    const info = await b.service.chatInfo(sid, rootB)
    expect(info.synced).toBe(true)
    expect(info.elsewhere).toMatchObject({ device: 'PC-A', hostname: 'PC-A', active: true })
  })

  it('mends a damaged note of another PC, as a crash can leave', async () => {
    const { a, b, rootB, sid } = await pair()
    b.service.chatsOpened([sid])
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    const folder = join(a.dataDir, 'sync-repo', '.git', 'refs', 'remotes', 'origin', 'presence')
    const names = readdirSync(folder)
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) writeFileSync(join(folder, name), Buffer.alloc(41))
    b.service.setDeviceName('Laptop')
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'more')}\n`)
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    expect((await a.service.status()).devices.map(d => d.name)).toContain('Laptop')
  })

  it('presence does not add to main\'s history', async () => {
    const { a, sid } = await pair()
    a.service.setDeviceName('Office PC')
    await a.service.syncNow()
    const before = git(bare, 'rev-list', '--count', 'main')
    a.service.chatsOpened([sid])
    await a.service.syncNow()
    a.service.chatsOpened([])
    await a.service.syncNow()
    expect(git(bare, 'rev-list', '--count', 'main')).toBe(before)
    expect(git(bare, 'for-each-ref', '--format=%(refname)', 'refs/heads/presence')).toMatch(/refs\/heads\/presence\//)
  })

  it('tells the other PC every chat open here, and drops only the ones closed', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    const sid2 = randomUUID()
    a.tree.addSessionRaw(rootA, sid2, userRow(rootA, sid2, 'second'))
    await ok(a.service.syncNow())
    await ok(b.service.syncNow())

    // Two windows, each showing one chat: presence carries both.
    a.service.chatsOpened([sid, sid2])
    await a.service.syncNow()
    await b.service.tick()
    await b.service.tick()
    expect((await b.service.status()).devices.find(d => d.name === 'PC-A')?.openChats).toEqual([sid, sid2])
    expect((await b.service.chatInfo(sid, rootB)).elsewhere).toMatchObject({ device: 'PC-A' })
    expect((await b.service.chatInfo(sid2, rootB)).elsewhere).toMatchObject({ device: 'PC-A' })

    // One window closes: only its chat goes.
    a.service.chatsOpened([sid])
    await a.service.syncNow()
    await b.service.tick()
    await b.service.tick()
    expect((await b.service.status()).devices.find(d => d.name === 'PC-A')?.openChats).toEqual([sid])
    expect((await b.service.chatInfo(sid2, rootB)).elsewhere).toBeNull()
  })

  it('closes every chat open here before applying incoming rows to it', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    const sid2 = randomUUID()
    a.tree.addSessionRaw(rootA, sid2, userRow(rootA, sid2, 'second'))
    await ok(a.service.syncNow())
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid2))).toContain('second')

    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'more one')}\n`)
    appendFileSync(chatFile(a, rootA, sid2), `${userRow(rootA, sid2, 'more two')}\n`)
    await ok(a.service.syncNow())
    // Stopping runs off this app owning the chat's process (isChatOpen), not presence.
    b.open.add(sid)
    b.open.add(sid2)
    await ok(b.service.syncNow())
    expect([...b.stopped].sort()).toEqual([sid, sid2].sort())
    expect(textsOf(chatFile(b, rootB, sid))).toContain('more one')
    expect(textsOf(chatFile(b, rootB, sid2))).toContain('more two')
  })

  it('clones the project repo, follows its branch, and warns about what a clone can\'t have', async () => {
    const source = join(base, 'project-origin.git')
    mkdirSync(source)
    git(source, 'init', '-q', '--bare', '-b', 'main')
    // gh goes to the local stand-in for GitHub, everything else runs for real.
    const run: Runner = async (file, args, opts) => {
      if (file === 'gh' && args[0] === 'repo' && args[1] === 'clone') return realRunner('git', ['clone', '-q', source, args[3]!], opts)
      return realRunner(file, args, opts)
    }
    const a = makePc('PC-A', { run })
    const b = makePc('PC-B', { run })
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    if (!made.ok) throw new Error(made.error)
    const root = a.tree.workDir('App')
    git(root, 'init', '-q', '-b', 'main')
    git(root, 'config', 'user.email', 't@example.invalid')
    git(root, 'config', 'user.name', 'T')
    writeFileSync(join(root, 'a.txt'), 'one')
    git(root, 'add', '.')
    git(root, 'commit', '-qm', 'one')
    git(root, 'remote', 'add', 'origin', 'https://github.com/me/app.git')
    git(root, 'config', `url.${source.replace(/\\/g, '/')}.insteadOf`, 'https://github.com/me/app.git')
    git(root, 'checkout', '-qb', 'feature')
    git(root, 'push', '-q', '-u', 'origin', 'main', 'feature')
    writeFileSync(join(root, 'a.txt'), 'two')
    git(root, 'commit', '-qam', 'unpushed')
    writeFileSync(join(root, 'b.txt'), 'not committed')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, userRow(root, sid, 'hi'))
    await ok(a.service.enableProject(root, NO_DECISIONS))

    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! })
    const remote = (await b.service.status()).remoteProjects[0]!
    expect(remote).toMatchObject({ github: 'me/app', branch: 'feature', unpushed: 1, uncommitted: 1 })
    const rootB = join(base, 'test', 'App')
    const linked = await b.service.linkProject(remote.projectId, rootB)
    if (!linked.ok) throw new Error(linked.error)
    expect(git(rootB, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('feature')
    expect(readFileSync(join(rootB, 'a.txt'), 'utf8')).toBe('one')
    expect(linked.warnings.join(' ')).toContain('1 commit not pushed')
    expect(linked.warnings.join(' ')).toContain('1 changed file not committed')
    expect(existsSync(chatFile(b, rootB, sid))).toBe(true)

    const info = await b.service.chatInfo(sid, rootB)
    expect(info.codeNote).toContain('last ran on PC-A')
  })

  it('never imports chats when the clone fails or the folder has other files', async () => {
    const a = makePc('PC-A')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: true })
    if (!made.ok) throw new Error(made.error)
    const root = a.tree.workDir('App')
    writeFileSync(join(root, '.placeholder'), '')
    mkdirSync(join(root, '.git'))
    writeFileSync(join(root, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/me/app.git\n')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, userRow(root, sid, 'hi'))
    await ok(a.service.enableProject(root, NO_DECISIONS))

    const b = makePc('PC-B')
    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: made.recoveryKey! })
    const remote = (await b.service.status()).remoteProjects[0]!
    const taken = join(base, 'taken')
    mkdirSync(taken)
    writeFileSync(join(taken, 'mine.txt'), 'keep me')
    const linked = await b.service.linkProject(remote.projectId, taken)
    expect(linked.ok).toBe(false)
    expect(readFileSync(join(taken, 'mine.txt'), 'utf8')).toBe('keep me')
    expect(existsSync(chatFile(b, taken, sid))).toBe(false)
  })

  it('removes a project from GitHub without touching chats on any PC', async () => {
    const { a, b, rootA, rootB, sid, projectId } = await pair()
    await ok(a.service.removeFromGithub(projectId))
    expect(repoFiles().some(f => f.includes(projectId))).toBe(false)
    expect(existsSync(chatFile(a, rootA, sid))).toBe(true)
    expect(existsSync(chatFile(b, rootB, sid))).toBe(true)
  })

  it('catching up holds chats until it knows what is new, and by then the ones getting messages are named', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    await ok(b.service.syncNow()); await ok(a.service.syncNow())
    b.catchUps.length = 0
    // Nothing new: held, then let go.
    await b.service.startUp()
    expect(b.catchUps.map(c => c.on)).toEqual([true, false])
    expect(b.service.isCatchingUp()).toBe(false)
    // Something new: the chat is already marked as getting messages when the rest are let go.
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'while B was off')}\n`)
    await ok(a.service.syncNow())
    b.catchUps.length = 0
    await b.service.startUp()
    expect(b.catchUps).toEqual([{ on: true, incoming: [] }, { on: false, incoming: [sid] }])
    expect(textsOf(chatFile(b, rootB, sid))).toContain('while B was off')
  })

  it('catching up lets go when GitHub cannot be reached, and does nothing with automatic sync off', async () => {
    const { b } = await pair()
    renameSync(bare, `${bare}.away`)
    b.catchUps.length = 0
    await b.service.startUp()
    expect(b.catchUps.map(c => c.on)).toEqual([true, false])
    renameSync(`${bare}.away`, bare)
    b.service.setAuto(false)
    b.catchUps.length = 0
    await b.service.startUp()
    expect(b.catchUps).toEqual([])
  })

  it('a message waits for a check already under way, and for the messages it brings', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    const late = makePc('PC-B', { again: b, sleep: () => new Promise(() => {}) })
    await late.service.tick()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'sent on A a moment ago')}\n`)
    await ok(a.service.syncNow())
    void late.service.tick()
    await late.service.beforeSend(sid, rootB, 5000)
    expect(textsOf(chatFile(late, rootB, sid))).toContain('sent on A a moment ago')
  })

  it('Sync now says what it downloaded and what it uploaded', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    const nameA = (await a.service.status()).projects.find(p => p.projectId !== null)!.name
    await ok(b.service.syncNow()); await ok(a.service.syncNow())
    expect(await a.service.syncNow()).toEqual({ ok: true, downloaded: [], uploaded: [] })
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'from A')}\n`)
    expect(await a.service.syncNow()).toEqual({ ok: true, downloaded: [], uploaded: [nameA] })
    const got = await b.service.syncNow()
    expect(got).toMatchObject({ ok: true, uploaded: [] })
    expect(got.ok && got.downloaded).toHaveLength(1)
    expect(textsOf(chatFile(b, rootB, sid))).toContain('from A')
    // Both ways in one press.
    const other = randomUUID()
    a.tree.addSessionRaw(rootA, other, userRow(rootA, other, 'a new chat on A'))
    await ok(a.service.syncNow())
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'from B')}\n`)
    const both = await b.service.syncNow()
    expect(both.ok && [both.downloaded.length, both.uploaded.length]).toEqual([1, 1])
  })

  it('starting fresh keeps every project and drops old history, and other PCs carry on', async () => {
    const { a, b, rootA, rootB, sid } = await pair()
    appendFileSync(chatFile(a, rootA, sid), `${userRow(rootA, sid, 'before fresh')}\n`)
    await ok(a.service.syncNow())
    const files = repoFiles().sort()
    await ok(a.service.startFresh())
    expect(git(bare, 'rev-list', '--count', 'main').trim()).toBe('1')
    expect(repoFiles().sort()).toEqual(files)
    await ok(b.service.syncNow())
    expect(textsOf(chatFile(b, rootB, sid))).toContain('before fresh')
    appendFileSync(chatFile(b, rootB, sid), `${userRow(rootB, sid, 'after fresh')}\n`)
    await ok(b.service.syncNow())
    await ok(a.service.syncNow())
    expect(textsOf(chatFile(a, rootA, sid)).at(-1)).toBe('after fresh')
  })

  it('works without encryption when chosen', async () => {
    const a = makePc('PC-A')
    const b = makePc('PC-B')
    const made = await a.service.setupNew({ name: 'delegatto-sync', encrypted: false })
    if (!made.ok) throw new Error(made.error)
    expect(made.recoveryKey).toBeNull()
    const root = a.tree.workDir('App')
    const sid = randomUUID()
    a.tree.addSessionRaw(root, sid, userRow(root, sid, 'plain'))
    await ok(a.service.enableProject(root, NO_DECISIONS))
    await b.service.setupExisting({ name: 'delegatto-sync', recoveryKey: '' })
    const id = (await b.service.status()).remoteProjects[0]!.projectId
    const rootB = join(base, 'elsewhere', 'P')
    expect((await b.service.linkProject(id, rootB)).ok).toBe(true)
    expect(textsOf(chatFile(b, rootB, sid))).toEqual(['plain'])
  })
})
