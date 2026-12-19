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
  style.textContent = ':root { --bg:#fbfaf7 } [data-theme="forest"] { --bg:#1b241f } [data-theme="terminal"] { --bg:#0c0c0c }'
  document.head.append(style)
  fake.override({ listLocalThemes: () => Promise.resolve([]) })
  await renderSettled(<Look start={{ ...DEFAULT_SETTINGS, ...over }} />); await flush()
  return fake.fn('claudePageLook').mock.calls.at(-1)?.[0]
}

describe("the chat's look, for claude.ai's pages", () => {
  beforeEach(() => { window.localStorage.clear(); document.head.innerHTML = '' })

  it("is the theme's chat background, and whether it's dark", async () => {
    expect(await open({ remotePage: 'on', theme: 'forest' })).toEqual({ color: '#1b241f', dark: true })
  })
  it("is the chat's own when Terminal only covers the chat", async () => {
    expect(await open({ remotePage: 'on', theme: 'terminal', themeScope: 'chat' })).toEqual({ color: '#0c0c0c', dark: true })
  })
  it('is not given unless the user lets Delegatto fit the pages in', async () => {
    expect(await open({ remotePage: 'ask', theme: 'forest' })).toBeNull()
  })
})
