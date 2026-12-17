import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { bareLinkHref, splitBareLinks } from '../src/renderer/lib'
import { Markdown } from '../src/renderer/components/Markdown'

vi.mock('../src/renderer/api', () => ({ api: { openLink: () => Promise.resolve() } }))

describe('an address written without https://', () => {
  it('links a bare domain, with a port or a path', () => {
    expect(bareLinkHref('eufyview.justvariables.net')).toBe('https://eufyview.justvariables.net')
    expect(bareLinkHref('box.tail1234.ts.net:8443')).toBe('https://box.tail1234.ts.net:8443')
    expect(bareLinkHref('github.com/niftiest/claude-skills')).toBe('https://github.com/niftiest/claude-skills')
    expect(bareLinkHref('https://example.com/a')).toBe('https://example.com/a')
  })

  it('links a local address only with a port', () => {
    expect(bareLinkHref('localhost:5173')).toBe('http://localhost:5173')
    expect(bareLinkHref('10.0.0.4:8443')).toBe('http://10.0.0.4:8443')
    expect(bareLinkHref('10.0.0.4')).toBeNull()
  })

  it('leaves file names, versions, shortened addresses and emails alone', () => {
    for (const s of ['lib.ts', 'package.json', 'README.md', 'setup.py', 'v1.14.0', 'clbox…ts.net:8443', 'me@example.com', 'two words.com', 'node.js'])
      expect(bareLinkHref(s)).toBeNull()
  })

  it('finds bare domains in prose, without the punctuation after them', () => {
    expect(splitBareLinks('Open eufyview.justvariables.net, then sign in.')).toEqual([
      { text: 'Open ', url: false }, { text: 'eufyview.justvariables.net', url: true }, { text: ', then sign in.', url: false }
    ])
    expect(splitBareLinks('edit lib.ts and mail me@example.com')).toEqual([{ text: 'edit lib.ts and mail me@example.com', url: false }])
  })
})

describe('Claude messages', () => {
  it('make an address in inline code a link, keeping the code look', () => {
    const out = renderToStaticMarkup(<Markdown text="Which address, `eufyview.justvariables.net` or `lib.ts`?" />)
    expect(out).toContain('href="https://eufyview.justvariables.net"')
    expect(out).toContain('<code>eufyview.justvariables.net</code>')
    expect(out).not.toContain('href="https://lib.ts"')
  })

  it('make a bare domain in prose a link, but not one inside a code block', () => {
    const out = renderToStaticMarkup(<Markdown text={'Go to eufyview.justvariables.net now.\n\n```\ncurl example.com\n```'} />)
    expect(out).toContain('href="https://eufyview.justvariables.net"')
    expect(out).not.toContain('href="https://example.com"')
  })
})
