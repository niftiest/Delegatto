// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush, renderSettled } from './render'
import { Composer } from '../../src/renderer/components/Composer'
import type { Design } from '../../src/shared/designs'

const design = (id: string, isDesign = true): Design => ({ title: `Title ${id}`, url: `https://claude.ai/artifact/${id}`, kind: isDesign ? 'Design' : 'web page', design: isDesign, updatedAt: '2026-12-01T00:00:00Z' })
let pk = 7000
async function open(answer: { ok: true; value: Design[] } | { ok: false; error: string }, props: object = {}): Promise<HTMLTextAreaElement> {
  fake.override({ designs: () => Promise.resolve(answer) })
  await renderSettled(<Composer sessionPk={pk++} running={false} onSend={vi.fn()} onInterrupt={vi.fn()} designs {...props} />)
  return document.querySelector<HTMLTextAreaElement>('.composer-input')!
}
const showList = async (): Promise<void> => {
  fireEvent.click(screen.getByLabelText('Add to message')); fireEvent.click(screen.getByText('Use a design…')); await flush()
}

describe('using a claude.ai design', () => {
  it('lists designs apart from other pages, and a click asks Claude to build it', async () => {
    const box = await open({ ok: true, value: [design('a'), design('b'), design('p', false)] })
    await showList()
    expect([...document.querySelectorAll('.design-list-title')].map(e => e.textContent)).toEqual(['Designs', 'Other pages'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'title b' } })
    expect(screen.queryByText('Title a')).toBeNull()
    fireEvent.click(screen.getByText('Title b')); await flush()
    expect(box.value).toContain('Build this claude.ai design')
    expect(box.value).toContain('https://claude.ai/artifact/b')
    expect(screen.queryByRole('dialog', { name: 'Designs' })).toBeNull()
  })

  it('adds only its name and link to a message already started', async () => {
    const box = await open({ ok: true, value: [design('a')] })
    fireEvent.change(box, { target: { value: 'match the colors of' } }); box.setSelectionRange(19, 19); fireEvent.select(box)
    await showList()
    fireEvent.click(screen.getByText('Title a')); await flush()
    expect(box.value.trim()).toBe('match the colors of "Title a" https://claude.ai/artifact/a')
  })

  it('says what went wrong or that there are none, and Refresh looks again', async () => {
    await open({ ok: false, error: 'Usage limit reached' })
    await showList()
    expect(screen.getByRole('alert').textContent).toContain('Usage limit reached')
    fake.override({ designs: () => Promise.resolve({ ok: true, value: [] }) })
    fireEvent.click(screen.getByText('Refresh')); await flush()
    expect(fake.fn('designs')).toHaveBeenLastCalledWith(true)
    expect(screen.getByText(/No designs yet/)).toBeTruthy()
  })

  it('is not offered while turned off', async () => {
    await open({ ok: true, value: [] }, { designs: false })
    fireEvent.click(screen.getByLabelText('Add to message'))
    expect(screen.queryByText('Use a design…')).toBeNull()
    expect(fake.fn('designs')).not.toHaveBeenCalled()
  })

  it('can be looked at from the list without touching the message', async () => {
    const opened = vi.fn()
    const box = await open({ ok: true, value: [design('a')] }, { onOpenDesign: opened })
    await showList()
    fireEvent.click(screen.getByRole('button', { name: 'Open Title a' })); await flush()
    expect(opened).toHaveBeenCalledWith('https://claude.ai/artifact/a', 'Title a')
    expect(box.value).toBe('')
  })
})
