import type { SideChat } from './side-chat'
import type { PlanUsage } from './plan-usage'
import type { EnvResult } from './env-types'
import type { AuditReport, AuditRow, AuditRuns } from './audit-types'
import type { RoomMemberView, RoomPost, RoomPostHit, RoomSummary } from './rooms'
import type { GithubRepoList, GithubStatus, CreateRepoOptions, CreateRepoOutcome, PrepareRepoOutcome } from './github-types'
import type { FolderTrust, ShellRun } from './shell-run-types'
import type { MemoryFile, MemoryFileContent, MemorySaveResult } from './project-memory-types'
import type { ProjectSettings, ContextUsage } from './project-options'
import type { ClaudeInfoResult, McpCheckResult, McpServerStatus, SkillState, SkillStateInfo } from './claude-info-types'
import type { SessionSummary } from './types'
import type { ChromeState, ExportChatResult, HookEntry, HookScope, HooksListing, PanelResult, PluginActionResult, PluginsState, WorkspaceDiff } from './command-panels-types'
import type { ClaudeUpdateState, RemoteChat } from './remote-chats'
import type { Design } from './designs'
import type { PageLook } from './claude-page-fit'
import type { Elicitation, ElicitationAnswer, LiveEvent, PermissionRequest, PermissionDecision, EngineSnapshot, ExternalLock, RemoteSession, ActiveChat, TurnInfo, BackgroundTask } from './engine-types'
export type { EngineSnapshot, ExternalLock, RemoteSession, ActiveChat } from './engine-types'
// Type-only import: StreamedRow's home module reads real files (node:fs), but
// importing just its *type* here is erased at compile time -- the same
// pattern shared/types.ts already uses for ContentBlock/Usage from
// ../main/jsonl/rows. No runtime code (and no electron) crosses into this
// module, which the renderer also imports.
import type { StreamedRow } from '../main/jsonl/stream'
import type { LoginState } from './login-types'

/** Channel names for the write-path engine IPC surface (Plan 2 Task 6).
 *  `send`/`interrupt`/`resolvePermission` are fire-and-forget commands
 *  (renderer -> main, no reply expected -- `ipcRenderer.send` /
 *  `ipcMain.on`); `event`/`rows`/`permission` are broadcasts the main process
 *  pushes to the renderer (`webContents.send` / `ipcRenderer.on`), same shape
 *  as Plan 1's `indexProgress` channel. */
export type PinnedMessage = { sessionPk: number; uuid: string; seq: number; role: string; ts: string | null; text: string | null; chatTitle: string | null; pinnedAt: number }
export type RewindMode = 'both' | 'conversation' | 'code'
export type RewindPoint = { uuid: string; text: string; ts: string | null }
export type RewindCheck = { canRewind: boolean; error: string | null; files: string[]; insertions: number; deletions: number }

