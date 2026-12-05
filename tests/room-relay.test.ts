import { describe, it, expect } from 'vitest'
import { RoomReplyRelay } from '../src/main/rooms/relay'
import type { LiveEvent } from '../src/shared/engine-types'

const said = (text: string): LiveEvent => ({ kind: 'assistant', uuid: 'a', blocks: [{ type: 'text', text }] as never })
const ended = (extra: object = {}): LiveEvent => ({ kind: 'result', isError: false, costUsd: 0, text: '', ...extra })

describe('a group chat reply given outside the room_post tool', () => {
  it('is posted for the member when the turn the room started ends without a post', () => {
    const relay = new RoomReplyRelay()
    relay.delivered(7, false)
    expect(relay.event(7, said('Hello!'))).toBeNull()
    expect(relay.event(7, ended())).toBe('Hello!')
  })

  it('is left alone when the member posted with the tool', () => {
    const relay = new RoomReplyRelay()
    relay.delivered(7, false)
    relay.posted(7)
    relay.event(7, said('Posted my answer in the room.'))
    expect(relay.event(7, ended())).toBeNull()
  })

  it('uses only the last thing said in the turn', () => {
    const relay = new RoomReplyRelay()
    relay.delivered(7, false)
    relay.event(7, said('Let me check.'))
    relay.event(7, said('All good.'))
    expect(relay.event(7, ended())).toBe('All good.')
  })

  it('waits out a turn that was already running when the post arrived', () => {
    const relay = new RoomReplyRelay()
    relay.delivered(7, true)
    relay.event(7, said('Unrelated work in its own chat'))
    expect(relay.event(7, ended())).toBeNull()
    relay.event(7, said('Answer to the room'))
    expect(relay.event(7, ended())).toBe('Answer to the room')
  })

  it('posts nothing for a turn that was stopped or failed, or for chats the room did not start', () => {
    const relay = new RoomReplyRelay()
    relay.delivered(7, false)
    relay.event(7, said('half a'))
    expect(relay.event(7, ended({ interrupted: true }))).toBeNull()
    relay.delivered(7, false)
    relay.event(7, said('x'))
    expect(relay.event(7, ended({ isError: true }))).toBeNull()
    relay.event(8, said('my own chat'))
    expect(relay.event(8, ended())).toBeNull()
  })

  it('posts a turn once: the next turn of the chat is its own again', () => {
    const relay = new RoomReplyRelay()
    relay.delivered(7, false)
    relay.event(7, said('Hi'))
    relay.event(7, ended())
    relay.event(7, said('later, in its own chat'))
    expect(relay.event(7, ended())).toBeNull()
  })
})
