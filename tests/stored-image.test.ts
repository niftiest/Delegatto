import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openCatalog, type Catalog } from '../src/main/catalog/db'
import { runIndex } from '../src/main/indexer/indexer'
import { loadTranscript } from '../src/main/ipc'
import { imageSize, imageUrl, parseImageUrl, withImageRefs, type StoredImage } from '../src/main/jsonl/image-refs'
import { readStoredImage } from '../src/main/stored-image'
import { imageSourceSize, imageSourceUrl } from '../src/renderer/lib'

/** The start of a PNG of this size, then `fill` so that each one is different. */
const png = (width: number, height: number, fill: number, length = 64): string => {
  const b = Buffer.alloc(length, fill)
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b)
  b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20)
  return b.toString('base64')
}
const block = (data: string) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data } })
const A = png(800, 600, 1), B = png(100, 50, 2, 700_000), C = png(20, 10, 3)
const base = { parentUuid: null, cwd: 'C:\\x', timestamp: '2026-01-01T00:00:00Z' }
const rows = [
  { ...base, type: 'user', uuid: 'q', message: { role: 'user', content: [block(A), { type: 'text', text: 'héllo' }] } },
  { ...base, type: 'assistant', uuid: 'use', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] } },
  { ...base, type: 'user', uuid: 'res', toolUseResult: { file: { base64: B } }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [block(B), { type: 'text', text: 'x' }, block(C)] }] } }
]

let home: string, file: string, db: Catalog
const pk = (): number => (db.prepare('SELECT id FROM sessions').get() as { id: number }).id
const write = (lines: unknown[]): void => writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n')
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'cc-image-'))
  mkdirSync(join(home, 'projects', 'C--x'), { recursive: true })
  file = join(home, 'projects', 'C--x', 's.jsonl')
  write(rows)
  db = openCatalog(':memory:')
  await runIndex(db, { home })
})
afterEach(() => { db.close(); rmSync(home, { recursive: true, force: true }) })

async function shown(): Promise<StoredImage[]> {
  const { items } = await loadTranscript(db, pk(), {}, 'addresses')
  return items.flatMap(i => i.kind === 'image' ? [i.source] : i.kind === 'tool' ? i.result?.images ?? [] : []) as StoredImage[]
}

describe('pictures in a chat', () => {
  it('go to a window as addresses with their size, and each address gives its own picture back', async () => {
    const page = await loadTranscript(db, pk(), {}, 'addresses')
    expect(JSON.stringify(page).length).toBeLessThan(3000)
    const images = await shown()
    expect(images.map(i => [i.width, i.height])).toEqual([[800, 600], [100, 50], [20, 10]])
    expect(images.map(i => imageSourceUrl(i))).toEqual(images.map(i => i.url))
    expect(imageSourceSize(images[0])).toEqual({ width: 800, height: 600 })
    for (const [i, data] of [A, B, C].entries()) {
      const read = await readStoredImage(db, images[i]!.url)
      expect(read?.mediaType).toBe('image/png')
      expect(read?.bytes.toString('base64') === data).toBe(true)
    }
  })

  it('stay in the page for everything else that reads a chat', async () => {
    const { items } = await loadTranscript(db, pk())
    expect(items[0]).toMatchObject({ kind: 'image', source: { data: A } })
  })

  it('are still found after the transcript was rewritten', async () => {
    const images = await shown()
    write([{ ...base, type: 'user', uuid: 'new', message: { role: 'user', content: 'something above' } }, ...rows])
    db.prepare('DELETE FROM sessions').run()
    await runIndex(db, { home })
    const moved = images.map(i => ({ ...parseImageUrl(i.url)!, sessionPk: pk() }))
    expect((await readStoredImage(db, imageUrl(moved[2]!)))?.bytes.toString('base64')).toBe(C)
  })

  it('are nothing when the address is wrong or the file is gone', async () => {
    const [first] = await shown()
    const place = parseImageUrl(first!.url)!
    expect(await readStoredImage(db, imageUrl({ ...place, index: 5 }))).toBeNull()
    expect(await readStoredImage(db, imageUrl({ ...place, uuid: 'other' }))).toBeNull()
    expect(await readStoredImage(db, imageUrl({ ...place, sessionPk: 999 }))).toBeNull()
    expect(await readStoredImage(db, 'chat-image://chat/../../etc/passwd')).toBeNull()
    rmSync(file)
    expect(await readStoredImage(db, first!.url)).toBeNull()
  })

  it("leave a live row's address the same as a reloaded page's, and drop the second copy of a result", () => {
    const row = withImageRefs(rows[2] as never, 7, 123) as Record<string, unknown>
    expect(row.toolUseResult).toBeUndefined()
    expect(JSON.stringify(row)).toContain(imageUrl({ sessionPk: 7, offset: 123, index: 1, uuid: 'res' }))
    expect(JSON.stringify(rows[2])).toContain(C) // the row itself is untouched
  })
})

describe('a picture\'s size', () => {
  const size = (type: string, hex: string) => imageSize(type, Buffer.from(hex.replace(/ /g, ''), 'hex').toString('base64'))
  it('is read from a GIF and a JPEG, and left alone for a turned photo or a broken file', () => {
    expect(size('image/gif', '474946383961 4001 f000 00000000')).toEqual({ width: 320, height: 240 })
    expect(size('image/jpeg', 'ffd8 ffe0 0004 0000 ffc0 0011 08 00f0 0140 03 0000000000')).toEqual({ width: 320, height: 240 })
    expect(size('image/jpeg', 'ffd8 ffe1 0004 0000 ffc0 0011 08 00f0 0140 03 0000000000')).toBeNull()
    expect(size('image/png', '89504e47')).toBeNull()
  })
})
