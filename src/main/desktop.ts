import { app, BrowserWindow, Menu, Notification, Tray, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Catalog } from './catalog/db'
import { getSettings } from './catalog/settings'
import { NotificationKeeper } from './notification-keeper'
import { getChannelMeta } from './catalog/metadata'
import { chatNotifyKind, classifyEvent, classifyPermission, notificationBody, roomPostNotice, shouldNotify, type NotifyKind } from './notify-rules'
import { memberBySession } from './catalog/rooms'
import type { LiveEvent, PermissionRequest } from '../shared/engine-types'
import { CLAUDE_SETTINGS_IPC } from '../shared/claude-settings-types'
import type { WindowHub } from './window-hub'
import { suppressNotification } from './notify-visibility'

/** Desktop integration: notifications for chats that need you while
 *  Delegatto isn't in front, and the tray icon (close to tray, start
 *  minimized). */

/** The app icon: bundled next to the exe when packaged, in resources/ when run from source. */
export function appIconPath(): string | undefined {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'icon.ico')]
    : [join(app.getAppPath(), 'resources', 'icon.ico'), join(app.getAppPath(), 'resources', 'icon.png')]
  return candidates.find(p => existsSync(p))
}

export type Desktop = {
  onEvent(sessionPk: number, e: LiveEvent): void
  onPermission(sessionPk: number, req: PermissionRequest): void
  /** A member posted in a group chat: tells the user, unless they're looking at that room. */
  onRoomPost(roomId: number, roomName: string, tag: string, text: string): void
  /** The room a window shows, or null: no notification for a room in front of the user. */
  roomShown(windowId: number, roomId: number | null): void
  /** Re-read the tray settings (after Settings changed). */
  syncTray(): void
  /** Whether a tray icon is showing (so hiding the window is safe). */
  hasTray(): boolean
  dispose(): void
}

export function createDesktop(db: Catalog, hub: WindowHub, opts: { quit: () => void }): Desktop {
  let tray: Tray | null = null
  // One notification per chat per few seconds: a failing turn sends both an
  // error result and a non-zero exit.
  const lastShown = new Map<number, number>()
  /** Shown notifications, held so a click on one still opens its chat. */
  const shown = new NotificationKeeper()
  /** The room each window shows. */
  const roomsShown = new Map<number, number | null>()

  const describe = (sessionPk: number): { title: string; dirName: string } | null => {
    const row = db.prepare(`
      SELECT COALESCE(s.custom_title, s.ai_title, s.title) AS title, p.dir_name AS dirName, p.cwd AS cwd
      FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?
    `).get(sessionPk) as { title: string | null; dirName: string; cwd: string | null } | undefined
    if (row === undefined) return null
    const meta = getChannelMeta(db, row.dirName)
    const project = meta.friendlyName ?? (row.cwd !== null ? row.cwd.split(/[\\/]/).filter(Boolean).pop() ?? row.cwd : row.dirName)
    const chat = row.title !== null && row.title.trim() !== '' ? row.title.trim() : null
    return { title: chat !== null ? `${project} · ${chat.length > 60 ? chat.slice(0, 57) + '…' : chat}` : project, dirName: row.dirName }
  }

  const bringUp = (w: BrowserWindow | null): BrowserWindow | null => {
    if (w === null || w.isDestroyed()) return null
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
    return w
  }
  const showWindow = (): void => { bringUp(hub.main()) }

  /** The window showing this chat, or else the main window, where it opens. */
  const windowFor = (sessionPk: number): BrowserWindow | null => {
    for (const id of hub.visibility.windowsShowing(sessionPk)) {
      const w = BrowserWindow.fromId(id)
      if (w !== null && !w.isDestroyed() && hub.fromContents(w.webContents) === w) return w
    }
    return hub.main()
  }

  /** The focused window's id, when it's one of ours. */
  const focusedWindowId = (): number | null => {
    const focused = BrowserWindow.getFocusedWindow()
    if (focused === null || focused.isDestroyed() || focused.isMinimized()) return null
    return hub.fromContents(focused.webContents) !== null ? focused.id : null
  }

  const notify = (sessionPk: number, kind: NotifyKind, detail: { text?: string; tool?: string }): void => {
    // On screen in the window the user is in: the chat itself shows it.
    if (suppressNotification(sessionPk, focusedWindowId(), hub.visibility)) return
    if (!Notification.isSupported() || !shouldNotify(kind, getSettings(db), new Date())) return
    const now = Date.now()
    if (now - (lastShown.get(sessionPk) ?? 0) < 5000) return
    lastShown.set(sessionPk, now)
    const who = describe(sessionPk)
    const icon = appIconPath()
    const n = new Notification({
      title: who?.title ?? 'Delegatto',
      body: notificationBody(kind, detail),
      ...(icon !== undefined ? { icon } : {})
    })
    n.on('click', () => {
      const target = bringUp(windowFor(sessionPk))
      if (who !== null && target !== null) target.webContents.send(CLAUDE_SETTINGS_IPC.openChat, sessionPk, who.dirName)
    })
    shown.hold(n)
    n.show()
  }

  const syncTray = (): void => {
    const s = getSettings(db)
    const want = s.showTrayIcon || s.closeAction === 'tray'
    if (!want) {
      tray?.destroy()
      tray = null
      return
    }
    if (tray !== null) return
    const icon = appIconPath()
    tray = new Tray(icon !== undefined ? nativeImage.createFromPath(icon) : nativeImage.createEmpty())
    tray.setToolTip('Delegatto')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Delegatto', click: showWindow },
      { type: 'separator' },
      { label: 'Quit Delegatto', click: () => opts.quit() }
    ]))
    tray.on('click', showWindow)
  }

  return {
    onEvent(sessionPk, e) {
      const found = classifyEvent(e)
      const kind = found === null ? null : chatNotifyKind(found, memberBySession(db, sessionPk) !== null)
      if (kind !== null) notify(sessionPk, kind, { text: e.kind === 'result' ? e.text : undefined })
    },
    onRoomPost(roomId, roomName, tag, text) {
      const focused = focusedWindowId()
      if (focused !== null && roomsShown.get(focused) === roomId) return
      if (!Notification.isSupported() || !shouldNotify('turnComplete', getSettings(db), new Date())) return
      const { title, body } = roomPostNotice(roomName, tag, text)
      const icon = appIconPath()
      const n = new Notification({ title, body, ...(icon !== undefined ? { icon } : {}) })
      n.on('click', () => {
        const target = bringUp(hub.main())
        target?.webContents.send(CLAUDE_SETTINGS_IPC.openRoom, roomId)
      })
      shown.hold(n)
      n.show()
    },
    roomShown(windowId, roomId) {
      roomsShown.set(windowId, roomId)
    },
    onPermission(sessionPk, req) {
      notify(sessionPk, classifyPermission(req), { tool: req.tool })
    },
    syncTray,
    hasTray: () => tray !== null,
    dispose() {
      tray?.destroy()
      tray = null
    }
  }
}
