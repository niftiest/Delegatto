import { useState } from 'react'
import { api } from '../api'
import type { ChannelRow } from '../../shared/types'
import { RESERVED_TAGS } from '../../shared/rooms'
import { resolveChannelName } from '../lib'

/** `tagAuto`/`roleAuto`: filled in from the project picked, so picking another one replaces them.
 *  Typing in the box makes it the user's own, and then it stays. */
type Draft = { projectId: number | null; tag: string; role: string; tagAuto?: boolean; roleAuto?: boolean }

const TAG = /^[a-z0-9][a-z0-9-]{0,23}$/
const cleanTag = (raw: string): string => raw.trim().replace(/^@/, '').toLowerCase()

/** A tag from a project's name: "Brand Kit" → "brand-kit". */
export function tagFromName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)
}

/** What a project's CLAUDE.md says it is: its first heading, or else its first line. */
export function roleFromClaudeMd(text: string): string {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0)
  const heading = lines.find(l => /^#{1,6}\s/.test(l))
  return (heading ?? lines[0] ?? '').replace(/^#{1,6}\s+/, '').slice(0, 120)
}

/** Sets up a group chat: a name, what it's for, and two or more projects with a tag each. */
export function NewRoomDialog({ channels, onCancel, onCreated }: {
  channels: ChannelRow[]
  onCancel: () => void
  onCreated: (roomId: number) => void
}) {
  const [name, setName] = useState('')
  const [purpose, setPurpose] = useState('')
  const [dropDir, setDropDir] = useState('')
  const [rows, setRows] = useState<Draft[]>([{ projectId: null, tag: '', role: '' }, { projectId: null, tag: '', role: '' }])
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const projects = channels.filter(c => c.cwd !== null && !c.meta.hidden)

  const update = (i: number, change: Partial<Draft>): void => setRows(prev => prev.map((r, j) => (j === i ? { ...r, ...change } : r)))
  const pickProject = (i: number, projectId: number | null): void => {
    const project = projects.find(c => c.id === projectId)
    const row = rows[i]!
    const ownTag = row.tag.trim() !== '' && row.tagAuto !== true
    const ownRole = row.role.trim() !== '' && row.roleAuto !== true
    update(i, {
      projectId,
      ...(ownTag ? {} : { tag: project === undefined ? '' : tagFromName(resolveChannelName(project.meta, project.cwd, project.dirName)), tagAuto: true }),
      ...(ownRole ? {} : { role: '', roleAuto: true })
    })
    if (project === undefined || ownRole) return
    // The project's own CLAUDE.md usually says what it is.
    void api.memoryList(project.id).then(files => {
      const file = files.find(f => f.id === 'project' && f.exists)
      return file === undefined ? null : api.memoryRead(project.id, file.id)
    }).then(content => {
      const role = content == null ? '' : roleFromClaudeMd(content.text)
      if (role !== '') setRows(prev => prev.map((r, j) => (j === i && r.projectId === projectId && r.role.trim() === '' ? { ...r, role, roleAuto: true } : r)))
    }).catch(() => {})
  }

  const tags = rows.map(r => cleanTag(r.tag))
  const valid = rows.filter((r, i) => r.projectId !== null && TAG.test(tags[i]!) && !(RESERVED_TAGS as readonly string[]).includes(tags[i]!))
  const repeated = tags.some((t, i) => t !== '' && tags.indexOf(t) !== i)
  const ready = name.trim().replace(/^#/, '').length > 0 && valid.length >= 2 && !repeated && !creating

  const submit = async (): Promise<void> => {
    if (!ready) return
    setCreating(true)
    setError(null)
    try {
      const outcome = await api.createRoom({
        name: name.trim().replace(/^#/, ''),
        purpose: purpose.trim(),
        dropDir: dropDir.trim() === '' ? null : dropDir.trim(),
        members: rows.filter(r => r.projectId !== null && r.tag.trim() !== '').map(r => ({ projectId: r.projectId!, tag: cleanTag(r.tag), role: r.role.trim() }))
      })
      if (outcome.ok) onCreated(outcome.roomId)
      else setError(outcome.error)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="modal-overlay" role="presentation" onClick={onCancel}>
      <div className="modal room-dialog" role="dialog" aria-modal="true" aria-label="New group chat" onClick={e => e.stopPropagation()}>
        <h2 className="modal-title">New group chat</h2>
        <p className="field-note">Claude agents in different projects work together here. Each one keeps working in its own folder, in its own chat; tag one to hand it work.</p>
        <label className="field">
          <span className="field-label">Name</span>
          <input className="field-input" type="text" value={name} placeholder="launch" aria-label="Name" onChange={e => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">What it's for (optional)</span>
          <input className="field-input" type="text" value={purpose} placeholder="Ship the new site" onChange={e => setPurpose(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Drop folder for handing files over (optional)</span>
          <div className="field-row">
            <input className="field-input" type="text" value={dropDir} placeholder="C:\path\to\shared" onChange={e => setDropDir(e.target.value)} />
            <button type="button" className="btn-secondary" onClick={() => void api.pickDirectory().then(d => { if (d !== null) setDropDir(d) })}>Browse…</button>
          </div>
        </label>
        <div className="field">
          <span className="field-label">Members</span>
          {rows.map((r, i) => (
            <div key={i} className="room-member-row">
              <select className="field-input" aria-label={`Member ${i + 1} project`} value={r.projectId ?? ''}
                onChange={e => pickProject(i, e.target.value === '' ? null : Number(e.target.value))}>
                <option value="">Pick a project</option>
                {projects.map(c => <option key={c.id} value={c.id}>{resolveChannelName(c.meta, c.cwd, c.dirName)}</option>)}
              </select>
              <input className="field-input room-member-tag" type="text" value={r.tag} placeholder="tag" aria-label={`Member ${i + 1} tag`}
                onChange={e => update(i, { tag: e.target.value, tagAuto: false })} />
              <input className="field-input room-member-role" type="text" value={r.role} placeholder="What it does here, in one line" aria-label={`Member ${i + 1} role`}
                onChange={e => update(i, { role: e.target.value, roleAuto: false })} />
              {rows.length > 2 && (
                <button type="button" className="btn-secondary room-member-remove" aria-label={`Remove member ${i + 1}`} title="Remove"
                  onClick={() => setRows(prev => prev.filter((_, j) => j !== i))}>×</button>
              )}
            </div>
          ))}
          <button type="button" className="btn-secondary room-member-add" onClick={() => setRows(prev => [...prev, { projectId: null, tag: '', role: '' }])}>Add a member</button>
          <p className="field-note">Tags are up to 24 letters, digits or dashes. @all and @you are kept for the room itself.</p>
        </div>
        {repeated && <div className="modal-error">Each member needs its own tag.</div>}
        {error !== null && <div className="modal-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={creating}>Cancel</button>
          <button type="button" className="btn-primary" onClick={() => void submit()} disabled={!ready}>{creating ? 'Creating…' : 'Create group chat'}</button>
        </div>
      </div>
    </div>
  )
}
