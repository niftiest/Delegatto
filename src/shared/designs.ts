/** Designs and other pages on the user's claude.ai account, as Claude Code's Artifact tool lists them. */

import type { ClaudeCommand } from './claude-info-types'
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

/** A tool of Claude Code's own claude-artifacts server by its bare name, else null. */
export const serverTool = (name: string): string | null => /^mcp__claude-artifacts(?:-[0-9a-f]{8})*__(\w+)$/.exec(name)?.[1] ?? null
const SERVER_WRITES = ['create_from_type', 'publish_files', 'edit_version']

/** A call that can make or change a page. */
export const isPageTool = (name: string): boolean => name === 'Artifact' || SERVER_WRITES.includes(serverTool(name) ?? '')

/** The page a tool call made or updated. Null for any other call, or one that failed. */
export function publishedPage(item: RenderItem): { url: string; title: string } | null {
  if (item.kind !== 'tool' || !isPageTool(item.name) || item.result === null || item.result.isError) return null
  const input = isObj(item.input) ? item.input : {}
  if (item.name === 'Artifact' && (input.action ?? 'publish') !== 'publish') return null
  // The server's answer is JSON with the page's own address right before its version.
  const url = (item.name === 'Artifact'
    ? /\bArtifact at (https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]+)/
    : /[{,]\s*"url"\s*:\s*"(https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]+)"\s*,\s*"version"/).exec(item.result.text)?.[1]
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

/** Delegatto's own name for /design, which Claude can't take for one of the design skills. */
const DESIGNER = 'visual-designer'

/** The message as Claude Code knows it: it has no /visual-designer. Inside a sentence,
 *  ArtifactGuard explains the name instead. */
export const asClaudeCommand = (text: string): string => text.replace(/^(\s*)\/visual-designer(?=\s|$)/, '$1/design')

/** The commands with /visual-designer, where Claude Code offers its own /design. */
export function withVisualDesigner(commands: ClaudeCommand[]): ClaudeCommand[] {
  const own = commands.find(c => c.name === 'design' && c.source === 'builtin')
  if (own === undefined || commands.some(c => c.name === DESIGNER)) return commands
  return [...commands, { ...own, name: DESIGNER, aliases: [], description: 'Design a UI on claude.ai beside this chat, new or from what the project has', argumentHint: '[what to design]' }]
}

/** What goes in the message box for a picked design: the whole request, or only the design
 *  when something is written already. */
export function designMessage(d: Pick<Design, 'title' | 'url'>, empty: boolean): string {
  const named = `"${d.title.replace(/["\s]+/g, ' ').trim()}" ${d.url}`
  return empty ? `Build this claude.ai design in this project. Read its files first: ${named}` : named
}
