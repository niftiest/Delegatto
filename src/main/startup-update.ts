import type { UpdateState } from '../shared/update-types'

/** What the startup update needs from the updater. No Electron here, so it can be tested. */
export type StartupUpdateDeps = {
  check(): Promise<UpdateState>
  /** Downloads the version the check found. */
  download(): Promise<void>
  state(): UpdateState
  /** Restarts into the downloaded version. */
  install(): void
  /** The download outlived the wait: install it once nothing is running. */
  finishLater(): void
  /** A line (and progress) for the launch screen. */
  report(text: string, pct?: number): void
  checkMs: number
  downloadMs: number
}

/** null if `promise` hasn't settled within `ms`, or failed. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([promise, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms) })])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** While Delegatto starts: checks for a new version and, if there is one, downloads and installs it
 *  before the window shows. Anything that goes wrong or takes too long lets the app open as usual. */
export async function runStartupUpdate(d: StartupUpdateDeps): Promise<'restarting' | 'continue'> {
  d.report('Checking for updates…')
  const found = await within(d.check(), d.checkMs)
  if (found === null || found.state !== 'available' || found.reason !== undefined) return 'continue'
  d.report(`Downloading ${found.version}…`, 0)
  const downloaded = await within(d.download().then(() => true), d.downloadMs)
  const now = d.state()
  if (downloaded === null || now.state !== 'ready') {
    if (now.state === 'downloading' || downloaded === null) d.finishLater()
    return 'continue'
  }
  d.report(`Installing ${now.version}…`)
  d.install()
  return 'restarting'
}
