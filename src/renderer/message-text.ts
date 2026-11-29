import type { RenderItem } from '../shared/types'

/** Each message's text as it was written, by uuid, for the right-click menu's Copy Message.
 *  The transcript fills it in as it draws; the strings are the ones it already holds. */
const texts = new Map<string, string>()
const MAX = 20_000

export function rememberMessageTexts(items: RenderItem[]): void {
  if (texts.size > MAX) texts.clear()
  const byUuid = new Map<string, string[]>()
  for (const item of items) {
    if (item.kind !== 'text') continue
    const parts = byUuid.get(item.uuid)
    if (parts === undefined) byUuid.set(item.uuid, [item.text]); else parts.push(item.text)
  }
  for (const [uuid, parts] of byUuid) texts.set(uuid, parts.join('\n\n'))
}

/** A message's text, if the chat has drawn it. */
export function messageText(uuid: string): string | null {
  return texts.get(uuid) ?? null
}
