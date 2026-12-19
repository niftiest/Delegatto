import { createHash } from 'node:crypto'
import { KEY_RULES as RULES, PLACEHOLDER, entropy, maskKey as mask } from '../../shared/find-keys'
import type { SecretConfidence, SecretFinding } from '../../shared/sync-types'

/** Finds likely keys and passwords in chat text. Known key formats are reliable. A
 *  random-looking value next to a word like "password" is only "possible". A key in a
 *  screenshot, or a password that looks like an ordinary word, can't be found at all,
 *  which is why sync also encrypts. */

/** Longer than any key. Pictures are base64 inside a transcript, can run to many megabytes
 *  in a single row, and could match by accident. */
const LONG_RUN = 2048
const IMAGE_MARK = /"type"\s*:\s*"image"/g

export type RawFinding = {
  fingerprint: string
  rule: string
  confidence: SecretConfidence
  masked: string
  context: string
  secret: string
}

export function fingerprintOf(secret: string): string {
  return createHash('sha256').update(secret).digest('hex').slice(0, 24)
}

function isTokenChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
    code === 43 || code === 47 || code === 61 || code === 95 || code === 45
}

/** The text without its very long unbroken runs. A plain loop, because a pattern
 *  matching a run this long overflows the stack. */
function withoutLongRuns(text: string): string {
  if (text.length < LONG_RUN) return text
  const parts: string[] = []
  let kept = 0
  let run = 0
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && isTokenChar(text.charCodeAt(i))) { run++; continue }
    if (run >= LONG_RUN) {
      parts.push(text.slice(kept, i - run))
      kept = i
    }
    run = 0
  }
  if (kept === 0) return text
  parts.push(text.slice(kept))
  return parts.join('')
}

/** `password = store.read(user)` is code that gets a password, and holds none. In quotes it's a value. */
const NAME_PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/
function isCall(text: string, match: RegExpMatchArray, value: string): boolean {
  const end = (match.index ?? 0) + match[0].length
  return text[end] === '(' && !/["']/.test(text[end - value.length - 1] ?? '') && NAME_PATH.test(value)
}

/** Every likely secret in one line of text. */
export function scanText(text: string): RawFinding[] {
  const clean = withoutLongRuns(text)
  const found: RawFinding[] = []
  const seen = new Set<string>()
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0
    for (const match of clean.matchAll(rule.pattern)) {
      const secret = rule.group === undefined ? match[0] : match[rule.group]
      if (secret === undefined) continue
      if (rule.minEntropy > 0 && (entropy(secret) < rule.minEntropy || PLACEHOLDER.test(secret))) continue
      if (rule.name === 'Password or key' && isCall(clean, match, secret)) continue
      if (seen.has(secret)) continue
      seen.add(secret)
      const at = match.index ?? 0
      found.push({
        fingerprint: fingerprintOf(secret),
        rule: rule.name,
        confidence: rule.confidence,
        masked: mask(secret),
        context: contextOf(clean, at, match[0].length, secret),
        secret
      })
    }
  }
  return found
}

function contextOf(text: string, at: number, length: number, secret: string): string {
  const from = Math.max(0, at - 40)
  const to = Math.min(text.length, at + length + 40)
  let snippet = text.slice(from, to).split(secret).join(mask(secret))
  // Whatever else is close by could be a secret too.
  for (const rule of RULES) {
    if (rule.confidence === 'definite') snippet = snippet.replace(rule.pattern, '•••')
  }
  return snippet.replace(/\\[nrt]/g, ' ').replace(/\s+/g, ' ').trim()
}

export function countImages(text: string): number {
  if (!text.includes('"image"')) return 0
  return text.match(IMAGE_MARK)?.length ?? 0
}

/** The text with these secrets replaced. Safe inside JSON: the replacement needs no escaping. */
export function redactSecrets(text: string, secrets: Iterable<RawFinding>): string {
  let out = text
  for (const f of secrets) out = out.split(f.secret).join(`[REDACTED ${f.rule}]`)
  return out
}

/** Adds what a scan found to a running list, one entry per secret. */
export function mergeFinding(list: Map<string, SecretFinding>, f: RawFinding, where: { sessionId?: string; file?: string }): void {
  const existing = list.get(f.fingerprint)
  if (existing === undefined) {
    list.set(f.fingerprint, {
      fingerprint: f.fingerprint, rule: f.rule, confidence: f.confidence, masked: f.masked, context: f.context,
      sessionIds: where.sessionId === undefined ? [] : [where.sessionId],
      files: where.file === undefined ? [] : [where.file],
      count: 1
    })
    return
  }
  existing.count++
  if (where.sessionId !== undefined && !existing.sessionIds.includes(where.sessionId)) existing.sessionIds.push(where.sessionId)
  if (where.file !== undefined && !existing.files.includes(where.file)) existing.files.push(where.file)
}
