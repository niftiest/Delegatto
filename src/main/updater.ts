import { app, ipcMain, net, powerMonitor, shell } from 'electron'
import type { WindowHub } from './window-hub'
import { spawn } from 'node:child_process'
import { autoUpdater } from 'electron-updater'
import { canRestartForUpdate, nothingToInterrupt, settleForRestart, UPDATE_IPC, type RestartWork, type UpdateRestartMode, type UpdateState, type UpdateStatus } from '../shared/update-types'
import { compareVersions } from '../shared/semver'
import { notesSince } from '../shared/release-notes'
import type { ResumeChat } from './update-resume'
import { UpdateHolds } from './update-holds'
import { runStartupUpdate } from './startup-update'
import { downloadPortable, handoffArgs, pickPortableAsset, previousFromArgv, type PortableAsset } from './portable-update'

/** Self-update. Installed (NSIS) builds use electron-updater against the
 *  GitHub Releases feed electron-builder publishes (latest.yml). The portable exe
 *  asks the GitHub API for the latest release and downloads it beside itself (see
 *  portable-update.ts). A check only finds the new version: nothing is downloaded until
 *  the user clicks Download. The update then waits for "Restart to update" or for
 *  Delegatto to be idle. Development runs never update. */

const OWNER = 'niftiest'
const REPO = 'Delegatto'
const FIRST_CHECK_DELAY_MS = 15_000
/** How often a running app looks for a new release: often enough that one shows up soon after it is published. */
const RECHECK_EVERY_MS = 15 * 60 * 1000
const RETRY_AFTER_MS = 2 * 60 * 1000
const MAX_RETRIES = 3
const IDLE_CHECK_EVERY_MS = 60 * 1000
const WAITING_CHECK_EVERY_MS = 2 * 1000
/** Set only when building a test copy, to update from a local server. */
const FEED_OVERRIDE = import.meta.env.MAIN_VITE_UPDATE_FEED as string | undefined
const LATEST_RELEASE = FEED_OVERRIDE ?? `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`
const RELEASES = `https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=50`
const NOTES_TIMEOUT_MS = 10_000
const TRUSTED_DOWNLOAD = `https://github.com/${OWNER}/${REPO}/releases/download/`

declare global {
  interface ImportMeta { readonly env: Record<string, unknown> }
}

export type UpdaterHandle = {
  dispose(): void
  /** While the app starts: update first if there's a new version (see runStartupUpdate). */
  startupUpdate(report: (text: string, pct?: number) => void): Promise<'restarting' | 'continue'>
}

/** How long the launch screen waits for the update check, and then for the download. */
const STARTUP_CHECK_MS = 10_000
const STARTUP_DOWNLOAD_MS = 3 * 60_000

