import { describe, it, expect } from 'vitest'
import { formatStamp, formatClock } from '../src/renderer/lib'

describe('the time on a message header', () => {
  const now = new Date(2026, 11, 17, 10, 0).getTime()
  const date = (d: Date): string => d.toLocaleDateString([], { month: 'numeric', day: 'numeric', year: '2-digit' })

  it('is just the time within the last 24 hours', () => {
    const iso = new Date(2026, 11, 16, 11, 0).toISOString()
    expect(formatStamp(iso, now)).toBe(formatClock(iso))
  })

  it('adds the date once a message is more than 24 hours old', () => {
    const then = new Date(2026, 11, 6, 1, 6)
    expect(formatStamp(then.toISOString(), now)).toBe(`${formatClock(then.toISOString())} ${date(then)}`)
    expect(date(then)).toMatch(/26/)
  })

  it('is empty without a time', () => {
    expect(formatStamp(null, now)).toBe('')
  })
})
