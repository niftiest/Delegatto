// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { flush } from './render'
import { CreateRepoDialog, newRepoMessage } from '../../src/renderer/components/CreateRepoDialog'
import { SyncChatBanner } from '../../src/renderer/components/SyncChat'
import type { SyncChatInfo } from '../../src/shared/sync-types'

afterEach(() => { cleanup(); window.localStorage.clear() })
const base: SyncChatInfo = { synced: true, elsewhere: null, conflict: null, pendingSecrets: 0, codeNote: null }

describe('setting up a repo for a project', () => {
  it('suggests the folder name, is private unless changed, and hands back the repo', async () => {
    const create = vi.fn(async () => ({ ok: true as const, repo: 'me/my-orchard' }))
    fake.override({ githubCreate: create })
    const done = vi.fn()
    render(<CreateRepoDialog cwd={'C:\\work\\My Orchard!'} onClose={() => {}} onCreated={done} />)
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('My-Orchard')
    expect((screen.getByLabelText('Who can see it') as HTMLSelectElement).value).toBe('private')
    fireEvent.click(screen.getByRole('button', { name: 'Create repo' })); await flush()
    expect(create).toHaveBeenCalledWith({ cwd: 'C:\\work\\My Orchard!', name: 'My-Orchard', isPrivate: true })
    expect(done).toHaveBeenCalledWith(newRepoMessage('me/my-orchard', true))
  })

  it('shows why it failed, and stays open', async () => {
    fake.override({ githubCreate: async () => ({ ok: false as const, error: 'You already have a repo called x.' }) })
    const done = vi.fn()
    render(<CreateRepoDialog cwd={'C:\\work\\x'} onClose={() => {}} onCreated={done} />)
    fireEvent.click(screen.getByRole('button', { name: 'Create repo' })); await flush()
    expect(screen.getByText('You already have a repo called x.')).toBeTruthy()
    expect(done).not.toHaveBeenCalled()
  })

  it('takes a README, or leaves it to Claude', async () => {
    const create = vi.fn(async (o: { readme?: string }) => ({ ok: true as const, repo: 'me/x', ...(o.readme !== undefined ? { readme: 'written' as const } : {}) }))
    fake.override({ githubCreate: create })
    const done = vi.fn()
    render(<CreateRepoDialog cwd={'C:\\work\\x'} onClose={() => {}} onCreated={done} />)
    expect(screen.queryByLabelText('README text')).toBeNull()
    fireEvent.click(screen.getByLabelText('Add a README'))
    const make = (): HTMLButtonElement => screen.getByRole('button', { name: 'Create repo' })
    expect(make().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('README text'), { target: { value: '# X' } })
    fireEvent.click(make()); await flush()
    expect(create).toHaveBeenLastCalledWith({ cwd: 'C:\\work\\x', name: 'x', isPrivate: true, readme: '# X' })
    expect(done.mock.calls.at(-1)![0]).toContain('README.md I wrote')
    cleanup()

    render(<CreateRepoDialog cwd={'C:\\work\\x'} onClose={() => {}} onCreated={done} />)
    fireEvent.click(screen.getByLabelText('Add a README'))
    fireEvent.click(screen.getByLabelText('Ask Claude to write one instead'))
    expect((screen.getByLabelText('README text') as HTMLTextAreaElement).disabled).toBe(true)
    fireEvent.click(make()); await flush()
    expect(create).toHaveBeenLastCalledWith({ cwd: 'C:\\work\\x', name: 'x', isPrivate: true })
    expect(done.mock.calls.at(-1)![0]).toContain('Write a README.md')
  })

  it('hands Claude the README text when the folder already has one', () => {
    expect(newRepoMessage('me/x', true, { kept: 'my words' })).toContain('my words')
  })

  it('has Claude prepare the commit and wait before pushing', () => {
    const text = newRepoMessage('me/x', false)
    for (const part of ['me/x', 'public', '.gitignore', 'Don\'t push']) expect(text).toContain(part)
  })
})

describe('the banner about a project and its repo', () => {
  it('warns when a synced project has none, until told not to', () => {
    const make = vi.fn()
    const { unmount } = render(<SyncChatBanner info={{ ...base, noRepo: true }} cwd="C:\w" onOpenSettings={() => {}} onCreateRepo={make} />)
    fireEvent.click(screen.getByRole('button', { name: 'Set up a repo' }))
    expect(make).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Don’t ask for this project' }))
    expect(screen.queryByRole('button', { name: 'Set up a repo' })).toBeNull()
    unmount()
    render(<SyncChatBanner info={{ ...base, noRepo: true }} cwd="C:\W" onOpenSettings={() => {}} onCreateRepo={make} />)
    expect(screen.queryByRole('button', { name: 'Set up a repo' })).toBeNull()
  })

  it('offers the repo another PC made', () => {
    const get = vi.fn()
    render(<SyncChatBanner info={{ ...base, repoToGet: { repo: 'me/x', folder: 'C:\\w', empty: true } }} cwd="C:\w" onOpenSettings={() => {}} onGetRepo={get} />)
    expect(screen.getByText(/now on GitHub as me\/x/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Download it to C:\\w' }))
    expect(get).toHaveBeenCalled()
  })
})
