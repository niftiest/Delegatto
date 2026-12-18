/** Waits before each try. The network may not be up right after Windows starts, and after an
 *  update the old Claude processes can take a moment to let go of their chats. */
const TRIES_MS = [3_000, 15_000, 60_000, 300_000]

/** Turns Remote Control back on for the chats that had it when Delegatto closed, one at a time. */
export async function restoreRemotes({ remembered, isOn, turnOn, stopped, wait }: {
  remembered: () => number[]
  isOn: (sessionPk: number) => boolean
  turnOn: (sessionPk: number) => Promise<{ ok: boolean }>
  stopped: () => boolean
  wait: (ms: number) => Promise<void>
}): Promise<void> {
  const todo = (): number[] => remembered().filter(pk => !isOn(pk))
  for (const ms of TRIES_MS) {
    await wait(ms)
    if (stopped()) return
    for (const pk of todo()) {
      if (stopped()) return
      // Turned on or off by hand while the others were starting.
      if (todo().includes(pk)) await turnOn(pk)
    }
    if (stopped() || todo().length === 0) return
  }
}
