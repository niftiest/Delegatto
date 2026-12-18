// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { PluginsSettings } from '../../src/renderer/components/PluginsSettings'
import type { InstalledPlugin, PluginsState } from '../../src/shared/command-panels-types'

const installed = (id: string): InstalledPlugin => ({ id, name: id.split('@')[0]!, marketplace: id.split('@')[1]!, version: '1', scope: 'user', enabled: true, projectPath: null, mcpServers: [] })

async function open(state: Partial<PluginsState>, fail?: string): Promise<string[][]> {
  const ran: string[][] = []
  fake.override({
    pluginsList: () => Promise.resolve({ ok: true, value: { installed: [], available: [], marketplaces: [], ...state } } as never),
    pluginAction: (_cwd: string | null, args: string[]) => {
      ran.push(args)
      return Promise.resolve((args[0] === fail ? { ok: false, error: 'No network' } : { ok: true, output: '', reloaded: 0 }) as never)
    }
  })
  await renderSettled(<PluginsSettings projectCwd={null} />)
  fireEvent.click(screen.getByRole('tab', { name: 'Recommended' }))
  return ran
}
const card = (name: string): HTMLElement => screen.getByText(name, { selector: '.ms-name' }).closest<HTMLElement>('.ms-item')!

describe('Settings > Plugins > Recommended', () => {
  it('shows who made each one, with a link, and what it costs every chat', async () => {
    await open({})
    expect(within(card('Humanizer')).getByRole('link', { name: 'Siqi Chen' }).getAttribute('href')).toBe('https://github.com/blader/humanizer')
    expect(within(card('Deeper, not bigger')).getByRole('link', { name: 'Delegatto Developer' })).toBeTruthy()
    expect(card('Unity').textContent).toContain('2,049 tokens')
  })

  it('adds the marketplace, then installs', async () => {
    const ran = await open({})
    fireEvent.click(within(card('YouTube Transcript')).getByRole('button', { name: 'Install' }))
    await flush()
    expect(ran).toEqual([['marketplace', 'add', 'niftiest/claude-skills'], ['install', 'youtube-transcript@delegatto', '--scope', 'user']])
    expect(screen.getByRole('status').textContent).toContain('Installed YouTube Transcript')
  })

  it('stops at the step that failed and says why', async () => {
    const ran = await open({}, 'marketplace')
    fireEvent.click(within(card('Humanizer')).getByRole('button', { name: 'Install' }))
    await flush()
    expect(ran).toEqual([['marketplace', 'add', 'blader/humanizer']])
    expect(screen.getByRole('status').textContent).toContain('No network')
  })

  it('says Installed for the ones you have', async () => {
    await open({ installed: [installed('superpowers@claude-plugins-official')] })
    expect(within(card('Superpowers')).queryByRole('button', { name: 'Install' })).toBeNull()
    expect(card('Superpowers').textContent).toContain('Installed')
  })
})
