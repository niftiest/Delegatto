// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import './fake-api'
import { flush } from './render'
import { Composer } from '../../src/renderer/components/Composer'

afterEach(cleanup)
const boxOf = (c: HTMLElement): HTMLTextAreaElement => c.querySelector<HTMLTextAreaElement>('.composer-input')!

describe('the message box while Delegatto catches up with other PCs', () => {
  it('cannot be typed in, keeps the draft, and gets the cursor back after', async () => {
    const props = { sessionPk: 1, running: false, cwd: 'C:\\p', onSend: vi.fn(), onInterrupt: () => {}, initialDraft: 'half a thought' }
    const view = render(<Composer {...props} catchingUp={() => {}} />); await flush()
    expect(boxOf(view.container).disabled).toBe(true)
    expect(boxOf(view.container).value).toBe('half a thought')
    expect(screen.getByText(/Checking for new messages from your other PCs/)).toBeTruthy()
    view.rerender(<Composer {...props} catchingUp={null} />); await flush()
    expect(boxOf(view.container).disabled).toBe(false)
    expect(document.activeElement).toBe(boxOf(view.container))
  })

  it('has a way past it', async () => {
    const skip = vi.fn()
    render(<Composer sessionPk={1} running={false} cwd="C:\\p" onSend={() => {}} onInterrupt={() => {}} catchingUp={skip} />); await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Type anyway' }))
    expect(skip).toHaveBeenCalled()
  })
})
