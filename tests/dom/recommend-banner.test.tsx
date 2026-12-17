// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { RecommendBanner } from '../../src/renderer/components/RecommendBanner'

describe('the recommendation above a chat', () => {
  it('suggests compacting a full chat, with Compact now and Not now', () => {
    const act = vi.fn(); const later = vi.fn()
    const { container, getByText } = render(<RecommendBanner rec={{ kind: 'compact', percent: 84.4 }} onAct={act} onLater={later} />)
    expect(container.textContent).toContain('This chat is 84% full')
    fireEvent.click(getByText('Compact now'))
    expect(act).toHaveBeenCalledTimes(1)
    fireEvent.click(getByText('Not now'))
    expect(later).toHaveBeenCalledTimes(1)
  })

  it('suggests an audit of big instructions, naming the biggest file', () => {
    const act = vi.fn()
    const { container, getByText } = render(<RecommendBanner
      rec={{ kind: 'audit', load: { scope: 'user', memoryTokens: 15_571, skillsTokens: 9962, total: 25_533, biggest: { path: 'C:\\u\\.claude\\skills\\humanizer\\SKILL.md', tokens: 10_732 } } }}
      onAct={act} onLater={() => {}} />)
    expect(container.textContent).toContain('Your global instructions in ~/.claude load 25.5k tokens into every chat in every project, counting the list of skills')
    expect(container.textContent).toContain('humanizer/SKILL.md')
    expect(container.textContent).toContain('10.7k')
    fireEvent.click(getByText('Run audit'))
    expect(act).toHaveBeenCalledTimes(1)
  })

  it('says a settings edit is waiting for review in the terminal', () => {
    const act = vi.fn()
    const { container, getByText } = render(<RecommendBanner
      rec={{ kind: 'settings', paths: ['C:\\p\\.claude\\settings.json'] }} onAct={act} onLater={() => {}} />)
    expect(container.textContent).toContain("Claude's change to .claude/settings.json hasn't been applied yet")
    expect(container.textContent).toContain('/settings-review')
    fireEvent.click(getByText('Review in terminal'))
    expect(act).toHaveBeenCalledTimes(1)
  })

  it('counts several held settings edits, and one with no file named', () => {
    const several = render(<RecommendBanner rec={{ kind: 'settings', paths: ['a/settings.json', null] }} onAct={() => {}} onLater={() => {}} />)
    expect(several.container.textContent).toContain("2 of Claude's changes to Claude Code settings haven't been applied yet")
    several.unmount()
    const unnamed = render(<RecommendBanner rec={{ kind: 'settings', paths: [null] }} onAct={() => {}} onLater={() => {}} />)
    expect(unnamed.container.textContent).toContain("Claude's change to a Claude Code settings file hasn't been applied yet")
  })
})
