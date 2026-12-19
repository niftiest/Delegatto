import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { nativeTheme, session, shell, webContents, type BrowserWindow, type WebContents, type WebFrameMain } from 'electron'
import { DESIGN_TIDY, DESIGN_UNTIDY, fontScript, isDesignFrame, tintScript, type PageLook } from '../shared/claude-page-fit'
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
    view.on('dom-ready', () => tint(view))
    view.on('did-frame-finish-load', () => tint(view))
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

let look: PageLook | null = null

/** Gives claude.ai's pages the chat's background, or their own back for null. They follow the app
 *  between light and dark by themselves, as they would Windows. */
export function setPageLook(next: PageLook | null): void {
  look = next
  nativeTheme.themeSource = next === null ? 'system' : next.dark ? 'dark' : 'light'
  const store = session.fromPartition(WEB_PARTITION)
  for (const page of webContents.getAllWebContents()) if (page.getType() === 'webview' && page.session === store) tint(page)
}

/** The theme's own font comes with Delegatto, where claude.ai's page can't load it from. */
const fonts = new Map<string, string | null>()
function fontData(family: string): string | null {
  const known = fonts.get(family)
  if (known !== undefined) return known
  let data: string | null = null
  try {
    const dir = join(__dirname, '../renderer/assets')
    const name = `${family.replace(/ Variable$/, '').toLowerCase().replace(/ /g, '-')}-latin-wght-normal-`
    const file = readdirSync(dir).find(f => f.startsWith(name) && f.endsWith('.woff2'))
    if (file !== undefined) data = readFileSync(join(dir, file)).toString('base64')
  } catch { /* It shows in the next font on the list. */ }
  fonts.set(family, data)
  return data
}
function giveFont(frame: WebFrameMain): void {
  for (const [, family] of look?.skin?.font.matchAll(/"([^"]+ Variable)"/g) ?? []) {
    const data = fontData(family!)
    if (data !== null) void frame.executeJavaScript(fontScript(family!, data)).catch(() => { /* It's gone, or loading again. */ })
  }
}

function tint(page: WebContents): void {
  if (page.isDestroyed()) return
  for (const frame of page.mainFrame.framesInSubtree) {
    if (frame === page.mainFrame && viewMayOpen(frame.url)) giveFont(frame)
    if (isDesignFrame(frame.url) || (frame === page.mainFrame && viewMayOpen(frame.url))) void frame.executeJavaScript(tintScript(look)).catch(() => { /* It's gone, or loading again. */ })
  }
}

const tidied = new WeakMap<WebContents, boolean>()

/** Hides the designer's own tools in a design's page, or gives them back. They're in a frame of
 *  another site's, where the window's styles for the page don't reach. */
export function tidyDesign(id: number, on: boolean): void {
  const page = webContents.fromId(id)
  if (page === undefined || page.getType() !== 'webview' || page.session !== session.fromPartition(WEB_PARTITION)) return
  const apply = (): void => {
    for (const frame of page.mainFrame.frames) {
      if (isDesignFrame(frame.url)) void frame.executeJavaScript(tidied.get(page) === true ? DESIGN_TIDY : DESIGN_UNTIDY).catch(() => { /* It's gone, or loading again. */ })
    }
  }
  // The frame comes after the page, and again when claude.ai reloads it.
  if (!tidied.has(page)) page.on('did-frame-finish-load', (_e, isMainFrame) => { if (!isMainFrame) apply() })
  tidied.set(page, on)
  apply()
}

/** Forgets the sign-in and everything else the page kept. */
export async function signOutOfClaudeWeb(): Promise<void> {
  const store = session.fromPartition(WEB_PARTITION)
  await store.clearStorageData()
  await store.clearCache()
  // A page still open would go on looking signed in.
  for (const c of webContents.getAllWebContents()) if (c.session === store) c.reload()
}
