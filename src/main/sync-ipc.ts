import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { app, ipcMain, powerMonitor, safeStorage, type IpcMainInvokeEvent } from 'electron'
import type { WindowHub } from './window-hub'
import type { Catalog } from './catalog/db'
import { getEngineSessionInfo } from './catalog/repos'
import { getSettings, updateSettings } from './catalog/settings'
import type { EngineIpcHandle } from './engine/engine-ipc'
import { githubStatus, ghPath, privateReposWithFile, realRunner, cleanOutput, type Runner } from './engine/github'
import { getLiveSessions } from './manage/live'
import { defaultPaths, type ClaudePaths } from './manage/paths'
import { SyncService, type KeyStore, type SyncHub } from './sync/service'
import { SYNC_IPC, type FindingDecisions, type SyncChatInfo, type TakeOverOutcome } from '../shared/sync-types'

/** Electron boundary for project sync: the user's own `gh` for GitHub, Windows' own
 *  protection for the key on this PC, timers, and the window. */

const CHECK_EVERY_MS = 90_000
/** Coming back to a window checks again, unless the last check is newer than this. */
const FOCUS_CHECK_MS = 30_000
const AFTER_TURN_MS = 5_000
const BEFORE_SEND_WAIT_MS = 5_000

function repoApiError(text: string): boolean {
  return /HTTP 404|Not Found/i.test(text)
}

export function githubHub(run: Runner): SyncHub {
  return {
    async status() {
      // Sync drives git itself, and gh can be installed without it.
      const git = await run('git', ['--version']).catch(() => null)
      if (git === null || git.code !== 0) return { state: 'missing', account: null }
      return githubStatus(run)
    },
    async view(repo) {
      const r = await run('gh', ['api', `repos/${repo}`, '--jq', '.private'])
      if (r.code !== 0) {
        if (repoApiError(`${r.stderr}${r.stdout}`)) return { exists: false, isPrivate: null }
        throw new Error(cleanOutput(r.stderr) || `Couldn't look up ${repo}.`)
      }
      return { exists: true, isPrivate: r.stdout.trim() === 'true' }
    },
    async create(repo) {
      const r = await run('gh', ['repo', 'create', repo, '--private', '--description', 'Delegatto project sync'], { timeoutMs: 60_000 })
      if (r.code !== 0) throw new Error(`Couldn't create ${repo}: ${cleanOutput(r.stderr) || 'gh gave no reason.'}`)
    },
    async sizeBytes(repo) {
      const r = await run('gh', ['api', `repos/${repo}`, '--jq', '.size'])
      const kb = Number(r.stdout.trim())
      // GitHub takes a while to count a new repo, and says 0 until then.
      return r.code === 0 && Number.isFinite(kb) && kb > 0 ? kb * 1024 : null
    },
    async header(repo) {
      const r = await run('gh', ['api', `repos/${repo}/contents/delegatto-sync.json`, '--jq', '.content'])
      if (r.code !== 0) {
        // An empty repo answers 404 as well.
        if (repoApiError(`${r.stderr}${r.stdout}`) || /empty/i.test(r.stderr)) return null
        throw new Error(cleanOutput(r.stderr) || `Couldn't read ${repo}.`)
      }
      return Buffer.from(r.stdout.replace(/\s+/g, ''), 'base64').toString('utf8')
    },
    privateReposWithFile: file => privateReposWithFile(run, file)
  }
}

/** The key and its recovery key, kept so only this Windows account can read them. Encryption
 *  guards the copy on GitHub; anyone who can read these files can already read the chats here. */
function protectedKeyStore(file: string, recoveryFile: string): KeyStore {
  const read = (path: string): string | null => {
    try {
      return safeStorage.decryptString(readFileSync(path))
    } catch {
      return null
    }
  }
  return {
    load() {
      const text = read(file)
      return text === null ? null : Buffer.from(text, 'base64')
    },
    loadRecovery: () => read(recoveryFile),
    canSave: () => safeStorage.isEncryptionAvailable(),
    save(key, recoveryKey) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't protect the sync key on this PC.")
      writeFileSync(file, safeStorage.encryptString(key.toString('base64')))
      if (recoveryKey === null) rmSync(recoveryFile, { force: true })
      else writeFileSync(recoveryFile, safeStorage.encryptString(recoveryKey))
    },
    clear() {
      rmSync(file, { force: true })
      rmSync(recoveryFile, { force: true })
    }
  }
}

function credentialArgs(): string[] {
  const gh = ghPath().replace(/\\/g, '/')
  // Uses the sign-in gh already holds, so no token is stored here or in the repo's config.
  return ['-c', 'credential.https://github.com.helper=', '-c', `credential.https://github.com.helper=!"${gh}" auth git-credential`]
}

