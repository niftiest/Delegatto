import { memo, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import { Code, guessLanguage } from '../code-color'
import { bareLinkHref, splitBareLinks, splitLinks, userTextParts } from '../lib'
import type { ClaudeCommand } from '../../shared/claude-info-types'
import { PinBadge } from './PinBadge'
import { useOpenLink } from './DesignPane'

/** Claude's replies, rendered as the terminal would format them. Choices come from
 *  a scan of 10,742 real replies:
 *  - singleTilde off: 157 of them say "~2,000" for "about", which GFM's default
 *    would pair up into strikethrough. "~~x~~" still works.
 *  - remark-breaks: Claude's single newlines are meant as line breaks.
 *  - Raw HTML stays visible text: replies mention tags like <summary> as words, and
 *    nothing in a transcript should be able to inject markup.
 *  - Images aren't fetched: opening a chat shouldn't contact whatever a reply names. */

type MdNode = { type: string; value?: string; url?: string; children?: MdNode[] }
const NO_BARE_LINKS = new Set(['link', 'linkReference', 'inlineCode', 'code', 'definition', 'html'])

/** Makes addresses written without https:// ("eufyview.example.net") links too. GFM only
 *  links ones with a scheme or www. Code, and text already inside a link, stay as they are. */
function linkBareAddresses(node: MdNode): void {
  if (node.children === undefined || NO_BARE_LINKS.has(node.type)) return
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type !== 'text' || child.value === undefined) { linkBareAddresses(child); return [child] }
    const parts = splitBareLinks(child.value)
    if (!parts.some(p => p.url)) return [child]
    return parts.map(p => {
      const href = p.url ? bareLinkHref(p.text) : null
      return href !== null ? { type: 'link', url: href, children: [{ type: 'text', value: p.text }] } : { type: 'text', value: p.text }
    })
  })
}
const remarkBareLinks = () => linkBareAddresses

const REMARK = [[remarkGfm, { singleTilde: false }], remarkBareLinks, remarkBreaks] as ComponentProps<typeof ReactMarkdown>['remarkPlugins']

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node !== null && 'props' in node) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

/** While a reply is being written, its last block changes with every word, so a long one waits. */
const MAX_STREAMING = 8_000

/** Box-drawing characters, or a +---+ rule: lines that have to stay whole to line up. */
const DRAWN = /[\u2500-\u259f]|^\s*\+[-=+]{2,}\+\s*$/m

function CodeBlock({ children, streaming }: { children?: ReactNode; streaming: boolean }) {
  const [copied, setCopied] = useState(false)
  const named = /language-([\w+#.-]+)/.exec(String((children as { props?: { className?: string } } | undefined)?.props?.className ?? ''))?.[1] ?? null
  const code = textOf(children)
  const language = named ?? (streaming ? null : guessLanguage(code))
  return (
    <div className={`md-code${DRAWN.test(code) ? ' drawn' : ''}`}>
      <div className="md-code-head">
        <span>{named ?? ''}</span>
        <button type="button" onClick={() => {
          void navigator.clipboard.writeText(code.replace(/\n$/, ''))
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre><code><Code code={code} lang={streaming && code.length > MAX_STREAMING ? null : language} /></code></pre>
    </div>
  )
}

/** A table keeps whole words in its cells, and breaks them only while the chat is too
 *  narrow for that, so it never needs a scrollbar. */
function Table({ children }: { children?: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = wrap.current, table = box?.firstElementChild as HTMLElement | null | undefined
    if (box == null || table == null) return
    let needs = 0 // the width the table took with whole words, while it's breaking them
    const check = () => {
      if (needs === 0) {
        if (table.offsetWidth > box.clientWidth + 1) { needs = table.offsetWidth; box.classList.add('tight') }
      } else if (box.clientWidth >= needs) { needs = 0; box.classList.remove('tight'); check() }
    }
    const watch = new ResizeObserver(check)
    watch.observe(box); watch.observe(table)
    return () => watch.disconnect()
  }, [])
  return <div className="md-table" ref={wrap}><table>{children}</table></div>
}

function ChatLink({ href, className, children }: { href: string | undefined; className?: string; children: ReactNode }) {
  const open = useOpenLink()
  return <a className={className} href={href} title={href} onClick={e => { e.preventDefault(); if (href !== undefined) open(href, textOf(children).trim()) }}>{children}</a>
}

const COMPONENTS: Components = {
  pre: ({ children }) => <CodeBlock streaming={false}>{children}</CodeBlock>,
  table: ({ children }) => <Table>{children}</Table>,
  // Inline code that is just an address opens it, and right-clicking it can copy it. A code
  // block's text ends in a newline, so it never counts.
  code: ({ node: _node, className, children, ...rest }) => {
    const text = textOf(children)
    const href = className === undefined && !text.includes('\n') ? bareLinkHref(text) : null
    if (href === null) return <code className={className} {...rest}>{children}</code>
    return <ChatLink href={href}><code {...rest}>{children}</code></ChatLink>
  },
  // Never navigates the app's own window; the main process only opens web and mail links.
  a: ({ href, children }) => <ChatLink href={href}>{children}</ChatLink>,
  img: ({ src, alt }) => <span className="md-image-ref">🖼 {alt !== undefined && alt !== '' ? alt : typeof src === 'string' ? src : 'image'}</span>
}

const STREAMING: Components = { ...COMPONENTS, pre: ({ children }) => <CodeBlock streaming>{children}</CodeBlock> }

/** A message of the user's: their text as typed, with any web addresses as working links. */
export function TextWithLinks({ text }: { text: string }) {
  const parts = splitLinks(text).flatMap(p => p.url ? [{ text: p.text, href: p.text }]
    : splitBareLinks(p.text).map(b => ({ text: b.text, href: b.url ? bareLinkHref(b.text) : null })))
  return <>{parts.map((part, i) => part.href !== null
    ? <ChatLink key={i} className="bubble-link" href={part.href}>{part.text}</ChatLink>
    : part.text)}</>
}

/** A message the user sent. Each skill or command it names shows as a chip: skills in
 *  one color, Claude Code's own commands in another. */
export function UserText({ text, commands = null }: { text: string; commands?: ClaudeCommand[] | null }) {
  return <>{userTextParts(text, commands).map((part, i) => 'chip' in part
    ? <span key={i} className={part.kind === 'command' ? 'skill-chip command-chip' : 'skill-chip'} title={`/${part.chip}`}>{part.chip}</span>
    : <TextWithLinks key={i} text={part.text} />)}</>
}

export const Markdown = memo(function Markdown({ text, highlight = true, className = '', anchor }: {
  text: string
  /** The message this is, so the chat can scroll to it. */
  anchor?: string
  /** Off while streaming: a block that doesn't name its language waits for its end to be colored. */
  highlight?: boolean
  className?: string
}) {
  return (
    <div className={`md ${className}`} data-msg={anchor}>
      <PinBadge uuid={anchor} />
      <ReactMarkdown remarkPlugins={REMARK} components={highlight ? COMPONENTS : STREAMING}>{text}</ReactMarkdown>
    </div>
  )
})
