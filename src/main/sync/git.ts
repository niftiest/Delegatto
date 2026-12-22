import { existsSync, promises as fsp } from 'node:fs'
import type { Runner, RunResult } from '../engine/github'
import { cleanOutput } from '../engine/github'

/** The sync repo's local copy, driven by the user's own git. Downloads are partial (only
 *  the file contents a checkout needs) and the checkout only covers this PC's projects,
 *  so a PC never holds chats it hasn't asked for. */

const NETWORK_TIMEOUT_MS = 15 * 60_000
const QUICK_TIMEOUT_MS = 60_000
const PRESENCE_PREFIX = 'refs/heads/presence/'
/** Git's own id for an empty folder; every repo knows it. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

export class GitError extends Error {
  constructor(message: string, readonly result: RunResult) {
    super(message)
    this.name = 'GitError'
  }
}

export type PresenceRef = { deviceId: string; sha: string; message: string }

export class SyncGit {
  constructor(
    private readonly run: Runner,
    readonly dir: string,
    private readonly remote: string,
    private readonly credentialArgs: string[]
  ) {}

  private async git(args: string[], opts: { network?: boolean; cwd?: string; allowFail?: boolean; onStderr?: (text: string) => void; input?: string } = {}): Promise<RunResult> {
    const result = await this.run('git', [
      ...this.credentialArgs,
      '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', '-c', 'core.hooksPath=NUL',
      '-c', 'user.name=Delegatto Sync', '-c', 'user.email=sync@delegatto.invalid',
      '-c', 'gc.auto=0', '-c', 'commit.gpgsign=false',
      ...args
    ], { cwd: opts.cwd ?? this.dir, timeoutMs: opts.network === true ? NETWORK_TIMEOUT_MS : QUICK_TIMEOUT_MS, onStderr: opts.onStderr, input: opts.input })
    if (result.code !== 0 && opts.allowFail !== true) {
      throw new GitError(cleanOutput(result.stderr) || `git ${args[0]} failed.`, result)
    }
    return result
  }

  exists(): boolean {
    return existsSync(`${this.dir}/.git`)
  }

  /** A fresh local copy. An empty remote is fine: `main` is made by the first commit. */
  async clone(parent: string): Promise<void> {
    await fsp.mkdir(parent, { recursive: true })
    await this.git(['clone', '-q', '--filter=blob:none', '--no-checkout', this.remote, this.dir], { network: true, cwd: parent })
    await this.git(['sparse-checkout', 'set', '--cone', 'catalog'])
    if (await this.remoteMain() === null) await this.git(['symbolic-ref', 'HEAD', 'refs/heads/main'])
    else await this.git(['checkout', '-q', '-B', 'main', 'origin/main'], { network: true })
  }

  /** A fetch that gets past damaged notes of where GitHub's branches were, which a crash or power
   *  cut can leave. They only repeat what GitHub has, so they're dropped and fetched again. */
  private async fetch(args: string[]): Promise<void> {
    const go = (): Promise<RunResult> => this.git(['fetch', '-q', ...args], { network: true })
    try {
      await go()
    } catch (e) {
      if (!(e instanceof GitError) || !/bad object|broken|unable to resolve reference/i.test(e.message)) throw e
      if (!await this.dropBadRefs()) throw e
      console.warn('[sync] dropped damaged branch notes and fetched them again')
      await go()
    }
  }

  private async dropBadRefs(): Promise<boolean> {
    const root = `${this.dir}/.git/refs/remotes/origin`
    const names = await fsp.readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])
    let dropped = false
    for (const f of names) {
      if (!f.isFile() || f.name.endsWith('.lock')) continue
      const path = `${f.parentPath}/${f.name}`
      const text = (await fsp.readFile(path, 'utf8')).trim()
      if (text.startsWith('ref: ')) continue
      if (/^[0-9a-f]{40,64}$/.test(text) && (await this.git(['cat-file', '-e', text], { allowFail: true })).code === 0) continue
      await fsp.rm(path, { force: true })
      dropped = true
    }
    return dropped
  }

  /** `main`'s commit on GitHub, and every PC's presence, in one small request. */
  async listRemote(): Promise<{ main: string | null; presence: Map<string, string> }> {
    const out = await this.git(['ls-remote', 'origin', 'refs/heads/main', `${PRESENCE_PREFIX}*`], { network: true })
    let main: string | null = null
    const presence = new Map<string, string>()
    for (const line of out.stdout.split('\n')) {
      const [sha, ref] = line.trim().split(/\s+/)
      if (sha === undefined || ref === undefined) continue
      if (ref === 'refs/heads/main') main = sha
      else if (ref.startsWith(PRESENCE_PREFIX)) presence.set(ref.slice(PRESENCE_PREFIX.length), sha)
    }
    return { main, presence }
  }

  async remoteMain(): Promise<string | null> {
    return (await this.listRemote()).main
  }

  /** Makes the local copy exactly what's on GitHub. Nothing of value lives only here.
   *  `onIncoming` hears which files are about to change, and which PC changed them last, before
   *  their contents download: the fetch only brings what changed. `contents` then brings the bytes,
   *  with progress; the reset would download anything still missing, but says nothing meanwhile. */
  async pull(onIncoming?: (paths: string[], lastBy: string | null) => void, contents?: () => Promise<void>): Promise<string | null> {
    const main = await this.remoteMain()
    if (main === null) return null
    await this.fetch(['origin', '+refs/heads/main:refs/remotes/origin/main'])
    if (onIncoming !== undefined && await this.currentHead() !== null) {
      const diff = await this.git(['diff', '--name-only', '--no-renames', 'HEAD', 'origin/main'], { allowFail: true })
      const paths = diff.code === 0 ? diff.stdout.split('\n').map(l => l.trim()).filter(l => l.length > 0) : []
      if (paths.length > 0) {
        const subject = await this.git(['log', '-1', '--format=%s', 'origin/main'], { allowFail: true })
        onIncoming(paths, subject.code === 0 ? subject.stdout.trim() : null)
      }
    }
    await contents?.()
    await this.git(['reset', '-q', '--hard', 'origin/main'], { network: true })
    await this.git(['clean', '-fdq'])
    return main
  }

  /** Downloads what these projects have on GitHub and this PC doesn't, one project at a time, so
   *  one that's done stays done if the next fails. `without` is as for setProjects. */
  async fetchContents(projectIds: string[], without: string[],
    onProgress: (projectId: string, index: number, count: number, p: GitProgress | null) => void): Promise<void> {
    const listed = await this.git(['rev-list', '--objects', '--missing=print', '--no-walk', 'origin/main'], { allowFail: true })
    if (listed.code !== 0) return
    const missing = new Set(listed.stdout.split('\n').filter(l => l.startsWith('?')).map(l => l.slice(1).trim()))
    if (missing.size === 0) return
    const tree = await this.git(['ls-tree', '-r', '-z', 'origin/main', '--', 'data/'])
    const wanted = new Map<string, Set<string>>()
    for (const entry of tree.stdout.split('\0')) {
      const [info, path] = entry.split('\t')
      const sha = info?.split(' ')[2]
      const id = path?.split('/')[1]
      if (sha === undefined || path === undefined || id === undefined) continue
      if (!missing.has(sha) || !projectIds.includes(id) || without.some(w => path.startsWith(`${w}/`))) continue
      wanted.set(id, (wanted.get(id) ?? new Set()).add(sha))
    }
    let index = 0
    for (const [id, shas] of wanted) {
      index++
      onProgress(id, index, wanted.size, null)
      // Asked for by name, as git does itself when a checkout needs a file it doesn't have.
      const got = await this.git(['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '--progress', '--no-tags', '--no-write-fetch-head',
        '--filter=blob:none', '--stdin', 'origin'], {
        network: true, allowFail: true, input: [...shas].join('\n') + '\n', onStderr: transferReader(p => onProgress(id, index, wanted.size, p))
      })
      if (got.code === 0) continue
      // A git too old for these options: the checkout downloads them without progress.
      if (got.code === 129) return
      throw new GitError(cleanOutput(got.stderr.split(/[\r\n]+/).filter(l => /^(fatal|error):/.test(l)).join('\n')) || 'git fetch failed.', got)
    }
  }

  /** `without`: folders inside those projects to leave on GitHub. Their contents aren't downloaded,
   *  and commits from here keep them as they are. */
  async setProjects(projectIds: string[], without: string[] = []): Promise<void> {
    if (without.length === 0) {
      await this.git(['sparse-checkout', 'set', '--cone', 'catalog', ...projectIds.map(id => `data/${id}`)], { network: true })
      return
    }
    await this.git(['sparse-checkout', 'set', '--no-cone', '/*', '!/*/', '/catalog/', '/data/', '!/data/*/',
      ...projectIds.map(id => `/data/${id}/`), ...without.map(path => `!/${path}/`)], { network: true })
  }

  async disableSparse(): Promise<void> {
    await this.git(['sparse-checkout', 'disable'], { network: true })
  }

  async hasChanges(): Promise<boolean> {
    return (await this.git(['status', '--porcelain'])).stdout.trim().length > 0
  }

  async removePath(path: string): Promise<void> {
    await this.git(['rm', '-rqf', '--ignore-unmatch', '--sparse', '--', path])
  }

  /** Commits and pushes. False when another PC got there first; nothing is lost, the caller redoes it.
   *  `onProgress` gets how much of the upload git has sent so far. */
  async commitAndPush(message: string, onProgress?: (p: GitProgress) => void): Promise<boolean> {
    await this.git(['add', '-A', '--sparse'])
    await this.git(['commit', '-q', '-m', message])
    const pushed = onProgress === undefined
      ? await this.git(['push', '-q', 'origin', 'HEAD:refs/heads/main'], { network: true, allowFail: true })
      : await this.git(['push', '--progress', 'origin', 'HEAD:refs/heads/main'], { network: true, allowFail: true, onStderr: transferReader(onProgress) })
    if (pushed.code === 0) return true
    const text = pushed.stderr
    if (/non-fast-forward|fetch first|rejected|cannot lock ref/i.test(text)) return false
    throw new GitError(cleanOutput(text) || 'git push failed.', pushed)
  }

  /** Replaces the repo's history with one commit holding what's there now. */
  async startFresh(message: string): Promise<void> {
    await this.git(['checkout', '-q', '--orphan', 'delegatto-fresh'])
    await this.git(['add', '-A'])
    await this.git(['commit', '-q', '--allow-empty', '-m', message])
    await this.git(['push', '-q', '--force', 'origin', 'HEAD:refs/heads/main'], { network: true })
    await this.git(['branch', '-qM', 'main'])
    await this.fetch(['origin', '+refs/heads/main:refs/remotes/origin/main'])
    await this.git(['reset', '-q', '--hard', 'origin/main'])
  }

  /** Presence lives on a branch of its own that gets overwritten, so it never grows the repo. */
  async writePresence(deviceId: string, message: string): Promise<void> {
    const made = await this.git(['commit-tree', EMPTY_TREE, '-m', message])
    await this.git(['push', '-q', '--force', 'origin', `${made.stdout.trim()}:${PRESENCE_PREFIX}${deviceId}`], { network: true })
  }

  async readPresence(): Promise<PresenceRef[]> {
    await this.fetch(['--prune', 'origin', `+${PRESENCE_PREFIX}*:refs/remotes/origin/presence/*`])
    const out = await this.git(['for-each-ref', 'refs/remotes/origin/presence', '--format=%(refname:lstrip=4)%00%(objectname)%00%(contents)%00%00'])
    const refs: PresenceRef[] = []
    for (const record of out.stdout.split('\0\0')) {
      const [deviceId, sha, message] = record.replace(/^\s+/, '').split('\0')
      if (deviceId !== undefined && sha !== undefined && message !== undefined) refs.push({ deviceId, sha, message: message.trim() })
    }
    return refs
  }

  async currentHead(): Promise<string | null> {
    const r = await this.git(['rev-parse', '--verify', '-q', 'HEAD'], { allowFail: true })
    return r.code === 0 ? r.stdout.trim() : null
  }
}