export type SyncIpcHandle = {
  dispose(): void
  turnEnded(sessionPk: number): void
  projectFolderRenamed(fromEncoded: string, toEncoded: string): Promise<void>
  projectDeleted(workingDir: string): Promise<void>
}

export function registerSyncIpc(db: Catalog, hub: WindowHub, engine: EngineIpcHandle, paths: ClaudePaths = defaultPaths()): SyncIpcHandle {
  const dataDir = app.getPath('userData')
  const send = (channel: string, payload: unknown): void => {
    hub.send(channel, payload)
  }

  let pushTimer: NodeJS.Timeout | null = null
  const service: SyncService = new SyncService({
    paths,
    run: realRunner,
    hub: githubHub(realRunner),
    keys: protectedKeyStore(join(dataDir, 'sync-key.bin'), join(dataDir, 'sync-recovery-key.bin')),
    dataDir,
    hostname: process.env.COMPUTERNAME ?? hostname(),
    remoteUrl: repo => `https://github.com/${repo}.git`,
    credentialArgs: credentialArgs(),
    isChatBusy: id => engine.busySessionIds().includes(id.toLowerCase()),
    isChatOpen: id => engine.ownedProcesses().some(o => o.sessionId.toLowerCase() === id.toLowerCase()),
    isExternallyLive: id => {
      const owned = new Set(engine.ownedProcesses().map(o => o.pid))
      return getLiveSessions(paths).some(s => s.sessionId.toLowerCase() === id.toLowerCase() && !owned.has(s.pid))
    },
    stopChat: id => { engine.stopOwned([id]) },
    chatPid: id => engine.ownedProcesses().find(o => o.sessionId.toLowerCase() === id.toLowerCase())?.pid ?? null,
    processAlive: pid => {
      try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
    },
    afterLocalChange: () => engine.resync(),
    sessionPkOf: file => {
      const row = db.prepare('SELECT id FROM sessions WHERE file_path = ? COLLATE NOCASE').get(file) as { id: number } | undefined
      return row?.id ?? null
    },
    setChatTitle: (file, title) => {
      db.prepare('UPDATE sessions SET title = ? WHERE file_path = ? COLLATE NOCASE').run(title.slice(0, 120), file)
    },
    projectRepos: () => getSettings(db).projectRepos,
    trustFolder: folder => {
      const current = getSettings(db).trustedFolders
      if (!current.includes(folder)) updateSettings(db, { trustedFolders: [...current, folder] })
    },
    onIncoming: list => send(SYNC_IPC.incoming, list),
    onTransfer: t => send(SYNC_IPC.transfer, t),
    onCatchUp: on => send(SYNC_IPC.catchUp, on),
    onChange: () => {
      // Coalesced: the status walks the project folders.
      if (pushTimer !== null) return
      pushTimer = setTimeout(() => {
        pushTimer = null
        void service.status().then(s => send(SYNC_IPC.changed, s)).catch(err => console.error('[sync] status failed', err))
      }, 250)
    }
  })

  engine.setSyncedFiles(service)

  const infoFor = (pk: number): { sessionId: string; cwd: string } | null => {
    const info = getEngineSessionInfo(db, pk)
    return info === null ? null : { sessionId: info.resumeId, cwd: info.cwd }
  }
  const noInfo: SyncChatInfo = { synced: false, elsewhere: null, conflict: null, pendingSecrets: 0, codeNote: null }
  const noDecisions: FindingDecisions = { redact: [], allow: [], excludeChats: [] }
  const decisionsOf = (d: FindingDecisions | undefined): FindingDecisions => ({
    redact: Array.isArray(d?.redact) ? d.redact : noDecisions.redact,
    allow: Array.isArray(d?.allow) ? d.allow : noDecisions.allow,
    excludeChats: Array.isArray(d?.excludeChats) ? d.excludeChats : noDecisions.excludeChats
  })

  const handlers: Record<string, (e: IpcMainInvokeEvent, ...args: never[]) => unknown> = {
    [SYNC_IPC.status]: () => service.status(),
    [SYNC_IPC.findRepo]: (_e, name: string) => service.findRepo(String(name ?? '')),
    [SYNC_IPC.setupNew]: (_e, o: { name: string; encrypted: boolean }) => service.setupNew({ name: String(o?.name ?? ''), encrypted: o?.encrypted !== false }),
    [SYNC_IPC.setupExisting]: (_e, o: { name: string; recoveryKey: string }) => service.setupExisting({ name: String(o?.name ?? ''), recoveryKey: String(o?.recoveryKey ?? '') }),
    [SYNC_IPC.setDeviceName]: (_e, name: string) => service.setDeviceName(String(name ?? '')),
    [SYNC_IPC.setAuto]: (_e, on: boolean) => service.setAuto(on === true),
    [SYNC_IPC.scanProject]: (e, dir: string) => {
      const sender = e.sender
      return service.scanProjectFor(String(dir ?? ''), p => { if (!sender.isDestroyed()) sender.send(SYNC_IPC.scanProgress, p) })
    },
    [SYNC_IPC.enableProject]: (e, dir: string, d: FindingDecisions) => {
      const sender = e.sender
      return service.enableProject(String(dir ?? ''), decisionsOf(d), p => { if (!sender.isDestroyed()) sender.send(SYNC_IPC.enableProgress, p) })
    },
    [SYNC_IPC.disableProject]: (_e, id: string) => service.disableProject(String(id ?? '')),
    [SYNC_IPC.linkProject]: (e, id: string, folder: string) => {
      const sender = e.sender
      return service.linkProject(String(id ?? ''), String(folder ?? ''), p => { if (!sender.isDestroyed()) sender.send(SYNC_IPC.enableProgress, p) })
    },
    [SYNC_IPC.syncNow]: () => service.syncNow(),
    [SYNC_IPC.decideFindings]: (_e, id: string, d: FindingDecisions) => service.decideFindings(String(id ?? ''), decisionsOf(d)),
    [SYNC_IPC.resolveConflict]: (_e, id: string) => service.resolveConflict(String(id ?? '')),
    [SYNC_IPC.chatInfo]: (_e, pk: number) => {
      const i = infoFor(pk)
      return i === null ? noInfo : service.chatInfo(i.sessionId, i.cwd)
    },
    [SYNC_IPC.takeOver]: (_e, pk: number, lastEventAt: string, anyway: boolean): Promise<TakeOverOutcome> | TakeOverOutcome => {
      const i = infoFor(pk)
      return i === null ? { ok: false, error: 'That chat isn’t here any more.' } : service.takeOver(i.sessionId, Date.parse(String(lastEventAt)) || 0, anyway === true)
    },
    [SYNC_IPC.beforeSend]: (_e, pk: number) => {
      const i = infoFor(pk)
      return i === null ? noInfo : service.beforeSend(i.sessionId, i.cwd, BEFORE_SEND_WAIT_MS)
    },
    [SYNC_IPC.removeFromGithub]: (_e, id: string) => service.removeFromGithub(String(id ?? '')),
    [SYNC_IPC.startFresh]: () => service.startFresh(),
    [SYNC_IPC.recoveryKey]: () => service.recoveryKey(),
    [SYNC_IPC.turnOn]: (_e, key: string | null) => service.turnOn(typeof key === 'string' ? key : null),
    [SYNC_IPC.incomingNow]: () => service.incomingChats(),
    [SYNC_IPC.catchUpNow]: () => service.isCatchingUp(),
    [SYNC_IPC.transferNow]: () => service.currentTransfer(),
    [SYNC_IPC.replaceRecoveryKey]: () => service.replaceRecoveryKey(),
    [SYNC_IPC.disconnect]: () => service.disconnect()
  }
  for (const [channel, fn] of Object.entries(handlers)) ipcMain.handle(channel, fn as (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown)

  // Presence carries every chat shown in any window here.
  const reportOpenChats = (): void => {
    service.chatsOpened(hub.visibility.all().map(pk => infoFor(pk)?.sessionId).filter((id): id is string => id !== undefined))
  }
  const offVisibility = hub.onVisibilityChange(reportOpenChats)

  engine.onRemoteChats(chats => {
    const ids = new Map(chats.flatMap(c => {
      const id = c.connected && c.local !== null ? infoFor(c.local.pk)?.sessionId : undefined
      return id === undefined ? [] : [[c, id] as const]
    }))
    service.setRemoteLive([...ids.values()])
    return chats.map(c => (service.movedHere(ids.get(c) ?? '') ? { ...c, movedHere: true as const } : c))
  })

  const check = (): void => { void service.tick() }
  const catchUp = (): void => { void service.startUp().catch(err => console.error('[sync] catching up failed', err)) }
  catchUp()
  const offFocus = hub.onAnyFocus(() => service.checkIfOlderThan(FOCUS_CHECK_MS))
  const every = setInterval(check, CHECK_EVERY_MS)
  powerMonitor.on('resume', catchUp)

  let afterTurn: NodeJS.Timeout | null = null
  return {
    turnEnded() {
      if (afterTurn !== null) clearTimeout(afterTurn)
      afterTurn = setTimeout(check, AFTER_TURN_MS)
    },
    projectFolderRenamed: (from, to) => service.projectFolderRenamed(from, to),
    projectDeleted: async workingDir => { await service.projectDeleted(workingDir) },
    dispose() {
      offFocus()
      clearInterval(every)
      if (afterTurn !== null) clearTimeout(afterTurn)
      if (pushTimer !== null) clearTimeout(pushTimer)
      powerMonitor.removeListener('resume', catchUp)
      offVisibility()
      for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel)
    }
  }
}
