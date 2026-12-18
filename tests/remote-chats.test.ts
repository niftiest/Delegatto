import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bareRemoteId, CLAUDE_TOO_OLD, hasStrayed, parseRemoteChats, popupMayOpen, remoteChatUrl, viewMayOpen, WEB_PARTITION } from '../src/shared/remote-chats'
import { attachAllowed } from '../src/main/claude-web'
import { remoteIdInTranscript, RemoteChatsService } from '../src/main/remote-chats'
import { PLAN_USAGE_ARGS } from '../src/main/engine/claude-info'

const row = (id: string, over: object = {}): object => ({
  id: `session_${id}`, title: `Chat ${id}`, environment_kind: 'bridge', status: 'idle', worker_status: 'idle',
  connection_status: 'connected', last_event_at: '2026-12-18T08:00:00Z', ...over
})
const none = { live: new Set<string>(), local: new Map() }

describe('parseRemoteChats', () => {
  it('keeps Remote Control chats that are not archived, newest first', () => {
    const list = parseRemoteChats({ status: 'ok', sessions: [
      row('old', { last_event_at: '2026-12-01T00:00:00Z' }), row('new'),
      row('cloud', { environment_kind: 'anthropic_cloud' }), row('gone', { status: 'archived' }), { nonsense: 1 }, null
    ] }, none)
    expect(list.map(c => c.title)).toEqual(['Chat new', 'Chat old'])
  })

  it('says what each one is doing, and where', () => {
    const list = parseRemoteChats({ sessions: [
      row('a', { worker_status: 'requires_action', last_event_at: '3' }), row('b', { worker_status: 'running', last_event_at: '2', repository: { owner: 'me', name: 'app' }, current_branch: 'dev' }),
      row('c', { title: '', connection_status: 'disconnected', worker_status: 'running', last_event_at: '1' })
    ] }, none)
    expect(list).toMatchObject([
      { state: 'waiting', connected: true, place: '' }, { state: 'working', place: 'app · dev' },
      { title: 'Untitled chat', state: 'idle', connected: false }
    ])
  })

  it("has Claude Code's line on where each one is, when there is one", () => {
    const list = parseRemoteChats({ sessions: [
      row('a', { last_event_at: '3', summary: { status_category: 'completed', status_detail: ' Fixed the login ' } }),
      row('b', { last_event_at: '2', summary: {} }), row('c', { last_event_at: '1', summary: 'odd' })
    ] }, none)
    expect(list.map(c => c.detail)).toEqual(['Fixed the login', '', ''])
  })

  it('leaves out chats running on this PC, and offline ones that are already here', () => {
    const local = new Map([['synced', { pk: 7, dirName: 'D--x' }], ['mine', { pk: 8, dirName: 'D--y' }]])
    const list = parseRemoteChats({ sessions: [
      row('here'), row('synced'), row('mine', { connection_status: 'disconnected' }), row('else', { connection_status: 'disconnected' })
    ] }, { live: new Set(['here']), local })
    expect(list.map(c => [c.id, c.local?.pk ?? null])).toEqual([['session_synced', 7], ['session_else', null]])
  })
})

describe('addresses', () => {
  it('opens a chat by its id, whichever prefix it has, and only a real one', () => {
    expect(bareRemoteId('cse_01Ab')).toBe('01Ab')
    expect(remoteChatUrl('session_01Ab')).toBe('https://claude.ai/code/session_01Ab')
    expect(remoteChatUrl('session_../../x')).toBe('https://claude.ai/code')
  })

  it('keeps the view on claude.ai and the sign-in pages', () => {
    for (const ok of ['https://claude.ai/code', 'https://accounts.google.com/o/oauth2', 'https://appleid.apple.com/auth']) expect(viewMayOpen(ok), ok).toBe(true)
    for (const no of ['http://claude.ai/', 'https://claude.ai.evil.com/', 'https://evilclaude.ai/', 'https://github.com/x', 'file:///c:/x', 'javascript:1', 'nonsense', 'https://user@evil.com/claude.ai']) expect(viewMayOpen(no), no).toBe(false)
    expect(popupMayOpen('https://accounts.google.com/x')).toBe(true)
    expect(popupMayOpen('https://claude.ai/chat/1')).toBe(false)
  })

  it('knows when a page has left what it was opened for', () => {
    const design = 'https://claude.ai/artifact/Ab12'
    for (const still of [design, `${design}#page-1`, `${design}?v=2`, 'https://claude.ai/artifact/Ab12/edit', 'https://claude.ai/login?returnTo=x', 'https://accounts.google.com/x', 'about:blank']) expect(hasStrayed(design, still), still).toBe(false)
    for (const gone of ['https://claude.ai/new', 'https://claude.ai/', 'https://claude.ai/artifact/Zz99', 'https://claude.ai/code']) expect(hasStrayed(design, gone), gone).toBe(true)
    expect(hasStrayed('https://claude.ai/code/session_A', 'https://claude.ai/code')).toBe(true)
    // The home page is for going anywhere.
    expect(hasStrayed('https://claude.ai/code', 'https://claude.ai/code/session_A')).toBe(false)
  })

  it('attaches only a plain view of claude.ai, and only while the feature is on', () => {
    const good = { src: 'https://claude.ai/code/session_1', partition: WEB_PARTITION }
    expect(attachAllowed(good, true)).toBe(true)
    expect(attachAllowed(good, false)).toBe(false)
    expect(attachAllowed({ ...good, partition: 'persist:other' }, true)).toBe(false)
    expect(attachAllowed({ ...good, partition: '' }, true)).toBe(false)
    expect(attachAllowed({ ...good, src: 'https://accounts.google.com/' }, true)).toBe(false)
    expect(attachAllowed({ ...good, src: 'https://example.com' }, true)).toBe(false)
  })
})