/** How far one upload or download has got. `bytes` counts what has moved so far; git doesn't say
 *  how many there will be, so the percent counts files. */
export type GitProgress = { percent: number; bytes: number; perSecond: number | null }

const UNIT: Record<string, number> = { bytes: 1, KiB: 2 ** 10, MiB: 2 ** 20, GiB: 2 ** 30 }

/** Reads git's progress lines, such as "Receiving objects:  83% (5/6), 24.01 MiB | 1.20 MiB/s".
 *  The chunks can split a line anywhere. */
export function transferReader(onProgress: (p: GitProgress) => void): (text: string) => void {
  let buffer = ''
  let last = ''
  return text => {
    buffer += text
    const parts = buffer.split(/[\r\n]/)
    buffer = parts.pop() ?? ''
    for (const line of parts) {
      const m = /^(?:Writing|Receiving|Unpacking) objects:\s+(\d+)%[^,]*(?:, ([\d.]+) (bytes|[KMG]iB)(?: \| ([\d.]+) (bytes|[KMG]iB)\/s)?)?/.exec(line)
      if (m === null) continue
      const p: GitProgress = {
        percent: Math.min(100, Number(m[1])),
        bytes: m[2] === undefined ? 0 : Math.round(Number(m[2]) * UNIT[m[3]!]!),
        perSecond: m[4] === undefined ? null : Math.round(Number(m[4]) * UNIT[m[5]!]!)
      }
      const key = `${p.percent} ${p.bytes} ${p.perSecond}`
      if (key !== last) { last = key; onProgress(p) }
    }
  }
}

