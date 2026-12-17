import { shortPath, type InstructionsLoad } from '../recommend'

export type Recommendation =
  | { kind: 'compact'; percent: number }
  | { kind: 'audit'; load: InstructionsLoad }

/** "25.5k": one decimal while it matters. */
function kTokens(n: number): string {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k < 100 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`
}

/** A suggestion over the chat: compact it when it's nearly full, or audit the project's
 *  instructions when they're big. Shown when the chat opens; "Not now" puts it off. */
export function RecommendBanner({ rec, onAct, onLater }: { rec: Recommendation; onAct: () => void; onLater: () => void }) {
  const text = rec.kind === 'compact'
    ? `This chat is ${Math.round(rec.percent)}% full. Compacting replaces it with a summary, so Claude has room to keep going and each reply costs less.`
    : `${rec.load.scope === 'user'
        ? `Your global instructions in ~/.claude load ${kTokens(rec.load.total)} tokens into every chat in every project${rec.load.skillsTokens > 0 ? ', counting the list of skills' : ''}`
        : `This project's own instructions load ${kTokens(rec.load.total)} tokens into every chat here`}${rec.load.biggest !== null ? `, ${kTokens(rec.load.biggest.tokens)} of them from ${shortPath(rec.load.biggest.path)}` : ''}. A prompt audit can find what to trim or fix.`
  return (
    <div className="recommend-banner" role="status">
      <span className="recommend-banner-text">{text}</span>
      <button type="button" className="recommend-banner-act" onClick={onAct}>{rec.kind === 'compact' ? 'Compact now' : 'Run audit'}</button>
      <button type="button" className="recommend-banner-later" onClick={onLater}>Not now</button>
    </div>
  )
}
