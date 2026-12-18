import { describe, expect, it } from 'vitest'
import { installedHere, installSteps, RECOMMENDED, RECOMMENDED_MARKETPLACES } from '../src/shared/recommended-plugins'
import { pluginArgsAllowed, type PluginsState } from '../src/shared/command-panels-types'

const state = (over: Partial<PluginsState> = {}): PluginsState => ({ installed: [], available: [], marketplaces: [], ...over })

describe('RECOMMENDED', () => {
  it('names a source with a link for every entry, and knows where its marketplace is', () => {
    expect(RECOMMENDED.length).toBeGreaterThan(5)
    for (const r of RECOMMENDED) {
      expect(r.source, r.id).not.toBe('')
      expect(r.sourceUrl, r.id).toMatch(/^https:\/\//)
      expect(RECOMMENDED_MARKETPLACES[r.id.slice(r.id.lastIndexOf('@') + 1)], r.id).toBeDefined()
    }
    expect(new Set(RECOMMENDED.map(r => r.id)).size).toBe(RECOMMENDED.length)
  })

  it('credits humanizer to its maker, and only deeper-not-bigger to Delegatto Developer', () => {
    expect(RECOMMENDED.find(r => r.id === 'humanizer@humanizer')).toMatchObject({ source: 'Siqi Chen' })
    expect(RECOMMENDED.filter(r => r.source === 'Delegatto Developer').map(r => r.id)).toEqual(['deeper-not-bigger@delegatto'])
  })
})

describe('installedHere', () => {
  const p = (scope: string, projectPath: string | null) => ({ id: 'unity@x', name: 'unity', marketplace: 'x', version: '1', scope, enabled: true, projectPath, mcpServers: [] })
  it('counts one installed for everything, or for this project, and not for another project', () => {
    expect(installedHere('unity@x', [p('user', null)], 'D:\\Games\\One')).toBe(true)
    expect(installedHere('unity@x', [p('project', 'd:/games/one/')], 'D:\\Games\\One')).toBe(true)
    expect(installedHere('unity@x', [p('local', 'D:\\Games\\Two')], 'D:\\Games\\One')).toBe(false)
    expect(installedHere('unity@x', [p('local', 'D:\\Games\\Two')], null)).toBe(false)
    expect(installedHere('other@x', [p('user', null)], null)).toBe(false)
  })
})

describe('installSteps', () => {
  const id = 'remotion@delegatto'
  const market = { name: 'delegatto', source: 'github', where: 'niftiest/claude-skills' }
  const install = ['install', id, '--scope', 'project']

  it('adds the marketplace first when it is missing', () => {
    expect(installSteps(id, state(), 'project')).toEqual([['marketplace', 'add', 'niftiest/claude-skills'], install])
  })

  it('updates a marketplace that does not list the plugin yet', () => {
    expect(installSteps(id, state({ marketplaces: [market] }), 'project')).toEqual([['marketplace', 'update', 'delegatto'], install])
  })

  it('only installs when the plugin is listed', () => {
    const available = [{ id, name: 'remotion', marketplace: 'delegatto', description: '', installs: null }]
    expect(installSteps(id, state({ marketplaces: [market], available }), 'project')).toEqual([install])
  })

  it('uses commands the app allows, for every entry', () => {
    for (const r of RECOMMENDED) for (const step of installSteps(r.id, state(), 'user')) expect(pluginArgsAllowed(step), step.join(' ')).toBe(true)
  })
})
