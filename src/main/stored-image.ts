import { open } from 'node:fs/promises'
import type { Catalog } from './catalog/db'
import { imageIn, parseImageUrl } from './jsonl/image-refs'
import { parseLine } from './jsonl/parse'
import type { RawRow } from './jsonl/rows'
import { MAX_LINE_BYTES } from './jsonl/stream'

const CHUNK = 256 * 1024

/** The one row that starts at `offset`. */
async function rowAt(filePath: string, offset: number): Promise<RawRow | null> {
  const file = await open(filePath, 'r')
  try {
    const parts: Buffer[] = []
    for (let read = 0; read <= MAX_LINE_BYTES;) {
      const chunk = Buffer.alloc(CHUNK)
      const { bytesRead } = await file.read(chunk, 0, CHUNK, offset + read)
      const end = chunk.subarray(0, bytesRead).indexOf(0x0a)
      parts.push(chunk.subarray(0, end === -1 ? bytesRead : end))
      if (end !== -1 || bytesRead === 0) return parseLine(Buffer.concat(parts).toString('utf8'))
      read += bytesRead
    }
    return null
  } finally {
    await file.close()
  }
}

/** The picture at one of the addresses withImageRefs gives out, or null when it's gone. */
export async function readStoredImage(db: Catalog, url: string): Promise<{ mediaType: string; bytes: Buffer } | null> {
  const place = parseImageUrl(url)
  if (place === null) return null
  const session = db.prepare('SELECT file_path AS path FROM sessions WHERE id = ?').get(place.sessionPk) as { path: string } | undefined
  if (session === undefined) return null
  const isIt = (row: RawRow | null): row is RawRow => row !== null && (row as { uuid?: unknown }).uuid === place.uuid
  try {
    let row = await rowAt(session.path, place.offset)
    if (!isIt(row)) {
      // Rewritten since (a moved project, a synced chat): the catalog knows where it is now.
      const now = db.prepare('SELECT byte_offset AS o FROM messages WHERE session_pk = ? AND uuid = ?').get(place.sessionPk, place.uuid) as { o: number } | undefined
      row = now === undefined ? null : await rowAt(session.path, now.o)
    }
    return isIt(row) ? imageIn(row, place.index) : null
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}
