/** Options a project can have its own value for, and how they combine with Settings.
 *  Settings gives the default; a project's own choice, made in Project options, wins.
 *  Electron-free: shared by the main process and the renderer. */

export type ToolDisplay = 'grouped' | 'all' | 'hidden'
export const TOOL_DISPLAYS: readonly ToolDisplay[] = ['grouped', 'all', 'hidden']
export type ToolDisplaySetting = ToolDisplay
export const TOOL_DISPLAY_SETTINGS: readonly ToolDisplaySetting[] = TOOL_DISPLAYS

export type SuggestionsSetting = 'off' | 'on'
export const SUGGESTIONS_SETTINGS: readonly SuggestionsSetting[] = ['off', 'on']

export type ThinkingDisplay = 'show' | 'hidden'
export const THINKING_DISPLAYS: readonly ThinkingDisplay[] = ['show', 'hidden']
export type ThinkingDisplaySetting = ThinkingDisplay
export const THINKING_DISPLAY_SETTINGS: readonly ThinkingDisplaySetting[] = THINKING_DISPLAYS

/** What one project remembers, shared by every chat in its folder. */
export type ProjectSettings = {
  model?: string
  effort?: string
  skipPermissions?: boolean
  promptSuggestions?: boolean
  /** Claude hands work to background subagents, so the chat stays free. */
  delegateWork?: boolean
  toolDisplay?: ToolDisplay
  thinkingDisplay?: ThinkingDisplay
  /** Whether the Files panel is open. Unset: whatever was last chosen anywhere. */
  filesExpanded?: boolean
  /** The side chat (/btw) open beside the chat. Collapsed until the project says otherwise. */
  sideExpanded?: boolean
  /** Folders outside the project that Claude may use, for every chat in it. */
  extraDirs?: string[]
  /** Messages sent while Claude works go in right away. Unset: Settings decides. */
  alwaysSendNow?: boolean
  /** Remote Control comes back on after a restart, for the chats that had it. Unset: not asked yet. */
  remoteKeep?: boolean
  /** When the prompt audit was last put off or run, and how many tokens the project's
   *  instructions took then. Unset: never. */
  auditNudge?: { at: number; tokens: number }
}

/** A project that hasn't chosen follows Settings. */
export function effectiveToolDisplay(setting: ToolDisplaySetting, project: ProjectSettings | null): ToolDisplay {
  return project?.toolDisplay ?? setting
}

export function effectiveThinkingDisplay(setting: ThinkingDisplaySetting, project: ProjectSettings | null): ThinkingDisplay {
  return project?.thinkingDisplay ?? setting
}

/** `claudeAllows` is false when the user's Claude Code settings turn suggestions off,
 *  which outranks everything here. */
export function suggestionsWanted(setting: SuggestionsSetting, project: ProjectSettings | null, claudeAllows: boolean): boolean {
  if (!claudeAllows) return false
  return project?.promptSuggestions ?? setting === 'on'
}

export function delegationWanted(setting: boolean, project: ProjectSettings | null): boolean {
  return project?.delegateWork ?? setting
}

/** Turning tool calls back on in a project keeps the way Settings shows them, grouped or all. */
export function shownToolDisplay(setting: ToolDisplaySetting): ToolDisplay {
  return setting === 'hidden' ? 'grouped' : setting
}

export type ContextUsage = {
  usedTokens: number
  maxTokens: number
  percent: number
  /** What's taking the room, largest first. */
  categories: Array<{ name: string; tokens: number }>
  /** What loads into every chat before anything is said: each memory file (CLAUDE.md and
   *  what it imports) and the skills listing. Absent when Claude Code didn't say. */
  instructions?: { memoryFiles: Array<{ path: string; type: string; tokens: number }>; skillsTokens: number }
}