export function registerUpdater(hub: WindowHub, opts: { autoCheck: () => boolean; autoInstall: () => boolean; updateOnStart: () => boolean; activeWork: () => number; activeChats: () => string[]; resumedChat: ResumeChat | null; saveForRestart: (chat: ResumeChat | null) => void }): UpdaterHandle {
  const channel: UpdateStatus['channel'] = !app.isPackaged ? 'dev'
    : process.env.PORTABLE_EXECUTABLE_DIR !== undefined ? 'portable' : 'installer'
  let state: UpdateState = channel === 'dev'
    ? { state: 'unsupported', reason: 'Updates are only available in the installed app.' }
    : { state: 'idle' }

  const justUpdated = previousFromArgv(process.argv) !== null
  /** Where the launch screen hears how the startup update is going, while it runs. */
  let startupReport: ((text: string, pct?: number) => void) | null = null
  /** The user asked to restart once things finish. Cleared by any restart or by cancelling. */
  let waiting: RestartWork | null = null
  let quietSince: number | null = null
  /** "Update and restart" was clicked before the download finished. */
  let afterDownload: UpdateRestartMode | null = null
  const status = (): UpdateStatus => ({ ...state, currentVersion: app.getVersion(), channel, justUpdated, restartWaiting: waiting, restartAfterDownload: afterDownload !== null })
  const set = (next: UpdateState): void => {
    state = next
    if (next.state === 'error' || (next.state === 'available' && next.reason !== undefined)) afterDownload = null
    hub.send(UPDATE_IPC.status, status())
    if (startupReport !== null && next.state === 'downloading') startupReport(`Downloading ${next.version.length > 0 ? next.version : 'the update'}…`, next.percent)
    if (next.state === 'ready' && afterDownload !== null) {
      const mode = afterDownload
      afterDownload = null
      setImmediate(() => restartWhenReady(mode))
    }
  }

  if (channel === 'installer') {
    // Only when the user asks (download()): never ahead of time.
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = opts.autoInstall()
    autoUpdater.logger = null
    autoUpdater.on('checking-for-update', () => set({ state: 'checking' }))
    autoUpdater.on('update-not-available', () => set({ state: 'none', checkedAt: Date.now() }))
    autoUpdater.on('update-available', info => set({ state: 'available', version: info.version, url: `https://github.com/${OWNER}/${REPO}/releases/tag/v${info.version}` }))
    autoUpdater.on('download-progress', p => {
      const version = state.state === 'downloading' ? state.version : ''
      set({ state: 'downloading', version, percent: Math.round(p.percent) })
    })
    autoUpdater.on('update-downloaded', info => set({ state: 'ready', version: info.version }))
    autoUpdater.on('error', err => set({ state: 'error', message: friendlyError(err) }))
  }

  /** The downloaded exe waiting to take over (portable builds). */
  let portableExe: string | null = null
  /** Something unsent in a window; only a person should lose that. Each window says for itself. */
  const holds = new UpdateHolds()
  const currentWork = (): RestartWork => ({ chats: opts.activeChats(), unsent: holds.held() })
  const stopWaiting = (): void => { waiting = null; quietSince = null }
  const broadcast = (): void => set(state)

  /** The release a portable check found, kept until the user downloads it. */
  let portableFound: { version: string; url: string | null; asset: PortableAsset | null } | null = null
  async function checkForPortable(): Promise<void> {
    const found = await checkPortable()
    if (found.state !== 'available') { portableFound = null; set(found); return }
    portableFound = found
    const dir = process.env.PORTABLE_EXECUTABLE_DIR
    if (found.asset === null || dir === undefined) { set({ state: 'available', version: found.version, url: found.url, reason: 'this release has no portable download.' }); return }
    set({ state: 'available', version: found.version, url: found.url })
  }
  async function downloadPortableUpdate(): Promise<void> {
    const found = portableFound
    const dir = process.env.PORTABLE_EXECUTABLE_DIR
    if (found === null || found.asset === null || dir === undefined) return
    const failed = (reason: string): void => set({ state: 'available', version: found.version, url: found.url, reason })
    set({ state: 'downloading', version: found.version, percent: 0 })
    try {
      portableExe = await downloadPortable(url => net.fetch(url, { headers: { 'User-Agent': 'Delegatto' } }), found.asset, dir,
        percent => set({ state: 'downloading', version: found.version, percent }))
      set({ state: 'ready', version: found.version })
    } catch (err) {
      failed(`${friendlyError(err)}.`)
    }
  }

  /** Starts the new exe, then quits. It waits for this one to exit before opening. */
  function handOffToPortable(exe: string): void {
    const current = process.env.PORTABLE_EXECUTABLE_FILE
    if (current === undefined) return
    // The new version opens hidden if the main window is out of sight now.
    const main = hub.main()
    const hidden = main !== null && (!main.isVisible() || main.isMinimized())
    const env = { ...process.env }
    delete env.PORTABLE_EXECUTABLE_DIR
    delete env.PORTABLE_EXECUTABLE_FILE
    delete env.PORTABLE_EXECUTABLE_APP_FILENAME
    const child = spawn(exe, handoffArgs(process.argv.slice(1), current, hidden), { detached: true, stdio: 'ignore', env })
    child.once('error', err => set({ state: 'error', message: `Couldn't start the new version: ${friendlyError(err)}` }))
    child.once('spawn', () => { child.unref(); app.quit() })
  }

  function restartIntoUpdate(): void {
    if (state.state !== 'ready') return
    stopWaiting()
    // Losing this only costs the window its place, so it mustn't stop the update.
    try { opts.saveForRestart(openChat) } catch (err) { console.error('Could not save the window for after the update', err) }
    if (channel === 'installer') {
      // Silent install, then relaunch. The app's before-quit handlers still run.
      setImmediate(() => autoUpdater.quitAndInstall(true, true))
    } else if (portableExe !== null) {
      handOffToPortable(portableExe)
    }
  }

  /** Restarts into the downloaded update: at once, or once nothing would be interrupted. A chat
   *  started while it downloaded is waited for, unless the user already chose to interrupt. */
  function restartWhenReady(mode: UpdateRestartMode): void {
    if (state.state !== 'ready') return
    if (mode === 'now' || nothingToInterrupt(currentWork())) { restartIntoUpdate(); return }
    waiting = currentWork()
    quietSince = null
    broadcast()
  }

  async function download(): Promise<void> {
    if (state.state !== 'available' || state.reason !== undefined) return
    if (channel === 'installer') {
      set({ state: 'downloading', version: state.version, percent: 0 })
      try { await autoUpdater.downloadUpdate() } catch (err) { set({ state: 'error', message: friendlyError(err) }) }
    } else if (channel === 'portable') {
      await downloadPortableUpdate()
    }
  }

  /** The chat on screen, as the window last said. */
  let openChat: ResumeChat | null = null
  let resumedChat = opts.resumedChat

  let checking = false
  async function check(): Promise<UpdateStatus> {
    if (channel === 'dev' || checking) return status()
    // A downloaded update is waiting -- don't start over.
    if (state.state === 'ready' || state.state === 'downloading') return status()
    checking = true
    try {
      if (channel === 'installer') {
        await autoUpdater.checkForUpdates()
      } else {
        set({ state: 'checking' })
        await checkForPortable()
      }
    } catch (err) {
      set({ state: 'error', message: friendlyError(err) })
    } finally {
      checking = false
    }
    return status()
  }

  ipcMain.handle(UPDATE_IPC.getStatus, () => status())
  ipcMain.handle(UPDATE_IPC.check, () => check())
  ipcMain.handle(UPDATE_IPC.install, () => { restartIntoUpdate() })
  // The only way an update is downloaded: the user clicked Download.
  ipcMain.handle(UPDATE_IPC.download, () => download())
  ipcMain.handle(UPDATE_IPC.updateAndRestart, async (_e, raw: unknown) => {
    const mode: UpdateRestartMode = raw === 'now' ? 'now' : 'whenFinished'
    if (state.state === 'ready') { restartWhenReady(mode); return }
    if (state.state === 'downloading') { afterDownload = mode; broadcast(); return }
    if (state.state !== 'available' || state.reason !== undefined) return
    afterDownload = mode
    await download()
  })
  ipcMain.handle(UPDATE_IPC.setHold, (e, value: unknown) => { holds.set(e.sender, value === true) })
  ipcMain.handle(UPDATE_IPC.work, () => currentWork())
  ipcMain.handle(UPDATE_IPC.setOpenChat, (_e, chat: ResumeChat | null) => { openChat = chat })
  ipcMain.handle(UPDATE_IPC.takeResumedChat, () => {
    const chat = resumedChat
    resumedChat = null
    return chat
  })
  ipcMain.handle(UPDATE_IPC.restartWhenFinished, () => {
    if (state.state !== 'ready') return
    waiting = currentWork()
    quietSince = null
    broadcast()
  })
  ipcMain.handle(UPDATE_IPC.cancelRestart, () => { stopWaiting(); afterDownload = null; broadcast() })
  ipcMain.handle(UPDATE_IPC.openDownload, () => {
    const url = state.state === 'available' && state.url !== null ? state.url : `https://github.com/${OWNER}/${REPO}/releases/latest`
    void shell.openExternal(url)
  })
  // Asked for when the dialog opens, since a release's notes can be written after it's found.
  ipcMain.handle(UPDATE_IPC.notes, async (_e, version: unknown) => {
    const res = await net.fetch(RELEASES, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Delegatto' },
      signal: AbortSignal.timeout(NOTES_TIMEOUT_MS)
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
    return notesSince(await res.json(), app.getVersion(), String(version))
  })

  const timers: NodeJS.Timeout[] = []
  if (channel !== 'dev') {
    timers.push(setInterval(() => {
      if (waiting === null) return
      const work = currentWork()
      const step = settleForRestart(work, quietSince, Date.now())
      quietSince = step.quietSince
      if (step.restart) { restartIntoUpdate(); return }
      if (JSON.stringify(work) !== JSON.stringify(waiting)) { waiting = work; broadcast() }
    }, WAITING_CHECK_EVERY_MS))
    // An automatic check that fails (e.g. the network isn't up yet right after
    // login) is retried a few times, a couple of minutes apart, instead of
    // waiting for the next hourly check.
    let retries = 0
    const auto = (): void => {
      if (!opts.autoCheck()) return
      void check().then(s => {
        if (s.state === 'error' && retries < MAX_RETRIES) {
          retries++
          timers.push(setTimeout(auto, RETRY_AFTER_MS))
        } else if (s.state !== 'error') {
          retries = 0
        }
      })
    }
    timers.push(setTimeout(auto, FIRST_CHECK_DELAY_MS))
    timers.push(setInterval(() => { retries = 0; auto() }, RECHECK_EVERY_MS))
    timers.push(setInterval(() => {
      const autoInstall = opts.autoInstall()
      // Turned off means off: an installed build otherwise applies the update on quit.
      if (channel === 'installer') autoUpdater.autoInstallOnAppQuit = autoInstall
      if (canRestartForUpdate({ autoInstall, ready: state.state === 'ready', unsent: holds.held(),activeWork: opts.activeWork(), idleSeconds: powerMonitor.getSystemIdleTime() })) {
        restartIntoUpdate()
      }
    }, IDLE_CHECK_EVERY_MS))
  }

  return {
    async startupUpdate(report) {
      if (channel === 'dev' || !opts.updateOnStart()) return 'continue'
      startupReport = report
      try {
        return await runStartupUpdate({
          check: async () => { const s = await check(); return s },
          download: () => download(),
          state: () => state,
          install: () => restartIntoUpdate(),
          // Restarts once it's downloaded and nothing would be interrupted.
          finishLater: () => { if (state.state === 'downloading') { afterDownload = 'whenFinished'; broadcast() } else if (state.state === 'ready') restartWhenReady('whenFinished') },
          report,
          checkMs: STARTUP_CHECK_MS,
          downloadMs: STARTUP_DOWNLOAD_MS
        })
      } finally {
        startupReport = null
      }
    },
    dispose() {
      for (const t of timers) clearTimeout(t)
      for (const ch of [UPDATE_IPC.getStatus, UPDATE_IPC.check, UPDATE_IPC.install, UPDATE_IPC.download, UPDATE_IPC.updateAndRestart, UPDATE_IPC.setHold, UPDATE_IPC.work, UPDATE_IPC.restartWhenFinished, UPDATE_IPC.cancelRestart, UPDATE_IPC.notes, UPDATE_IPC.openDownload, UPDATE_IPC.setOpenChat, UPDATE_IPC.takeResumedChat]) ipcMain.removeHandler(ch)
    }
  }
}

/** Portable builds: compare against the latest published GitHub release. */
async function checkPortable(): Promise<{ state: 'none'; checkedAt: number } | { state: 'available'; version: string; url: string | null; asset: PortableAsset | null }> {
  const res = await net.fetch(LATEST_RELEASE, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Delegatto' }
  })
  if (res.status === 404) return { state: 'none', checkedAt: Date.now() } // no releases yet
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const body = await res.json() as { tag_name?: string; html_url?: string; assets?: unknown }
  const latest = (body.tag_name ?? '').replace(/^v/i, '')
  if (latest.length > 0 && compareVersions(latest, app.getVersion()) > 0) {
    const asset = pickPortableAsset(body.assets)
    // Only ever run what this repository published.
    const trusted = asset !== null && (FEED_OVERRIDE !== undefined || asset.url.startsWith(TRUSTED_DOWNLOAD))
    return { state: 'available', version: latest, url: body.html_url ?? null, asset: trusted ? asset : null }
  }
  return { state: 'none', checkedAt: Date.now() }
}

function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  // Keep the underlying reason visible so a failure can be diagnosed.
  const detail = msg.split('\n')[0]!.slice(0, 160)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::ERR_/i.test(msg)) {
    return `Couldn't reach GitHub. Check your internet connection. (${detail})`
  }
  if (/\b404\b/.test(msg)) return 'No published release was found yet.'
  return detail
}
