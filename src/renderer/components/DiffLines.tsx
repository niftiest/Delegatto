import type { PermissionDiff } from '../lib'

/** An Edit or Write call as the lines it changes. `hidePath`: a path already shown nearby. */
export function DiffLines({ diff, hidePath = null }: { diff: PermissionDiff; hidePath?: string | null }) {
  return (
    <div className="perm-diff" aria-label="What this changes">
      {diff.path !== null && diff.path !== hidePath && <div className="perm-diff-path">{diff.path}</div>}
      {diff.lines.map((line, i) => (
        <div key={i} className={`perm-diff-line ${line.kind}`}>{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}{line.text}</div>
      ))}
      {diff.hiddenLines > 0 && <div className="perm-diff-path">{diff.hiddenLines.toLocaleString()} more lines</div>}
    </div>
  )
}
