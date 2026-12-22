import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FileNotHere } from '../src/shared/sync-types'
import { readFilesUsed } from '../src/main/sync/files-used'
import { FILES_TOOL_SERVER, handleFilesMcp, instructionsFor } from '../src/main/sync/files-tool'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-files-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

let n = 0
const use = (name: string, input: object, at = '2026-12-01T10:00:00.000Z', id = `t${++n}`): object =>
  ({ type: 'assistant', uuid: `u${++n}`, timestamp: at, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } })
const failed = (id: string): object =>
  ({ type: 'user', uuid: `u${++n}`, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
const chat = (...rows: object[]): string => {
  const file = join(dir, 'chat.jsonl')
  writeFileSync(file, rows.map(r => `${JSON.stringify(r)}\n`).join(''))
  return file
}

describe('files a chat used', () => {
  it('come from its file tools and from what Claude logged, each once, by its last use', async () => {
    const root = 'C:\\work\\app'
    const file = chat(
      use('Read', { file_path: 'C:\\work\\app\\a.csv' }), use('Write', { file_path: 'c:\\work\\app\\A.csv' }, '2026-12-02T10:00:00.000Z'),
      use('mcp__delegatto-files__log_files', { files: [{ path: 'out/big.bin', note: 'built by make.py' }, { path: 'D:\\data\\in.db' }] }),
      use('Bash', { command: 'ls' })
    )
    const used = await readFilesUsed(file, root, () => 'PC-A')
    expect(used.map(f => [f.path, f.how, f.note])).toEqual([
      ['c:\\work\\app\\A.csv', 'changed', null], ['C:\\work\\app\\out\\big.bin', 'logged', 'built by make.py'], ['D:\\data\\in.db', 'logged', null]
    ])
    expect(used[0]!.at).toBe(Date.parse('2026-12-02T10:00:00.000Z'))
  })

  it('understand a Git Bash path', async () => {
    const file = chat(use('mcp__delegatto-files__log_files', { files: [{ path: '/d/data/in.db' }] }))
    expect((await readFilesUsed(file, 'C:\\x', () => null))[0]!.path.replace(/\\/g, '/')).toBe('D:/data/in.db')
  })

  it('include those a command writes to a full path, but not in a temp folder or through a variable', async () => {
    const file = chat(
      use('Bash', { command: "python make.py > /d/data/out.csv 2>&1 && curl -o 'D:/my data/in.zip' https://x.test/a && echo a >> C:/tmp/log.txt; ls > $OUT 2>/dev/null; ls > local.txt" }),
      use('PowerShell', { command: 'Get-Date | Out-File -FilePath "D:\\data\\d.txt"; iwr https://x.test -OutFile C:\\Users\\me\\AppData\\Local\\Temp\\t.bin' }))
    expect((await readFilesUsed(file, 'C:\\x', () => null)).map(f => [f.path.replace(/\\/g, '/'), f.how])).toEqual([
      ['D:/data/out.csv', 'changed'], ['D:/my data/in.zip', 'changed'], ['D:/data/d.txt', 'changed']
    ])
  })

  it('leave out a file whose tool call failed', async () => {
    const file = chat(use('Read', { file_path: 'C:\\x\\gone.txt' }, undefined, 'bad'), failed('bad'))
    expect(await readFilesUsed(file, 'C:\\x', () => 'PC-A')).toEqual([])
  })

  it('say which PC used them last, and keep an earlier note', async () => {
    const file = chat(use('mcp__delegatto-files__log_files', { files: [{ path: 'C:\\x\\d.db', note: 'the data' }] }), use('Read', { file_path: 'C:\\x\\d.db' }))
    const used = await readFilesUsed(file, 'C:\\x', row => (row === 0 ? 'PC-A' : 'PC-B'))
    expect(used).toMatchObject([{ device: 'PC-B', note: 'the data' }])
  })
})

describe('the file log tool', () => {
  const missing = (count: number): FileNotHere[] => Array.from({ length: count }, (_, i) => ({
    path: `C:\\work\\app\\some\\folder\\file-${i}.bin`, note: 'made by build.py', device: 'PC-A', state: 'missing'
  }))
  const call = (method: string, params: object, list: FileNotHere[] = []): Promise<Record<string, any>> =>
    handleFilesMcp({ jsonrpc: '2.0', id: 1, method, params }, { notHere: vi.fn(async () => list), notes: async () => ['The repo is me/app.'] }) as Promise<Record<string, any>>

  it('tells Claude to log files, and which ones are not on this PC', async () => {
    const r = await call('initialize', {}, missing(2))
    expect(r.result.serverInfo.name).toBe(FILES_TOOL_SERVER)
    expect(r.result.instructions).toContain('log_files')
    expect(r.result.instructions).toContain('The repo is me/app.')
    expect(r.result.instructions).toContain('C:\\work\\app\\some\\folder\\file-1.bin (PC-A; made by build.py)')
  })

  it('stays inside what Claude Code keeps of a server\'s instructions, and says how many are left', () => {
    const text = instructionsFor(missing(200), ['n'.repeat(500)])
    expect(text.length).toBeLessThanOrEqual(2000)
    expect(text).toMatch(/and \d+ more: call files_not_here/)
  })

  it('says nothing about missing files when there are none', () => {
    expect(instructionsFor([])).not.toContain('not on this PC')
  })

  it('takes a log, turns away an empty one, and lists them all', async () => {
    expect((await call('tools/call', { name: 'log_files', arguments: { files: [{ path: 'a' }] } })).result.isError).toBeUndefined()
    expect((await call('tools/call', { name: 'log_files', arguments: { files: [] } })).result.isError).toBe(true)
    expect((await call('tools/call', { name: 'files_not_here', arguments: {} }, missing(60))).result.content[0].text.split('\n')).toHaveLength(60)
  })

  it('still answers when the list can\'t be read', async () => {
    const r = await handleFilesMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { notHere: async () => { throw new Error('x') }, notes: async () => { throw new Error('x') } }) as Record<string, any>
    expect(r.result.instructions).toContain('log_files')
  })
})
