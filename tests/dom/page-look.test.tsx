// @vitest-environment happy-dom
import { useState } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { useAppearance } from '../../src/renderer/appearance'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import type { AppSettings } from '../../src/shared/shell-types'

function Look({ start }: { start: AppSettings }) {
  const [settings, setSettings] = useState<AppSettings | null>(start)
  useAppearance(settings, setSettings)
  return null
}
async function open(over: Partial<AppSettings>): Promise<unknown> {
  const style = document.createElement('style')
  style.textContent = ':root { --bg:#fbfaf7 } [data-theme="forest"] { --bg:#1b241f; --s1:#161e1a; --s2:#222d27; --s3:#2b3831; --line:#121a16; --tx:#eef4ef; --txt:#d4dfd7; --mu:#8fa196; --accent:#23855d; --accent-hover:#1c6d4c; --on-accent:#fff; --bubble-me:#2c4a3c; --default-font:"Figtree Variable",sans-serif; --mono:monospace } [data-theme="terminal"] { --bg:#0c0c0c; --bubble-me:transparent; --s1:#0c0c0c; --s2:#1a1a1a; --s3:#262626; --line:#2a2a2a; --tx:#e6e6e6; --txt:#cccccc; --mu:#8a8a8a; --accent:#d97757; --accent-hover:#e8896b; --on-accent:#0c0c0c; --default-font:monospace; --mono:monospace }'
  document.head.append(style)
  fake.override({ listLocalThemes: () => Promise.resolve([]) })
  await renderSettled(<Look start={{ ...DEFAULT_SETTINGS, ...over }} />); await flush()
  return fake.fn('claudePageLook').mock.calls.at(-1)?.[0]
}

describe("the chat's look, for claude.ai's pages", () => {
  beforeEach(() => { window.localStorage.clear(); document.head.innerHTML = '' })

  it("is the theme's chat background, and whether it's dark", async () => {
    expect(await open({ remotePage: 'on', theme: 'forest' })).toMatchObject({ color: '#1b241f', dark: true, skin: { s1: '#161e1a', onAccent: '#ffffff', mine: '#2c4a3c', font: '"Figtree Variable",sans-serif', size: 14.5, bubbles: true } })
  })
  it("is the chat's own when Terminal only covers the chat", async () => {
    expect(await open({ remotePage: 'on', theme: 'terminal', themeScope: 'chat' })).toMatchObject({ color: '#0c0c0c', dark: true })
  })
  it("has Terminal's whole look, though its messages have no bubble color", async () => {
    expect(await open({ remotePage: 'on', theme: 'terminal', themeScope: 'chat' })).toMatchObject({ skin: { mine: '#0c0c0c', bubbles: false } })
  })
  it('is not given unless the user lets Delegatto fit the pages in', async () => {
    expect(await open({ remotePage: 'ask', theme: 'forest' })).toBeNull()
  })
})
