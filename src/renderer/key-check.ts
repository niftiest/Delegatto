import { findKeys, type FoundKey } from '../shared/find-keys'

// Whether messages are checked for keys before they're sent, and the ones the user said to
// send. Both are for the whole window, kept in memory only.
let on = true
const allowed = new Set<string>()

/** Follows the setting. */
export function setKeyWarning(value: boolean): void { on = value }
export function allowKeys(keys: readonly FoundKey[]): void { for (const k of keys) allowed.add(k.value) }
export function forgetAllowedKeys(): void { allowed.clear() }

/** What in this text should be asked about before it's sent. */
export function keysToAskAbout(text: string): FoundKey[] {
  return on ? findKeys(text).filter(k => !allowed.has(k.value)) : []
}

export type KeySwap = { value: string; name: string }
/** Send it as it is, go back to it, or put these names in place of the keys. */
export type KeyAnswer = { kind: 'send' } | { kind: 'edit' } | { kind: 'swap'; swaps: KeySwap[] }
export type KeyAsk = { keys: FoundKey[]; resolve: (answer: KeyAnswer) => void }

let host: ((ask: KeyAsk) => void) | null = null
export function setKeyWarningHost(next: ((ask: KeyAsk) => void) | null): void { host = next }

/** Asks about these keys. "Send anyway" is remembered, so sending them again doesn't ask. */
export function askAboutKeys(keys: FoundKey[]): Promise<KeyAnswer> {
  return new Promise<KeyAnswer>(resolve => {
    if (host === null) resolve({ kind: 'send' })
    else host({ keys, resolve })
  }).then(answer => {
    if (answer.kind === 'send') allowKeys(keys)
    return answer
  })
}
