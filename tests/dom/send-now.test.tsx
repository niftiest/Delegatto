// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { renderSettled } from './render'
import { Composer } from '../../src/renderer/components/Composer'

let nextPk = 100
async function mount(running: boolean, alwaysSendNow = false) {
  const onSend = vi.fn(), onSendNow = vi.fn()
  const view = await renderSettled(<Composer sessionPk={nextPk++} running={running} onSend={onSend} onInterrupt={() => {}} alwaysSendNow={alwaysSendNow} onSendNow={onSendNow} />)
  return { onSend, onSendNow, view }
}
const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })

describe('Send now while Claude is working', () => {
  it('offers a Send now button beside Send once there is something to send', async () => {
    const { onSend, onSendNow } = await mount(true)
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull()
    type('stop and look at this')
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    const uuid = onSend.mock.calls[0]![3]
    expect(typeof uuid).toBe('string')
    expect(onSendNow).toHaveBeenCalledWith(uuid)
  })

  it('has none while Claude is idle', async () => {
    await mount(false)
    type('hello')
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull()
  })

  it('sends a queued message now from its row', async () => {
    const { onSend, onSendNow } = await mount(true)
    type('later')
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(onSendNow).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send this now' }))
    expect(onSendNow).toHaveBeenCalledWith(onSend.mock.calls[0]![3])
  })

  it('with "always", every message sent mid-turn goes now, and there is no extra button', async () => {
    const { onSend, onSendNow } = await mount(true, true)
    type('right away')
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(onSendNow).toHaveBeenCalledWith(onSend.mock.calls[0]![3])
    expect(screen.queryByRole('button', { name: 'Send this now' })).toBeNull()
  })
})