export const ENGINE_IPC = {
  send: 'engine:send',
  interrupt: 'engine:interrupt',
  resolvePermission: 'engine:resolvePermission',
  setSessionOverrides: 'engine:setSessionOverrides',
  newChat: 'engine:newChat',
  listEngines: 'engine:list',
  /** invoke: what's known of the account's plan and how much of it is used. */
  planUsage: 'engine:planUsage',
  listRooms: 'rooms:list',
  createRoom: 'rooms:create',
  roomMembers: 'rooms:members',
  addRoomMember: 'rooms:addMember',
  removeRoomMember: 'rooms:removeMember',
  roomPosts: 'rooms:posts',
  postToRoom: 'rooms:post',
  pauseRoom: 'rooms:pause',
  resumeRoom: 'rooms:resume',
  roomChanged: 'rooms:changed',
  setRemoteControl: 'engine:setRemoteControl',
  sendNow: 'engine:sendNow',
  resume: 'engine:resume',
  clearProjectModels: 'engine:clearProjectModels',
  remoteControlUrl: 'engine:remoteControlUrl',
  deleteRoom: 'rooms:delete',
  searchRooms: 'rooms:search',
  /** push: the same, when it changes. */
  planUsageChanged: 'engine:planUsageChanged',
  /** Settings > Audits: the prompt audits and their fixes, which run outside any chat. */
  auditRows: 'engine:auditRows',
  auditRuns: 'engine:auditRuns',
  auditStart: 'engine:auditStart',
  auditStop: 'engine:auditStop',
  auditReport: 'engine:auditReport',
  auditFix: 'engine:auditFix',
  auditUndo: 'engine:auditUndo',
  auditsChanged: 'engine:auditsChanged',
  /** Settings > Environment variables, and the + beside the message box. */
  envList: 'engine:envList',
  envReveal: 'engine:envReveal',
  envNameOf: 'engine:envNameOf',
  envSet: 'engine:envSet',
  envRemove: 'engine:envRemove',
  killEngine: 'engine:kill',
  pickDirectory: 'dialog:pickDirectory',
  event: 'engine:event',
  rows: 'engine:rows',
  permission: 'engine:permission',
  indexed: 'engine:indexed',
  isSessionLive: 'engine:isSessionLive',
  turnInfo: 'engine:turnInfo',
  backgroundTasks: 'engine:backgroundTasks',
  withdrawQueued: 'engine:withdrawQueued',
  rewindUnanswered: 'engine:rewindUnanswered',
  rewindPoints: 'engine:rewindPoints',
  rewindCheck: 'engine:rewindCheck',
  rewindTo: 'engine:rewindTo',
  taskOutput: 'engine:taskOutput',
  pinMessage: 'engine:pinMessage',
  unpinMessage: 'engine:unpinMessage',
  listPins: 'engine:listPins',
  stopTask: 'engine:stopTask',
  answerElicitation: 'engine:answerElicitation',
  // What's still waiting on an answer, for a window opened after it was asked.
  pendingPermissions: 'engine:pendingPermissions',
  pendingQuestions: 'engine:pendingQuestions',
  chatMode: 'engine:chatMode',
  promptHistory: 'engine:promptHistory',
  claudeFound: 'engine:claudeFound',
  keepInHistory: 'engine:keepInHistory',
  indexNow: 'engine:indexNow',
  renameChat: 'engine:renameChat',
  forkChat: 'engine:forkChat',
  sideChat: 'engine:sideChat',
  sideAsk: 'engine:sideAsk',
  sideStop: 'engine:sideStop',
  sideDrop: 'engine:sideDrop',
  sideClose: 'engine:sideClose',
  /** broadcast: this chat's side chat changed. */
  sideChatChanged: 'engine:sideChatChanged',
  setChatMode: 'engine:setChatMode',
  /** invoke: the chat's current external lock (a terminal holding it), or null. */
  getLock: 'engine:getLock',
  /** invoke: open the chat in a real Claude Code terminal (claude --resume). */
  openInTerminal: 'engine:openInTerminal',
  /** invoke: /clear -- open a new chat in the same folder with the same settings. */
  clearChat: 'engine:clearChat',
  /** invoke: what Claude Code has available for a folder (commands, skills). */
  claudeInfo: 'engine:claudeInfo',
  skillStates: 'engine:skillStates',
  setSkillState: 'engine:setSkillState',
  /** invoke: how this chat's running process sees its MCP servers, or null. */
  mcpStatus: 'engine:mcpStatus',
  /** invoke: reconnect one MCP server in this chat's running process. */
  mcpReconnect: 'engine:mcpReconnect',
  mcpToggle: 'engine:mcpToggle',
  /** invoke: /chrome -- the Claude extension's connection, bringing it back, and choosing a browser. */
  chromeState: 'engine:chromeState',
  chromeReconnect: 'engine:chromeReconnect',
  chromeSelect: 'engine:chromeSelect',
  chromePermissions: 'engine:chromePermissions',
  /** invoke: /hooks -- the hooks Claude Code has for this chat, and adding or removing one. */
  hooksListing: 'engine:hooksListing',
  addHook: 'engine:addHook',
  removeHook: 'engine:removeHook',
  /** invoke: /diff -- what has changed in the chat's folder. */
  workspaceDiff: 'engine:workspaceDiff',
  /** invoke: /export -- the chat as text, saved to a file or handed back. */
  exportChat: 'engine:exportChat',
  /** invoke: /plugin -- installed and available plugins, and running `claude plugin ...`. */
  pluginsList: 'engine:pluginsList',
  pluginAction: 'engine:pluginAction',
  /** invoke: the account's Remote Control chats on other PCs; and forgetting claude.ai's sign-in. */
  remoteChats: 'engine:remoteChats',
  /** invoke: the designs and pages on the user's claude.ai account. */
  designs: 'engine:designs',
  /** invoke: the designs Claude made in a project's chats. */
  projectDesigns: 'engine:projectDesigns',
  claudeWebSignOut: 'engine:claudeWebSignOut',
  claudeDesignTidy: 'engine:claudeDesignTidy',
  claudePageLook: 'engine:claudePageLook',
  /** invoke: `claude update`. */
  claudeUpdate: 'engine:claudeUpdate',
  /** main→renderer push: how far `claude update` is. */
  claudeUpdateState: 'engine:claudeUpdateState',
  /** invoke: start a folder's MCP servers in a brief process and report on them. */
  mcpCheck: 'engine:mcpCheck',
  /** invoke: open `claude mcp login` in a terminal. */
  mcpLogin: 'engine:mcpLogin',
  /** invoke: end the idle terminal holding a chat, so Delegatto can use it. */
  hijackChat: 'engine:hijackChat',
  showProjectFolder: 'engine:showProjectFolder',
  memoryList: 'engine:memoryList',
  memoryRead: 'engine:memoryRead',
  memorySave: 'engine:memorySave',
  /** invoke: how full this chat's context is, from its running process. */
  contextUsage: 'engine:contextUsage',
  projectInstructions: 'engine:projectInstructions',
  /** Signing in to Claude Code from the app: state, start, a pasted code, cancel; and its changes. */
  loginState: 'engine:loginState',
  loginStart: 'engine:loginStart',
  loginSubmitCode: 'engine:loginSubmitCode',
  loginCancel: 'engine:loginCancel',
  loginChanged: 'engine:loginChanged',
  getProjectSettings: 'engine:getProjectSettings',
  /** invoke: the settings saved for a folder, for the New Chat dialog. */
  folderSettings: 'engine:folderSettings',
  setProjectSettings: 'engine:setProjectSettings',
  addProjectDir: 'engine:addProjectDir',
  /** invoke: run a `!` command in the chat's folder. */
  shellRun: 'engine:shellRun',
  shellStop: 'engine:shellStop',
  shellDismiss: 'engine:shellDismiss',
  shellList: 'engine:shellList',
  /** broadcast: (sessionPk, ShellRun[]) whenever a chat's `!` commands change. */
  shellChanged: 'engine:shellChanged',
  /** invoke: whether a new chat may start in a folder without asking. */
  folderTrust: 'engine:folderTrust',
  trustFolder: 'engine:trustFolder',
  /** invoke: is the GitHub CLI installed and signed in. */
  githubStatus: 'engine:githubStatus',
  /** invoke: the user's repos that have no project yet. */
  githubRepos: 'engine:githubRepos',
  /** invoke: clone or pull a repo, ready for a new chat there. */
  githubPrepare: 'engine:githubPrepare',
  githubCreate: 'engine:githubCreate',
  /** broadcast: (sessionPk, ExternalLock | null) whenever a chat's lock changes. */
  lockChanged: 'engine:lockChanged',
  /** invoke: every chat currently under Remote Control. */
  listRemote: 'engine:listRemote',
  /** broadcast: (RemoteSession[]) whenever that set changes. */
  remoteChanged: 'engine:remoteChanged',
  listActive: 'engine:listActive',
  /** broadcast: (ActiveChat[]) whenever that set changes. */
  activeChanged: 'engine:activeChanged'
} as const

