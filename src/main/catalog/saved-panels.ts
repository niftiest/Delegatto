import type { Catalog } from './db'
import { chatsToShow } from './archive'
import { coerceSavedPanels, isRemotePane, type SavedPanel, type SplitPane } from '../../shared/split-view'

const STORE_KEY = 'savedPanels'

export function loadSavedPanels(db: Catalog): SavedPanel[] {
  const row = db.prepare('SELECT value FROM settings_kv WHERE key = ?').get(STORE_KEY) as { value: string } | undefined
  if (row === undefined) return []
  try { return coerceSavedPanels(JSON.parse(row.value)) } catch { return [] }
}

export function saveSavedPanels(db: Catalog, panels: readonly SavedPanel[]): void {
  db.prepare('INSERT INTO settings_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(STORE_KEY, JSON.stringify(panels))
}

/** The panes to open a saved panel with: each project's saved chat, or its latest one when
 *  that's been deleted. A project with no chats left comes back as an empty slot. */
export function panesToOpen(db: Catalog, panel: SavedPanel): SplitPane[] {
  const exists = db.prepare('SELECT 1 FROM sessions WHERE id = ?')
  const project = db.prepare('SELECT id FROM projects WHERE dir_name = ?')
  return panel.panes.map(pane => {
    if (isRemotePane(pane)) return pane
    if (exists.get(pane.sessionPk) !== undefined) return pane
    const row = project.get(pane.projectDir) as { id: number } | undefined
    const latest = row === undefined ? undefined : chatsToShow(db, row.id)[0]
    return latest === undefined ? null : { sessionPk: latest.id, projectDir: pane.projectDir }
  })
}
