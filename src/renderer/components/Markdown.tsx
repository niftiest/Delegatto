import { memo, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import rehypeHighlight from 'rehype-highlight'
import { common } from 'lowlight'
import apache from 'highlight.js/lib/languages/apache'
import dos from 'highlight.js/lib/languages/dos'
import powershell from 'highlight.js/lib/languages/powershell'
import { api } from '../api'
import { bareLinkHref, splitBareLinks, splitLinks, userTextParts } from '../lib'
import type { ClaudeCommand } from '../../shared/claude-info-types'
import { PinBadge } from './PinBadge'

/** Claude's replies, rendered as the terminal would format them. Choices come from
 *  a scan of 10,742 real replies:
 *  - singleTilde off: 157 of them say "~2,000" for "about", which GFM's default
 *    would pair up into strikethrough. "~~x~~" still works.
 *  - remark-breaks: Claude's single newlines are meant as line breaks.
 *  - Raw HTML stays visible text: replies mention tags like <summary> as words, and
 *    nothing in a transcript should be able to inject markup.
 *  - Images aren't fetched: opening a chat shouldn't contact whatever a reply names.
 *  - The highlight languages are the ones replies use, on top of the common set. */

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
const REHYPE = [[rehypeHighlight, { languages: { ...common, apache, dos, bat: dos, powershell, ps1: powershell }, detect: false }]] as ComponentProps<typeof ReactMarkdown>['rehypePlugins']

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node !== null && 'props' in node) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const language = /language-([\w+#-]+)/.exec(String((children as { props?: { className?: string } } | undefined)?.props?.className ?? ''))?.[1] ?? null
  return (
    <div className="md-code">
      <div className="md-code-head">
        <span>{language ?? ''}</span>
        <button type="button" onClick={() => {
          void navigator.clipboard.writeText(textOf(children).replace(/\n$/, ''))
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre>{children}</pre>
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

const COMPONENTS: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ children }) => <Table>{children}</Table>,
  // Inline code that is just an address opens it, and right-clicking it can copy it. A code
  // block's text ends in a newline, so it never counts.
  code: ({ node: _node, className, children, ...rest }) => {
    const text = textOf(children)
    const href = className === undefined && !text.includes('\n') ? bareLinkHref(text) : null
    if (href === null) return <code className={className} {...rest}>{children}</code>
    return <a href={href} title={href} onClick={e => { e.preventDefault(); void api.openLink(href) }}><code {...rest}>{children}</code></a>
  },
  // Never navigates the app's own window; the main process only opens web and mail links.
  a: ({ href, children }) => (
    <a href={href} title={href} onClick={e => {
      e.preventDefault()
      if (href !== undefined) void api.openLink(href)
    }}>{children}</a>
  ),
  img: ({ src, alt }) => <span className="md-image-ref">🖼 {alt !== undefined && alt !== '' ? alt : typeof src === 'string' ? src : 'image'}</span>
}

/** A message of the user's: their text as typed, with any web addresses as working links. */
export function TextWithLinks({ text }: { text: string }) {
  const parts = splitLinks(text).flatMap(p => p.url ? [{ text: p.text, href: p.text }]
    : splitBareLinks(p.text).map(b => ({ text: b.text, href: b.url ? bareLinkHref(b.text) : null })))
  return <>{parts.map((part, i) => part.href !== null
    ? <a key={i} className="bubble-link" href={part.href} title={part.href} onClick={e => { e.preventDefault(); void api.openLink(part.href!) }}>{part.text}</a>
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
  /** Off while streaming: colouring half a code block on every token isn't worth it. */
  highlight?: boolean
  className?: string
}) {
  return (
    <div className={`md ${className}`} data-msg={anchor}>
      <PinBadge uuid={anchor} />
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={highlight ? REHYPE : []} components={COMPONENTS}>{text}</ReactMarkdown>
    </div>
  )
})
