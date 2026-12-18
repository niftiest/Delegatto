import { useMemo } from 'react'
import { codeLines, languageOfFile, Tokens, type CodeToken } from '../code-color'
import type { PermissionDiff } from '../lib'

/** Each line in the file's colors. The lines before and after are colored apart, each as one
 *  piece of code, so a string or comment that runs on keeps its color. */
function colored({ path, lines }: PermissionDiff): CodeToken[][] {
  const lang = path === null ? null : languageOfFile(path)
  const side = (gone: 'added' | 'removed'): CodeToken[][] => codeLines(lines.filter(l => l.kind !== gone).map(l => l.text).join('\n'), lang)
  const before = side('added'), after = side('removed')
  let b = 0, a = 0
  return lines.map(l => {
    if (l.kind === 'removed') return before[b++] ?? []
    if (l.kind === 'same') b++
    return after[a++] ?? []
  })
}

/** An Edit or Write call as the lines it changes. `hidePath`: a path already shown nearby. */
export function DiffLines({ diff, hidePath = null }: { diff: PermissionDiff; hidePath?: string | null }) {
  const shown = useMemo(() => colored(diff), [diff])
  return (
    <div className="perm-diff" aria-label="What this changes">
      {diff.path !== null && diff.path !== hidePath && <div className="perm-diff-path">{diff.path}</div>}
      {diff.lines.map((line, i) => (
        <div key={i} className={`perm-diff-line ${line.kind}`}>{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}<Tokens tokens={shown[i]!} /></div>
      ))}
      {diff.hiddenLines > 0 && <div className="perm-diff-path">{diff.hiddenLines.toLocaleString()} more lines</div>}
    </div>
  )
}
