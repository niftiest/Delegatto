import { memo, useContext, useMemo } from 'react'
import type { RenderItem } from '../../shared/types'
import { OpenSubagentContext, isAgentTool } from './SubagentViewer'
import { ChatImage } from './ChatImage'
import { LazyDetails } from './LazyDetails'
import { DiffLines } from './DiffLines'
import { ToolInput, ToolResultText } from './ToolCode'
import { permissionDiff } from '../lib'
import { publishedPage } from '../../shared/designs'
import { OpenDesignContext } from './DesignPane'

type ToolItem = Extract<RenderItem, { kind: 'tool' }>

/** "120 chars", or "1 image" for a result that is only pictures, or both. */
function resultSize(result: NonNullable<ToolItem['result']>): string {
  const images = result.images?.length ?? 0
  const pictures = images === 0 ? null : `${images} image${images === 1 ? '' : 's'}`
  if (pictures === null) return `${result.text.length} chars`
  return result.text.length === 0 ? pictures : `${result.text.length} chars · ${pictures}`
}

/** Drawn again only when its own call changes, not with every message that arrives. */
export const ToolCard = memo(function ToolCard({ item, defaultOpen = false, pending = false }: { item: ToolItem; defaultOpen?: boolean; pending?: boolean }) {
  const isError = item.result?.isError === true
  const openSubagent = useContext(OpenSubagentContext)
  const openDesign = useContext(OpenDesignContext)
  const page = openDesign === null ? null : publishedPage(item)
  const summary = typeof item.input === 'object' && item.input !== null
    ? Object.entries(item.input as Record<string, unknown>)
        .slice(0, 2)
        .map(([k, v]) => `${k}=${String(v).slice(0, 60)}`)
        .join(' ')
    : ''
  return (
    <LazyDetails id={`tool:${item.toolUseId}`} className={isError ? 'tool err' : 'tool'} defaultOpen={defaultOpen} summary={<>
      <span className="caret" aria-hidden="true">▸</span>
      <span className="nm">{item.name}</span>
      <span className="tool-args">{summary}</span>
      <span className="meta">{item.result === null ? (pending ? 'running…' : 'no result') : isError ? 'error' : resultSize(item.result)}</span>
    </>}>{() => <>
      {isAgentTool(item.name) && openSubagent !== null && (
        <button type="button" className="btn-secondary tool-open-agent" onClick={() => openSubagent(item.toolUseId)}>View what it did</button>
      )}
      {page !== null && (
        <button type="button" className="btn-secondary tool-open-agent" onClick={() => openDesign!(page.url, page.title)}>Open beside the chat</button>
      )}
      <ToolCall item={item} />
      {item.result !== null && item.result.text.length > 0 && <ToolResultText tool={item.name} input={item.input} text={item.result.text} />}
      {item.result?.images !== undefined && (
        <div className="tool-card-images">{item.result.images.map((source, i) => <ChatImage key={i} source={source} />)}</div>
      )}
    </>}</LazyDetails>
  )
})

/** What the tool was asked to do: the lines an edit changes, or its input. */
function ToolCall({ item }: { item: ToolItem }) {
  const diff = useMemo(() => permissionDiff(item.name, item.input), [item.name, item.input])
  return diff !== null ? <DiffLines diff={diff} /> : <ToolInput tool={item.name} input={item.input} />
}
