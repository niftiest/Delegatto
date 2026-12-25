import { protocol } from 'electron'
import type { Catalog } from './catalog/db'
import { readStoredImage } from './stored-image'
import { IMAGE_SCHEME } from './jsonl/image-refs'

/** Must run before Electron is ready. */
export function declareChatImages(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true } }])
}

/** Answers the windows' pictures from the transcripts. Only in the app's own windows: a
 *  claude.ai page has a session of its own, which doesn't know this address. */
export function serveChatImages(db: Catalog): void {
  protocol.handle(IMAGE_SCHEME, async request => {
    const image = await readStoredImage(db, request.url).catch(err => { console.error('[images] could not read', err); return null })
    if (image === null) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(image.bytes), { headers: { 'content-type': image.mediaType, 'x-content-type-options': 'nosniff' } })
  })
}
