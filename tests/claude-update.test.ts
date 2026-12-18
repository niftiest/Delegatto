import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { claudeUpdater, sizeInManifest, updatesTurnedOff, watchDownload } from '../src/main/claude-update'

describe('claudeUpdater', () => {
  it('runs claude update, once however often it is asked, and then lets go of the old version', async () => {
    const log: string[] = []
    let finish: (out: string) => void = () => {}
    const update = claudeUpdater({ run: args => { log.push(args.join(' ')); return new Promise(r => { finish = r }) }, updated: () => log.push('updated') })
    const both = Promise.all([update(), update()])
    finish('\u001b[32mSuccessfully updated from 2.1.319 to version 2.1.352\u001b[0m\n')
    const ok = { ok: true, value: 'Successfully updated from 2.1.319 to version 2.1.352' }
    expect(await both).toEqual([ok, ok])
    expect(log).toEqual(['update', 'updated'])
  })

  it('keeps what is running when there was nothing newer', async () => {
    let released = 0
    const r = await claudeUpdater({ run: () => Promise.resolve('Checking for updates\nClaude Code is up to date (2.1.352)\n'), updated: () => { released++ } })()
    expect(r).toEqual({ ok: true, value: 'Claude Code is up to date (2.1.352)' })
    expect(released).toBe(0)
  })

  it('names the firewall when one stopped it', async () => {
    const said = 'Error: Failed to install native update\nTelemetrySafeError: Failed to fetch version from https://downloads.claude.ai/claude-code-releases/latest after 3 attempt(s): connect EACCES 35.190.46.17:443'
    const r = await claudeUpdater({ run: () => Promise.reject(new Error(said)), updated: () => {} })()
    expect(r).toEqual({ ok: false, error: 'A firewall on this PC blocked Claude Code from downloading it. Allow claude.exe, then try again.' })
  })

  it('says why it failed, and can be tried again', async () => {
    let n = 0
    const update = claudeUpdater({ run: () => (n++ === 0 ? Promise.reject(new Error('No internet')) : Promise.resolve('done')), updated: () => {} })
    expect(await update()).toEqual({ ok: false, error: 'No internet' })
    expect((await update()).ok).toBe(true)
  })
})

describe('watchDownload', () => {
  it('follows the new download as it grows, and not one left over from before', async () => {
    const staging = join(mkdtempSync(join(tmpdir(), 'dg-staging-')), 'staging')
    const put = (folder: string, bytes: number): void => { mkdirSync(join(staging, folder), { recursive: true }); writeFileSync(join(staging, folder, 'claude.exe'), Buffer.alloc(bytes)) }
    put('2.1.340.1.1.aa', 900)
    const said: unknown[] = []
    const asked: string[] = []
    const stop = watchDownload({ staging, everyMs: 10, size: v => { asked.push(v); return Promise.resolve(400) }, say: p => said.push(p) })
    await new Promise(r => setTimeout(r, 60))
    expect(said).toEqual([])
    put('2.1.352.22372.1797625840606.108170fb', 100)
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ done: 100, total: 400 }))
    put('2.1.352.22372.1797625840606.108170fb', 400)
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ done: 400, total: 400 }))
    stop()
    const n = said.length
    put('2.1.352.22372.1797625840606.108170fb', 500)
    await new Promise(r => setTimeout(r, 60))
    expect(said.length).toBe(n)
    expect(asked).toEqual(['2.1.352'])
    rmSync(join(staging, '..'), { recursive: true, force: true })
  })

  it('still counts when the full size cannot be had', async () => {
    const staging = mkdtempSync(join(tmpdir(), 'dg-staging-'))
    const said: unknown[] = []
    const stop = watchDownload({ staging, everyMs: 10, size: () => Promise.reject(new Error('offline')), say: p => said.push(p) })
    await new Promise(r => setTimeout(r, 40))
    mkdirSync(join(staging, '2.1.352.1.2.bb')); writeFileSync(join(staging, '2.1.352.1.2.bb', 'claude.exe'), 'abc')
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ done: 3, total: null }))
    stop(); rmSync(staging, { recursive: true, force: true })
  })

  it('reads the full size from the release manifest', () => {
    const m = { platforms: { 'win32-x64': { size: 321807008 }, 'win32-arm64': { size: 'x' } } }
    expect(sizeInManifest(m, 'win32-x64')).toBe(321807008)
    expect(sizeInManifest(m, 'win32-arm64')).toBeNull()
    expect(sizeInManifest(null, 'win32-x64')).toBeNull()
  })
})

describe('updatesTurnedOff', () => {
  it('follows the switches Claude Code has, in the environment or its settings file', () => {
    expect(updatesTurnedOff({}, null)).toBe(false)
    expect(updatesTurnedOff({ DISABLE_AUTOUPDATER: '1' }, null)).toBe(true)
    expect(updatesTurnedOff({ DISABLE_UPDATES: 'true' }, null)).toBe(true)
    expect(updatesTurnedOff({ DISABLE_AUTOUPDATER: '0' }, '{}')).toBe(false)
    expect(updatesTurnedOff({}, '{"env":{"DISABLE_AUTOUPDATER":"1"}}')).toBe(true)
    expect(updatesTurnedOff({}, '{"env":{"DISABLE_AUTOUPDATER":1}}')).toBe(true)
    expect(updatesTurnedOff({}, 'not json')).toBe(false)
    expect(updatesTurnedOff({}, 'null')).toBe(false)
  })
})
