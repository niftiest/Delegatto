// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { TaskList } from '../../src/renderer/components/TaskList'

const tasks = [
  { id: '1', subject: 'Explore', activeForm: 'Exploring', status: 'completed' as const },
  { id: '2', subject: 'Build', activeForm: 'Building', status: 'in_progress' as const },
  { id: '3', subject: 'Test', activeForm: null, status: 'pending' as const }
]

describe('the task list above the message box', () => {
  it('lists the tasks, naming the one in progress by what it is doing', () => {
    const { container } = render(<TaskList tasks={tasks} />)
    expect([...container.querySelectorAll('.task-subject')].map(e => e.textContent)).toEqual(['Explore', 'Building', 'Test'])
    expect(container.textContent).toContain('1 of 3 done')
  })

  it('folds with Ctrl+T', () => {
    const { container } = render(<TaskList tasks={tasks} />)
    fireEvent.keyDown(window, { key: 't', ctrlKey: true })
    expect(container.querySelector('.task-list-rows')).toBeNull()
    expect(container.textContent).toContain('Building')
  })

  it('goes once every task is done', () => {
    const { container } = render(<TaskList tasks={tasks.map(t => ({ ...t, status: 'completed' as const }))} />)
    expect(container.firstChild).toBeNull()
  })
})
