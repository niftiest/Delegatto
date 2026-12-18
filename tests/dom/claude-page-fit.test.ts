// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NOTICE_SHOWN, PRESS_NOTICE } from '../../src/shared/claude-page-fit'

// Claude.ai runs these, so here they run as text too.
const run = (script: string): unknown => (0, eval)(script)
const notice = '<div><div><p>Sign in again to verify this device</p><p>Until then, Claude may not get messages you send from this device.</p></div><button id="go">Sign in</button><button aria-label="Dismiss">x</button></div>'

describe("claude.ai's sign-in notice", () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('is seen, and its own button pressed', () => {
    expect(run(NOTICE_SHOWN)).toBe(false)
    document.body.innerHTML = `<main><article>Hello</article>${notice}</main>`
    const pressed = vi.fn(); document.getElementById('go')!.addEventListener('click', pressed)
    expect(run(NOTICE_SHOWN)).toBe(true)
    expect(pressed).not.toHaveBeenCalled()
    expect(run(PRESS_NOTICE)).toBe(true)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('is not taken from a chat that only talks about it', () => {
    document.body.innerHTML = `<main><article>It said "Sign in again to verify this device". ${'More talk. '.repeat(60)}</article><footer><button>Sign in</button></footer></main>`
    expect(run(NOTICE_SHOWN)).toBe(false)
    expect(run(PRESS_NOTICE)).toBe(false)
  })
})
