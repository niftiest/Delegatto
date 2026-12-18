import { describe, expect, it } from 'vitest'
import { claudeUpdater, updatesTurnedOff } from '../src/main/claude-update'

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
