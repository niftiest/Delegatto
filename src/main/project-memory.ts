import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { atomicWriteText } from './manage/safe-file'
import type { MemoryFile, MemoryFileContent } from '../shared/project-memory-types'

/** The files that shape what Claude remembers for a project. Only paths built here
 *  can be read or written: a request names a file by id, and that id has to turn up
 *  in a fresh listing, so nothing else on disk can be reached this way. */

const MAX_BYTES = 2 * 1024 * 1024

type Listed = MemoryFile & { path: string }

function mtimeOf(path: string): number | null {
  try { return statSync(path).mtimeMs } catch { return null }
}

/** More of what Claude Code loads. `claudeDir`: its config folder, for your own instructions
 *  and rules. `loaded`: what its get_memory_dialog reported, for the auto-memory folder it
 *  really uses (the git root's, for a worktree or subfolder chat) and other files it loads. */
export type MemorySources = { claudeDir?: string; loaded?: { memoryDir: string | null; others: string[] } }

function mdFiles(dir: string): string[] {
  try { return readdirSync(dir).filter(n => /\.md$/i.test(n)).sort((a, b) => a.localeCompare(b)) } catch { return [] }
}

export function listMemoryFiles(cwd: string | null, projectDir: string, more: MemorySources = {}): Listed[] {
  const out: Listed[] = []
  const add = (id: string, path: string, label: string, note: string, offerIfMissing: boolean): void => {
    if (out.some(f => f.path.toLowerCase() === path.toLowerCase())) return
    const mtime = mtimeOf(path)
    if (mtime !== null || offerIfMissing) out.push({ id, path, label, note, exists: mtime !== null })
  }
  if (more.claudeDir !== undefined) {
    add('user', join(more.claudeDir, 'CLAUDE.md'), 'Your CLAUDE.md', 'Your instructions for every project.', true)
    for (const name of mdFiles(join(more.claudeDir, 'rules'))) add(`user-rules:${name}`, join(more.claudeDir, 'rules', name), `rules/${name}`, 'One of your rules, for every project.', false)
  }
  if (cwd !== null && cwd.length > 0) {
    add('project', join(cwd, 'CLAUDE.md'), 'CLAUDE.md', 'Instructions for this project. Usually committed, so it’s shared with the repo.', true)
    add('project-dir', join(cwd, '.claude', 'CLAUDE.md'), '.claude/CLAUDE.md', 'Instructions for this project, kept inside .claude.', false)
    add('local', join(cwd, 'CLAUDE.local.md'), 'CLAUDE.local.md', 'Your private instructions for this project, not meant to be committed.', true)
    if (more.claudeDir !== undefined) {
      add('agents', join(cwd, 'AGENTS.md'), 'AGENTS.md', 'Instructions for coding agents in this project.', false)
      for (const name of mdFiles(join(cwd, '.claude', 'rules'))) add(`project-rules:${name}`, join(cwd, '.claude', 'rules', name), `.claude/rules/${name}`, 'One of this project’s rules.', false)
      // A folder above the project: its CLAUDE.md loads too.
      for (let dir = dirname(cwd); dir !== dirname(dir); dir = dirname(dir)) {
        const path = join(dir, 'CLAUDE.md')
        add(`parent:${path}`, path, path, 'Instructions from a folder this project is inside.', false)
      }
    }
  }
  for (const path of more.loaded?.others ?? []) {
    if (/\.md$/i.test(path)) add(`other:${path}`, path, path, 'Another file Claude Code loads for this project.', false)
  }
  const memoryDir = more.loaded?.memoryDir ?? join(projectDir, 'memory')
  let names: string[] = []
  try { names = readdirSync(memoryDir).filter(n => /\.md$/i.test(n)) } catch { /* no memories yet */ }
  names.sort((a, b) => Number(b === 'MEMORY.md') - Number(a === 'MEMORY.md') || a.localeCompare(b))
  for (const name of names) {
    add(`memory:${name}`, join(memoryDir, name), name, name === 'MEMORY.md'
      ? 'Claude’s auto memory: the index it reads at the start of each chat.'
      : 'One of the notes Claude saved for itself in auto memory.', false)
  }
  return out
}

function find(cwd: string | null, projectDir: string, id: string, more: MemorySources): Listed {
  const file = listMemoryFiles(cwd, projectDir, more).find(f => f.id === id)
  if (file === undefined) throw new Error('That file is no longer available.')
  return file
}

export function readMemoryFile(cwd: string | null, projectDir: string, id: string, more: MemorySources = {}): MemoryFileContent {
  const file = find(cwd, projectDir, id, more)
  if (!file.exists) return { text: '', mtimeMs: null }
  if (statSync(file.path).size > MAX_BYTES) throw new Error('That file is too large to edit here.')
  return { text: readFileSync(file.path, 'utf8'), mtimeMs: mtimeOf(file.path) }
}

/** Refuses if the file changed since it was read: Claude writes to these too, and
 *  saving over that would lose it. */
export function writeMemoryFile(cwd: string | null, projectDir: string, id: string, text: string, expectedMtimeMs: number | null, more: MemorySources = {}): MemoryFileContent {
  const file = find(cwd, projectDir, id, more)
  if (mtimeOf(file.path) !== expectedMtimeMs) throw new Error('This file changed on disk while you were editing. Copy your text, reopen the file, and try again.')
  atomicWriteText(file.path, text)
  return { text, mtimeMs: mtimeOf(file.path) }
}

/** Claude Code's get_memory_dialog answer, as far as the editor uses it. */
export function parseMemoryDialog(raw: unknown): { memoryDir: string | null; others: string[] } {
  const r = typeof raw === 'object' && raw !== null ? raw as { files?: unknown; folders?: unknown } : {}
  const files = Array.isArray(r.files) ? r.files as Array<Record<string, unknown>> : []
  const folders = Array.isArray(r.folders) ? r.folders as Array<Record<string, unknown>> : []
  const auto = folders.find(f => f?.kind === 'auto' && typeof f.path === 'string')
  return {
    memoryDir: auto !== undefined ? auto.path as string : null,
    others: files.filter(f => f?.kind === 'other' && f.exists === true && typeof f.path === 'string').map(f => f.path as string)
  }
}
