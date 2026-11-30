import { describe, it, expect } from 'vitest'
import { EventEmitter } from 'node:events'
import { NotificationKeeper } from '../src/main/notification-keeper'

class FakeNote extends EventEmitter {}

describe('holding notifications so their clicks arrive', () => {
  it('holds one until it is clicked, closed or fails', () => {
    const keeper = new NotificationKeeper(50)
    const a = new FakeNote(), b = new FakeNote(), c = new FakeNote()
    keeper.hold(a); keeper.hold(b); keeper.hold(c)
    expect(keeper.size).toBe(3)
    a.emit('click'); b.emit('close'); c.emit('failed')
    expect(keeper.size).toBe(0)
  })

  it('keeps only the newest ones', () => {
    const keeper = new NotificationKeeper(2)
    const notes = [new FakeNote(), new FakeNote(), new FakeNote()]
    for (const n of notes) keeper.hold(n)
    expect(keeper.size).toBe(2)
    expect(keeper.holds(notes[0]!)).toBe(false)
    expect(keeper.holds(notes[2]!)).toBe(true)
  })
})
