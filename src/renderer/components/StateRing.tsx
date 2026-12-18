import type { ActiveChat } from '../../shared/engine-types'

const DOING: Record<ActiveChat['state'], string> = { working: 'Working', waiting: 'Waiting for you' }

/** Around an icon in the project list while a chat there is working, or has stopped to ask. */
export function StateRing({ state }: { state: ActiveChat['state'] | undefined }) {
  return state === undefined ? null : <span className="state-ring" data-state={state} role="img" aria-label={DOING[state]} title={DOING[state]} />
}
