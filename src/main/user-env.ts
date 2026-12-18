import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import { ENV_NAME, type EnvResult, type EnvVar } from '../shared/env-types'
import { setEnvOverlay } from './engine/transport'

/** The user's environment variables, kept where Windows keeps them (HKCU\Environment), so
 *  other programs see them too. A process can't see later changes to its own environment, so
 *  what changes here is also handed to each new chat process. Node-only. */

export type EnvRequest = { op: 'list' | 'set' | 'delete'; key: string; name?: string; value?: string }
/** `machine`: the value `name` has for all users, which shows again once the user's is deleted. */
export type EnvState = { vars: Array<{ name: string; value: string; expanded: string }>; machine: string | null }

const LOCKED = new Set(['PATH', 'TEMP', 'TMP'])
const OWN = new Set(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_TMPDIR'])
const MAX_VALUE = 32_000
const TIMEOUT_MS = 20_000

// The request comes in on stdin and the answer goes out on stdout, both as base64: a command
// line can be read by other programs, and the console's code page would spoil other alphabets.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$q = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())) | ConvertFrom-Json
$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($q.key)
$asIs = [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames
if ($q.op -eq 'set') {
  $kind = [Microsoft.Win32.RegistryValueKind]::String
  if ($k.GetValueNames() -contains $q.name -and $k.GetValueKind($q.name) -eq 'ExpandString') { $kind = [Microsoft.Win32.RegistryValueKind]::ExpandString }
  $k.SetValue($q.name, [string]$q.value, $kind)
}
if ($q.op -eq 'delete') { $k.DeleteValue($q.name, $false) }
$vars = @($k.GetValueNames() | Where-Object { $_ -ne '' } | ForEach-Object { @{ name = $_; value = [string]$k.GetValue($_, '', $asIs); expanded = [string]$k.GetValue($_) } })
$machine = $null
if ($q.name) { $machine = [Environment]::GetEnvironmentVariable($q.name, 'Machine') }
$out = ConvertTo-Json -Compress -Depth 4 @{ vars = $vars; machine = $machine }
[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($out)))
`
const powershell = (): string => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
export function powershellArgs(): string[] { return ['-NoProfile', '-NonInteractive', '-Command', SCRIPT] }

function runRegistry(q: EnvRequest): Promise<EnvState> {
  return new Promise((resolve, reject) => {
    const child = execFile(powershell(), powershellArgs(), { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) { reject(err); return }
      try { resolve(JSON.parse(Buffer.from(stdout.trim(), 'base64').toString('utf8')) as EnvState) } catch (e) { reject(e) }
    })
    child.stdin!.on('error', () => { /* it exited first; the callback says so */ })
    child.stdin!.end(Buffer.from(JSON.stringify(q), 'utf8').toString('base64'))
  })
}

/** Tells open programs, such as Explorer, to read the variables again, as Windows' own dialog
 *  does. .NET announces it even for a variable that was never there. */
function announce(): void {
  try {
    spawn(powershell(), ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::SetEnvironmentVariable('DELEGATTO_REFRESH', $null, 'User')"], { windowsHide: true, stdio: 'ignore' })
      .on('error', () => { /* they read them when they next start */ })
  } catch { /* the same */ }
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

export class UserEnv {
  private readonly key: string
  private readonly env: NodeJS.ProcessEnv
  private readonly overlay: Record<string, string | null> = {}
  /** The variables at the last look, to notice what Windows' own dialog changes. Null before the first. */
  private known: Map<string, { name: string; expanded: string }> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly opts: {
    /** A variable changed, so running chats need a new process to see it. */
    onChanged?: () => void
    run?: (q: EnvRequest) => Promise<EnvState>; broadcast?: () => void; env?: NodeJS.ProcessEnv; key?: string
  } = {}) {
    this.key = opts.key ?? 'Environment'
    this.env = opts.env ?? process.env
  }

  list(): Promise<EnvResult> {
    return this.inTurn('Windows didn’t give its list of variables.', async () => {
      const state = await this.ask({ op: 'list' })
      if (await this.takeIn(state)) this.opts.onChanged?.()
      return { ok: true, vars: this.named(state) }
    })
  }

  /** Windows says some setting changed, which can be a variable. It often says so several
   *  times at once, so this waits for it to finish. */
  mayHaveChanged(delayMs = 700): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.list() }, delayMs)
    this.timer.unref?.()
  }
  dispose(): void { clearTimeout(this.timer) }

  /** Hands chats whatever changed in Windows since the last look. True if anything did. */
  private async takeIn(state: EnvState, except?: string): Promise<boolean> {
    const before = this.known
    this.known = new Map(state.vars.map(v => [v.name.toLowerCase(), v]))
    let any = false
    for (const v of state.vars) {
      if (except !== undefined && same(v.name, except)) continue
      const was = before?.get(v.name.toLowerCase())
      // The first look has nothing to compare with, but can tell what Delegatto started without.
      const changed = before === null ? !Object.keys(this.env).some(k => same(k, v.name)) : was?.expanded !== v.expanded
      if (changed && this.hand(v.name, v.expanded)) any = true
    }
    for (const [key, { name }] of before ?? []) {
      if (this.known.has(key) || (except !== undefined && same(name, except))) continue
      if (this.hand(name, (await this.ask({ op: 'list', name })).machine)) any = true
    }
    return any
  }

  async reveal(name: string): Promise<string | null> {
    try { return (await this.ask({ op: 'list' })).vars.find(v => same(v.name, name))?.value ?? null } catch { return null }
  }

  /** The variable that has this value, so a key that's saved already isn't saved twice. */
  async nameOf(value: string): Promise<string | null> {
    try { return (await this.ask({ op: 'list' })).vars.find(v => v.value === value)?.name ?? null } catch { return null }
  }

  set(rawName: string, rawValue: string): Promise<EnvResult> {
    const name = rawName.trim(), value = rawValue.replace(/[\r\n]+$/, '')
    return this.inTurn(`Windows didn’t save ${name}.`, async () => {
      if (LOCKED.has(name.toUpperCase())) return this.lockedError(name)
      if (value === '') return { ok: false, error: 'Enter a value. Windows doesn’t keep empty variables.' }
      if (value.length > MAX_VALUE || value.includes('\0')) return { ok: false, error: 'That value is too long or has characters Windows can’t store.' }
      if (!ENV_NAME.test(name) && !(await this.ask({ op: 'list' })).vars.some(v => same(v.name, name))) {
        return { ok: false, error: 'Use letters, numbers and underscores for the name, starting with a letter or underscore.' }
      }
      const state = await this.ask({ op: 'set', name, value })
      await this.takeIn(state, name)
      const saved = state.vars.find(v => same(v.name, name))
      this.changed(saved?.name ?? name, saved?.expanded ?? value)
      return { ok: true, vars: this.named(state) }
    })
  }

  remove(name: string): Promise<EnvResult> {
    return this.inTurn(`Windows didn’t delete ${name}.`, async () => {
      if (LOCKED.has(name.toUpperCase())) return this.lockedError(name)
      const state = await this.ask({ op: 'delete', name })
      await this.takeIn(state, name)
      this.changed(name, state.machine)
      return { ok: true, vars: this.named(state) }
    })
  }

  private ask(q: Omit<EnvRequest, 'key'>): Promise<EnvState> { return (this.opts.run ?? runRegistry)({ ...q, key: this.key }) }
  private lockedError(name: string): EnvResult { return { ok: false, error: `${name} can’t be changed here, because other programs depend on it. Use Windows’ own settings for it.` } }
  private heldAs(name: string): string | undefined { return Object.keys(this.overlay).find(k => same(k, name)) }

  /** One at a time, in order. The reason for a failure is left out, since it can quote a value. */
  private inTurn(failure: string, work: () => Promise<EnvResult>): Promise<EnvResult> {
    const next = this.queue.then(work).catch((): EnvResult => ({ ok: false, error: failure }))
    this.queue = next
    return next
  }

  private named(state: EnvState): EnvVar[] {
    return state.vars
      .map(({ name }) => ({ name, locked: LOCKED.has(name.toUpperCase()), afterRestart: OWN.has(name.toUpperCase()) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  }

  /** Gives new chat processes this value. False for what Delegatto itself runs on: chats using
   *  another folder than the app would go missing from it. */
  private hand(name: string, value: string | null): boolean {
    if (OWN.has(name.toUpperCase()) || LOCKED.has(name.toUpperCase())) return false
    this.overlay[this.heldAs(name) ?? name] = value
    setEnvOverlay(this.overlay)
    return true
  }

  private changed(name: string, value: string | null): void {
    ;(this.opts.broadcast ?? announce)()
    if (this.hand(name, value)) this.opts.onChanged?.()
  }
}
