// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { SplitApp } from '../../src/renderer/SplitApp'
import { SavedPanels } from '../../src/renderer/components/SavedPanels'
import { AppDialogHost } from '../../src/renderer/components/AppDialog'
import type { SavedPanel, SplitState } from '../../src/shared/split-view'

const plant = channel(1, 'PlantPal')
const ledger = channel(2, 'LedgerLite')
const panes = [{ sessionPk: 11, projectDir: plant.dirName }, { sessionPk: 22, projectDir: ledger.dirName }]
const STATE: SplitState = { layout: 'halves', ratios: {}, bounds: null, maximized: false, minimized: false, open: true, panes }
const PANEL: SavedPanel = { id: 5, name: 'Morning', layout: 'halves', panes }

describe('saving the split window', () => {
  async function mount(state: SplitState, saved: SavedPanel[] = []): Promise<void> {
    fake.override({
      splitViewGet: () => Promise.resolve(state),
      savedPanels: () => Promise.resolve(saved),
      listChannels: () => Promise.resolve([plant, ledger]),
      listSessions: id => Promise.resolve([session(id === 1 ? 11 : 22)])
    })
    await renderSettled(<SplitApp />)
    await flush(5)
  }
  const button = (): HTMLElement | null => screen.queryByRole('button', { name: 'Save panel' })

  it('asks for a name, starting from the projects, and saves it', async () => {
    await mount(STATE)
    fireEvent.click(button()!)
    const box = screen.getByRole('textbox', { name: 'Panel name' }) as HTMLInputElement
    expect(box.value).toBe('PlantPal, LedgerLite')
    fireEvent.change(box, { target: { value: 'Morning' } })
    fireEvent.submit(box.form!)
    await flush()
    expect(fake.fn('savedPanelSave')).toHaveBeenCalledWith('Morning')
    expect(screen.queryByRole('textbox', { name: 'Panel name' })).toBeNull()
    await act(async () => { fake.emit('onSavedPanelsChanged', [PANEL]) })
    expect(button()).toBeNull()
    expect(screen.getByText('Morning')).toBeTruthy()
  })

  it('Esc closes the name without saving', async () => {
    await mount(STATE)
    fireEvent.click(button()!)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Panel name' }), { key: 'Escape' })
    await flush()
    expect(screen.queryByRole('textbox', { name: 'Panel name' })).toBeNull()
    expect(fake.fn('savedPanelSave')).not.toHaveBeenCalled()
  })

  it('has no button when this setup is saved, or a slot is empty', async () => {
    await mount(STATE, [{ ...PANEL, panes: [{ ...panes[0]!, sessionPk: 99 }, panes[1]!] }])
    expect(button()).toBeNull()
    await act(async () => { fake.emit('onSplitViewChanged', { ...STATE, panes: [panes[0]!, null] }) })
    await flush()
    expect(button()).toBeNull()
    await act(async () => { fake.emit('onSplitViewChanged', { ...STATE, panes: [panes[1]!, panes[0]!] }) })
    await flush()
    expect(button()).not.toBeNull()
  })
})

describe('saved panels in the sidebar', () => {
  async function mount(saved: SavedPanel[], split: SplitState | null = null): Promise<void> {
    fake.override({ savedPanels: () => Promise.resolve(saved), splitViewGet: () => Promise.resolve(split) })
    await renderSettled(<><SavedPanels channels={[plant, ledger]} /><AppDialogHost /></>)
  }
  const row = (): HTMLElement => screen.getByRole('option', { name: /Morning/ })

  it('shows nothing until a panel is saved', async () => {
    await mount([])
    expect(screen.queryByText('Saved panels')).toBeNull()
    await act(async () => { fake.emit('onSavedPanelsChanged', [PANEL]) })
    expect(screen.getByText('Saved panels')).toBeTruthy()
    expect(row().textContent).toContain('PlantPal, LedgerLite')
  })

  it('opens on a click, marks the open one, and folds', async () => {
    await mount([PANEL], STATE)
    expect(row().getAttribute('aria-selected')).toBe('true')
    fireEvent.click(row())
    expect(fake.fn('savedPanelOpen')).toHaveBeenCalledWith(5)
    await act(async () => { fake.emit('onSplitViewChanged', { ...STATE, open: false }) })
    expect(row().getAttribute('aria-selected')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: /Saved panels/ }))
    expect(screen.queryByRole('option')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Saved panels/ }))
  })

  it('renames from the right-click menu', async () => {
    await mount([PANEL])
    fireEvent.contextMenu(row())
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const box = screen.getByRole('textbox', { name: 'Panel name' }) as HTMLInputElement
    expect(box.value).toBe('Morning')
    fireEvent.change(box, { target: { value: 'Evening' } })
    fireEvent.submit(box.form!)
    await flush()
    expect(fake.fn('savedPanelRename')).toHaveBeenCalledWith(5, 'Evening')
  })

  it('asks before deleting', async () => {
    await mount([PANEL])
    const ask = async (answer: string): Promise<void> => {
      fireEvent.contextMenu(row())
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }))
      await flush()
      fireEvent.click(screen.getByRole('button', { name: answer }))
      await flush()
    }
    await ask('Cancel')
    expect(fake.fn('savedPanelDelete')).not.toHaveBeenCalled()
    await ask('Delete')
    expect(fake.fn('savedPanelDelete')).toHaveBeenCalledWith(5)
  })
})
