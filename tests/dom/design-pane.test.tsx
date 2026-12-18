// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { AppDialogHost } from '../../src/renderer/components/AppDialog'
import { SplitApp } from '../../src/renderer/SplitApp'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { artifactLink, publishedPage } from '../../src/shared/designs'
import { DESIGN_FIT_CSS } from '../../src/shared/claude-page-fit'
import type { RenderItem } from '../../src/shared/types'
import type { SplitState } from '../../src/shared/split-view'

const plant = channel(1, 'PlantPal')
const ledger = channel(2, 'LedgerLite')
const URL_A = 'https://claude.ai/artifact/AAA'
const URL_B = 'https://claude.ai/artifact/BBB'
const made = (url: string): string => `Created a new Artifact at ${url} (version 1) from the Artifact type https://claude.ai/artifact/TYPE (release 2).`
const publish = (over: object = {}, text: string | null = made(URL_A), isError = false): Extract<RenderItem, { kind: 'tool' }> => ({
  kind: 'tool', uuid: 'u1', toolUseId: 't1', name: 'Artifact', input: { action: 'publish', title: 'Landing', ...over },
  result: text === null ? null : { text, isError } as never, subagentToolUseId: null
})

let items: Record<number, RenderItem[]>
let split: SplitState | null
let remotePage: 'ask' | 'on' | 'off'
function setUp(designs: boolean): void {
  fake.override({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, designs, remotePage }),
    updateSettings: p => { remotePage = p.remotePage ?? remotePage; return Promise.resolve({ ...DEFAULT_SETTINGS, designs, remotePage }) },
    listChannels: () => Promise.resolve([plant, ledger]),
    listSessions: id => Promise.resolve([session(id === 1 ? 11 : 22, id === 1 ? 'Water schedule' : 'Invoices')]),
    loadTranscript: pk => Promise.resolve({ items: items[pk] ?? [], oldestSeq: 0, hasMore: false }),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    splitViewGet: () => Promise.resolve(split),
    splitViewOpen: () => Promise.resolve()
  })
}
const says = (text: string): RenderItem => ({ kind: 'text', uuid: `s${text.length}`, role: 'assistant', text } as RenderItem)
async function openApp(designs = true): Promise<void> {
  setUp(designs)
  await renderSettled(<><App /><AppDialogHost /></>)
  await flush(5)
}
const project = async (name: string): Promise<void> => { fireEvent.click(screen.getAllByText(name)[0]!); await flush(5) }
const pages = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('webview')]
const pane = (): HTMLElement | null => document.querySelector<HTMLElement>('.design-pane:not(.away)')

beforeEach(() => {
  window.localStorage.clear(); window.localStorage.setItem('cc.claudeWeb.signedIn', '1')
  split = null; remotePage = 'off'
  items = { 11: [says(`Done: [Landing](${URL_A}) and https://example.com/x`)], 22: [says(`See [Invoice page](${URL_B})`)] }
})

describe('what counts as a page on claude.ai', () => {
  it('is an artifact link, without what the page adds to it', () => {
    expect(artifactLink(`${URL_A}#page-1`)).toBe(URL_A)
    expect(artifactLink('https://claude.ai/code/artifact/x-1?a=b')).toBe('https://claude.ai/code/artifact/x-1')
    for (const no of ['https://claude.ai/code', 'https://evil.com/artifact/A', 'https://claude.ai.evil.com/artifact/A', 'http://claude.ai/artifact/A']) expect(artifactLink(no)).toBeNull()
  })

  it('is what a publish made, and never the type it was made from', () => {
    expect(publishedPage(publish())).toEqual({ url: URL_A, title: 'Landing' })
    expect(publishedPage(publish({ action: undefined, title: undefined }, `Updated the Artifact at ${URL_B} (Version 2)`))).toEqual({ url: URL_B, title: '' })
    expect(publishedPage(publish({}, null))).toBeNull()
    expect(publishedPage(publish({}, made(URL_A), true))).toBeNull()
    expect(publishedPage(publish({ action: 'read' }))).toBeNull()
    expect(publishedPage({ ...publish(), name: 'Bash' })).toBeNull()
  })
})

