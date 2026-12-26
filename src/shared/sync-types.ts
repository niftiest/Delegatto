/** Project sync: keeps chosen projects' chats the same across PCs through a private
 *  GitHub repo the user owns. Shared between the main process and the renderer. */

export const SYNC_IPC = {
  status: 'sync:status',
  changed: 'sync:changed',
  findRepo: 'sync:findRepo',
  setupNew: 'sync:setupNew',
  setupExisting: 'sync:setupExisting',
  setDeviceName: 'sync:setDeviceName',
  setAuto: 'sync:setAuto',
  scanProject: 'sync:scanProject',
  scanProgress: 'sync:scanProgress',
  enableProject: 'sync:enableProject',
  enableProgress: 'sync:enableProgress',
  incoming: 'sync:incoming',
  incomingNow: 'sync:incomingNow',
  catchUp: 'sync:catchUp',
  catchUpNow: 'sync:catchUpNow',
  transfer: 'sync:transfer',
  transferNow: 'sync:transferNow',
  disableProject: 'sync:disableProject',
  linkProject: 'sync:linkProject',
  syncNow: 'sync:now',
  takeOver: 'sync:take-over',
  decideFindings: 'sync:decideFindings',
  resolveConflict: 'sync:resolveConflict',
  chatInfo: 'sync:chatInfo',
  beforeSend: 'sync:beforeSend',
  removeFromGithub: 'sync:removeFromGithub',
  startFresh: 'sync:startFresh',
  recoveryKey: 'sync:recoveryKey',
  turnOn: 'sync:turnOn',
  replaceRecoveryKey: 'sync:replaceRecoveryKey',
  disconnect: 'sync:disconnect'
} as const

export type SecretConfidence = 'definite' | 'possible'

/** One likely secret, grouped across a project. The secret itself never leaves the scanner. */
export type SecretFinding = {
  fingerprint: string
  rule: string
  confidence: SecretConfidence
  /** First and last characters only. */
  masked: string
  /** Text around it, with the secret masked. */
  context: string
  sessionIds: string[]
  /** Where outside a transcript it was found, such as a memory file. */
  files: string[]
  count: number
}

export type ProjectScan = {
  workingDir: string
  chats: number
  bytes: number
  findings: SecretFinding[]
  /** Pictures can't be scanned, so a key in a screenshot wouldn't be found. */
  images: number
}

export type ScanProgress = { workingDir: string; done: number; total: number }

/** A chat getting messages from another PC. While it is, it can't be written to here: the
 *  chat box waits, and the chat reloads once they're in. `download` has no total yet;
 *  `write` counts the messages added so far. */
export type SyncIncoming = { sessionId: string; from: string; phase: 'download' | 'write'; done: number; total: number }

/** What's moving to or from GitHub right now. Downloads go one project at a time (`index` of
 *  `count`); an upload takes every changed project at once, so `name` can be several. `percent`
 *  counts files, and is null until the first has started. */
export type SyncTransfer = {
  direction: 'download' | 'upload'
  name: string
  index: number
  count: number
  percent: number | null
  bytes: number
  perSecond: number | null
}

