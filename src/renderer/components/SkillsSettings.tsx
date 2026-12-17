import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type { SkillInfo } from '../../shared/ipc'
import { SKILL_STATES, type ClaudeCommand, type CommandSource, type SkillState, type SkillStateInfo } from '../../shared/claude-info-types'
import { filterCommands } from '../lib'

const GROUPS: Array<{ source: CommandSource; title: string }> = [
  { source: 'project', title: 'This project' },
  { source: 'user', title: 'Personal' },
  { source: 'plugin', title: 'From plugins' },
  { source: 'synced', title: 'Synced from claude.ai' },
  { source: 'builtin', title: 'Built into Claude Code' }
]

/** Settings → Skills & commands: everything Claude Code offers for this folder,
 *  as Claude itself reports it. Falls back to scanning the skills folders if
 *  Claude can't be asked (not installed, not logged in, still starting). */
export function SkillsSettings({ projectCwd }: { projectCwd: string | null }) {
  const [commands, setCommands] = useState<ClaudeCommand[] | null>(null)
  const [fallback, setFallback] = useState<{ error: string; skills: SkillInfo[] } | null>(null)
  const [query, setQuery] = useState('')
  // How much of each skill Claude gets (/skills), for a project only: it's set in the
  // project's local settings.
  const [states, setStates] = useState<Map<string, SkillStateInfo>>(new Map())
  const [stateError, setStateError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setStates(new Map())
    if (projectCwd === null) return
    void api.skillStates(projectCwd).then(r => { if (alive && r.ok) setStates(new Map(r.value.map(s => [s.name, s]))) })
    return () => { alive = false }
  }, [projectCwd])
  function setState(name: string, state: SkillState): void {
    if (projectCwd === null) return
    const before = states.get(name)
    if (before === undefined) return
    setStateError(null)
    setStates(m => new Map(m).set(name, { ...before, state }))
    void api.setSkillState(projectCwd, name, state).then(r => {
      if (r.ok) return
      setStateError(r.error)
      setStates(m => new Map(m).set(name, before))
    })
  }

  useEffect(() => {
    let alive = true
    setCommands(null)
    setFallback(null)
    void api.claudeInfo(projectCwd).then(async r => {
      if (!alive) return
      if (r.ok) { setCommands(r.info.commands); return }
      const skills = await api.listSkills(projectCwd)
      if (alive) setFallback({ error: r.error, skills })
    })
    return () => { alive = false }
  }, [projectCwd])

  const shown = useMemo(() => commands === null ? [] : query.trim() === '' ? commands : filterCommands(commands, query.trim(), commands.length), [commands, query])

  if (fallback !== null) {
    return <>
      <div className="cc-warn">Couldn’t ask Claude Code for the full list ({fallback.error}). Showing skill folders only, without plugins or built-in commands.</div>
      <div className="ms-list">
        {fallback.skills.map(s => (
          <div key={`${s.scope}:${s.name}`} className="ms-item">
            <div className="ms-item-head">
              <span className="ms-name">{s.userInvocable ? `/${s.name}` : s.name}</span>
              <span className={`ms-scope ms-scope-${s.scope}`}>{s.scope}</span>
            </div>
            {s.description && <div className="ms-detail">{s.description}</div>}
          </div>
        ))}
      </div>
    </>
  }
  if (commands === null) return <p className="settings-note">Asking Claude Code…</p>

  return <>
    <p className="settings-note">{commands.length} available{projectCwd !== null ? ' in this project' : ''}. Type <code>/</code> in a chat to use one.</p>
    {stateError !== null && <div className="cc-err">{stateError}</div>}
    <input className="skills-filter" type="search" placeholder="Filter" aria-label="Filter skills and commands"
      value={query} onChange={e => setQuery(e.target.value)} />
    {GROUPS.map(({ source, title }) => {
      const group = shown.filter(c => c.source === source || (source === 'builtin' && c.source === 'mcp'))
      if (group.length === 0) return null
      return <div key={source}>
        <h3 className="settings-sub">{title} ({group.length})</h3>
        <div className="ms-list">
          {group.map(c => (
            <div key={c.name} className="ms-item">
              <div className="ms-item-head">
                <span className="ms-name">/{c.name}</span>
                {c.argumentHint !== '' && <span className="ms-badge">{c.argumentHint}</span>}
                {states.has(c.name) && (() => {
                  const s = states.get(c.name)!
                  return (
                    <span className="mcp-item-actions">
                      <select aria-label={`How much of ${c.name} Claude gets`} value={s.state} disabled={s.lockedBy !== null}
                        title={s.lockedBy !== null ? `Set by its ${s.lockedBy}` : 'Saved in this project’s local settings'}
                        onChange={e => setState(c.name, e.target.value as SkillState)}>
                        {SKILL_STATES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </span>
                  )
                })()}
              </div>
              {c.description !== '' && <div className="ms-detail">{c.description}</div>}
            </div>
          ))}
        </div>
      </div>
    })}
    {shown.length === 0 && <p className="settings-note">Nothing matches.</p>}
  </>
}
