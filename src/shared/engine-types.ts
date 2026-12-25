import type { PlanReading } from './plan-usage'
import type { ContentBlock, Usage } from './types'
import type { McpServerStatus } from './claude-info-types'

/** Typed view of one line of `claude ... --output-format stream-json` stdout.
 *  Produced by src/main/engine/events.ts's tolerant parseEvent(). This module
 *  must stay electron-free: it is imported by both main and renderer. */
/** `other` event type: `!` output has gone to Claude, as a message nobody typed. */
export type Elicitation = {
  requestId: string
  server: string
  message: string
  title: string | null
  mode: 'form' | 'url'
  url: string | null
  schema: unknown
  propertyOrder: unknown
  /** The server's id for it; system/elicitation_complete names it when the server is done. */
  elicitationId?: string
}

export type ElicitationAnswer = { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }

/** The modes the terminal's Shift+Tab goes through, in its order. */
export const PERMISSION_MODES = [
  { value: 'default', label: 'Ask first' },
  { value: 'acceptEdits', label: 'Accept edits' },
  { value: 'plan', label: 'Plan' },
  { value: 'auto', label: 'Auto' },
  { value: 'bypassPermissions', label: 'Bypass permissions' }
] as const

export const SHELL_OUTPUT_SENT = 'shell-output-sent'
/** `other` event type: nothing was sent, because the project's folder no longer exists. */
export const FOLDER_MISSING = 'folder-missing'
/** `other` event type: a message that failed on an expired sign-in was sent again once the user signed in. */
export const RESENT_AFTER_SIGN_IN = 'resent-after-sign-in'

/** How a submitted message ended before reaching Claude. `kept`: Claude reads it next turn anyway. */
export type PromptEnding = { kind: string | null; kept: boolean; reason: string | null }

