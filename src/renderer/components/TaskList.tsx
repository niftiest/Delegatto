import { useEffect, useState } from 'react'
import type { TaskEntry } from '../lib'

const MARK: Record<TaskEntry['status'], string> = { pending: '☐', in_progress: '◐', completed: '☑' }

/** Claude's task list above the message box, as the terminal shows it (Ctrl+T there, and here,
 *  folds it). It goes once every task is done. */
export function TaskList({ tasks }: { tasks: TaskEntry[] }) {
  const [folded, setFolded] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== 't') return
      e.preventDefault()
      setFolded(f => !f)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  if (tasks.length === 0 || tasks.every(t => t.status === 'completed')) return null
  const done = tasks.filter(t => t.status === 'completed').length
  const current = tasks.find(t => t.status === 'in_progress')
  return (
    <div className="task-list" role="status">
      <button type="button" className="agent-activity-toggle" aria-expanded={!folded} onClick={() => setFolded(f => !f)}
        title={folded ? 'Show the task list (Ctrl+T)' : 'Hide the task list (Ctrl+T)'}>
        <span className="agent-activity-chevron" aria-hidden="true">{folded ? '▸' : '▾'}</span>
        Tasks <span className="working-details">({done} of {tasks.length} done{folded && current !== undefined ? ` · ${current.activeForm ?? current.subject}` : ''})</span>
      </button>
      {!folded && (
        <ul className="task-list-rows">
          {tasks.map(t => (
            <li key={t.id} className={`task-row ${t.status}`}>
              <span className="task-mark" aria-hidden="true">{MARK[t.status]}</span>
              <span className="task-subject">{t.status === 'in_progress' ? t.activeForm ?? t.subject : t.subject}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
