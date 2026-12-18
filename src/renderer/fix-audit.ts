import { api } from './api'
import { USER_AUDIT } from '../shared/audit-types'

/** A chat for making an audit's changes, in Ask first whatever the project or Claude Code
 *  defaults to. Only this chat: the project keeps its own saved choice, which newChat stores. */
export async function newFixChat(key: string, defaultSkip: boolean): Promise<{ ok: true; cwd: string; sessionPk: number; sessionId: string } | { ok: false; error: string }> {
  const cwd = key === USER_AUDIT ? await api.claudeDir() : key
  const saved = await api.folderSettings(cwd)
  const outcome = await api.newChat({ cwd, skipPermissions: saved.skipPermissions ?? defaultSkip, name: 'Fix audit findings' })
  if (!outcome.ok) return { ok: false, error: `The chat couldn\u2019t start: ${outcome.error}` }
  await api.setChatMode(outcome.sessionPk, 'default')
  return { ok: true, cwd, sessionPk: outcome.sessionPk, sessionId: outcome.sessionId }
}
