import { existsSync } from 'node:fs'
import type { Catalog } from '../catalog/db'
import { removeChatFromCatalog } from '../delete-channel'
import type { EndSessionsResult } from '../../shared/manage-types'
import type { DeleteWizard } from './wizard'

/** Deletes one chat with the Delete wizard's own defaults and no questions: to the Recycle Bin, and
 *  never while something other than Delegatto has it open. Answers why it couldn't, or null. */
export async function deleteOneChat(db: Catalog, wizard: DeleteWizard, end: (pids: number[]) => Promise<EndSessionsResult>, sessionPk: number, waitMs = 250): Promise<string | null> {
  const row = db.prepare('SELECT file_path AS path FROM sessions WHERE id = ?').get(sessionPk) as { path: string } | undefined
  if (row === undefined) return null
  // Claude Code had already deleted it; only the list still has it.
  if (!existsSync(row.path)) { removeChatFromCatalog(db, sessionPk); return null }
  const target = { scope: 'chat' as const, sessionPk }
  const plan = await wizard.plan(target)
  if (plan.blocking.some(p => p.owner === 'external')) return 'It’s open in a terminal or another program.'
  if (plan.blocking.length > 0) {
    await end(plan.blocking.map(p => p.pid))
    for (let i = 0; i < 20 && (await wizard.check(target)).blocking.length > 0; i++) await new Promise(r => setTimeout(r, waitMs))
  }
  const picked = plan.items.filter(i => i.defaultSelected && i.containedIn === null && i.kind !== 'HistoryLines')
  if (!picked.some(i => i.kind === 'SessionTranscript')) return 'There’s no Recycle Bin on its drive, so it was left for you to delete.'
  const r = await wizard.execute(target, picked.map(i => i.key), false)
  if (!r.ok) return r.error
  return existsSync(row.path) ? r.failures[0]?.error ?? 'Its file couldn’t be deleted.' : null
}