/** Where a project folder's code stands, for warnings about what a clone won't have. */
export async function codeState(run: Runner, cwd: string): Promise<{ branch: string | null; head: string | null; uncommitted: number; unpushed: number }> {
  const none = { branch: null, head: null, uncommitted: 0, unpushed: 0 }
  try {
    const head = await run('git', ['rev-parse', 'HEAD'], { cwd })
    if (head.code !== 0) return none
    const branch = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd })
    const status = await run('git', ['status', '--porcelain'], { cwd })
    let ahead = await run('git', ['rev-list', '--count', '@{u}..HEAD'], { cwd })
    // A branch that was never pushed has nothing to compare with, and none of it is on GitHub.
    if (ahead.code !== 0) ahead = await run('git', ['rev-list', '--count', 'HEAD', '--not', '--remotes'], { cwd })
    return {
      branch: branch.code === 0 ? branch.stdout.trim() : null,
      head: head.stdout.trim(),
      uncommitted: status.code === 0 ? status.stdout.split('\n').filter(l => l.trim().length > 0).length : 0,
      unpushed: ahead.code === 0 ? Number(ahead.stdout.trim()) || 0 : 0
    }
  } catch {
    return none
  }
}

/** What came of bringing a project's folder up to date. `no`: it's on another branch, or has none to follow. */
export type FolderUpdate = { kind: 'updated'; commits: number } | { kind: 'current' } | { kind: 'blocked' } | { kind: 'no' }

