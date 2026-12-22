import { useState } from 'react'
import { api } from '../api'

/** A repo name from a folder's name: "My Orchard!" → "My-Orchard". */
export function repoNameFrom(cwd: string): string {
  const folder = cwd.split(/[\\/]+/).filter(p => p.length > 0).pop() ?? ''
  return folder.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 100)
}

/** The README: none asked for, Claude writes it, the user's text is in place, or it's their text and
 *  the folder already had one. */
export type Readme = null | 'claude' | 'written' | { kept: string }

/** What the project's chat is told once its repo exists. Claude does the sorting out, and the
 *  user has the last word before anything leaves the PC. */
export function newRepoMessage(repo: string, isPrivate: boolean, readme: Readme = null): string {
  const about = readme === null ? null
    : readme === 'claude' ? 'Write a README.md for the project from what you know of it and what\'s in the folder: what it is, how to set it up and how to use it. If there\'s one already, improve it. Don\'t make anything up.'
      : readme === 'written' ? 'The folder has a README.md I wrote. Include it as it is.'
        : `I wrote this for the README, but the folder already has one, so nothing was changed. Suggest how to combine them, and ask me before you change it:\n\n${readme.kept}\n`
  const steps = [
    'Look through the whole folder, and write or fix .gitignore so nothing unneeded or unsafe goes in: passwords, keys and .env files, personal data, builds and anything an install recreates, logs, caches, and big files (GitHub refuses any over 100 MB).',
    ...(about === null ? [] : [about]),
    'Check what would be committed with git status before adding it, and look inside those files for secrets too.' + (isPrivate ? '' : ' The repo is public, so anyone can read what goes in.'),
    'Commit it here, on this PC only.',
    'Tell me what went in, what you left out and why, the total size, and anything you weren\'t sure about.'
  ]
  return [
    `I just made a ${isPrivate ? 'private' : 'public'} GitHub repo for this project, ${repo}, and linked this folder to it. Nothing is committed or pushed yet. Please get the first commit ready:`,
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    'Don\'t push until I say it\'s OK.'
  ].join('\n')
}

/** What the chat is told when another PC made the repo and the folder here already has files. */
export function getRepoMessage(repo: string, folder: string): string {
  return [
    `This project now has a GitHub repo, ${repo}, made on my other PC. ${folder} on this PC isn't linked to it and already has files in it.`,
    '',
    'Compare the two without changing anything here: what\'s only in the repo, only here, or different. Then ask me where I want it, in this folder or a new one, and what to do with the files that differ. Don\'t overwrite or delete anything here until I answer.'
  ].join('\n')
}

/** Makes a GitHub repo for a project that has none. */
export function CreateRepoDialog({ cwd, onClose, onCreated }: { cwd: string; onClose: () => void; /** `message`: what to tell the project's chat. */ onCreated: (message: string) => void }) {
  const [name, setName] = useState(() => repoNameFrom(cwd))
  const [isPrivate, setPrivate] = useState(true)
  const [addReadme, setAddReadme] = useState(false)
  const [readme, setReadme] = useState('')
  const [byClaude, setByClaude] = useState(false)
  const own = addReadme && !byClaude
  const ready = name.trim() !== '' && (!own || readme.trim() !== '')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create(): Promise<void> {
    if (working || !ready) return
    setWorking(true)
    setError(null)
    try {
      const r = await api.githubCreate({ cwd, name: name.trim(), isPrivate, ...(own ? { readme } : {}) })
      if (r.ok) {
        onCreated(newRepoMessage(r.repo, isPrivate, !addReadme ? null : byClaude ? 'claude' : r.readme === 'kept' ? { kept: readme } : 'written'))
        return
      }
      setError(r.error)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setWorking(false)
  }

  return (
    <div className="modal-overlay" role="presentation" onClick={() => { if (!working) onClose() }}>
      <form className="modal sync-dialog" role="dialog" aria-modal="true" aria-label="Set up a GitHub repo" onClick={e => e.stopPropagation()}
        onSubmit={e => { e.preventDefault(); void create() }}>
        <h2 className="modal-title">Set up a GitHub repo</h2>
        <p className="settings-note">{cwd} isn’t in a repo, so sync brings its chats to your other PCs but not its files. With one, the files get there too.</p>
        <label className="field">
          <span className="field-label">Name</span>
          <input className="field-input" type="text" aria-label="Name" value={name} autoFocus spellCheck={false} onChange={e => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Who can see it</span>
          <select className="field-input" aria-label="Who can see it" value={isPrivate ? 'private' : 'public'} onChange={e => setPrivate(e.target.value === 'private')}>
            <option value="private">Private: only you</option>
            <option value="public">Public: anyone</option>
          </select>
        </label>
        <label className="repo-check"><input type="checkbox" checked={addReadme} onChange={e => setAddReadme(e.target.checked)} /> Add a README</label>
        {addReadme && (
          <>
            <textarea className="field-input repo-readme" aria-label="README text" rows={7} value={readme} disabled={byClaude} spellCheck
              placeholder={byClaude ? 'Claude will write it from what’s in the project.' : `# ${name || 'My project'}\n\nWhat it is and how to use it.`} onChange={e => setReadme(e.target.value)} />
            <label className="repo-check"><input type="checkbox" checked={byClaude} onChange={e => setByClaude(e.target.checked)} /> Ask Claude to write one instead</label>
          </>
        )}
        <p className="settings-note">Then Claude checks the folder for anything that shouldn’t go in, commits it on this PC and asks you before pushing.</p>
        {error !== null && <div className="modal-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" disabled={working} onClick={onClose}>Not now</button>
          <button type="submit" className="btn-primary" disabled={working || !ready}>{working ? 'Creating…' : 'Create repo'}</button>
        </div>
      </form>
    </div>
  )
}