export type LiveEvent =
  /** `agents` and `skills` are the names Claude Code lists at the start of each turn. */
  | { kind: 'init'; sessionId: string; cwd: string; model: string; permissionMode: string; mcpServers?: McpServerStatus[]; agents?: string[]; skills?: string[] }
  /** `apiError`: Claude Code's kind of failure, such as `authentication_failed`, on a reply it made up to report one. */
  /** `synthetic`: Claude Code wrote it in Claude's place, so no reply came from the API. */
  | { kind: 'assistant'; uuid: string; blocks: ContentBlock[]; usage?: Usage; apiError?: string; synthetic?: true }
  | { kind: 'delta'; text: string }
  /** `interrupted`: the turn stopped because the user asked it to. */
  /** `unchecked`: tools auto mode refused without being able to check them. */
  | { kind: 'result'; isError: boolean; costUsd: number; text: string; interrupted?: boolean; unchecked?: string[] }
  | { kind: 'rate_limit'; status: string; resetsAt: number | null; reading?: PlanReading }
  /** What the process is busy with outside a reply, e.g. 'compacting'; null when that ends. */
  | { kind: 'status'; status: string | null; permissionMode?: string }
  /** Tokens one reply used, once it finishes. A turn can have several replies. */
  | { kind: 'usage'; outputTokens: number }
  /** Claude's prediction of what the user will say next. */
  | { kind: 'suggestion'; text: string }
  /** What became of a message sent with a uuid: waiting in Claude Code's queue, taken
   *  into a turn, finished with, or withdrawn. */
  | { kind: 'commandLifecycle'; uuid: string; state: string }
  /** Everything running in the background now. The pool adds start times and the latest progress. */
  | { kind: 'background'; tasks: BackgroundTask[] }
  /** How one background agent is getting on. The pool folds this into `background`. */
  | { kind: 'taskProgress'; taskId: string; lastTool: string | null; tokens: number | null; doing?: string }
  /** Claude's thinking as it comes, when the process was started to send it. */
  | { kind: 'thinkingDelta'; text: string }
  /** A subagent has started; `toolUseId` is the Agent call it belongs to. */
  | { kind: 'taskStarted'; toolUseId: string; description: string; taskId?: string }
  /** Claude gave a subagent it already has something new to do. */
  | { kind: 'taskRenamed'; taskId: string; description: string }
  /** One thing a subagent did or said. */
  | { kind: 'subagentStep'; parent: string; label: string }
  /** A subagent has finished, however it finished. */
  | { kind: 'taskEnded'; toolUseId: string }
  /** Results of Claude's tool calls. Read in main (scheduled jobs), not sent to the window. */
  | { kind: 'toolResults'; results: Array<{ toolUseId: string; text: string; isError: boolean }> }
  /** A job Claude scheduled has fired; `content` is Claude Code's text for it. Read in main. */
  | { kind: 'scheduledFire'; content: string }
  /** A JSON-RPC message for a tool server hosted in this app. Handled in main, answered with mcp_response. */
  | { kind: 'mcpMessage'; requestId: string; serverName: string; message: unknown }
  /** Remote Control for this chat went on (with its claude.ai link) or off (null). Sent by main. */
  | { kind: 'remoteControl'; url: string | null }
  /** Claude Code wants a tool approved. Handled in the main process, never sent to the window. */
  | { kind: 'permissionAsked'; requestId: string; args: Record<string, unknown> }
  /** Claude Code stopped waiting for an answer it had asked for. Also handled in main. */
  | { kind: 'permissionCancelled'; requestId: string }
  /** A permission card no longer needs answering. */
  | { kind: 'permissionGone'; id: string }
  /** An MCP server needs something from the user. Claude's tool call waits for the answer. */
  | { kind: 'elicitation'; request: Elicitation }
  /** An MCP question was answered in one window, so every window drops its card. Sent by main. */
  | { kind: 'elicitationGone'; requestId: string }
  /** An MCP server finished with the question it asked (a page the user completed). */
  | { kind: 'elicitationComplete'; elicitationId: string }
  /** A call Claude Code refused without asking (system/permission_denied); `byAutoMode`: auto mode's check refused it. */
  | { kind: 'permissionDenied'; toolName: string; reason: string | null; byAutoMode: boolean }
  /** A call has waited about four seconds on auto mode's check (true), or that wait is over. */
  | { kind: 'permissionCheck'; checking: boolean }
  /** The chat's whole command list, after a skill or plugin changed it (raw, as initialize gives it). */
  | { kind: 'commandsChanged'; commands: unknown[] }
  /** An API call failed and is being retried, so a quiet chat isn't simply stuck. */
  | { kind: 'retry'; attempt: number; maxRetries: number; delayMs: number; error: string | null }
  /** A hook from the user's settings starting or finishing. */
  | { kind: 'hook'; phase: 'started' | 'finished'; name: string; hookEvent: string; outcome: string | null; output: string; exitCode?: number }
  /** A line Claude Code has for the user. `ending` is there when it ended a message before Claude saw it. */
  | { kind: 'informational'; text: string; level: string; ending?: PromptEnding }
  /** Claude Code couldn't save everything, and sends this as it exits. */
  | { kind: 'writesLost'; errorCode: string; lost: string[] }
  | { kind: 'other'; type: string }
  /** Synthesized by SessionPool (never parsed off the wire -- see pool.ts's
   *  `transport.onExit` handler) the instant a transport's process exits,
   *  for ANY reason: a clean finish that already sent its own `result`, a
   *  spawn failure (bad claudeBin), an interrupt-triggered SIGINT, or a
   *  mid-turn crash. Plan 2 review Fix 1: without this, only a `result`
   *  event ever cleared the renderer's `running` flag, so any non-result
   *  termination left the UI stuck permanently "streaming". `code` mirrors
   *  Node's child_process exit code (`null` for a signal-terminated
   *  process, e.g. SIGINT or a spawn `error`). */
  | { kind: 'exit'; code: number | null }

/** One permission request the running `claude` CLI is asking about, parked by
 *  PermissionBridge (src/main/engine/permission-bridge.ts) until the renderer
 *  answers via IPC. Deliberately NOT a LiveEvent variant: every LiveEvent is
 *  fire-and-forget, but a PermissionRequest needs a reply routed back through
 *  `PermissionBridge.resolve()` before the CLI's tool call can proceed --
 *  Plan 2 Task 6 streams it on its own `engine:permission` channel instead.
 *  `tool`/`input` mirror the MCP tool-call's `tool_name`/`input` fields (see
 *  the permission-prompt contract captured from a live CLI run -- that
 *  request shape is UNDOCUMENTED upstream, so `toolUseId` stays optional). */
