import { describe, it, expect } from 'vitest'
import { PassThrough } from 'node:stream'
import { EventEmitter } from 'node:events'
import { handleMcp, ROOM_TOOL_SERVER } from '../src/main/rooms/tool-server'
import { briefingFor } from '../src/main/rooms/format'
import { Transport, type ChildLike } from '../src/main/engine/transport'
import { SessionPool, type TransportLike } from '../src/main/engine/pool'
import type { LiveEvent } from '../src/shared/engine-types'

const calls: string[] = []
const tools = {
  post: (pk: number, text: string) => { calls.push(`post ${pk} ${text}`); return 'Posted.' },
  recent: (pk: number, limit: number) => { calls.push(`recent ${pk} ${limit}`); return '@you: hi' }
}
const rpc = (method: string, params?: object) => ({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) })

describe('the group chat tool server', () => {
  it('introduces itself as delegatto', () => {
    expect(ROOM_TOOL_SERVER).toBe('delegatto')
    expect(handleMcp(rpc('initialize', { protocolVersion: '2025-06-18' }), { sessionPk: 7 }, tools))
      .toMatchObject({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'delegatto' }, capabilities: { tools: {} } } })
  })

  it('lists the two tools, room_post needing a message', () => {
    const reply = handleMcp(rpc('tools/list'), { sessionPk: 7 }, tools) as { result: { tools: Array<{ name: string; inputSchema: { required?: string[] } }> } }
    expect(reply.result.tools.map(t => t.name)).toEqual(['room_post', 'room_recent'])
    expect(reply.result.tools[0]!.inputSchema.required).toEqual(['message'])
  })

  it('posts for the chat that called it, and reads the recent posts', () => {
    calls.length = 0
    expect(handleMcp(rpc('tools/call', { name: 'room_post', arguments: { message: 'hi @webdev' } }), { sessionPk: 7 }, tools))
      .toMatchObject({ result: { content: [{ type: 'text', text: 'Posted.' }] } })
    handleMcp(rpc('tools/call', { name: 'room_recent', arguments: { limit: 500 } }), { sessionPk: 7 }, tools)
    expect(calls).toEqual(['post 7 hi @webdev', 'recent 7 50'])
  })

  it('refuses what it does not know, and a post with no message', () => {
    expect(handleMcp(rpc('resources/list'), { sessionPk: 7 }, tools)).toMatchObject({ error: { code: -32601 } })
    expect(handleMcp(rpc('tools/call', { name: 'room_post', arguments: {} }), { sessionPk: 7 }, tools))
      .toMatchObject({ result: { isError: true } })
    expect(handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, { sessionPk: 7 }, tools)).toBeNull()
  })
})

class FakeChild implements ChildLike {
  stdout = new PassThrough()
  stderr = new PassThrough()
  stdin = new PassThrough()
  private emitter = new EventEmitter()
  kill(): void {}
  on(event: 'exit', cb: (code: number | null) => void): void { this.emitter.on(event, cb) }
}

describe('carrying tool calls to and from Claude Code', () => {
  it('passes an mcp_message on as an event, and answers with its reply', async () => {
    const child = new FakeChild()
    const transport = new Transport({ cwd: 'C:\\p', skipPermissions: false }, { claudeBin: 'claude', spawnFn: () => child })
    const events: LiveEvent[] = []
    transport.on(e => events.push(e))
    transport.start()
    const written: string[] = []
    child.stdin.on('data', d => written.push(String(d)))
    child.stdout.write(JSON.stringify({ type: 'control_request', request_id: 'r1', request: { subtype: 'mcp_message', server_name: 'delegatto', message: rpc('tools/list') } }) + '\n')
    await new Promise(r => setTimeout(r, 10))
    expect(events).toContainEqual({ kind: 'mcpMessage', requestId: 'r1', serverName: 'delegatto', message: rpc('tools/list') })
    transport.respond('r1', { mcp_response: { jsonrpc: '2.0', id: 1, result: { tools: [] } } })
    await new Promise(r => setTimeout(r, 10))
    expect(JSON.parse(written.join('').trim())).toEqual({ type: 'control_response', response: { subtype: 'success', request_id: 'r1', response: { mcp_response: { jsonrpc: '2.0', id: 1, result: { tools: [] } } } } })
  })

  it('tells a member chat about the tool server when it starts', () => {
    const asked: Array<{ subtype: string; body: object }> = []
    const factory = (): TransportLike => ({
      start() {}, send() {}, interrupt() {}, close() {}, on() {}, onExit() {},
      request: (subtype: string, body: object = {}) => { asked.push({ subtype, body }); return Promise.resolve({}) }
    })
    const pool = new SessionPool({ idleReapMs: 100, transportFactory: factory, sdkServersFor: key => (key === 'member' ? ['delegatto'] : []) })
    pool.send('member', { cwd: 'c' } as never, {})
    pool.send('other', { cwd: 'c' } as never, {})
    expect(asked.map(a => (a.body as { sdkMcpServers?: string[] }).sdkMcpServers)).toEqual([['delegatto'], undefined])
  })
})

describe('telling agents who a tag reaches', () => {
  it('says in the tool and the briefing that every @tag gets the post', () => {
    const reply = handleMcp(rpc('tools/list'), { sessionPk: 7 }, tools) as { result: { tools: Array<{ description: string }> } }
    expect(reply.result.tools[0]!.description).toMatch(/Every @tag .* gets the post/)
    const room = { id: 1, name: 'launch', purpose: '', dropDir: null, paused: false, agentStreak: 0, membersVersion: 1, createdAt: 0 }
    const self = { id: 1, roomId: 1, projectId: 1, sessionPk: 7, tag: 'a', role: '', briefedVersion: 0, lastPostId: 0 }
    expect(briefingFor(room, [self], self, () => 'p', () => null)).toMatch(/Every @tag in a post gets it.*name them without the @/)
  })
})
