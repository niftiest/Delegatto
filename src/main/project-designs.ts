import { isPageTool, publishedPage } from '../shared/designs'
import type { Catalog } from './catalog/db'
import { loadTranscript } from './ipc'

/** The newest calls to look at. Making one design takes several. */
const MAX_CALLS = 60
const MAX_DESIGNS = 5
/** What each finished call made, so a chat's file is read once for it. */
const known = new WeakMap<Catalog, Map<string, { url: string; title: string } | null>>()

/** The designs and pages Claude made in a project's chats, the newest first. */
export async function projectDesigns(db: Catalog, projectId: number): Promise<{ url: string; title: string }[]> {
  const seen = known.get(db) ?? new Map<string, { url: string; title: string } | null>()
  known.set(db, seen)
  const calls = db.prepare(`
    SELECT m.session_pk AS pk, m.seq, m.uuid FROM messages m JOIN sessions s ON s.id = m.session_pk
    WHERE s.project_id = ? AND s.kind = 'main' AND m.is_sidechain = 0 AND m.rewound = 0 AND m.tool_names LIKE '%artifact%'
    ORDER BY m.ts DESC, m.seq DESC LIMIT ${MAX_CALLS}`).all(projectId) as { pk: number; seq: number; uuid: string }[]
  const designs = new Map<string, string>()
  for (const { pk, seq, uuid } of calls) {
    const key = `${pk} ${uuid}`
    let page = seen.get(key)
    if (page === undefined) {
      const { items } = await loadTranscript(db, pk, { before: seq + 1, limit: 1 })
      const made = items.filter(i => i.kind === 'tool' && isPageTool(i.name))
      page = made.map(publishedPage).find(p => p !== null) ?? null
      // One still running may yet make something.
      if (made.every(i => i.kind === 'tool' && i.result !== null)) seen.set(key, page)
    }
    if (page === null) continue
    // An update has no title: an older call does.
    if (designs.has(page.url) ? designs.get(page.url) === '' : designs.size < MAX_DESIGNS) designs.set(page.url, page.title)
  }
  return [...designs].map(([url, title]) => ({ url, title }))
}
