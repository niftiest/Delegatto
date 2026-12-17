import { shortPath, type InstructionsLoad } from '../recommend'

export type Recommendation =
  | { kind: 'compact'; percent: number }
  | { kind: 'audit'; load: InstructionsLoad }
  /** Claude's settings-file edits that Claude Code holds until the person accepts them. */
  | { kind: 'settings'; paths: Array<string | null> }

/** "25.5k": one decimal while it matters. */
function kTokens(n: number): string {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k < 100 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`
}

/** A suggestion over the chat: review Claude's held settings edits, compact it when it's nearly full, or audit the project's
 *  instructions when they're big. Shown when the chat opens; "Not now" puts it off. */
function settingsText(paths: Array<string | null>): string {
  const what = paths.length > 1 ? `${paths.length} of Claude's changes to Claude Code settings haven't`
    : `Claude's change to ${paths[0] != null ? shortPath(paths[0]) : 'a Claude Code settings file'} hasn't`
  return `${what} been applied yet. Claude Code holds edits to its settings until you accept them in /settings-review, which runs in its terminal.`
}

const ACT_LABEL: Record<Recommendation['kind'], string> = { compact: 'Compact now', audit: 'Run audit', settings: 'Review in terminal' }

export function RecommendBanner({ rec, onAct, onLater }: { rec: Recommendation; onAct: () => void; onLater: () => void }) {
  const text = rec.kind === 'settings' ? settingsText(rec.paths)
    : rec.kind === 'compact'
    ? `This chat is ${Math.round(rec.percent)}% full. Compacting replaces it with a summary, so Claude has room to keep going and each reply costs less.`
    : `${rec.load.scope === 'user'
        ? `Your global instructions in ~/.claude load ${kTokens(rec.load.total)} tokens into every chat in every project${rec.load.skillsTokens > 0 ? ', counting the list of skills' : ''}`
        : `This project's own instructions load ${kTokens(rec.load.total)} tokens into every chat here`}${rec.load.biggest !== null ? `, ${kTokens(rec.load.biggest.tokens)} of them from ${shortPath(rec.load.biggest.path)}` : ''}. A prompt audit can find what to trim or fix.`
  return (
    <div className="recommend-banner" role="status">
      <span className="recommend-banner-text">{text}</span>
      <button type="button" className="recommend-banner-act" onClick={onAct}>{ACT_LABEL[rec.kind]}</button>
      <button type="button" className="recommend-banner-later" onClick={onLater}>Not now</button>
    </div>
  )
}
