import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { PanelResult } from '../shared/command-panels-types'

/** `claude update`, at launch and for the button beside "too old". One at a time, whoever asks. */
export function claudeUpdater(deps: { run: (args: string[]) => Promise<string>; updated: () => void; watch?: () => () => void }): () => Promise<PanelResult<string>> {
  let running: Promise<PanelResult<string>> | null = null
  const update = async (): Promise<PanelResult<string>> => {
    const stop = deps.watch?.()
    try {
      const said = await deps.run(['update'])
      // eslint-disable-next-line no-control-regex
      const value = said.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim().split('\n').at(-1)?.trim() ?? ''
      if (!/up to date/i.test(value)) deps.updated()
      return { ok: true, value }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      // Windows gives EACCES for a connection a firewall refused.
      return { ok: false, error: /connect EACCES/.test(error) ? 'A firewall on this PC blocked Claude Code from downloading it. Allow claude.exe, then try again.' : error }
    } finally {
      stop?.()
    }
  }
  return () => (running ??= update().finally(() => { running = null }))
}

export interface DownloadProgress { done: number; total: number | null }

/** `claude update` says nothing while it downloads, but the file it writes can be watched:
 *  <staging>/<version>.<pid>.<time>.<random>/claude.exe. Returns how to stop. */
export function watchDownload(deps: { staging: string; size: (version: string) => Promise<number | null>; say: (p: DownloadProgress) => void; everyMs?: number }): () => void {
  const folders = (): Promise<string[]> => readdir(deps.staging).catch(() => [])
  const totals = new Map<string, number | null>()
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  // One left over from an update that was cut off isn't this one's.
  const before = folders()
  const look = async (): Promise<void> => {
    const old = new Set(await before)
    let newest: { folder: string; bytes: number; at: number } | null = null
    for (const folder of await folders()) {
      if (old.has(folder)) continue
      const file = await stat(join(deps.staging, folder, 'claude.exe')).catch(() => null)
      if (file !== null && (newest === null || file.birthtimeMs > newest.at)) newest = { folder, bytes: file.size, at: file.birthtimeMs }
    }
    if (stopped) return
    const version = /^\d+\.\d+\.\d+/.exec(newest?.folder ?? '')?.[0]
    if (newest !== null && version !== undefined) {
      if (!totals.has(version)) {
        totals.set(version, null)
        void deps.size(version).then(n => { totals.set(version, n) }).catch(() => { /* Counts without it. */ })
      }
      deps.say({ done: newest.bytes, total: totals.get(version) ?? null })
    }
    timer = setTimeout(() => { void look() }, deps.everyMs ?? 1000)
  }
  void look()
  return () => { stopped = true; clearTimeout(timer) }
}

/** The public list of a release's files, which `claude update` reads too. */
export const manifestUrl = (version: string): string => `https://downloads.claude.ai/claude-code-releases/${version}/manifest.json`

export function sizeInManifest(manifest: unknown, platform: string): number | null {
  const size = (manifest as { platforms?: Record<string, { size?: unknown } | undefined> } | null)?.platforms?.[platform]?.size
  return typeof size === 'number' && size > 0 ? size : null
}

const on = (v: unknown): boolean => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').trim().toLowerCase())

/** Someone told Claude Code not to update itself, in the environment or its settings.json. */
export function updatesTurnedOff(env: Record<string, string | undefined>, settingsJson: string | null): boolean {
  let own: Record<string, unknown> = {}
  try { own = (JSON.parse(settingsJson ?? '{}') as { env?: Record<string, unknown> } | null)?.env ?? {} } catch { /* Claude Code reports a broken file itself. */ }
  return [env, own].some(e => on(e.DISABLE_AUTOUPDATER) || on(e.DISABLE_UPDATES))
}
