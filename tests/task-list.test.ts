import { describe, it, expect } from 'vitest'
import { taskListOf } from '../src/renderer/lib'
import type { RenderItem } from '../src/shared/types'

let n = 0
const call = (name: string, input: unknown, result = '', subagent: string | null = null): RenderItem =>
  ({ kind: 'tool', uuid: `u${++n}`, toolUseId: `t${n}`, name, input, result: { text: result, isError: false }, subagentToolUseId: subagent }) as RenderItem

describe('the task list, from Claude\'s calls', () => {
  it('builds it from TaskCreate and TaskUpdate', () => {
    const items = [
      call('TaskCreate', { subject: 'Explore', activeForm: 'Exploring' }, 'Task #1 created successfully: Explore'),
      call('TaskCreate', { subject: 'Build', activeForm: 'Building' }, 'Task #2 created successfully: Build'),
      call('TaskCreate', { subject: 'Drop me' }, 'Task #3 created successfully: Drop me'),
      call('TaskUpdate', { taskId: '1', status: 'completed' }),
      call('TaskUpdate', { taskId: '2', status: 'in_progress', subject: 'Build it' }),
      call('TaskUpdate', { taskId: '3', status: 'deleted' })
    ]
    expect(taskListOf(items)).toEqual([
      { id: '1', subject: 'Explore', activeForm: 'Exploring', status: 'completed' },
      { id: '2', subject: 'Build it', activeForm: 'Building', status: 'in_progress' }
    ])
  })

  it('takes the latest TodoWrite as the whole list', () => {
    const items = [
      call('TodoWrite', { todos: [{ content: 'a', status: 'pending', activeForm: 'A-ing' }] }),
      call('TodoWrite', { todos: [{ content: 'a', status: 'completed', activeForm: 'A-ing' }, { content: 'b', status: 'pending', activeForm: 'B-ing' }] })
    ]
    expect(taskListOf(items)).toEqual([
      { id: '1', subject: 'a', activeForm: 'A-ing', status: 'completed' },
      { id: '2', subject: 'b', activeForm: 'B-ing', status: 'pending' }
    ])
  })

  it('leaves out a subagent\'s own list, and is empty with no calls', () => {
    expect(taskListOf([call('TodoWrite', { todos: [{ content: 'x', status: 'pending' }] }, '', 'agent1')])).toEqual([])
    expect(taskListOf([])).toEqual([])
  })
})
