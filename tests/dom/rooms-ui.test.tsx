// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { fake } from './fake-api'
import { channel, flush, renderSettled } from './render'
import { RoomView } from '../../src/renderer/components/RoomView'
import { NewRoomDialog } from '../../src/renderer/components/NewRoomDialog'
import type { Room, RoomMemberView, RoomPost } from '../../src/shared/rooms'

const brand = channel(1, 'brand')
const site = channel(2, 'site')
const room = (paused = false): Room => ({ id: 5, name: 'launch', purpose: 'Ship the site', dropDir: null, paused, agentStreak: 0, membersVersion: 1, createdAt: 0 })
const member = (id: number, projectId: number, tag: string, role: string): RoomMemberView => ({
  id, roomId: 5, projectId, sessionPk: 100 + id, tag, role, briefedVersion: 1, lastPostId: 0, projectName: tag === 'designer' ? 'brand' : 'site', cwd: null
})
const members = [member(1, 1, 'designer', 'logos'), member(2, 2, 'webdev', 'the site')]
const posts: RoomPost[] = [
  { id: 1, roomId: 5, author: 'user', text: '@designer make a logo', ts: 1000, delivered: [1] },
  { id: 2, roomId: 5, author: { memberId: 1 }, text: 'On it', ts: 2000, delivered: [] },
  { id: 3, roomId: 5, author: 'system', text: 'No one here is tagged @copy.', ts: 3000, delivered: [] }
]

async function mountRoom(paused = false) {
  fake.override({
    listRooms: () => Promise.resolve([{ ...room(paused), memberCount: 2 }]),
    roomMembers: () => Promise.resolve(members),
    roomPosts: () => Promise.resolve(posts)
  })
  await renderSettled(<RoomView roomId={5} channels={[brand, site]} onOpenChat={() => {}} onDeleted={deleted} />)
}
const deleted = vi.fn()

