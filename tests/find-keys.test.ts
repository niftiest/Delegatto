import { describe, expect, it } from 'vitest'
import { findKeys, swapKeys } from '../src/shared/find-keys'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
/** A made-up key body, the same every run. Built here so no real-looking key sits in the repo. */
function body(length: number, from = LETTERS, seed = 7): string {
  let n = seed
  return Array.from({ length }, () => { n = (n * 1103515245 + 12345) % 2147483648; return from[Math.floor(n / 65536) % from.length] }).join('')
}
const HEX = '0123456789abcdef'

describe('finding keys in a message', () => {
  const known: Array<[string, string, string]> = [
    ['Anthropic', 'sk-ant-' + 'api03-' + body(40), 'CLAUDE_KEY'],
    ['OpenAI', 'sk-' + 'proj-' + body(48), 'OPENAI_API_KEY'],
    ['OpenRouter', 'sk-' + 'or-v1-' + body(64, HEX), 'OPENROUTER_API_KEY'],
    ['GitHub', 'gh' + 'p_' + body(36), 'GITHUB_TOKEN'],
    ['GitLab', 'gl' + 'pat-' + body(20), 'GITLAB_TOKEN'],
    ['Stripe', 'sk' + '_test_' + body(24), 'STRIPE_SECRET_KEY'],
    ['Google', 'AI' + 'za' + body(35), 'GOOGLE_API_KEY'],
    ['AWS', 'AK' + 'IA' + body(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'), 'AWS_ACCESS_KEY_ID'],
    ['Hugging Face', 'h' + 'f_' + body(34), 'HF_TOKEN'],
    ['npm', 'np' + 'm_' + body(36), 'NPM_TOKEN'],
    ['Groq', 'gs' + 'k_' + body(52), 'GROQ_API_KEY'],
    ['SendGrid', 'S' + 'G.' + body(22) + '.' + body(43), 'SENDGRID_API_KEY']
  ]
  for (const [service, key, name] of known) {
    it(`knows a key from ${service}`, () => {
      const found = findKeys(`use this one: ${key}, then run it`)
      expect(found.map(f => f.value)).toEqual([key])
      expect(found[0]!.what).toContain(service)
      expect(found[0]!.suggested).toBe(name)
      expect(found[0]!.masked).not.toContain(key.slice(5, -3))
    })
  }

  it('knows passwords by what is said about them', () => {
    const pw = 'hunter' + '2Blue!'
    for (const text of [`password: ${pw}`, `the password is ${pw}`, `my pw is "${pw}"`, `DB_PASSWORD=${pw}`, `pwd = '${pw}'`, `pass: ${pw}`, `login with user bob and password ${pw}`]) {
      expect(findKeys(text).map(f => f.value), text).toEqual([pw])
    }
    expect(findKeys(`postgres://bob:${pw}@db.local/app`).map(f => f.value)).toEqual([pw])
  })

  it('shows little of a short one', () => {
    expect(findKeys('password: hunter' + '2Blue')[0]!.masked).toBe('h…e')
  })

  it('takes the whole of a private key', () => {
    const key = ['-----BEGIN', 'RSA PRIVATE', `KEY-----\n${body(64)}\n${body(64)}\n-----END`, 'RSA PRIVATE KEY-----'].join(' ')
    expect(findKeys(`here:\n${key}\nthanks`).map(f => f.value)).toEqual([key])
  })

  it('knows a password with brackets in it', () => {
    const pw = '4-7Kq' + 'R]@$m2'
    expect(findKeys(`password: ${pw}`).map(f => f.value)).toEqual([pw])
  })

  it('knows a key with no known shape by its label, or by looking random', () => {
    const hex = body(32, HEX)
    const random = body(32)
    expect(findKeys(`here is my api key ${hex}`).map(f => f.value)).toEqual([hex])
    expect(findKeys(`Authorization: Bearer ${random}`).map(f => f.value)).toEqual([random])
    expect(findKeys(`try ${random} please`).map(f => f.value)).toEqual([random])
    expect(findKeys(random).map(f => f.value)).toEqual([random])
  })

  it('names the variable after the one in the message', () => {
    const key = body(32)
    expect(findKeys(`TAVILY_API_KEY=${key}`)[0]!.suggested).toBe('TAVILY_API_KEY')
    expect(findKeys(`try ${key}`)[0]!.suggested).toBe('MY_KEY')
    expect(findKeys(`password is abc${body(9)}1`)[0]!.suggested).toBe('MY_PASSWORD')
    // Claude Code would sign in with this one and bill it.
    expect(findKeys(`ANTHROPIC_API_KEY=${'sk-ant-' + body(40)}`)[0]!.suggested).toBe('CLAUDE_KEY')
  })

  it('lists each key once, however it was found', () => {
    const key = 'gh' + 'p_' + body(36)
    expect(findKeys(`token=${key} and again ${key}`)).toHaveLength(1)
  })

  it('leaves ordinary messages alone', () => {
    const fine = [
      'the password field is broken, and the password is required',
      'password: string; token: string | null',
      'const apiKey = process.env.OPENAI_API_KEY_2',
      'API_KEY=OPENAI_API_KEY_2 works',
      'password = getPassword1()',
      'token: config.auth.token2',
      `git show ${body(40, HEX)}`,
      'session 146e48fe-dbbc-405d-87e1-ee5482f3ddc1 is stuck',
      'C:\\Users\\bob\\Documents\\MyProject2024Final\\SourceCode\\App.tsx',
      'D:/GIT/SomeLongProjectName2/src/renderer/components/SavedPanels.tsx',
      'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
      'getUserById2FromDatabaseAndReturnAsJson',
      'System.Collections.Generic.Dictionary`2[System.String,System.Int32]',
      'TestThatTheThingWorks_WhenGiven3Arguments_ReturnsTrue',
      'release-2026-12-18-Build-Number-1042-Windows-x64-Setup',
      '"integrity": "sha512-' + body(86) + '=="',
      'your key is sk-ant-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
      'the key is to press Ctrl+Shift+F12', 'api key rotation2 notes', 'bump max_tokens: 1200000000',
      'use /codex-review, then pass the results2 to me'
    ]
    for (const text of fine) expect(findKeys(text).map(f => f.value), text).toEqual([])
  })

  it('is quick on a big paste', () => {
    const big = `${'at Object.<anonymous> (C:\\app\\index2.js:10:5) '.repeat(20_000)}${body(300_000)}`
    const started = performance.now()
    findKeys(big)
    expect(performance.now() - started).toBeLessThan(1500)
  })
})

describe('swapping keys for names', () => {
  it('puts the name everywhere the value was', () => {
    expect(swapKeys('a KEY1 b KEY1 c', [{ value: 'KEY1', name: 'MY_KEY' }])).toBe('a MY_KEY b MY_KEY c')
  })
})