export type PermissionRequest = {
  id: string
  tool: string
  input: unknown
  sessionKey: string
  toolUseId?: string
  /** What Claude Code says about this request, shown on the card. */
  title?: string
  description?: string
  /** Why it's asking: a matched rule, a path outside the project, a hook. */
  reason?: string
  /** Claude Code's name for that reason: `workingDir` is a path outside the project. */
  reasonType?: string
  blockedPath?: string
  /** What "don't ask again" would change, exactly as Claude Code offers it. */
  suggestions?: PermissionSuggestion[]
  /** Claude Code's suppress_always_allow_rule: this ask must not offer a lasting rule. */
  noAlwaysAllow?: boolean
  /** Set when a subagent, not the main chat, is the one asking. */
  agentId?: string
}

export type PermissionSuggestion = {
  type: string
  rules?: Array<{ toolName?: string; ruleContent?: string }>
  behavior?: string
  destination?: string
  mode?: string
  directories?: string[]
}

/** The renderer's answer to a parked PermissionRequest. Mirrors the
 *  DOCUMENTED MCP tool-result contract exactly (same file as above): allow
 *  always carries `updatedInput`, defaulted to the original input by
 *  `buildPermissionResult` when the user didn't edit it (required since some
 *  CLI versions reject an allow without it); deny always carries a
 *  human-readable `message` that the CLI surfaces back to Claude.
 *  `allow_always` is NOT a decision here -- it's the app's job to also derive
 *  a persisted-rule string (`allowAlwaysRule`) alongside an ordinary `allow`. */
export type PermissionDecision = { behavior: 'allow'; updatedInput?: unknown; updatedPermissions?: PermissionSuggestion[] } | { behavior: 'deny'; message: string }

/** One live engine process for the pool HUD (engine:list). `sessionKey` is the
 *  session file path (the renderer maps it to a chat name); `state` is derived
 *  best-effort from recency + the renderer's own permission state:
 *  'spawning' (no pid yet), 'streaming' (recent activity), 'idle' (quiet). The
 *  renderer promotes a session with a pending permission request to 'blocked'. */
/** A command or agent still working after Claude's turn moved on. Claude Code picks
 *  the chat back up by itself when one finishes. */
export type BackgroundTask = {
  id: string
  /** Claude Code's task type, e.g. local_bash or local_agent. */
  type: string
  description: string
  /** Subagent type, for an agent. */
  agent: string | null
  startedAt: number
  lastTool: string | null
  tokens: number | null
  /** The step it's on, in Claude Code's words. */
  doing?: string
  /** When it last did something new. */
  activeAt?: number
  /** Housekeeping Claude Code says isn't activity: not counted as work going on. */
  ambient?: boolean
  /** Runs outside this process: shown as running, but the chat needn't stay up for it. */
  offHost?: boolean
  /** A job Claude scheduled (type 'scheduled'): when it runs next, if known. */
  schedule?: { recurring: boolean; nextRun: number | null }
}

/** The running turn as the engine pool sees it. */
export type TurnInfo = { startedAt: number; tokens: number; lastActivity: number }

export type EngineSnapshot = {
  sessionKey: string
  pid: number | null
  model: string | null
  effort: string | null
  startedAt: number
  lastActivity: number
  /** A turn is running now. False for a process kept loaded between turns. */
  busy: boolean
  /** Background tasks this process is still running. */
  background: number
}

/** A live `claude` process OUTSIDE Delegatto (typically a terminal) holding a
 *  chat open, from its `~/.claude/sessions/<pid>.json` lock. While present the
 *  chat is read-only in Delegatto: a second writer would fork the transcript. */
/** A chat a live `claude` process has under Remote Control (`/rc` or
 *  `--remote-control`): drivable from claude.ai / the Claude app. Detected from
 *  `bridgeSessionId` in its ~/.claude/sessions/<pid>.json lock. */
export type RemoteSession = { sessionPk: number; projectId: number }

/** A chat some live `claude` process, Delegatto's or a terminal's, is working in or has stopped
 *  in to ask something. From `status` in its lock. */
export type ActiveChat = { sessionPk: number; projectId: number; state: 'working' | 'waiting' }

export type ExternalLock = {
  pid: number
  /** 'cli' = an interactive terminal; 'sdk-cli' = another headless/SDK host. */
  entrypoint: string | null
  /** The CLI's own 'busy' | 'idle' status, when it reports one. */
  status: string | null
}
