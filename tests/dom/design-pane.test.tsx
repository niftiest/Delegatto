// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled, session } from './render'
import { App } from '../../src/renderer/App'
import { SplitApp } from '../../src/renderer/SplitApp'
import { DEFAULT_SETTINGS } from '../../src/main/catalog/settings'
import { artifactLink, publishedPage } from '../../src/shared/designs'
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
function setUp(designs: boolean): void {
  fake.override({
    getSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, designs }),
    listChannels: () => Promise.resolve([plant, ledger]),
    listSessions: id => Promise.resolve([session(id === 1 ? 11 : 22, id === 1 ? 'Water schedule' : 'Invoices')]),
    loadTranscript: pk => Promise.resolve({ items: items[pk] ?? [], oldestSeq: 0, hasMore: false }),
    retentionStatus: () => Promise.resolve({ claudeDays: 30, overrides: [] } as never),
    githubStatus: () => Promise.resolve({ state: 'signed-out' } as never),
    getProjectSettings: () => Promise.resolve({} as never),
    takeResumedChat: () => Promise.resolve(null),
    splitViewGet: () => Promise.resolve(split)
  })
}
const says = (text: string): RenderItem => ({ kind: 'text', uuid: `s${text.length}`, role: 'assistant', text } as RenderItem)
async function openApp(designs = true): Promise<void> {
  setUp(designs)
  await renderSettled(<App />)
  await flush(5)
}
const project = async (name: string): Promise<void> => { fireEvent.click(screen.getAllByText(name)[0]!); await flush(5) }
const pages = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('webview')]
const pane = (): HTMLElement | null => document.querySelector<HTMLElement>('.design-pane:not(.away)')

beforeEach(() => {
  window.localStorage.clear(); window.localStorage.setItem('cc.claudeWeb.signedIn', '1')
  split = null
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
})
