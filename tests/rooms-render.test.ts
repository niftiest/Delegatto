import { describe, it, expect } from 'vitest'
import { buildRenderItems } from '../src/main/jsonl/render'
import { displayText, roomMessage } from '../src/main/jsonl/synthetic'
import { deliveryText } from '../src/main/rooms/format'
import type { Room, RoomPost } from '../src/shared/rooms'

const room = { id: 1, name: 'launch', purpose: '', dropDir: null, paused: false, agentStreak: 0, createdAt: 0 } as unknown as Room
const post = { id: 3, roomId: 1, author: 'user', text: 'Logo is ready, @webdev take it\nfrom D:\\drop', delivered: [], ts: 0 } as unknown as RoomPost
const text = deliveryText(room, post, '@you', '@designer: started the logo', 'You are @webdev in #launch.')

describe('a group chat delivery in a member chat', () => {
  it('reads back the room, the author and the post', () => {
    expect(roomMessage(text)).toEqual({ room: '#launch', from: '@you', body: 'Logo is ready, @webdev take it\nfrom D:\\drop' })
    expect(roomMessage('hello')).toBeNull()
  })

  it('renders as one notice labeled with the room and author, holding the post', () => {
    const row = { type: 'user', uuid: 'u1', timestamp: '2026-11-28T00:00:00Z', message: { role: 'user', content: [{ type: 'text', text }] } }
    const items = buildRenderItems([row as never])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'notice', label: 'From #launch · @you', text: 'Logo is ready, @webdev take it\nfrom D:\\drop' })
  })

  it('previews and searches as the post alone', () => {
    expect(displayText({}, text)).toBe('Logo is ready, @webdev take it\nfrom D:\\drop')
  })
})
