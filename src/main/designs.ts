import { parseDesigns, type Design } from '../shared/designs'
import type { PanelResult } from '../shared/command-panels-types'

export const DESIGNS_OFF = 'Claude Code isn’t offering designs on this PC. Check that you’re signed in with a Claude plan and that Claude Code is up to date. A newer version may also have changed how this works.'

const KEEP_MS = 10 * 60_000
const CALL = '{"action":"list","scope":"all","limit":100}'
/** One short turn of the smallest model, whose only tool is the one that has the list. The list
 *  is read from the tool's own answer, never from what the model says about it. */
const ARGS = [
  '-p', `Call Artifact with ${CALL} once. Then reply: ok`, '--model', 'haiku', '--tools', 'Artifact',
  '--system-prompt', 'You call the one tool you are asked to call, exactly as given, then reply ok.',
  '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--output-format', 'stream-json', '--verbose', '--no-session-persistence'
]

/** The designs on the user's claude.ai account, through Claude Code's own sign-in. */
export class DesignsService {
  private kept: { at: number; value: Design[] } | null = null
  private asking: Promise<PanelResult<Design[]>> | null = null

  /** `run` gives back everything Claude Code printed. */
  constructor(private readonly deps: { run: (args: string[]) => Promise<string>; now?: () => number }) {}

  list(refresh: boolean): Promise<PanelResult<Design[]>> {
    const now = (this.deps.now ?? Date.now)()
    if (!refresh && this.kept !== null && now - this.kept.at < KEEP_MS) return Promise.resolve({ ok: true, value: this.kept.value })
    this.asking ??= this.ask().finally(() => { this.asking = null })
    return this.asking
  }

  private async ask(): Promise<PanelResult<Design[]>> {
    let out: string
    try { out = await this.deps.run(ARGS) } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
    let offered = false
    let said = ''
    for (const line of out.split('\n')) {
      let o: Record<string, unknown>
      try { o = JSON.parse(line) as Record<string, unknown> } catch { continue }
      if (o.type === 'system' && o.subtype === 'init') offered = Array.isArray(o.tools) && o.tools.includes('Artifact')
      if (o.type === 'result' && typeof o.result === 'string') said = o.result
      const value = o.type === 'user' ? parseDesigns(o.tool_use_result) : null
      if (value === null) continue
      this.kept = { at: (this.deps.now ?? Date.now)(), value }
      return { ok: true, value }
    }
    return { ok: false, error: !offered ? DESIGNS_OFF : said !== '' && said !== 'ok' ? said : 'Claude Code didn’t give a list. Try again.' }
  }
}
