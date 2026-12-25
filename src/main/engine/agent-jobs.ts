import type { BackgroundTask, LiveEvent } from '../../shared/engine-types'

const MAX_LABEL = 90

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** What a message to a subagent asks for, in one line: Claude's own summary of it, or its first line. */
function jobOf(input: Record<string, unknown>): string | null {
  for (const text of [input.summary, input.message]) {
    if (typeof text !== 'string') continue
    const line = text.trim().split(/\r?\n/)[0]!.trim()
    if (line.length > 0) return line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL - 1)}…` : line
  }
  return null
}

/** What each subagent was last asked to do. Claude keeps handing new jobs to an agent it
 *  already has, and Claude Code goes on describing that agent by its very first one. */
export class AgentJobs {
  /** The latest job, by agent id. */
  private readonly jobs = new Map<string, string>()
  /** Agent ids by the name Claude gave them, which its messages can use instead. */
  private readonly ids = new Map<string, string>()
  /** Agent and SendMessage calls no agent has started for yet. */
  private readonly calls = new Map<string, { name: string | null; job: string | null }>()

  /** Claude's tool calls, from one of its messages. Returns the agents given a new job. */
  onToolUse(blocks: readonly unknown[]): Array<{ taskId: string; description: string }> {
    const renamed: Array<{ taskId: string; description: string }> = []
    for (const b of blocks) {
      if (!isObj(b) || b.type !== 'tool_use' || typeof b.id !== 'string' || !isObj(b.input)) continue
      if (b.name === 'Agent' || b.name === 'Task') {
        this.calls.set(b.id, { name: typeof b.input.name === 'string' ? b.input.name : null, job: null })
      }
      if (b.name !== 'SendMessage' || typeof b.input.to !== 'string') continue
      const job = jobOf(b.input)
      if (job === null) continue
      const to = b.input.to
      this.calls.set(b.id, { name: to, job })
      const taskId = this.ids.get(to) ?? to
      this.jobs.set(taskId, job)
      renamed.push({ taskId, description: job })
    }
    return renamed
  }

  /** An agent started, or was woken by a message: the same event, saying what it's for now. */
  onStarted(ev: Extract<LiveEvent, { kind: 'taskStarted' }>): Extract<LiveEvent, { kind: 'taskStarted' }> {
    if (ev.taskId === undefined) return ev
    const call = this.calls.get(ev.toolUseId)
    this.calls.delete(ev.toolUseId)
    if (call !== undefined && call.name !== null) this.ids.set(call.name, ev.taskId)
    if (call !== undefined && call.job !== null) this.jobs.set(ev.taskId, call.job)
    const job = this.jobs.get(ev.taskId)
    return job === undefined ? ev : { ...ev, description: job }
  }

  label(task: BackgroundTask): BackgroundTask {
    const job = task.type === 'local_agent' ? this.jobs.get(task.id) : undefined
    return job === undefined ? task : { ...task, description: job }
  }
}
