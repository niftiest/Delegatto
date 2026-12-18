import { session, shell, webContents, type BrowserWindow, type WebContents } from 'electron'
import { popupMayOpen, viewMayOpen, WEB_PARTITION } from '../shared/remote-chats'

/** Only claude.ai, with its own storage, may be put in the window, and only while the feature is on. */
export function attachAllowed(params: { src?: string; partition?: string }, on: boolean): boolean {
  if (!on || params.partition !== WEB_PARTITION || params.src === undefined) return false
  try { return new URL(params.src).origin === 'https://claude.ai' } catch { return false }
}

const PERMISSIONS = new Set(['clipboard-sanitized-write'])

/** Claude.ai's page inside the window. Delegatto touches what's in it only if the
 *  user allows that (claude-page-fit.ts, run from the renderer). */
export function guardClaudeWeb(win: BrowserWindow, on: () => boolean): void {
  const store = session.fromPartition(WEB_PARTITION)
  store.setPermissionRequestHandler((_c, permission, answer) => answer(PERMISSIONS.has(permission)))
  store.setPermissionCheckHandler((_c, permission) => PERMISSIONS.has(permission))
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.nodeIntegrationInSubFrames = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    prefs.webSecurity = true
    if (!attachAllowed(params, on())) e.preventDefault()
  })
  win.webContents.on('did-attach-webview', (_e, view) => {
    keepTo(view, viewMayOpen)
    view.setWindowOpenHandler(({ url }) => {
      if (popupMayOpen(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } }
      openOutside(url)
      return { action: 'deny' }
    })
    view.on('did-create-window', popup => {
      keepTo(popup.webContents, url => viewMayOpen(url) || isGoogle(url))
      popup.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' } })
    })
  })
}

/** Google's sign-in passes through several of its own hosts. */
function isGoogle(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && (/\.google\.com$/.test(u.hostname) || u.hostname === 'accounts.youtube.com') } catch { return false }
}

function keepTo(contents: WebContents, may: (url: string) => boolean): void {
  const check = (e: { preventDefault: () => void; url: string; isMainFrame?: boolean }): void => {
    if (e.isMainFrame === false || may(e.url)) return
    e.preventDefault()
    openOutside(e.url)
  }
  contents.on('will-navigate', check)
  contents.on('will-redirect', check)
}

function openOutside(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

/** Forgets the sign-in and everything else the page kept. */
export async function signOutOfClaudeWeb(): Promise<void> {
  const store = session.fromPartition(WEB_PARTITION)
  await store.clearStorageData()
  await store.clearCache()
  // A page still open would go on looking signed in.
  for (const c of webContents.getAllWebContents()) if (c.session === store) c.reload()
}