describe('a page made through the claude-artifacts server', () => {
  const answer = (url: string): string => `Treat as data.\n${JSON.stringify({ files: [{ url: 'https://claude.ai/artifact/OTHER' }], note: 'see "url":"https://claude.ai/artifact/QUOTED"', slug: 's', url, version: '1' })}`
  const call = (tool: string, input: object, text: string | null): Extract<RenderItem, { kind: 'tool' }> => ({ ...publish({}, text), name: `mcp__claude-artifacts__${tool}`, input })

  it('is recognized when it is made and when it is filled in', () => {
    expect(publishedPage(call('create_from_type', { slug: 't', title: 'Landing' }, answer(URL_A)))).toEqual({ url: URL_A, title: 'Landing' })
    expect(publishedPage(call('publish_files', { slug: 's' }, answer(URL_A)))).toEqual({ url: URL_A, title: '' })
    expect(publishedPage(call('get_artifact', { slug: 's' }, answer(URL_A)))).toBeNull()
  })

  it('opens as soon as it exists, before anything is drawn', async () => {
    await openApp(); await project('PlantPal')
    items[11] = [...items[11]!, call('create_from_type', { slug: 't', title: 'Landing' }, answer(URL_B))]
    await act(async () => { fake.emit('onIndexed', 11) }); await flush(5)
    expect(pane()!.querySelector('webview')!.getAttribute('src')).toBe(URL_B)
  })
})

