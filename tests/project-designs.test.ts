import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openCatalog, type Catalog } from '../src/main/catalog/db'
import { indexFile } from '../src/main/indexer/index-file'
import { projectDesigns } from '../src/main/project-designs'

let dir: string
let db: Catalog
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cc-pd-')); db = openCatalog(':memory:') })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const A = 'https://claude.ai/artifact/AAA'
const B = 'https://claude.ai/artifact/BBB'
let n = 0
const row = (type: string, at: string, content: unknown): object => ({ type, uuid: `u${++n}`, parentUuid: null, sessionId: 's', cwd: dir, timestamp: `2026-12-${at}T10:00:00.000Z`, message: { role: type, model: 'm', content } })
/** A tool call and its answer. */
function call(at: string, name: string, input: object, answer: string, isError = false): object[] {
  const id = `t${++n}`
  return [row('assistant', at, [{ type: 'tool_use', id, name, input }]), row('user', at, [{ type: 'tool_result', tool_use_id: id, content: answer, is_error: isError }])]
}
const answer = (url: string): string => JSON.stringify({ slug: 's', url, version: '1' })
async function chat(id: string, project: string, rows: object[]): Promise<number> {
  const file = join(dir, `${id}.jsonl`)
  writeFileSync(file, `${rows.map(r => JSON.stringify(r)).join('\n')}\n`)
  const { sessionPk } = await indexFile(db, { kind: 'main', projectDir: project, sessionId: id, filePath: file, size: statSync(file).size, mtimeMs: 1 })
  return (db.prepare('SELECT project_id AS p FROM sessions WHERE id = ?').get(sessionPk) as { p: number }).p
}

describe("a project's designs", () => {
  it('are the ones made in any of its chats, newest first, each once and by its name', async () => {
    const p = await chat('one', 'p', [
      row('user', '01', 'hi'),
      ...call('01', 'mcp__claude-artifacts__create_from_type', { title: 'Landing' }, answer(A)),
      ...call('02', 'mcp__claude-artifacts__publish_files', { slug: 's' }, answer(A))
    ])
    await chat('two', 'p', call('05', 'Artifact', { action: 'publish', title: 'Invoice' }, `Created a new Artifact at ${B} (version 1)`))
    await chat('three', 'other', call('06', 'Artifact', { action: 'publish', title: 'Not here' }, 'Created a new Artifact at https://claude.ai/artifact/CCC (version 1)'))
    expect(await projectDesigns(db, p)).toEqual([{ url: B, title: 'Invoice' }, { url: A, title: 'Landing' }])
  })

  it('leave out what failed, was only read, or is mentioned', async () => {
    const p = await chat('one', 'p', [
      ...call('01', 'Artifact', { action: 'publish', title: 'x' }, `Created a new Artifact at ${A}`, true),
      ...call('02', 'Artifact', { action: 'read' }, `Artifact at ${A}`),
      ...call('03', 'Bash', {}, `Artifact at ${A}`),
      row('assistant', '04', [{ type: 'text', text: `See ${A}` }])
    ])
    expect(await projectDesigns(db, p)).toEqual([])
  })

  it("is nothing for a chat whose file has gone", async () => {
    const p = await chat('one', 'p', call('01', 'Artifact', { title: 'Landing' }, `Created a new Artifact at ${A}`))
    rmSync(join(dir, 'one.jsonl'))
    expect(await projectDesigns(db, p)).toEqual([])
  })
})
