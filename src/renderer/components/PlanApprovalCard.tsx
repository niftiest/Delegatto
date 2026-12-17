import { useState } from 'react'
import type { PermissionRequest } from '../../shared/engine-types'
import { planTextFromInput } from '../lib'
import { Markdown } from './Markdown'

type Decision = 'allow' | 'allow_always' | 'allow_auto' | 'deny'

/** Inline card for a plan-mode approval request: the CLI surfaces "review this plan" as a
 *  `tool === 'ExitPlanMode'` permission request (see `isPlanApproval` in lib.ts), which
 *  Transcript routes here instead of to the ordinary PermissionCard.
 *
 *  As in the terminal: approve and accept edits from here on, approve in auto mode, approve
 *  and keep asking, or keep planning. Notes typed in the box go with the choice: added to the
 *  plan Claude works from when approving, or as what to change when it keeps planning. */
export function PlanApprovalCard({ req, onResolve }: {
  req: PermissionRequest
  onResolve: (id: string, decision: Decision, editedInput?: unknown, denyMessage?: string) => void
}) {
  const [resolved, setResolved] = useState<Decision | null>(null)
  const disabled = resolved !== null
  const planText = planTextFromInput(req.input)

  const [feedback, setFeedback] = useState('')
  function resolve(decision: Decision) {
    if (disabled) return // already answered -- one decision per request
    setResolved(decision)
    const said = feedback.trim()
    if (decision === 'deny') { onResolve(req.id, decision, undefined, said.length > 0 ? `Keep planning. ${said}` : 'Keep planning'); return }
    const plan = (req.input as { plan?: unknown } | null)?.plan
    const withNotes = said.length > 0 && typeof plan === 'string' ? { ...(req.input as object), plan: `${plan}\n\nNotes from the user: ${said}` } : undefined
    onResolve(req.id, decision, withNotes, undefined)
  }

  return (
    <div className="perm-card plan-card">
      <div className="perm-head">
        <span className="perm-badge">📝 Plan ready for review</span>
      </div>
      <div className="plan-card-body"><Markdown text={planText} /></div>
      <div className="question">
        <input type="text" className="question-other" placeholder="Notes: added to the plan when approving, or what to change to keep planning" aria-label="Notes on the plan"
          disabled={disabled} value={feedback} onChange={e => setFeedback(e.target.value)} />
      </div>
      <div className="perm-actions">
        <button type="button" className="btn-primary" disabled={disabled} onClick={() => resolve('allow_always')}>
          Approve and accept edits
        </button>
        <button type="button" className="btn-secondary" disabled={disabled} title="Claude carries on in auto mode, checking risky actions without asking you" onClick={() => resolve('allow_auto')}>
          Approve in auto mode
        </button>
        <button type="button" className="btn-secondary" disabled={disabled} onClick={() => resolve('allow')}>
          Approve, keep asking
        </button>
        <button type="button" className="btn-secondary" disabled={disabled} onClick={() => resolve('deny')}>
          Keep planning
        </button>
      </div>
      {disabled && <div className="perm-resolved">{resolved === 'deny' ? 'Still planning' : 'Approved'}</div>}
    </div>
  )
}