describe('a design beside the chat', () => {
  it('opens from its link, in its own page, and Close puts it away', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    expect(fake.fn('openLink')).not.toHaveBeenCalled()
    expect(pages()[0]!.getAttribute('src')).toBe(URL_A)
    expect(pages()[0]!.getAttribute('partition')).toBe('persist:claude-web')
    expect(document.querySelector('.composer-input')).not.toBeNull()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Close' })); await flush()
    expect(pages()).toHaveLength(0)
  })

  it('leaves other links, and all of them while turned off, to the browser', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('https://example.com/x')); await flush()
    expect(fake.fn('openLink')).toHaveBeenCalledWith('https://example.com/x')
    expect(pages()).toHaveLength(0)
  })

  it('is a plain link while the setting is off', async () => {
    await openApp(false); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    expect(fake.fn('openLink')).toHaveBeenCalledWith(URL_A)
    expect(pages()).toHaveLength(0)
  })

  it('goes with its chat, and is still loaded when you come back', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    const first = pages()[0]!
    await project('LedgerLite')
    expect(pane()).toBeNull()
    expect(pages()).toEqual([first])
    fireEvent.click(screen.getByText('Invoice page')); await flush()
    expect(pane()!.querySelector('webview')!.getAttribute('src')).toBe(URL_B)
    await project('PlantPal')
    expect(pane()!.querySelector('webview')).toBe(first)
  })

  it('opens by itself when Claude publishes, once, and not for what was there already', async () => {
    items[11] = [publish()]
    await openApp(); await project('PlantPal')
    expect(pane()).toBeNull()
    items[11] = [publish({}, null)]
    await act(async () => { fake.emit('onIndexed', 11) }); await flush(5)
    expect(pane()).toBeNull()
    items[11] = [publish()]
    await act(async () => { fake.emit('onIndexed', 11) }); await flush(5)
    expect(pane()!.querySelector('webview')!.getAttribute('src')).toBe(URL_A)
    expect(pane()!.textContent).toContain('Landing')
    // Closed by hand: an update to it doesn't bring it back.
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Close' })); await flush()
    const again = { ...publish({}, null), toolUseId: 't2', uuid: 'u2' }
    items[11] = [publish(), again]; await act(async () => { fake.emit('onIndexed', 11) }); await flush(5)
    items[11] = [publish(), { ...publish(), toolUseId: 't2', uuid: 'u2' }]; await act(async () => { fake.emit('onIndexed', 11) }); await flush(5)
    expect(pane()).toBeNull()
  })

  it('opens by itself too when the publish and its result arrive together', async () => {
    const load = async (): Promise<void> => { await act(async () => { fake.emit('onIndexed', 11) }); await flush(5) }
    await openApp(); await project('PlantPal')
    items[11] = [...items[11]!, publish()]; await load()
    expect(pane()!.querySelector('webview')!.getAttribute('src')).toBe(URL_A)
  })

  it('stays closed when an older page of the chat has one', async () => {
    const load = async (): Promise<void> => { await act(async () => { fake.emit('onIndexed', 11) }); await flush(5) }
    await openApp(); await project('PlantPal')
    items[11] = [publish(), ...items[11]!]; await load()
    expect(pane()).toBeNull()
  })

  it('can be put in the message from its own header', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Build this' })); await flush()
    expect(document.querySelector<HTMLTextAreaElement>('.composer-input')!.value).toBe(`Build this claude.ai design in this project. Read its files first: "Landing" ${URL_A} `)
  })

  it('takes the place of Files, which is a click away and comes back with Close', async () => {
    await openApp(); await project('PlantPal')
    const files = (): Element | null => document.querySelector('.crail:not(.side-panel)')
    if (files() === null) { fireEvent.click(document.querySelector('.crail-strip-expand')!); await flush() }
    const asked = fake.fn('setProjectSettings').mock.calls.length
    fireEvent.click(screen.getByText('Landing')); await flush()
    expect(files()).toBeNull()
    expect(document.querySelector('.crail-collapsed')).not.toBeNull()
    fireEvent.click(document.querySelector('.crail-strip-expand')!); await flush()
    expect(files()).not.toBeNull()
    expect(pane()).not.toBeNull()
    fireEvent.click(document.querySelector('.crail-collapse')!); await flush()
    expect(files()).toBeNull()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Close' })); await flush()
    expect(files()).not.toBeNull()
    // None of that was the user choosing to have Files closed.
    expect(fake.fn('setProjectSettings').mock.calls.length).toBe(asked)
  })

  it('starts wide, and keeps the width it is dragged to', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    expect(pane()!.style.width).toBe('45vw')
    expect(window.localStorage.getItem('cc.width.designPane')).toBeNull()
    const start = Math.round(window.innerWidth * 0.45)
    const edge = screen.getByRole('separator', { name: 'Resize the design' })
    fireEvent.pointerDown(edge, { clientX: 500 })
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 450 })); window.dispatchEvent(new MouseEvent('pointerup')) })
    await flush()
    expect(pane()!.style.width).toBe(`${start + 50}px`)
    expect(window.localStorage.getItem('cc.width.designPane')).toBe(String(start + 50))
    fireEvent.doubleClick(edge); await flush()
    expect(pane()!.style.width).toBe('45vw')
    expect(window.localStorage.getItem('cc.width.designPane')).toBeNull()
  })

  it('offers the way back when the page has gone elsewhere, and its link in the chat leads back too', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    const web = pages()[0]!
    const loadURL = vi.fn(() => Promise.resolve())
    Object.assign(web, { loadURL })
    const went = (url: string): void => act(() => { web.dispatchEvent(Object.assign(new Event('did-navigate-in-page'), { url, isMainFrame: true })) })
    const home = web.getAttribute('src')!
    went(`${home}#page-2`)
    expect(screen.queryByRole('button', { name: 'Back to the design' })).toBeNull()
    fireEvent.click(screen.getByText('Landing', { selector: 'a' })); await flush()
    expect(loadURL).not.toHaveBeenCalled()
    went('https://claude.ai/new')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the design' }))
    expect(loadURL.mock.calls).toEqual([[home]])
    went(home)
    expect(screen.queryByRole('button', { name: 'Back to the design' })).toBeNull()
    went('https://claude.ai/new')
    fireEvent.click(screen.getByText('Landing', { selector: 'a' })); await flush()
    expect(loadURL).toHaveBeenCalledTimes(2)
    expect(pages()).toHaveLength(1)
  })

  it("takes claude.ai's own bar off once allowed, and gives it back for Share", async () => {
    remotePage = 'ask'
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    const inserted = vi.fn(() => Promise.resolve('k1')); const removed = vi.fn(() => Promise.resolve())
    Object.assign(pages()[0]!, { getWebContentsId: () => 7, insertCSS: inserted, removeInsertedCSS: removed, executeJavaScript: () => Promise.reject(new Error('never')) })
    await act(async () => { pages()[0]!.dispatchEvent(new Event('dom-ready')) }); await flush()
    expect(inserted).not.toHaveBeenCalled()
    expect(fake.fn('claudeDesignTidy')).not.toHaveBeenCalled()
    expect(within(pane()!).queryByRole('button', { name: "claude.ai's bar" })).toBeNull()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Allow' })); await flush()
    expect(remotePage).toBe('on')
    expect(inserted).toHaveBeenCalledWith(DESIGN_FIT_CSS)
    expect(fake.fn('claudeDesignTidy').mock.calls).toEqual([[7, true]])
    const bar = within(pane()!).getByRole('button', { name: "claude.ai's bar" })
    fireEvent.click(bar); await flush()
    expect(removed).toHaveBeenCalledWith('k1')
    expect(fake.fn('claudeDesignTidy')).toHaveBeenLastCalledWith(7, false)
    fireEvent.click(bar); await flush()
    expect(inserted).toHaveBeenCalledTimes(2)
  })

  it('asks for a sign-in to claude.ai first when there is none', async () => {
    window.localStorage.clear()
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    expect(pages()).toHaveLength(0)
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Sign in' })); await flush()
    expect(screen.getByRole('dialog', { name: 'Sign in to claude.ai' })).toBeTruthy()
  })

  it('opens inside the pane whose chat it belongs to in the split view', async () => {
    split = { layout: 'halves', ratios: {}, bounds: null, maximized: false, minimized: false, open: true, panes: [{ sessionPk: 11, projectDir: plant.dirName }, { sessionPk: 22, projectDir: ledger.dirName }] }
    setUp(true)
    await renderSettled(<SplitApp />); await flush(5)
    const second = document.querySelector<HTMLElement>('[data-pane="1"]')!
    fireEvent.click(within(second).getByText('Invoice page')); await flush()
    expect(second.querySelector('webview')!.getAttribute('src')).toBe(URL_B)
    expect(pages()).toHaveLength(1)
  })

  it('pops out with its chat into a window of their own, where the design has most of the room', async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Pop out' })); await flush()
    const alone = [{ sessionPk: 11, projectDir: plant.dirName }]
    expect(fake.fn('splitViewOpen')).toHaveBeenCalledWith('single', alone)
    expect(pane()).toBeNull()
    cleanup()
    split = { layout: 'single', ratios: {}, bounds: null, maximized: false, minimized: false, open: true, panes: alone }
    await renderSettled(<SplitApp />); await flush(5)
    const section = document.querySelector<HTMLElement>('[data-pane="0"]')!
    expect(section.querySelector('webview')!.getAttribute('src')).toBe(URL_A)
    expect(section.style.getPropertyValue('--design-share')).toBe('70%')
    expect(within(section).queryByRole('button', { name: 'Pop out' })).toBeNull()
    // Handed over once: opening the window again later starts without it.
    cleanup(); await renderSettled(<SplitApp />); await flush(5)
    expect(pages()).toHaveLength(0)
  })

  it('uses the pane its chat already has in an open split view, and asks before replacing others', async () => {
    const other = { sessionPk: 22, projectDir: ledger.dirName }
    split = { layout: 'halves', ratios: {}, bounds: null, maximized: false, minimized: false, open: true, panes: [other, { sessionPk: 11, projectDir: plant.dirName }] }
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Pop out' })); await flush()
    expect(fake.fn('splitViewOpen')).toHaveBeenLastCalledWith('halves', split.panes)
    await project('LedgerLite')
    split = { ...split, panes: [null, { sessionPk: 11, projectDir: plant.dirName }] }
    await act(async () => { fake.emit('onSplitViewChanged', split) })
    fireEvent.click(screen.getByText('Invoice page')); await flush()
    const calls = fake.fn('splitViewOpen').mock.calls.length
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Pop out' })); await flush(10)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); await flush()
    expect(fake.fn('splitViewOpen').mock.calls.length).toBe(calls)
    expect(pane()).not.toBeNull()
    fireEvent.click(within(pane()!).getByRole('button', { name: 'Pop out' })); await flush(10)
    fireEvent.click(screen.getByRole('button', { name: 'Replace' })); await flush()
    expect(fake.fn('splitViewOpen')).toHaveBeenLastCalledWith('single', [other])
  })
})

