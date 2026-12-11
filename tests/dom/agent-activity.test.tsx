// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { AgentActivity } from '../../src/renderer/components/WorkingLine'
import type { BackgroundTask } from '../../src/shared/engine-types'
import type { AgentRun } from '../../src/shared/subagent-activity'

const noop = (): void => {}
const task = (id: string, over: Partial<BackgroundTask> = {}): BackgroundTask => ({ id, type: 'local_bash', description: `job ${id}`, agent: null, startedAt: Date.now(), lastTool: null, tokens: null, ...over })
const run = (id: string): AgentRun => ({ toolUseId: id, description: `agent ${id}`, steps: ['Read a file'] })

const view = (runs: AgentRun[], tasks: BackgroundTask[], running = true) =>
  render(<AgentActivity runs={runs} tasks={tasks} running={running} onView={noop} onStop={noop} onShowOutput={noop} />)

describe('the subagent and background task block under a chat', () => {
  it('offers no collapse toggle with only two things going', () => {
    const { container } = view([run('a')], [task('1')])
    expect(container.querySelector('.agent-activity-toggle')).toBeNull()
    expect(container.querySelectorAll('.subagent-live')).toHaveLength(1)
    expect(container.querySelectorAll('.background-task')).toHaveLength(1)
  })

  it('offers a toggle at three, counting subagents and tasks together, and collapsing hides every row', () => {
    const { container } = view([run('a')], [task('1'), task('2')])
    const toggle = container.querySelector('.agent-activity-toggle') as HTMLButtonElement
    expect(toggle).not.toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('3 running')
    expect(container.querySelectorAll('.subagent-live')).toHaveLength(0)
    expect(container.querySelectorAll('.background-task')).toHaveLength(0)
    fireEvent.click(toggle)
    expect(container.querySelectorAll('.subagent-live')).toHaveLength(1)
    expect(container.querySelectorAll('.background-task')).toHaveLength(2)
  })

  it('keeps the "Waiting on" line when collapsed, so a finished turn still says what it waits for', () => {
    const { container } = view([], [task('1'), task('2'), task('3')], false)
    fireEvent.click(container.querySelector('.agent-activity-toggle')!)
    expect(container.textContent).toContain('Waiting on 3 background tasks')
    expect(container.querySelectorAll('.background-task')).toHaveLength(0)
  })

  it('does not count housekeeping Claude Code marks ambient', () => {
    const { container } = view([], [task('1'), task('2'), task('3', { ambient: true })])
    expect(container.querySelector('.agent-activity-toggle')).toBeNull()
  })

  it('shows everything again once fewer than three remain', () => {
    const { container, rerender } = view([run('a')], [task('1'), task('2')])
    fireEvent.click(container.querySelector('.agent-activity-toggle')!)
    rerender(<AgentActivity runs={[run('a')]} tasks={[task('1')]} running onView={noop} onStop={noop} onShowOutput={noop} />)
    expect(container.querySelector('.agent-activity-toggle')).toBeNull()
    expect(container.querySelectorAll('.subagent-live')).toHaveLength(1)
    expect(container.querySelectorAll('.background-task')).toHaveLength(1)
  })
})