/** Fetches, then moves the folder's branch forward if that's all it takes. Git itself refuses
 *  when a file changed here is in the way or the branches went separate ways, and then nothing
 *  here changes. Throws when GitHub can't be reached. */
export async function updateFolder(run: Runner, cwd: string): Promise<FolderUpdate> {
  const upstream = await run('git', ['rev-parse', '--abbrev-ref', '@{u}'], { cwd })
  if (upstream.code !== 0) return { kind: 'no' }
  const fetched = await run('git', ['fetch', '--quiet'], { cwd, timeoutMs: QUICK_TIMEOUT_MS })
  if (fetched.code !== 0) throw new Error(cleanOutput(fetched.stderr) || "Couldn't reach GitHub.")
  const behind = await run('git', ['rev-list', '--count', 'HEAD..@{u}'], { cwd })
  const commits = behind.code === 0 ? Number(behind.stdout.trim()) || 0 : 0
  if (commits === 0) return { kind: 'current' }
  // Never stash the user's changes to make room, whatever their settings say.
  const moved = await run('git', ['-c', 'merge.autoStash=false', 'merge', '--ff-only', '--quiet', '@{u}'], { cwd, timeoutMs: QUICK_TIMEOUT_MS })
  return moved.code === 0 ? { kind: 'updated', commits } : { kind: 'blocked' }
}

/** Whether the folder's history already holds a commit. */
export async function hasCommit(run: Runner, cwd: string, commit: string): Promise<boolean> {
  if (!/^[0-9a-f]{40,64}$/.test(commit)) return false
  return (await run('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], { cwd })).code === 0
}
