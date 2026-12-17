import { useContext } from 'react'
import type { RenderItem } from '../../shared/types'
import { OpenSubagentContext, isAgentTool } from './SubagentViewer'
import { ChatImage } from './ChatImage'
import { DiffLines } from './DiffLines'
import { permissionDiff } from '../lib'

type ToolItem = Extract<RenderItem, { kind: 'tool' }>

/** "120 chars", or "1 image" for a result that is only pictures, or both. */
function resultSize(result: NonNullable<ToolItem['result']>): string {
  const images = result.images?.length ?? 0
  const pictures = images === 0 ? null : `${images} image${images === 1 ? '' : 's'}`
  if (pictures === null) return `${result.text.length} chars`
  return result.text.length === 0 ? pictures : `${result.text.length} chars · ${pictures}`
}

export function ToolCard({ item, defaultOpen = false, pending = false }: { item: ToolItem; defaultOpen?: boolean; pending?: boolean }) {
  const isError = item.result?.isError === true
  const openSubagent = useContext(OpenSubagentContext)
  const summary = typeof item.input === 'object' && item.input !== null
    ? Object.entries(item.input as Record<string, unknown>)
        .slice(0, 2)
        .map(([k, v]) => `${k}=${String(v).slice(0, 60)}`)
        .join(' ')
    : ''
  // Some tool calls (Write, Edit) can carry megabytes of file content in the
  // input payload; an unbounded JSON.stringify + <pre> would stall the
  // renderer on those. Cap it the same way the result text already is.
  const diff = permissionDiff(item.name, item.input)
  const inputJson = diff !== null ? '' : JSON.stringify(item.input, null, 2) ?? ''
  return (
    <details className={isError ? 'tool err' : 'tool'} open={defaultOpen || undefined}>
      <summary>
        <span className="caret" aria-hidden="true">▸</span>
        <span className="nm">{item.name}</span>
        <span className="tool-args">{summary}</span>
        <span className="meta">{item.result === null ? (pending ? 'running…' : 'no result') : isError ? 'error' : resultSize(item.result)}</span>
      </summary>
      {isAgentTool(item.name) && openSubagent !== null && (
        <button type="button" className="btn-secondary tool-open-agent" onClick={() => openSubagent(item.toolUseId)}>View what it did</button>
      )}
      {diff !== null ? <DiffLines diff={diff} /> : <pre>{inputJson.slice(0, 8000)}</pre>}
      {item.result !== null && item.result.text.length > 0 && <pre>{item.result.text.slice(0, 8000)}</pre>}
      {item.result?.images !== undefined && (
        <div className="tool-card-images">{item.result.images.map((source, i) => <ChatImage key={i} source={source} />)}</div>
      )}
    </details>
  )
}