function amount(bytes: number): string {
  if (bytes >= 2 ** 20) return `${(bytes / 2 ** 20).toFixed(1)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

/** `stalled`: nothing has arrived for a while, so the last speed no longer holds. */
export function transferLabel(t: SyncTransfer, stalled = false): string {
  const arrow = t.direction === 'download' ? '↓' : '↑'
  const speed = stalled ? 'waiting for GitHub' : t.perSecond !== null ? `${amount(t.perSecond)}/s` : t.percent === null ? 'starting' : ''
  const what = `${t.direction === 'download' ? 'Downloading' : 'Uploading'} ${t.count > 1 ? `${t.index} of ${t.count}: ` : ''}${t.name}`
  return [
    what, `${arrow} ${speed}`.trim(),
    ...(t.bytes > 0 ? [amount(t.bytes)] : []), ...(t.percent !== null ? [`${t.percent}%`] : [])
  ].join(' · ')
}

/** A project's first sync, or setting one up from another PC. `pack` counts chats; `upload`
 *  counts percent; `clone` (the project's own repo) and `download` have no total. */
export type EnableProgress = { workingDir: string; phase: 'clone' | 'download' | 'pack' | 'upload'; done: number; total: number }

/** What to do with each finding when a project is opted in. */
export type FindingDecisions = {
  redact: string[]
  allow: string[]
  excludeChats: string[]
}

export type SyncProjectRow = {
  workingDir: string
  name: string
  chats: number
  sizeBytes: number
  github: string | null
  /** Set once the project is opted in. */
  projectId: string | null
  lastSyncAt: number | null
  excludedChats: number
  /** New findings waiting for a decision. Those chats don't upload until then. */
  pendingFindings: SecretFinding[]
  warnings: string[]
}

/** A project in the sync repo that isn't set up on this PC yet. */
export type RemoteProject = {
  projectId: string
  name: string
  github: string | null
  branch: string | null
  chats: number
  updatedBy: string
  updatedAt: number
  /** Commits not pushed on the PC that uploaded it, so a clone won't have them. */
  unpushed: number
  /** Changed files not committed there, so a clone won't have them either. */
  uncommitted: number
  /** A suggested folder on this PC. */
  suggestedFolder: string
}

export type SyncConflict = {
  sessionId: string
  projectId: string
  title: string
  /** The other PC's name. */
  otherDevice: string
  otherAt: number
  localRows: number
  remoteRows: number
  sessionPk: number | null
}

export type SyncDevice = { id: string; name: string; hostname: string; lastSeenAt: number; openChats: string[]; isThisPc: boolean }

export type GithubState = { state: 'missing' | 'signed_out' | 'ready'; account: string | null }

export type SyncStatus = {
  github: GithubState
  configured: boolean
  /** Sync repos found on the account the last time it was checked. */
  discoveredRepos: string[]
  /** This PC chose to disconnect from sync. */
  leftSync: boolean
  repo: string | null
  encrypted: boolean
  auto: boolean
  deviceName: string
  hostname: string
  busy: boolean
  /** What it's doing right now, when busy. */
  activity: string | null
  lastSyncAt: number | null
  lastCheckAt: number | null
  lastError: string | null
  /** The sync repo's size on GitHub, when known. */
  repoSizeBytes: number | null
  /** This PC saved the recovery key when it made the repo or was linked with it. */
  hasRecoveryKey: boolean
  /** GitHub repos with synced chats. Known without the key, so New chat can mark them. */
  syncedRepos: string[]
  projects: SyncProjectRow[]
  remoteProjects: RemoteProject[]
  conflicts: SyncConflict[]
  devices: SyncDevice[]
}

/** A file a chat used on another PC. `older`: there's a copy here from before it was changed there. */
export type FileNotHere = { path: string; note: string | null; device: string | null; state: 'missing' | 'older' }

/** What to show for one chat. */
export type SyncChatInfo = {
  synced: boolean
  /** Another PC has this chat open now, or had it open last. */
  elsewhere: { device: string; hostname: string; lastSeenAt: number; active: boolean } | null
  conflict: SyncConflict | null
  /** Waiting for a decision about a likely secret, so it isn't uploading. */
  pendingSecrets: number
  /** The project folder here isn't on the commit this chat last used. */
  codeNote: string | null
  /** Files it used on the other PC it last ran on that this one doesn't have. */
  filesNotHere?: FileNotHere[]
  /** The project syncs, but its folder isn't in any repo, so only its chats reach other PCs. */
  noRepo?: true
  /** Another PC made a repo for the project, and this PC's folder isn't linked to it yet. */
  repoToGet?: { repo: string; folder: string; empty: boolean }
  /** In use on another PC over Remote Control, so it isn't downloaded here. `code` says what
   *  that PC has in the project's folder that isn't on GitHub. */
  paused?: { from: string; uploadedAt: number | null; code: string | null }
}

/** `behind`: the other PC hasn't uploaded its latest messages. */
export type TakeOverOutcome = { ok: true } | { ok: false; error: string; behind?: boolean }

export type SetupOutcome =
  | { ok: true; repo: string; recoveryKey: string | null; encrypted: boolean }
  | { ok: false; error: string }

/** Turning sync on: `needsKey` means the account already has a sync repo, so ask for its key. */
export type TurnOnOutcome = SetupOutcome | { ok: false; needsKey: true; repo: string }

export type LinkOutcome =
  | { ok: true; workingDir: string; chats: number; warnings: string[] }
  | { ok: false; error: string }

export type ResolveOutcome =
  | { ok: true; branchSessionId: string; summary: string; sessionPk: number | null; branchPk: number | null; projectDir: string }
  | { ok: false; error: string }

export type SyncResult = { ok: true } | { ok: false; error: string }
/** Sync now: the names of the projects something new came in for, and went out from. */
export type SyncNowResult = { ok: true; downloaded: string[]; uploaded: string[] } | { ok: false; error: string }

/** What the chat list says about something waiting on GitHub. `ids` are what dismissing it covers. */
export type SyncOffer = { text: string; ids: string[] }

/** Dismissing covers what's listed now: anything new brings the offer back. */
export function syncOffer(status: SyncStatus, dismissed: ReadonlySet<string>): SyncOffer | null {
  if (status.github.state !== 'ready') return null
  if (status.configured) {
    const ids = status.remoteProjects.map(r => r.projectId)
    if (ids.every(id => dismissed.has(id))) return null
    const from = new Set(status.remoteProjects.map(r => r.updatedBy))
    return { ids, text: `${ids.length} project${ids.length === 1 ? '' : 's'} available from ${from.size === 1 ? [...from][0] : 'your other PCs'}` }
  }
  if (status.repo !== null || status.leftSync || status.discoveredRepos.every(r => dismissed.has(r))) return null
  return { ids: status.discoveredRepos, text: 'Found your sync repo. Link this PC to see its projects.' }
}

/** What the chat list can offer for one project. No value means sync doesn't apply to it. */
export type ProjectSyncState =
  | { kind: 'setup' }
  | { kind: 'off'; workingDir: string; name: string }
  /** `held`: likely secrets waiting for an answer, which keep their chats from uploading. */
  | { kind: 'on'; projectId: string; held?: number }

const samePath = (a: string, b: string): boolean => {
  const clean = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return clean(a) === clean(b)
}

/** `setup` means this PC has to link to a sync repo first. A folder sync doesn't list, such as
 *  a worktree, can't be synced on its own. */
export function projectSyncState(status: SyncStatus, project: { cwd: string | null; archived?: boolean }): ProjectSyncState | null {
  if (status.github.state !== 'ready' || project.cwd === null || project.cwd.length === 0 || project.archived === true) return null
  if (!status.configured) return { kind: 'setup' }
  const cwd = project.cwd
  const row = status.projects.find(p => samePath(p.workingDir, cwd))
  if (row === undefined) return null
  const held = row.pendingFindings?.length ?? 0
  return row.projectId !== null ? { kind: 'on', projectId: row.projectId, ...(held > 0 ? { held } : {}) } : { kind: 'off', workingDir: row.workingDir, name: row.name }
}

export type RepoSearch = { repo: string; exists: boolean; isPrivate: boolean | null; encrypted: boolean | null; isSyncRepo: boolean; error: string | null }

export type SyncApi = {
  syncStatus(): Promise<SyncStatus>
  onSyncChanged(cb: (s: SyncStatus) => void): () => void
  syncFindRepo(name: string): Promise<RepoSearch>
  syncSetupNew(options: { name: string; encrypted: boolean }): Promise<SetupOutcome>
  syncSetupExisting(options: { name: string; recoveryKey: string }): Promise<SetupOutcome>
  syncSetDeviceName(name: string): Promise<void>
  syncSetAuto(on: boolean): Promise<void>
  syncScanProject(workingDir: string): Promise<ProjectScan>
  onSyncScanProgress(cb: (p: ScanProgress) => void): () => void
  syncEnableProject(workingDir: string, decisions: FindingDecisions): Promise<SyncResult>
  onSyncEnableProgress(cb: (p: EnableProgress) => void): () => void
  /** Chats getting messages from another PC right now. */
  syncIncoming(): Promise<SyncIncoming[]>
  onSyncIncoming(cb: (list: SyncIncoming[]) => void): () => void
  /** Whether this PC, just started or woken, is still finding out what other PCs added. Synced
   *  chats can't be written to until it knows. */
  syncCatchingUp(): Promise<boolean>
  onSyncCatchUp(cb: (on: boolean) => void): () => void
  /** What's moving to or from GitHub right now, if anything. */
  syncTransfer(): Promise<SyncTransfer | null>
  onSyncTransfer(cb: (t: SyncTransfer | null) => void): () => void
  syncDisableProject(projectId: string): Promise<SyncResult>
  /** Progress arrives through onSyncEnableProgress, for the folder. */
  syncLinkProject(projectId: string, folder: string): Promise<LinkOutcome>
  /** Downloads what's new from other PCs, then uploads what's new here. */
  syncNow(): Promise<SyncNowResult>
  syncDecideFindings(projectId: string, decisions: FindingDecisions): Promise<SyncResult>
  syncResolveConflict(sessionId: string): Promise<ResolveOutcome>
  syncChatInfo(sessionPk: number): Promise<SyncChatInfo>
  /** Moves a chat in use over Remote Control to this PC, once its messages are here.
   *  `lastEventAt` is when claude.ai last saw something in it. */
  syncTakeOver(sessionPk: number, lastEventAt: string, anyway: boolean): Promise<TakeOverOutcome>
  /** Checks for newer messages if the last check is a few minutes old. */
  syncBeforeSend(sessionPk: number): Promise<SyncChatInfo>
  syncRemoveFromGithub(projectId: string): Promise<SyncResult>
  syncStartFresh(): Promise<SyncResult>
  /** Links to the account's sync repo with this key, or makes one when there's none. */
  syncTurnOn(recoveryKey: string | null): Promise<TurnOnOutcome>
  /** The recovery key, when this PC saved it; null otherwise. */
  syncRecoveryKey(): Promise<string | null>
  /** Re-encrypts the repo under a new recovery key, which comes back once to show. */
  syncReplaceRecoveryKey(): Promise<SetupOutcome>
  syncDisconnect(): Promise<SyncResult>
}