describe('a group chat', () => {
  it('shows the posts in order, and who each one went to', async () => {
    await mountRoom()
    const shown = [...document.querySelectorAll('.room-post')]
    expect(shown.map(p => p.querySelector('.room-post-text')?.textContent)).toEqual(['@designer make a logo', 'On it', 'No one here is tagged @copy.'])
    expect(shown[0]!.querySelector('.room-post-to')?.textContent).toBe('→ @designer')
    expect(shown[1]!.querySelector('.room-post-author')?.textContent).toContain('@designer')
    expect(shown[2]!.classList.contains('room-post-system')).toBe(true)
  })

  it('puts the cursor in the message box once the room has loaded', async () => {
    await mountRoom()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Message #launch')
  })

  it('posts what was typed on Enter', async () => {
    await mountRoom()
    const box = screen.getByRole('textbox', { name: 'Message #launch' })
    fireEvent.change(box, { target: { value: 'hi @designer' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await flush()
    expect(fake.fn('postToRoom')).toHaveBeenCalledWith(5, 'hi @designer')
  })

  it('deletes the group chat only after asking', async () => {
    await mountRoom()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(fake.fn('deleteRoom')).not.toHaveBeenCalled()
    expect(screen.getByText(/Delete #launch\?/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await flush()
    expect(fake.fn('deleteRoom')).toHaveBeenCalledWith(5)
    expect(deleted).toHaveBeenCalled()
  })

  it('says when deliveries are held, and resumes', async () => {
    await mountRoom(true)
    expect(screen.getByText('Paused: deliveries are held.')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Resume' })[0]!)
    await flush()
    expect(fake.fn('resumeRoom')).toHaveBeenCalledWith(5)
  })
})

describe('starting a group chat', () => {
  it('needs two members, and sends their tags in lowercase', async () => {
    fake.override({ createRoom: () => Promise.resolve({ ok: true, roomId: 9 }) })
    await renderSettled(<NewRoomDialog channels={[brand, site]} onCancel={() => {}} onCreated={() => {}} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'launch' } })
    const create = screen.getByRole('button', { name: 'Create group chat' }) as HTMLButtonElement
    fireEvent.change(screen.getByLabelText('Member 1 project'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Member 1 tag'), { target: { value: 'Designer' } })
    await flush()
    expect(create.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Member 2 project'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Member 2 tag'), { target: { value: 'WebDev' } })
    await flush()
    expect(create.disabled).toBe(false)
    fireEvent.click(create)
    await flush()
    expect(fake.fn('createRoom')).toHaveBeenCalledWith({
      name: 'launch', purpose: '', dropDir: null,
      members: [{ projectId: 1, tag: 'designer', role: '' }, { projectId: 2, tag: 'webdev', role: '' }]
    })
  })
})

describe('what the agents are doing, in the group chat', () => {
  it('says who is thinking, writing or working, until their turn ends', async () => {
    await mountRoom()
    const line = () => document.querySelector('.room-activity')?.textContent ?? ''
    expect(line()).toBe('')
    act(() => { fake.emit('onEvent', 101, { kind: 'thinkingDelta', text: 'hmm' }) })
    expect(line()).toContain('@designer is thinking')
    act(() => { fake.emit('onEvent', 102, { kind: 'delta', text: 'Here' }) })
    expect(line()).toContain('@webdev is writing')
    act(() => { fake.emit('onEvent', 101, { kind: 'assistant', uuid: 'x', blocks: [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }] as never }) })
    expect(line()).toContain('@designer is working')
    act(() => { fake.emit('onEvent', 101, { kind: 'result', isError: false, costUsd: 0, text: '' }) })
    act(() => { fake.emit('onEvent', 102, { kind: 'exit', code: 0 }) })
    expect(line()).toBe('')
  })

  it('has the same message box as a chat, with a send button', async () => {
    await mountRoom()
    const box = screen.getByRole('textbox', { name: 'Message #launch' })
    expect(box.classList.contains('composer-input')).toBe(true)
    fireEvent.change(box, { target: { value: '@webdev go' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await flush()
    expect(fake.fn('postToRoom')).toHaveBeenCalledWith(5, '@webdev go')
  })
})

describe('finishing a tag', () => {
  it('Enter finishes a half-typed @name, as Tab does, instead of sending it', async () => {
    await mountRoom()
    const box = screen.getByRole('textbox', { name: 'Message #launch' }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: '@des', selectionStart: 4 } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await flush()
    expect(fake.fn('postToRoom')).not.toHaveBeenCalled()
    expect(box.value).toBe('@designer ')
    fireEvent.change(box, { target: { value: '@designer hi' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await flush()
    expect(fake.fn('postToRoom')).toHaveBeenCalledWith(5, '@designer hi')
  })
})

describe('the group chat as bubbles', () => {
  const chatPosts: RoomPost[] = [
    { id: 1, roomId: 5, author: { memberId: 1 }, text: 'Logo is ready', ts: 1000, delivered: [2] },
    { id: 2, roomId: 5, author: { memberId: 2 }, text: 'Thanks.\n\n@you Two quick ones:\n(a) the colors?\n(b) the font?\n\nI will wait.', ts: 2000, delivered: [] },
    { id: 3, roomId: 5, author: 'user', text: 'Blue, and Inter', ts: 3000, delivered: [2] }
  ]
  async function mount() {
    fake.override({
      listRooms: () => Promise.resolve([{ ...room(), memberCount: 2 }]),
      roomMembers: () => Promise.resolve(members),
      roomPosts: () => Promise.resolve(chatPosts)
    })
    await renderSettled(<RoomView roomId={5} channels={[brand, site]} onOpenChat={() => {}} onDeleted={deleted} />)
  }

  it('puts the first member on the left, the others on the right, and the user in the middle', async () => {
    await mount()
    const shown = [...document.querySelectorAll('.room-post')]
    expect(shown.map(p => ['room-post-left', 'room-post-right', 'room-post-user'].find(c => p.classList.contains(c)))).toEqual(['room-post-left', 'room-post-right', 'room-post-user'])
    for (const p of shown) expect(p.querySelector('.room-bubble')).not.toBeNull()
  })

  it('marks the part of a post that is addressed to the user', async () => {
    await mount()
    const toYou = [...document.querySelectorAll('.room-post-you')].map(e => e.textContent)
    expect(toYou).toEqual(['@you Two quick ones:\n(a) the colors?\n(b) the font?'])
    expect(document.querySelectorAll('.room-post')[1]!.textContent).toContain('I will wait.')
  })
})

describe('picking members in a new group chat', () => {
  it('names the member after the project picked, until the tag is typed by hand', async () => {
    await renderSettled(<NewRoomDialog channels={[brand, site]} onCancel={() => {}} onCreated={() => {}} />)
    const pick = screen.getByLabelText('Member 1 project')
    const tag = screen.getByLabelText('Member 1 tag') as HTMLInputElement
    fireEvent.change(pick, { target: { value: '1' } })
    expect(tag.value).toBe('brand')
    fireEvent.change(pick, { target: { value: '2' } })
    expect(tag.value).toBe('site')
    fireEvent.change(tag, { target: { value: 'web' } })
    fireEvent.change(pick, { target: { value: '1' } })
    expect(tag.value).toBe('web')
  })
})
