import { describe, expect, it } from 'vitest'
import { openCatalog } from '../src/main/catalog/db'
import { splitPaneNames, withPaneProjects } from '../src/main/catalog/split-view-store'
import { panesToOpen } from '../src/main/catalog/saved-panels'
import { coerceSavedPanels, coerceSplitState, paneKey, paneShowing, panelUsable, savedPanelFor, shownProjects, type SavedPanel, type SplitPane } from '../src/shared/split-view'

const far = { remoteId: 'session_abc1', title: 'Fix login' }
const near = { sessionPk: 11, projectDir: 'D--plant' }

describe('a Remote Session in a split pane', () => {
  it('is kept in the saved state, once, and only with a real id', () => {
    const read = (panes: unknown[]): SplitPane[] | undefined => coerceSplitState({ layout: 'thirds', panes }, () => true)?.panes
    expect(read([far, near, { remoteId: 'cse_abc1', title: 'The same chat' }])).toEqual([far, near, null])
    expect(read([{ remoteId: '../evil', title: 'x' }, { remoteId: 'session_a' }, { title: 'x' }])).toEqual([null, { remoteId: 'session_a', title: 'Untitled chat' }, null])
  })

  it('is told apart from projects and other sessions', () => {
    expect(paneShowing([far, near], paneKey({ remoteId: 'session_abc1', title: 'Renamed' }), 1)).toBe(0)
    expect(paneShowing([far, near], paneKey({ remoteId: 'session_zzz', title: 'Fix login' }), -1)).toBe(-1)
    expect(shownProjects([far, null, near])).toEqual([paneKey(far), 'D--plant'])
  })

  it('goes through the catalog untouched, with its title as its name', () => {
    const db = openCatalog(':memory:')
    expect(withPaneProjects(db, [far, { remoteId: 'a b', title: 'x' }])).toEqual([far, null])
    expect(splitPaneNames(db, [far, null])).toEqual(['Fix login', null])
    const panel: SavedPanel = { id: 1, name: 'Away', layout: 'single', panes: [far] }
    expect(panesToOpen(db, panel)).toEqual([far])
    expect(coerceSavedPanels([panel])).toEqual([panel])
    expect(savedPanelFor([panel], { layout: 'single', panes: [{ remoteId: 'session_abc1', title: 'Renamed' }] })).toBe(panel)
  })

  it('makes its saved panel usable only while every session in it can be reached', () => {
    const panel: SavedPanel = { id: 1, name: 'Both', layout: 'thirds', panes: [near, far, { remoteId: 'session_b', title: 'B' }] }
    expect(panelUsable(panel, new Set(['abc1', 'b']))).toBe(true)
    expect(panelUsable(panel, new Set(['abc1']))).toBe(false)
    expect(panelUsable(panel, null)).toBe(false)
    expect(panelUsable({ ...panel, layout: 'single', panes: [near] }, null)).toBe(true)
  })
})
