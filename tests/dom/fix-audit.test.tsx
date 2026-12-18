// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { fake } from './fake-api'
import { newFixChat } from '../../src/renderer/fix-audit'

it('asks before each change in this chat only, leaving the project its saved choice', async () => {
  fake.override({
    claudeDir: () => Promise.resolve('C:\\home\\.claude'),
    folderSettings: () => Promise.resolve({ skipPermissions: true }),
    newChat: () => Promise.resolve({ ok: true, sessionPk: 7, sessionId: 's' })
  })
  expect(await newFixChat('user', false)).toEqual({ ok: true, cwd: 'C:\\home\\.claude', sessionPk: 7, sessionId: 's' })
  expect(fake.fn('newChat').mock.calls[0]![0]).toMatchObject({ cwd: 'C:\\home\\.claude', skipPermissions: true })
  expect(fake.fn('setChatMode').mock.calls).toEqual([[7, 'default']])
})
