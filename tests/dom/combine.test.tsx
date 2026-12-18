// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled, session } from './render'
import { Blade } from '../../src/renderer/components/Blade'
import { CombineDialog } from '../../src/renderer/components/CombineDialog'
import type { CombineChat, CombineRun } from '../../src/shared/combine-types'

const chat = (pk: number, over: Partial<CombineChat> = {}): CombineChat => ({ pk, title: `Chat ${pk}`, lastTs: '2026-12-01T00:00:00Z', messageCount: pk * 10, chars: 10_000, blocked: null, ...over })
const run = (over: Partial<CombineRun> = {}): CombineRun => ({
  status: 'ready', step: '', done: 3, total: 3, main: { pk: 1, title: 'Chat 1' }, chats: [{ pk: 2, title: 'Chat 2' }, { pk: 3, title: 'Chat 3' }],
  notes: 'the notes', added: '', costUsd: 0.1, error: null, kept: [], folder: null, ...over
})
async function open(r: CombineRun | null, chats = [chat(1), chat(2), chat(3)]): Promise<() => void> {
  fake.override({ combineChats: () => Promise.resolve(chats) })
  const onClose = vi.fn()
  await renderSettled(<CombineDialog projectId={9} name="Proj" run={r} onClose={onClose} />)
  return onClose
}
const start = (): HTMLButtonElement => screen.getByRole('button', { name: 'Write notes' }) as HTMLButtonElement

describe('combining chats', () => {
  it('keeps the longest chat and combines the rest, until you choose otherwise', async () => {
    await open(null)
    expect((screen.getByRole('radio', { name: /Chat 3/ }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: /Chat 1/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Chat 2/ }))
    fireEvent.click(start())
    await flush()
    expect(fake.fn('combineStart').mock.calls).toEqual([[9, 1, [3]]])
    expect(fake.fn('combineApply')).not.toHaveBeenCalled()
  })

  it('leaves out a chat that’s busy, and needs at least one to combine', async () => {
    await open(null, [chat(2), chat(1, { blocked: 'It’s still working.' })])
    expect((screen.getByRole('checkbox', { name: /Chat 1/ }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText(/still working/)).toBeTruthy()
    expect(start().disabled).toBe(true)
  })

  it('says why it couldn’t start', async () => {
    await open(null)
    fake.override({ combineStart: () => Promise.resolve('No good') })
    fireEvent.click(start())
    await flush()
    expect(screen.getByRole('alert').textContent).toContain('No good')
  })

  it('deletes only after you read the notes and agree, with your edits', async () => {
    await open(run({ added: '- one' }))
    expect(document.body.textContent).toContain('Chat 2')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add notes and delete 2 chats' }))
    expect(fake.fn('combineApply').mock.calls).toEqual([[9, 'edited']])
  })

  it('can’t be closed while it deletes, and says what it kept', async () => {
    const onClose = await open(run({ status: 'applying', step: 'Deleting old chats, 1 of 2' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('reports the result, and forgets it when closed', async () => {
    const onClose = await open(run({ status: 'done', kept: [{ title: 'Chat 3', why: 'It’s open in a terminal.' }], folder: 'C:\\x' }))
    expect(document.body.textContent).toContain('1 chat combined into “Chat 1” and deleted')
    expect(document.body.textContent).toContain('It’s open in a terminal.')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(fake.fn('combineDismiss')).toHaveBeenCalledWith(9)
    expect(onClose).toHaveBeenCalled()
  })

  it('is offered above the chats, where its progress shows too', () => {
    const onCombine = vi.fn()
    const blade = (r: CombineRun | null) => <Blade sessions={[session(1), session(2)]} selectedId={1} collapsed={false} width={200} onToggle={() => {}} onSelect={() => {}} onDelete={() => {}} combine={r} onCombine={onCombine} />
    const { rerender } = render(blade(null))
    fireEvent.click(screen.getByRole('button', { name: 'Combine chats…' }))
    expect(onCombine).toHaveBeenCalled()
    rerender(blade(run({ status: 'working', step: 'Writing notes' })))
    expect(screen.getByRole('button', { name: 'Combining: Writing notes' })).toBeTruthy()
    rerender(blade(run()))
    expect(screen.getByRole('button', { name: 'Combined notes are ready' })).toBeTruthy()
  })
})
