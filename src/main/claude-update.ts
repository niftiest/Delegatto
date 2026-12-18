import type { PanelResult } from '../shared/command-panels-types'

/** `claude update`, at launch and for the button beside "too old". One at a time, whoever asks. */
export function claudeUpdater(deps: { run: (args: string[]) => Promise<string>; updated: () => void }): () => Promise<PanelResult<string>> {
  let running: Promise<PanelResult<string>> | null = null
  const update = async (): Promise<PanelResult<string>> => {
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
    }
  }
  return () => (running ??= update().finally(() => { running = null }))
}

const on = (v: unknown): boolean => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').trim().toLowerCase())

/** Someone told Claude Code not to update itself, in the environment or its settings.json. */
export function updatesTurnedOff(env: Record<string, string | undefined>, settingsJson: string | null): boolean {
  let own: Record<string, unknown> = {}
  try { own = (JSON.parse(settingsJson ?? '{}') as { env?: Record<string, unknown> } | null)?.env ?? {} } catch { /* Claude Code reports a broken file itself. */ }
  return [env, own].some(e => on(e.DISABLE_AUTOUPDATER) || on(e.DISABLE_UPDATES))
}