export type EngineImageInput = { mediaType: string; dataBase64: string }

/** Everything a New-Chat dialog (Plan 2 Task 8) submits to create a fresh
 *  chat: a working directory (required), whether to run with
 *  `--dangerously-skip-permissions`, and optional model/effort/name. The
 *  canonical definition lives here (the IPC boundary both the renderer's
 *  dialog and the main process's `startNewChat` cross) -- `src/renderer/
 *  lib.ts` re-exports it via a type-only import so `resolveNewProjectOptions`
 *  never has to duplicate the shape. */
export type NewProjectOptions = {
  cwd: string
  skipPermissions: boolean
  model?: string
  effort?: string
  name?: string
}

/** Result of `engine:newChat`: either the new session's catalog identity
 *  (sessionPk to address it by, plus its durable session_id/uuid), or a
 *  reason it couldn't be created -- e.g. the chosen cwd doesn't exist on
 *  disk. Never throws across the IPC boundary; the dialog surfaces `error`
 *  to the user instead. */
export type NewChatOutcome =
  | { ok: true; sessionPk: number; sessionId: string }
  | { ok: false; error: string }

export type ClearChatOutcome =
  | { ok: true; cwd: string; sessionId: string; unchanged: boolean }
  | { ok: false; error: string }

export type EngineApi = {
  /** /clear: leaves this chat in the history and opens a new one in its folder
   *  with the same settings. `unchanged` when this chat has no messages yet. */
  /** `name`: the new chat's title (/clear <name>). */
  clearChat(sessionPk: number, name?: string | null): Promise<ClearChatOutcome>
  /** What Claude Code offers for a folder (null: the home folder). Starts a brief
   *  process the first time, then caches; uses no tokens. */
  claudeInfo(cwd: string | null, refresh?: boolean): Promise<ClaudeInfoResult>
  /** Each skill's state in a project (/skills), from Claude Code. */
  skillStates(cwd: string): Promise<PanelResult<SkillStateInfo[]>>
  /** Sets a skill's state in the project's local settings, through Claude Code's own writer. */
  setSkillState(cwd: string, name: string, state: SkillState): Promise<{ ok: true } | { ok: false; error: string }>
  /** Null when the chat has no process running. */
  /** `wake`: start the chat's process first if it has none (the /mcp command). */
  mcpStatus(sessionPk: number, wake?: boolean): Promise<McpServerStatus[] | null>
  mcpReconnect(sessionPk: number, name: string): Promise<McpCheckResult>
  /** Turns a server off or on in this chat. Claude Code remembers it, as `/mcp disable` does. */
  mcpToggle(sessionPk: number, name: string, enabled: boolean): Promise<McpCheckResult>
  chromeState(sessionPk: number): Promise<PanelResult<ChromeState>>
  chromeReconnect(sessionPk: number): Promise<PanelResult<ChromeState>>
  chromeSelect(sessionPk: number, deviceId: string): Promise<PanelResult<ChromeState>>
  /** Opens the extension's own page of the sites Claude may use. */
  chromePermissions(sessionPk: number): Promise<PanelResult<null>>
  /** The chat's own process answers if it has one, otherwise a brief one in its folder. */
  hooksListing(sessionPk: number): Promise<PanelResult<HooksListing>>
  addHook(sessionPk: number, scope: HookScope, hook: { event: string; matcher: string | null; command: string; timeout?: number; shell?: 'powershell' }): Promise<PanelResult<HooksListing>>
  /** Asks first, in the app's own dialog. */
  removeHook(sessionPk: number, hook: HookEntry): Promise<PanelResult<HooksListing> | { ok: false; cancelled: true }>
  workspaceDiff(sessionPk: number): Promise<PanelResult<WorkspaceDiff>>
  /** 'file' asks where to save (or uses `fileName` in the chat's folder, as `/export name` does);
   *  'text' just returns it, for the clipboard. */
  exportChat(sessionPk: number, mode: 'file' | 'text', fileName?: string): Promise<ExportChatResult>
  pluginsList(cwd: string | null): Promise<PanelResult<PluginsState>>
  /** Remote Control chats running on other PCs. Uses no tokens. */
  remoteChats(): Promise<PanelResult<RemoteChat[]>>
  /** Designs on the user's claude.ai account. Asking takes a very small Haiku request, so the
   *  answer is kept for ten minutes unless `refresh`. */
  designs(refresh: boolean): Promise<PanelResult<Design[]>>
  /** Those Claude made in a project's chats, the newest first. Read from the chats on this PC. */
  projectDesigns(projectId: number): Promise<{ url: string; title: string }[]>
  /** Signs the claude.ai page inside Delegatto out, and clears what it stored. */
  claudeWebSignOut(): Promise<void>
  /** Hides the designer's own tools in a design's page, by its webContents id, or gives them back. */
  claudeDesignTidy(id: number, on: boolean): Promise<void>
  /** The chat's background, for claude.ai's pages to have too. Null leaves them as they are. */
  claudePageLook(look: PageLook | null): Promise<void>
  /** Updates Claude Code itself, and says what it said. May take minutes. */
  claudeUpdate(): Promise<PanelResult<string>>
  /** Also for an update started at launch. */
  onClaudeUpdateState(cb: (state: ClaudeUpdateState) => void): () => void
  /** Runs `claude plugin <args>` in the folder, then has running chats reload their plugins. */
  pluginAction(cwd: string | null, args: string[]): Promise<PluginActionResult>
  /** Starts the folder's MCP servers briefly, as a chat would. Uses no tokens. */
  mcpCheck(cwd: string | null): Promise<McpCheckResult>
  mcpLogin(cwd: string | null, name: string): Promise<{ ok: true } | { ok: false; error: string }>
  /** Ends the terminal holding this chat. Refused unless it's idle, waiting at its prompt. */
  hijackChat(sessionPk: number): Promise<{ ok: true } | { ok: false; error: string }>
  /** Opens the project's folder in File Explorer. */
  showProjectFolder(projectId: number): Promise<{ ok: true } | { ok: false; error: string }>
  /** The files that shape what Claude remembers for a project. */
  memoryList(projectId: number): Promise<MemoryFile[]>
  memoryRead(projectId: number, fileId: string): Promise<MemoryFileContent>
  /** `expectedMtimeMs` is from the read: saving refuses if the file has changed since. */
  memorySave(projectId: number, fileId: string, text: string, expectedMtimeMs: number | null): Promise<MemorySaveResult>
  /** Null when the chat has no process running. */
  /** How full the chat is: asked of its process, or worked out from its last reply when idle. */
  contextUsage(sessionPk: number): Promise<ContextUsage | null>
  /** What the chat's project loads into every chat (memory files, skills listing). */
  projectInstructions(sessionPk: number): Promise<ContextUsage['instructions'] | null>
  /** Signing in to Claude Code: where it's got to. */
  loginState(): Promise<LoginState>
  /** Starts signing in and opens the browser. */
  loginStart(): Promise<LoginState>
  /** A code pasted from the sign-in page, for signing in from another device. */
  loginSubmitCode(code: string): Promise<LoginState>
  loginCancel(): Promise<void>
  onLoginChanged(cb: (state: LoginState) => void): () => void
  /** The settings of the project this chat belongs to. */
  getProjectSettings(sessionPk: number): Promise<ProjectSettings>
  folderSettings(cwd: string): Promise<ProjectSettings>
  setProjectSettings(sessionPk: number, patch: Partial<ProjectSettings>): Promise<ProjectSettings>
  /** Lets Claude use a folder outside the project. With no path, asks the user to pick one. */
  addProjectDir(sessionPk: number, path: string | null): Promise<{ ok: true; added: string | null; settings: ProjectSettings } | { ok: false; error: string }>
  /** Runs a command in the chat's folder, without Claude. */
  shellRun(sessionPk: number, command: string): Promise<void>
  shellStop(id: string): Promise<void>
  /** Stops it if running, and keeps it from going to Claude. */
  shellDismiss(id: string): Promise<void>
  shellList(sessionPk: number): Promise<ShellRun[]>
  onShellChanged(cb: (sessionPk: number, runs: ShellRun[]) => void): () => void
  folderTrust(cwd: string): Promise<FolderTrust>
  trustFolder(cwd: string): Promise<void>
  githubStatus(): Promise<GithubStatus>
  githubRepos(): Promise<GithubRepoList>
  githubPrepare(options: { repo: string; cwd: string }): Promise<PrepareRepoOutcome>
  /** Makes a repo for a project's folder and links them. Commits and pushes nothing. */
  githubCreate(options: CreateRepoOptions): Promise<CreateRepoOutcome>
  /** `typed`: the user typed it. Claude Code is then told so, as the terminal tells it,
   *  which is what makes a /skill mid-message reach Claude. Left off for what the app sends itself. */
  send(sessionPk: number, text: string, images?: EngineImageInput[], uuid?: string, typed?: boolean): void
  /** Takes back a queued message. False if Claude already has it. */
  withdrawQueued(sessionPk: number, uuid: string): Promise<boolean>
  /** Makes Claude forget a message stopped before any reply. False if it couldn't. */
  rewindUnanswered(sessionPk: number, uuid: string): Promise<boolean>
  /** The messages this chat can go back to, newest first. */
  rewindPoints(sessionPk: number): Promise<RewindPoint[]>
  /** What restoring files to before a message would change. Changes nothing. */
  rewindCheck(sessionPk: number, uuid: string): Promise<RewindCheck>
  /** Goes back to before a message. `prefill` is its text, when the conversation went back. */
  rewindTo(sessionPk: number, uuid: string, mode: RewindMode): Promise<{ ok: true; prefill: string | null } | { ok: false; error: string }>
  /** Pins a message of a chat. False if it couldn't be found. */
  pinMessage(sessionPk: number, uuid: string): Promise<boolean>
  unpinMessage(sessionPk: number, uuid: string): Promise<void>
  /** A project's pinned messages, newest pin first. */
  listPins(projectId: number): Promise<PinnedMessage[]>
  /** The end of a background command's output, or null if it can't be read. */
  taskOutput(sessionPk: number, taskId: string): Promise<{ output: string; truncated: boolean } | null>
  interrupt(sessionPk: number): void
  resolvePermission(
    id: string,
    decision: 'allow' | 'allow_always' | 'allow_folder' | 'allow_auto' | 'deny',
    editedInput?: unknown,
    denyMessage?: string
  ): void
  /** Live per-chat model/effort override, applied on the NEXT turn (a spawned
   *  transport can't change model mid-flight). Fire-and-forget; omit a field
   *  to leave it at the coordinator's default. Wired to the chat header's
   *  model/effort selectors. */
  setSessionOverrides(sessionPk: number, overrides: { model?: string; effort?: string }): void
  /** Registers a brand-new chat (Task 8) and returns its catalog identity.
   *  Does not spawn anything -- the pool spawns lazily on the first
   *  Composer send, same as any other session. */
  newChat(options: NewProjectOptions): Promise<NewChatOutcome>
  /** Snapshot of every live engine process for the pool HUD. */
  listEngines(): Promise<EngineSnapshot[]>
  planUsage(): Promise<PlanUsage>
  onPlanUsageChanged(cb: (usage: PlanUsage) => void): () => void
  /** Your global instructions and each project's, with their size and last audit. */
  auditRows(projects: Array<{ cwd: string; dirName: string }>): Promise<AuditRow[]>
  auditRuns(): Promise<AuditRuns>
  /** Keys are USER_AUDIT or a project's folder. */
  auditStart(keys: string[]): Promise<void>
  auditStop(keys: string[]): Promise<void>
  auditReport(key: string): Promise<AuditReport | null>
  /** Makes the changes the last report proposed, in the background. `note` is from the user. */
  auditFix(key: string, note: string): Promise<void>
  /** Puts back what the last fix changed. Answers the files left alone, changed since. */
  auditUndo(key: string): Promise<string[]>
  onAuditsChanged(cb: (runs: AuditRuns) => void): () => void
  /** The user's Windows variables, by name. */
  envList(): Promise<EnvResult>
  /** One variable's value, or null when there's none. */
  envReveal(name: string): Promise<string | null>
  /** The variable that has exactly this value, or null. */
  envNameOf(value: string): Promise<string | null>
  /** Adds or replaces one. Chats have it from their next message. */
  envSet(name: string, value: string): Promise<EnvResult>
  envRemove(name: string): Promise<EnvResult>
  /** Where a picked, dropped or pasted file is on disk, or '' for one that isn't. */
  pathForFile(file: File): Promise<string>
  /** Claude takes this message (sent mid-turn) in right away, stopping what it's doing if it must. */
  sendNow(sessionPk: number, uuid: string): Promise<{ ok: boolean; outcome: string }>
  /** After an interrupt: Claude carries on where it stopped, with nothing typed. */
  resume(sessionPk: number): Promise<void>
  /** Every project goes back to the model in Settings; answers how many had their own. */
  clearProjectModels(): Promise<number>
  /** Remote Control for one chat, as /remote-control: on gives its claude.ai link. */
  setRemoteControl(sessionPk: number, enabled: boolean): Promise<{ ok: true; url: string | null } | { ok: false; error: string }>
  /** The chat's claude.ai link while it's under Remote Control from Delegatto, else null. */
  remoteControlUrl(sessionPk: number): Promise<string | null>
  /** Group chats: the user and Claude agents, each in its own project folder. */
  listRooms(): Promise<RoomSummary[]>
  createRoom(input: { name: string; purpose: string; dropDir: string | null; members: Array<{ projectId: number; tag: string; role: string }> }): Promise<{ ok: true; roomId: number } | { ok: false; error: string }>
  roomMembers(roomId: number): Promise<RoomMemberView[]>
  addRoomMember(roomId: number, member: { projectId: number; tag: string; role: string }): Promise<{ ok: true; memberId: number } | { ok: false; error: string }>
  removeRoomMember(memberId: number): Promise<void>
  roomPosts(roomId: number): Promise<RoomPost[]>
  postToRoom(roomId: number, text: string): Promise<void>
  /** Deletes a group chat; its members' own chats stay. */
  deleteRoom(roomId: number): Promise<void>
  pauseRoom(roomId: number): Promise<void>
  resumeRoom(roomId: number): Promise<void>
  /** Group chat posts that say `query`, newest first. */
  searchRooms(query: string): Promise<RoomPostHit[]>
  /** A room's posts, members or state changed. */
  onRoomChanged(cb: (roomId: number) => void): () => void
  /** Gracefully stop the engine with this pid; resolves true if one was found. */
  killEngine(pid: number): Promise<boolean>
  /** Opens a native "choose a folder" dialog for the New-Chat working
   *  directory field. Resolves to the chosen absolute path, or null if the
   *  user cancelled. */
  pickDirectory(): Promise<string | null>
  /** Whether the pool currently owns a live transport for this session, so
   *  App can re-derive `running` when switching back to a streaming chat
   *  (Plan 2 review Finding #6 / Plan 3 Task 8). */
  isSessionLive(sessionPk: number): Promise<boolean>
  /** The open chat's running turn, or null when none is running. */
  turnInfo(sessionPk: number): Promise<TurnInfo | null>
  backgroundTasks(sessionPk: number): Promise<BackgroundTask[]>
  stopTask(sessionPk: number, taskId: string): Promise<void>
  answerElicitation(sessionPk: number, requestId: string, answer: ElicitationAnswer): Promise<void>
  /** Permission requests still waiting on an answer, in every chat. */
  pendingPermissions(): Promise<Array<{ sessionPk: number; req: PermissionRequest }>>
  /** Questions MCP servers are still waiting on, in every chat. */
  pendingQuestions(): Promise<Array<{ sessionPk: number; request: Elicitation }>>
  chatMode(sessionPk: number): Promise<string>
  /** Picks up what changed on disk without waiting for the next sweep. */
  indexNow(): Promise<void>
  /** What was typed in this chat's project, newest first. */
  promptHistory(sessionPk: number): Promise<string[]>
  /** Whether Claude Code can be found on this PC. */
  claudeFound(): Promise<boolean>
  /** Keeps text in Claude Code's history file, for Up here and in the terminal. */
  keepInHistory(sessionPk: number, text: string): Promise<void>
  renameChat(sessionPk: number, title: string): Promise<void>
  /** `title`: the fork's name (/branch <name>); otherwise "<title> (fork)". */
  forkChat(sessionPk: number, title?: string | null): Promise<{ ok: true; session: SessionSummary } | { ok: false; error: string }>
  /** The chat's side chat (/btw). */
  sideChat(sessionPk: number): Promise<SideChat>
  /** Asks something in it. It waits its turn behind any asked before it. */
  sideAsk(sessionPk: number, question: string): Promise<void>
  /** Gives up on the one being answered; Claude Code stops working on it. */
  sideStop(sessionPk: number): Promise<void>
  /** Takes out one that's still waiting. */
  sideDrop(sessionPk: number, turnId: number): Promise<void>
  /** Ends the side chat and forgets it. */
  sideClose(sessionPk: number): Promise<void>
  onSideChatChanged(cb: (sessionPk: number) => void): () => void
  setChatMode(sessionPk: number, mode: string): Promise<void>
  /** Returns an unsubscribe function, matching Plan 1's onIndexProgress. */
  onEvent(cb: (sessionPk: number, e: LiveEvent) => void): () => void
  onRows(cb: (sessionPk: number, rows: StreamedRow[]) => void): () => void
  onPermission(cb: (sessionPk: number, req: PermissionRequest) => void): () => void
  /** Broadcasts once a live turn's durable rows have been synced into the
   *  catalog (Task 10 review Finding 1's fix -- see engine-ipc.ts's
   *  indexDebouncer): the catalog is now current for `sessionPk`, so a
   *  renderer with that session open should reload its transcript via
   *  `loadTranscript` to replace the live-appended render with the
   *  authoritative, freshly-indexed one. */
  onIndexed(cb: (sessionPk: number) => void): () => void
  /** The process outside Delegatto (a terminal) holding this chat, or null.
   *  While non-null the chat must be read-only. */
  getLock(sessionPk: number): Promise<ExternalLock | null>
  /** Fires when a chat is taken over by / released from an outside process. */
  onLockChanged(cb: (sessionPk: number, lock: ExternalLock | null) => void): () => void
  /** Opens the chat in an interactive Claude Code terminal (for /mcp, /login…). */
  /** cancelled: the user said no to Claude Code's bypass-mode question, so nothing opened. */
  /** `command`: a bare slash command for the terminal to run as it opens. */
  openInTerminal(sessionPk: number, command?: string | null): Promise<{ ok: true } | { ok: false; error: string; cancelled?: true }>
  /** Chats currently under Remote Control (/rc). */
  listRemote(): Promise<RemoteSession[]>
  onRemoteChanged(cb: (remote: RemoteSession[]) => void): () => void
  /** Chats being worked in now, here or in a terminal. */
  listActive(): Promise<ActiveChat[]>
  onActiveChanged(cb: (active: ActiveChat[]) => void): () => void
}

export type { PermissionDecision }
