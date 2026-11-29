// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { Transcript } from '../../src/renderer/components/Transcript'
import { ToolCard } from '../../src/renderer/components/ToolCard'
import type { RenderItem } from '../../src/shared/types'

const shot = { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' }
const items: RenderItem[] = [
  { kind: 'text', uuid: 'q', role: 'user', ts: null, model: null, text: 'set it up' },
  { kind: 'tool', uuid: 't1', toolUseId: 'tu1', name: 'Read', input: { file_path: 'screen.png' }, result: { text: '', isError: false, images: [shot] }, subagentToolUseId: null },
  { kind: 'text', uuid: 'a1', role: 'assistant', ts: null, model: null, text: "Search didn't filter the list, so I'll tap the entries directly." }
]
const transcript = (showToolCalls: boolean) =>
  render(<Transcript items={items} hasMore={false} loadingOlder={false} loading={false} onReachTop={() => {}} showToolCalls={showToolCalls} />).container

describe('what Claude saw, on its message', () => {
  it('shows the screenshot under the message that follows it', () => {
    const c = transcript(true)
    // Like the user's own pictures: small icons on the bubble's bottom-right edge.
    const strip = c.querySelector('.claude-msg > .bubble-claude + .turn-tool-images')
    expect(strip?.querySelectorAll('img')).toHaveLength(1)
    expect(strip?.previousElementSibling?.textContent).toContain("Search didn't filter the list")
  })

  it('still shows it with tool calls hidden', () => {
    expect(transcript(false).querySelectorAll('.turn-tool-images img')).toHaveLength(1)
  })

  it('shows it inside the tool card too, once opened', () => {
    const { container } = render(<ToolCard item={items[1] as Extract<RenderItem, { kind: 'tool' }>} />)
    fireEvent.click(container.querySelector('summary')!)
    expect(container.querySelectorAll('.tool-card-images img')).toHaveLength(1)
    expect(container.querySelector('.meta')?.textContent).toBe('1 image')
  })
})
