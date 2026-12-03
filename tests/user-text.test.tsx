import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { UserText } from '../src/renderer/components/Markdown'
import { sentCommand, scrollAnchor, anchorDrift } from '../src/renderer/lib'

vi.mock('../src/renderer/api', () => ({ api: { openLink: () => Promise.resolve() } }))

describe('a slash command at the start of a sent message', () => {
  it('splits off the command name and keeps the rest', () => {
    expect(sentCommand('/humanizer fix this paragraph')).toEqual({ name: 'humanizer', rest: ' fix this paragraph' })
    expect(sentCommand('/deeper-not-bigger')).toEqual({ name: 'deeper-not-bigger', rest: '' })
    expect(sentCommand('/superpowers:brainstorming\nmulti\nline')).toEqual({ name: 'superpowers:brainstorming', rest: '\nmulti\nline' })
  })

  it('leaves ordinary text and paths alone', () => {
    expect(sentCommand('use /humanizer later')).toBeNull()
    expect(sentCommand('/usr/bin/env is missing')).toBeNull()
    expect(sentCommand('/ alone')).toBeNull()
    expect(sentCommand('//comment')).toBeNull()
  })

  it('shows the name as a chip, followed by the rest as text', () => {
    const out = renderToStaticMarkup(<UserText text="/humanizer fix this" />)
    expect(out).toContain('<span class="skill-chip" title="/humanizer">humanizer</span>')
    expect(out).toContain(' fix this')
    expect(out).not.toContain('/humanizer fix')
  })

  it('shows plain text without a chip', () => {
    expect(renderToStaticMarkup(<UserText text="hello /there" />)).not.toContain('skill-chip')
  })
})

describe('keeping the message in view while older ones load above', () => {
  // Each box: its top and bottom on screen, and the message it shows.
  const boxes = [
    { msg: 'a', top: -300, bottom: -120 },
    { msg: 'b', top: -100, bottom: 40 },
    { msg: 'c', top: 60, bottom: 400 }
  ]

  it('anchors on the first message still showing at the top of the chat', () => {
    expect(scrollAnchor(boxes, 0)).toEqual({ msg: 'b', offset: -100 })
  })

  it('has no anchor when nothing reaches the view', () => {
    expect(scrollAnchor([{ msg: 'a', top: -300, bottom: -10 }], 0)).toBeNull()
  })

  it('scrolls by however far the anchored message moved', () => {
    // 2 400 px of older messages, a day divider gone and the "scroll up" row gone: the message moved 2 352 px.
    expect(anchorDrift({ msg: 'b', offset: -100 }, 2252)).toBe(2352)
    expect(anchorDrift({ msg: 'b', offset: -100 }, -100.2)).toBe(0)
  })
})
