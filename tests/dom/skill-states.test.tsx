// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { renderSettled } from './render'
import { SkillsSettings } from '../../src/renderer/components/SkillsSettings'

const command = (name: string, source: string) => ({ name, description: `${name} does things`, argumentHint: '', aliases: [], source, plugin: null })

describe('turning skills on and off', () => {
  it('sets a skill\'s state through Claude Code, and leaves a plugin\'s alone', async () => {
    fake.override({
      claudeInfo: () => Promise.resolve({ ok: true, info: { commands: [command('humanizer', 'user'), command('seo:audit', 'plugin')], agents: [], models: [], version: null, fetchedAt: 0 } }) as never,
      skillStates: () => Promise.resolve({ ok: true, value: [
        { name: 'humanizer', source: 'user', state: 'on', lockedBy: null, tokens: 900 },
        { name: 'seo:audit', source: 'plugin', state: 'on', lockedBy: 'plugin', tokens: 100 }
      ] }),
      setSkillState: () => Promise.resolve({ ok: true })
    })
    await renderSettled(<SkillsSettings projectCwd={'C:\\p'} />)
    const humanizer = screen.getByLabelText('How much of humanizer Claude gets') as HTMLSelectElement
    expect(humanizer.value).toBe('on')
    expect((screen.getByLabelText('How much of seo:audit Claude gets') as HTMLSelectElement).disabled).toBe(true)
    fireEvent.change(humanizer, { target: { value: 'off' } })
    expect(fake.fn('setSkillState').mock.calls).toEqual([['C:\\p', 'humanizer', 'off']])
  })
})