describe('RemoteChatsService', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-rc-')); mkdirSync(join(dir, 'sessions')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function make(answer: (subtype: string, body: object, opened: number) => unknown) {
    const log: string[] = []; let opened = 0
    const timers: (() => void)[] = []
    const service = new RemoteChatsService({
      open: () => { const n = ++opened; log.push('open'); return { request: async (s, b = {}) => { log.push(s); return answer(s, b, n) }, close: () => { log.push('close') } } },
      liveIds: () => [], chats: () => [],
      after: (_ms, run) => { timers.push(run); return () => { const i = timers.indexOf(run); if (i >= 0) timers.splice(i, 1) } }
    })
    return { service, log, timers }
  }

  it('asks one process again and again, and closes it when nobody has asked for a while', async () => {
    const { service, log, timers } = make(s => s === 'initialize' ? {} : { status: 'ok', sessions: [row('a')] })
    expect(await service.list()).toMatchObject({ ok: true, value: [{ title: 'Chat a' }] })
    await service.list()
    expect(log).toEqual(['open', 'initialize', 'list_cloud_sessions', 'list_cloud_sessions'])
    expect(timers).toHaveLength(1)
    timers[0]!()
    expect(log.at(-1)).toBe('close')
    await service.list()
    expect(log.filter(x => x === 'open')).toHaveLength(2)
  })

  it('answers two at once with one request', async () => {
    const { service, log } = make(() => ({ status: 'ok', sessions: [] }))
    await Promise.all([service.list(), service.list()])
    expect(log.filter(x => x === 'list_cloud_sessions')).toHaveLength(1)
  })

  it('follows pages, but not for ever', async () => {
    let page = 0
    const { service, log } = make(s => s === 'initialize' ? {} : { status: 'ok', sessions: [row(`p${page++}`)], next_cursor: 'more' })
    const r = await service.list()
    expect(r.ok && r.value).toHaveLength(3)
    expect(log.filter(x => x === 'list_cloud_sessions')).toHaveLength(3)
  })

  it('passes on why Claude Code would not say', async () => {
    const { service } = make(s => s === 'initialize' ? {} : { status: 'unavailable', reason: 'started_by_session', message: 'Start it outside the session.' })
    expect(await service.list()).toEqual({ ok: false, error: 'Start it outside the session.' })
  })

  it('says to update a Claude Code too old to know the request', async () => {
    const { service } = make(s => { if (s !== 'initialize') throw new Error('Unsupported control request subtype: list_cloud_sessions'); return {} })
    const r = await service.list()
    expect(!r.ok && r.error).toBe(CLAUDE_TOO_OLD)
  })

  it('says to update when Claude Code lists chats without saying which are online', async () => {
    // As 2.1.325 and older do.
    const old = { id: 'session_a', title: 'A', environment_kind: 'bridge', status: 'idle', updated_at: '2026-12-18T08:00:00Z' }
    const { service } = make(s => s === 'initialize' ? {} : { status: 'ok', sessions: [old, { ...old, id: 'session_b' }] })
    const r = await service.list()
    expect(!r.ok && r.error).toBe(CLAUDE_TOO_OLD)
  })

  it('starts afresh after a process that failed', async () => {
    const { service, log } = make((s, _b, n) => { if (n === 1 && s !== 'initialize') throw new Error('gone'); return { status: 'ok', sessions: [] } })
    expect(await service.list()).toEqual({ ok: false, error: 'gone' })
    expect(await service.list()).toEqual({ ok: true, value: [] })
    expect(log.filter(x => x === 'open' || x === 'close')).toEqual(['open', 'close', 'open'])
  })

  it('reads the id from the end of a transcript, again only when the file changed', async () => {
    const f = join(dir, 'a.jsonl')
    writeFileSync(f, 'x'.repeat(400_000) + '\n{"type":"bridge-session","bridgeSessionId":"cse_01Old"}\n{"type":"bridge-session","bridgeSessionId":"cse_01New"}\n')
    expect(await remoteIdInTranscript(f)).toBe('01New')
    writeFileSync(f, 'nothing'); expect(await remoteIdInTranscript(f)).toBeNull()
    expect(await remoteIdInTranscript(join(dir, 'missing.jsonl'))).toBeNull()
    utimesSync(f, 1, 1)
  })

  it('never saves a chat of its own, or runs startup hooks, to ask', () => {
    expect(PLAN_USAGE_ARGS).toContain('--no-session-persistence')
    expect(PLAN_USAGE_ARGS.join(' ')).toContain('disableAllHooks')
  })
})
