/** "Hand work to subagents": Claude passes work to background agents and keeps the chat free to
 *  talk in. Told through hooks rather than the system prompt, which Claude Code records once
 *  per chat: a chat that already exists would go on without it. */

const PROMPT = 'delegatto-delegate-prompt'
const AGENT = 'delegatto-delegate-agent'

/** How many messages go by before the whole note is given again. In between, a line does. */
const REPEAT_EVERY = 10

const LOGS = 'agent-logs/<short-name>.md in the project folder, unless the project already has a place for agent logs'

export const DELEGATE_NOTE = `The user turned on "Hand work to subagents" in Delegatto, so this chat stays free for them to talk in. A note like this comes with each of their messages while it's on; a message without one means it's off again.
- In this chat, only talk, answer from what you know, and do a quick lookup or two. Everything else goes to a background subagent (run_in_background: true, always), however small it looks: changing files, running builds, tests or scripts, anything that waits, and research. Don't wait for it or poll it: say in a sentence what you started, and end your turn.
- For more work on something an agent already knows, message that agent (SendMessage, with a short summary of the new job) rather than starting another. Run separate jobs side by side, but never let two agents change the same files at once.
- Have each agent keep its log at ${LOGS}, and make everything it launches write its output and progress to a log file too, so you can see inside the work without the agent. If you make the agent-logs folder, put a .gitignore containing * in it.
- For the state of any work, look for yourself: read the end of those logs, how long ago they were last written, and whether the process is still alive. Say which step it's on, how far along, and whether it's moving, hung or crashed, with the error. "The agent is still running" is never the answer. Never leave something hung or crashed as it is: stop it (TaskStop for an agent, and any process it left), then start again from where it got to, or tell the user what's wrong.
- When an agent finishes, check what it says it did, then tell the user the result.
- Ask the user yourself about anything that needs their decision or permission, before an agent does it.
If you are a subagent or a fork, this isn't for you: do the work yourself, and keep the log.`

export const DELEGATE_REMINDER = '"Hand work to subagents" is still on: anything that changes files, runs or waits goes to a background subagent, and everything it launches logs its progress. For the state of work, check the logs and processes yourself.'

export const AGENT_NOTE = `Others check on this work from outside while you're busy or stuck, by reading files. So unless you can't write files, make everything you do visible in logs:
- Keep your own log from the start, at the path you were given or else ${LOGS}: a line with the time before and after each step, with what you're running, what you found, what failed and what's next. Name the log file and process ID of anything you launch. End it with the result.
- Anything you launch that takes more than a few seconds (a build, test run, download, app, server) sends all its output, errors included, to its own log file beside yours, as it happens and not held back until the end (python -u, for example).
- Write your scripts to log as they go: a timed line at the start of each step or item with how far along it is (12 of 40), a line at least every 30 seconds during a long wait, any error in full, and the exit code or result as the last line, even when it crashes.
- Give anything that could hang a time limit, and log when it's reached. Run long things in the background and check their log, rather than waiting blind. If something hangs or keeps failing the same way, stop it and report that instead of waiting on or repeating it.
- Before you finish, stop whatever you launched that isn't meant to stay running, and log that you did.
The logs alone should tell working, hung, crashed and finished apart.`

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export class DelegateGuide {
  /** Always asked for, so turning the option on or off reaches a chat that's already running. */
  readonly hooks = {
    UserPromptSubmit: [{ hookCallbackIds: [PROMPT] }],
    SubagentStart: [{ hookCallbackIds: [AGENT] }]
  }
  private sinceNote = REPEAT_EVERY

  constructor(private readonly wanted: () => boolean) {}

  /** The answer to a hook callback, or null when it isn't one of these. */
  answer(callbackId: unknown, input: unknown): object | null {
    if (callbackId !== PROMPT && callbackId !== AGENT) return null
    if (!this.wanted()) { this.sinceNote = REPEAT_EVERY; return {} }
    if (callbackId === AGENT) return { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: AGENT_NOTE } }
    // An agent reporting back isn't the user asking for something.
    const prompt = isObj(input) && typeof input.prompt === 'string' ? input.prompt.trimStart() : ''
    if (prompt.startsWith('<task-notification>')) return {}
    const whole = this.sinceNote >= REPEAT_EVERY
    this.sinceNote = whole ? 1 : this.sinceNote + 1
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: whole ? DELEGATE_NOTE : DELEGATE_REMINDER } }
  }
}
