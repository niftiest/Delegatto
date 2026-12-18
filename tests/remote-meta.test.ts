import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openCatalog, type Catalog } from '../src/main/catalog/db'
import { createGroup, deleteGroup, setChannelGroup, setFriendlyName, setHidden, setStarred } from '../src/main/catalog/metadata'
import { noteRemoteChats, remoteMetas } from '../src/main/catalog/remote-meta'
import { isRemoteDir, remoteDirName, type RemoteChat } from '../src/shared/remote-chats'

const chat = (id: string, over: Partial<RemoteChat> = {}): RemoteChat => ({ id: `session_${id}`, title: `Chat ${id}`, place: 'app · dev', detail: 'Done', state: 'working', connected: true, lastEventAt: '2026-12-18T08:00:00Z', local: null, ...over })

describe('what the user set for remote sessions', () => {
  let dir: string
  let db: Catalog
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rm-')); db = openCatalog(join(dir, 'c.db')) })
  afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

  it('is kept under the session, whichever prefix its id has, and apart from projects', () => {
    expect(remoteDirName('cse_A')).toBe(remoteDirName('session_A'))
    expect(isRemoteDir(remoteDirName('session_A'))).toBe(true)
    expect(isRemoteDir('D--GIT-app')).toBe(false)
    setStarred(db, 'D--GIT-app', true)
    setFriendlyName(db, remoteDirName('session_A'), 'Shop')
    expect(remoteMetas(db).map(m => [m.id, m.meta.friendlyName])).toEqual([['A', 'Shop']])
  })

  it('comes with how each one last looked, so it can be shown while offline', () => {
    setStarred(db, remoteDirName('session_A'), true)
    noteRemoteChats(db, [chat('A'), chat('B')])
    const seen = { title: 'Chat A', place: 'app · dev', detail: 'Done', lastEventAt: '2026-12-18T08:00:00Z' }
    expect(remoteMetas(db)).toMatchObject([{ id: 'A', seen }])
    // Gone from the list: what was known stays.
    noteRemoteChats(db, [])
    expect(remoteMetas(db)).toMatchObject([{ id: 'A', seen }])
  })

  it('knows one set just now from the list already shown', () => {
    noteRemoteChats(db, [chat('B')])
    setHidden(db, remoteDirName('session_B'), true)
    expect(remoteMetas(db)).toMatchObject([{ id: 'B', meta: { hidden: true }, seen: { title: 'Chat B' } }])
    noteRemoteChats(db, [])
    expect(remoteMetas(db)).toMatchObject([{ id: 'B', seen: { title: 'Chat B' } }])
  })

  it('leaves a group that is deleted', () => {
    const g = createGroup(db, 'Work')
    setChannelGroup(db, remoteDirName('session_A'), g)
    deleteGroup(db, g)
    expect(remoteMetas(db)[0]!.meta.groupId).toBeNull()
  })
})
