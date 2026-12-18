/** Designs and other pages on the user's claude.ai account, as Claude Code's Artifact tool lists them. */

import type { RenderItem } from './types'

export interface Design {
  title: string
  /** Its page on claude.ai. Claude reads its files from this. */
  url: string
  kind: string
  /** Made with Claude Design, and not a plain page. */
  design: boolean
  updatedAt: string
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const LINK = /^https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]+$/

/** The page a link goes to when it's one of claude.ai's artifacts, else null. */
export function artifactLink(href: string): string | null {
  const page = href.replace(/[?#].*$/, '').replace(/\/$/, '')
  return LINK.test(page) ? page : null
}

/** The page a tool call published or updated. Null for any other call, or one that failed. */
export function publishedPage(item: RenderItem): { url: string; title: string } | null {
  if (item.kind !== 'tool' || item.name !== 'Artifact' || item.result === null || item.result.isError) return null
  const input = isObj(item.input) ? item.input : {}
  if ((input.action ?? 'publish') !== 'publish') return null
  const url = /\bArtifact at (https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]+)/.exec(item.result.text)?.[1]
  return url === undefined ? null : { url, title: typeof input.title === 'string' ? input.title : '' }
}

/** The tool's answer to `list`, designs first and newest first. Null when it isn't one. */
export function parseDesigns(answer: unknown): Design[] | null {
  if (!isObj(answer) || !Array.isArray(answer.artifacts)) return null
  return answer.artifacts.flatMap((a: unknown): Design[] => {
    if (!isObj(a) || typeof a.url !== 'string' || !LINK.test(a.url)) return []
    const kind = typeof a.listedKind === 'string' ? a.listedKind : ''
    return [{ title: (typeof a.title === 'string' ? a.title.trim() : '') || 'Untitled', url: a.url, kind, design: /^design\b/i.test(kind), updatedAt: typeof a.updatedAt === 'string' ? a.updatedAt : '' }]
  }).sort((a, b) => Number(b.design) - Number(a.design) || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
}

/** What goes in the message box for a picked design: the whole request, or only the design
 *  when something is written already. */
export function designMessage(d: Pick<Design, 'title' | 'url'>, empty: boolean): string {
  const named = `"${d.title.replace(/["\s]+/g, ' ').trim()}" ${d.url}`
  return empty ? `Build this claude.ai design in this project. Read its files first: ${named}` : named
}
