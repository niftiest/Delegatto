import type { ContentBlock, RawRow } from './rows'

/** Pictures in a transcript are stored as text inside it, and a chat with screenshots is
 *  mostly that. The windows get an address for each instead, and it's read from the
 *  transcript while it's on screen (main/chat-images.ts). Electron-free. */

export const IMAGE_SCHEME = 'chat-image'
export const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp)$/

/** Where a picture is: the nth in the row at `offset`, which has to be the row `uuid`. */
export type ImagePlace = { sessionPk: number; offset: number; index: number; uuid: string }
export type StoredImage = { type: 'stored'; url: string; width?: number; height?: number }

export function imageUrl(p: ImagePlace): string {
  return `${IMAGE_SCHEME}://chat/${p.sessionPk}/${p.offset}/${p.index}/${encodeURIComponent(p.uuid)}`
}

export function parseImageUrl(url: string): ImagePlace | null {
  const m = /^chat-image:\/\/chat\/(\d{1,15})\/(\d{1,15})\/(\d{1,6})\/([^/?#]{1,300})$/.exec(url)
  if (m === null) return null
  try { return { sessionPk: Number(m[1]), offset: Number(m[2]), index: Number(m[3]), uuid: decodeURIComponent(m[4]!) } } catch { return null }
}

type Base64Source = { type: 'base64'; media_type: string; data: string }
function isBitmap(source: unknown): source is Base64Source {
  const s = source as Partial<Base64Source> | null | undefined
  return typeof s === 'object' && s !== null && s.type === 'base64' && typeof s.data === 'string' && s.data.length > 0 &&
    typeof s.media_type === 'string' && IMAGE_TYPES.test(s.media_type)
}

/** The content with `change` applied to each picture's source, in order, including the ones
 *  inside tool results. The same content when there are none. */
function mapImages(content: unknown, change: (source: Base64Source) => unknown): unknown {
  if (!Array.isArray(content)) return content
  let changed = false
  const next = content.map((block: ContentBlock) => {
    if (typeof block !== 'object' || block === null) return block
    if (block.type === 'image') {
      const source = (block as { source?: unknown }).source
      if (!isBitmap(source)) return block
      changed = true
      return { ...block, source: change(source) }
    }
    if (block.type !== 'tool_result') return block
    const inner = (block as { content?: unknown }).content
    const mapped = mapImages(inner, change)
    if (mapped === inner) return block
    changed = true
    return { ...block, content: mapped }
  })
  return changed ? next : content
}

/** The row as a window needs it: an address in place of each picture, and without Claude
 *  Code's own second copy of a tool's result, which nothing shows. */
export function withImageRefs<R extends RawRow>(row: R, sessionPk: number, offset: number): R {
  const { toolUseResult: copy, ...rest } = row as Record<string, unknown>
  const lighter = (copy === undefined ? row : rest) as R
  const message = (row as { message?: { content?: unknown } }).message
  const uuid = (row as { uuid?: unknown }).uuid
  if (typeof message !== 'object' || message === null || typeof uuid !== 'string') return lighter
  let index = 0
  const content = mapImages(message.content, source => {
    const size = imageSize(source.media_type, source.data)
    return { type: 'stored', url: imageUrl({ sessionPk, offset, index: index++, uuid }), ...(size ?? {}) } satisfies StoredImage
  })
  return content === message.content ? lighter : { ...lighter, message: { ...message, content } }
}

/** The nth picture in a row, or null. */
export function imageIn(row: RawRow, index: number): { mediaType: string; bytes: Buffer } | null {
  let at = 0
  let found: Base64Source | null = null
  mapImages((row as { message?: { content?: unknown } }).message?.content, source => {
    if (at++ === index) found = source
    return source
  })
  const image = found as Base64Source | null
  return image === null ? null : { mediaType: image.media_type, bytes: Buffer.from(image.data, 'base64') }
}

/** A picture's size, from the start of the file, so the chat can leave the right room for it
 *  before it loads. Null when it isn't found there: the chat then finds out as it loads. */
export function imageSize(mediaType: string, base64: string): { width: number; height: number } | null {
  const b = Buffer.from(base64.slice(0, 64 * 1024), 'base64')
  const size = (width: number, height: number) => width > 0 && height > 0 ? { width, height } : null
  try {
    if (mediaType === 'image/png') return b.toString('latin1', 12, 16) === 'IHDR' ? size(b.readUInt32BE(16), b.readUInt32BE(20)) : null
    if (mediaType === 'image/gif') return size(b.readUInt16LE(6), b.readUInt16LE(8))
    if (mediaType === 'image/webp') {
      const kind = b.toString('latin1', 12, 16)
      if (kind === 'VP8X') return size(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1)
      if (kind === 'VP8 ') return size(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff)
      if (kind === 'VP8L') { const bits = b.readUInt32LE(21); return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1) }
      return null
    }
    // JPEG: from one marker to the next, up to the one that says the size. A photo can say it
    // should be shown turned (in its Exif data), so one with any is left to load.
    for (let at = 2; at + 9 < b.length && b[at] === 0xff;) {
      const marker = b[at + 1]!
      if (marker === 0xe1) return null
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return size(b.readUInt16BE(at + 7), b.readUInt16BE(at + 5))
      at += 2 + b.readUInt16BE(at + 2)
    }
  } catch { /* cut short */ }
  return null
}
