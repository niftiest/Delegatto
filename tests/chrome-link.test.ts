import { describe, expect, it, vi } from 'vitest'
import { chromePath, parseChrome, reconnectChrome } from '../src/main/engine/chrome-link'
import { appCommandOf } from '../src/renderer/lib'

const dialog = { allowed: true, installed: true, connected: true, paired_browser: 'HomePC', urls: { reconnect: 'https://clau.de/chrome/reconnect', permissions: 'https://clau.de/chrome/permissions' } }
const browsers = { browsers: [{ device_id: 'd1', name: 'Browser 1', os_platform: 'Windows', current: false }] }

describe('Claude in Chrome from a chat', () => {
  it('/chrome opens its own panel', () => { expect(appCommandOf('/chrome')).toEqual({ kind: 'chrome' }) })

  it("reads Claude Code's answers, and shows no more than it can trust", () => {
    expect(parseChrome(dialog, browsers, true)).toEqual({ on: true, installed: true, connected: true, paired: 'HomePC', browsers: [{ id: 'd1', name: 'Browser 1', platform: 'Windows', current: false }], reconnectUrl: 'https://clau.de/chrome/reconnect', permissionsUrl: 'https://clau.de/chrome/permissions' })
    const odd = parseChrome({ urls: { reconnect: 'file:///c:/x.exe', permissions: 'https://evil.example/' } }, { browsers: [{ name: 'no id' }, null] }, false)
    expect(odd).toEqual({ on: false, installed: false, connected: false, paired: null, browsers: [], reconnectUrl: 'https://clau.de/chrome/reconnect', permissionsUrl: 'https://clau.de/chrome/permissions' })
  })

  it('opens the reconnect page, joins the chat to it again, and waits for the extension', async () => {
    const steps: string[] = []; let looks = 0
    const ask = vi.fn(async (what: string) => {
      steps.push(what)
      return what === 'get_chrome_dialog' ? { ...dialog, connected: ++looks > 2 } : what === 'get_chrome_browsers' ? browsers : {}
    })
    const open = vi.fn((url: string) => { steps.push(url) })
    const state = await reconnectChrome({ ask, open, on: true, sleep: async () => { steps.push('wait') } })
    expect(state.connected).toBe(true)
    expect(open).toHaveBeenCalledWith('https://clau.de/chrome/reconnect')
    expect(steps.indexOf('https://clau.de/chrome/reconnect')).toBeLessThan(steps.indexOf('mcp_reconnect'))
    expect(ask).toHaveBeenCalledWith('mcp_reconnect', { serverName: 'claude-in-chrome' })
  })
  it('stops waiting after a while, and a refused join is no reason to give up', async () => {
    let waits = 0
    const ask = async (what: string): Promise<unknown> => { if (what === 'mcp_reconnect') throw new Error('no'); return what === 'get_chrome_dialog' ? { ...dialog, connected: false } : browsers }
    expect((await reconnectChrome({ ask, open: () => {}, on: true, sleep: async () => { waits++ } })).connected).toBe(false)
    expect(waits).toBeLessThan(20)
  })

  it('finds Chrome itself, since the default browser may be another', () => {
    const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }
    const at = 'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
    expect(chromePath(env, p => p === at)).toBe(at)
    expect(chromePath(env, () => false)).toBeNull()
  })
})
