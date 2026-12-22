import { join } from 'node:path'
import type { ChromeState } from '../../shared/command-panels-types'

/** `/chrome`, as the terminal has it: whether the Claude extension in Chrome is connected, and the
 *  way back when it has dropped its connection, which it does by itself. */

const RECONNECT = 'https://clau.de/chrome/reconnect'
const PERMISSIONS = 'https://clau.de/chrome/permissions'
const LOOK_EVERY_MS = 2000
const LOOKS = 10

const text = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length < 200
/** Only Claude's own pages, since these get opened. */
function page(v: unknown, fallback: string): string {
  if (!text(v)) return fallback
  try { const u = new URL(v); return u.protocol === 'https:' && (u.hostname === 'clau.de' || u.hostname === 'claude.ai') ? v : fallback } catch { return fallback }
}

/** Claude Code's answers to get_chrome_dialog and get_chrome_browsers. */
export function parseChrome(dialog: unknown, browsers: unknown, on: boolean): ChromeState {
  const d = (dialog ?? {}) as { installed?: unknown; connected?: unknown; paired_browser?: unknown; urls?: { reconnect?: unknown; permissions?: unknown } }
  const list = (browsers as { browsers?: unknown } | null)?.browsers
  return {
    on, installed: d.installed === true, connected: d.connected === true,
    paired: text(d.paired_browser) ? d.paired_browser : null,
    browsers: (Array.isArray(list) ? list as ({ device_id?: unknown; name?: unknown; os_platform?: unknown; current?: unknown } | null)[] : []).flatMap(b => b !== null && text(b.device_id)
      ? [{ id: b.device_id, name: text(b.name) ? b.name : 'Chrome', platform: text(b.os_platform) ? b.os_platform : '', current: b.current === true }] : []),
    reconnectUrl: page(d.urls?.reconnect, RECONNECT), permissionsUrl: page(d.urls?.permissions, PERMISSIONS)
  }
}

/** Asks the chat's own Claude Code. */
export type AskChrome = (subtype: string, body?: object) => Promise<unknown>

export async function readChrome(ask: AskChrome, on: boolean): Promise<ChromeState> {
  const dialog = await ask('get_chrome_dialog')
  return parseChrome(dialog, await ask('get_chrome_browsers').catch(() => null), on)
}

/** Opening Claude's reconnect page wakes the extension. The chat then joins it again. */
export async function reconnectChrome({ ask, open, on, sleep = ms => new Promise(r => setTimeout(r, ms)) }: {
  ask: AskChrome; open: (url: string) => void; on: boolean; sleep?: (ms: number) => Promise<void>
}): Promise<ChromeState> {
  let state = await readChrome(ask, on)
  open(state.reconnectUrl)
  await sleep(LOOK_EVERY_MS)
  // It may already have come back by itself, or be a server this chat started without.
  await ask('mcp_reconnect', { serverName: 'claude-in-chrome' }).catch(() => null)
  for (let look = 0; look < LOOKS; look++) {
    await sleep(LOOK_EVERY_MS)
    state = await readChrome(ask, on)
    if (state.connected) break
  }
  return state
}

/** Where Chrome is installed, or null. The extension's pages have to open there, whatever the default browser is. */
export function chromePath(env: Record<string, string | undefined>, exists: (path: string) => boolean): string | null {
  for (const dir of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]) {
    if (dir === undefined) continue
    const at = join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')
    if (exists(at)) return at
  }
  return null
}