describe("a project's design as a blade", () => {
  const blade = (root: ParentNode = document): HTMLElement | null => root.querySelector('[aria-label="Design (collapsed)"]')
  const found = (list: { url: string; title: string }[]): void => fake.override({ projectDesigns: (id: number) => Promise.resolve(id === 1 ? list : []) })
  const press = async (name: string, root = pane()!): Promise<void> => { fireEvent.click(within(root).getByRole('button', { name })); await flush() }

  it('collapses with its page still loaded, right before the Files blade, and opens again', async () => {
    await openApp(); await project('PlantPal')
    expect(blade()).toBeNull()
    fireEvent.click(screen.getByText('Landing')); await flush()
    const page = pages()[0]
    expect(blade()).toBeNull()
    await press('Collapse the design')
    expect(pane()).toBeNull()
    expect(pages()).toEqual([page])
    expect(blade()!.textContent).toContain('Landing')
    const files = document.querySelector('.crail, .crail-collapsed[aria-label^="Files"]')!
    expect(blade()!.compareDocumentPosition(files) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await press('Open Landing', blade()!)
    expect(pane()!.querySelector('webview')).toBe(page)
  })

  it('is there for a design made in the project before, until it is closed', async () => {
    setUp(true); found([{ url: URL_B, title: 'Old one' }])
    await renderSettled(<App />); await flush(5); await project('PlantPal')
    expect(pages()).toHaveLength(0)
    await press('Open Old one', blade()!)
    expect(pane()!.querySelector('webview')!.getAttribute('src')).toBe(URL_B)
    await press('Close')
    expect(blade()).toBeNull()
    cleanup(); await renderSettled(<App />); await flush(5); await project('PlantPal')
    expect(blade()).toBeNull()
    // Its link in the chat brings it back.
    items[11] = [says(`[Old one](${URL_B})`)]; await act(async () => { fake.emit('onIndexed', 11) }); await flush(5)
    fireEvent.click(screen.getByText('Old one')); await flush(); await press('Collapse the design')
    expect(blade()).not.toBeNull()
  })

  it("remembers one opened there, after a restart too, and isn't in other projects", async () => {
    await openApp(); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush()
    cleanup(); await openApp(); await project('PlantPal')
    expect(blade()!.textContent).toContain('Landing')
    await project('LedgerLite')
    expect(blade()).toBeNull()
  })

  it('stays collapsed when Claude updates it', async () => {
    const load = async (): Promise<void> => { await act(async () => { fake.emit('onIndexed', 11) }); await flush(5) }
    await openApp(); await project('PlantPal')
    items[11] = [...items[11]!, publish()]; await load()
    await press('Collapse the design')
    items[11] = [...items[11]!, { ...publish(), toolUseId: 't2', uuid: 'u2' }]; await load()
    expect(pane()).toBeNull()
    expect(blade()).not.toBeNull()
  })

  it('names each when there are several, the last one opened first', async () => {
    setUp(true); found([{ url: URL_B, title: 'Old one' }])
    await renderSettled(<App />); await flush(5); await project('PlantPal')
    fireEvent.click(screen.getByText('Landing')); await flush(); await press('Collapse the design')
    expect(within(blade()!).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Expand the design', 'Open Landing', 'Open Old one'])
  })

  it('is not there while the setting is off', async () => {
    setUp(false); found([{ url: URL_B, title: 'Old one' }])
    await renderSettled(<App />); await flush(5); await project('PlantPal')
    expect(blade()).toBeNull()
  })

  it('is a button in the header of a split pane, as Files is', async () => {
    split = { layout: 'halves', ratios: {}, bounds: null, maximized: false, minimized: false, open: true, panes: [{ sessionPk: 11, projectDir: plant.dirName }, { sessionPk: 22, projectDir: ledger.dirName }] }
    setUp(true); found([{ url: URL_A, title: 'Landing' }])
    await renderSettled(<SplitApp />); await flush(5)
    const [first, second] = [...document.querySelectorAll<HTMLElement>('[data-pane]')]
    const button = (root: HTMLElement): HTMLElement | null => within(root).queryByRole('button', { name: 'Design' })
    expect(button(second!)).toBeNull()
    expect(button(first!)!.title).toBe('Show the design: Landing')
    await press('Design', first)
    expect(button(first!)!.getAttribute('aria-pressed')).toBe('true')
    expect(first!.querySelector('webview')!.getAttribute('src')).toBe(URL_A)
    await press('Design', first)
    expect(pane()).toBeNull()
    expect(button(first!)!.getAttribute('aria-pressed')).toBe('false')
  })
})
