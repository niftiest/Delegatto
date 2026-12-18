// Finds what looks like a key or password in a message about to be sent. The known formats
// and checks are shared with sync's scan (src/main/sync/secret-scan.ts). What's here as well
// suits a message someone is writing: passwords in plain sentences, and long random strings
// on their own. It can be wrong, so the answer is always a question to the user.

export type SecretRule = { name: string; confidence: 'definite' | 'possible'; pattern: RegExp; group?: number; minEntropy: number }

/** Words that mark an example rather than a real value. */
export const PLACEHOLDER = /(?:xxx|\.\.\.|\*\*\*|example|sample|placeholder|changeme|your[_-]?|<|>|\$\{|process\.env|undefined|null\b|true\b|false\b|redacted|dummy|fake|test[_-]?key|abcdef|123456)/i

export const KEY_RULES: readonly SecretRule[] = [
  { name: 'Anthropic API key', confidence: 'definite', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, minEntropy: 3 },
  { name: 'OpenRouter API key', confidence: 'definite', pattern: /\bsk-or-v\d-[A-Za-z0-9]{20,}/g, minEntropy: 3 },
  { name: 'OpenAI API key', confidence: 'definite', pattern: /\bsk-(?:proj-|svcacct-)?(?!ant-|or-)[A-Za-z0-9_-]{32,}/g, minEntropy: 3.2 },
  { name: 'GitHub token', confidence: 'definite', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g, minEntropy: 3 },
  { name: 'AWS access key', confidence: 'definite', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, minEntropy: 2.5 },
  { name: 'Slack token', confidence: 'definite', pattern: /\bxox[abprs]-[A-Za-z0-9-]{20,}/g, minEntropy: 3 },
  { name: 'Google API key', confidence: 'definite', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g, minEntropy: 3 },
  { name: 'Stripe key', confidence: 'definite', pattern: /\b[sr]k_live_[0-9A-Za-z]{20,}/g, minEntropy: 3 },
  { name: 'Private key', confidence: 'definite', pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g, minEntropy: 0 },
  { name: 'Login token (JWT)', confidence: 'definite', pattern: /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/g, minEntropy: 3.5 },
  { name: 'Password in a web address', confidence: 'possible', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/"'\\]+:([^\s@/"'\\]{6,})@/gi, group: 1, minEntropy: 2.5 },
  {
    name: 'Password or key',
    confidence: 'possible',
    pattern: /\b(?:password|passwd|pwd|secret|api[_-]?key|auth[_-]?token|access[_-]?token|access[_-]?key|client[_-]?secret)\b(?:\\*["'])?\s*(?:[:=]|=>)\s*(?:\\*["'])?([A-Za-z0-9+/_.!@#$%^&*~-]{12,})/gi,
    group: 1,
    minEntropy: 3.4
  }
]

/** More services, for messages only. Sync would hold back chats it has already sent. */
const MORE_RULES: readonly SecretRule[] = [
  // The whole of it, so all of it can be taken out.
  { name: 'Private key', confidence: 'definite', pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]{1,20000}?-----END (?:[A-Z]+ )*PRIVATE KEY-----/g, minEntropy: 0 },
  { name: 'Stripe key', confidence: 'definite', pattern: /\b(?:[sr]k_test_|whsec_)[0-9A-Za-z]{20,}/g, minEntropy: 3 },
  { name: 'GitLab token', confidence: 'definite', pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g, minEntropy: 3 },
  { name: 'npm token', confidence: 'definite', pattern: /\bnpm_[A-Za-z0-9]{36}\b/g, minEntropy: 3 },
  { name: 'Hugging Face token', confidence: 'definite', pattern: /\bhf_[A-Za-z0-9]{30,}/g, minEntropy: 3 },
  { name: 'Groq API key', confidence: 'definite', pattern: /\bgsk_[A-Za-z0-9]{40,}/g, minEntropy: 3 },
  { name: 'xAI API key', confidence: 'definite', pattern: /\bxai-[A-Za-z0-9]{40,}/g, minEntropy: 3 },
  { name: 'Perplexity API key', confidence: 'definite', pattern: /\bpplx-[A-Za-z0-9]{40,}/g, minEntropy: 3 },
  { name: 'Replicate token', confidence: 'definite', pattern: /\br8_[A-Za-z0-9]{30,}/g, minEntropy: 3 },
  { name: 'SendGrid API key', confidence: 'definite', pattern: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}/g, minEntropy: 3 },
  { name: 'Google client secret', confidence: 'definite', pattern: /\bGOCSPX-[A-Za-z0-9_-]{20,}/g, minEntropy: 3 },
  { name: 'DigitalOcean token', confidence: 'definite', pattern: /\bdo[opr]_v1_[a-f0-9]{60,}/g, minEntropy: 3 },
  { name: 'Shopify token', confidence: 'definite', pattern: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}/g, minEntropy: 3 },
  { name: 'Telegram bot token', confidence: 'definite', pattern: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, minEntropy: 3 },
  { name: 'Discord bot token', confidence: 'definite', pattern: /\b[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}/g, minEntropy: 3.5 },
  { name: 'Slack webhook', confidence: 'definite', pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{30,}/g, minEntropy: 3 }
]

/** What to call each kind's variable. */
const NAMES: Record<string, string> = {
  // ANTHROPIC_API_KEY would make Claude Code sign in with it and bill it.
  'Anthropic API key': 'CLAUDE_KEY', 'OpenRouter API key': 'OPENROUTER_API_KEY', 'OpenAI API key': 'OPENAI_API_KEY',
  'GitHub token': 'GITHUB_TOKEN', 'AWS access key': 'AWS_ACCESS_KEY_ID', 'Slack token': 'SLACK_TOKEN', 'Google API key': 'GOOGLE_API_KEY',
  'Stripe key': 'STRIPE_SECRET_KEY', 'Private key': 'MY_PRIVATE_KEY', 'Login token (JWT)': 'MY_TOKEN', 'Password in a web address': 'MY_PASSWORD',
  'GitLab token': 'GITLAB_TOKEN', 'npm token': 'NPM_TOKEN', 'Hugging Face token': 'HF_TOKEN', 'Groq API key': 'GROQ_API_KEY',
  'xAI API key': 'XAI_API_KEY', 'Perplexity API key': 'PERPLEXITY_API_KEY', 'Replicate token': 'REPLICATE_API_TOKEN', 'SendGrid API key': 'SENDGRID_API_KEY',
  'Google client secret': 'GOOGLE_CLIENT_SECRET', 'DigitalOcean token': 'DIGITALOCEAN_TOKEN', 'Shopify token': 'SHOPIFY_TOKEN',
  'Telegram bot token': 'TELEGRAM_BOT_TOKEN', 'Discord bot token': 'DISCORD_BOT_TOKEN', 'Slack webhook': 'SLACK_WEBHOOK_URL',
  Password: 'MY_PASSWORD'
}

/** "password is …", "pw: …", "password …". */
const SAID_PASSWORD = /(?:\b|_)(?:password|passwd|passcode|passphrase|pwd|pw|pass)\b["']?\s*(?:is\b|was\b|=>|[:=])?\s*["'`]?([^\s"'`]{6,128})/gi
/** A key or token named as one just before it. */
const SAID_KEY = /(?:\b|_)(?:key|token|secret|credential)s?\b["']?\s*(?:is\b|=>|[:=])?\s*["'`]?([^\s"'`]{16,256})/gi
const BEARER = /\bbearer\s+([A-Za-z0-9._~+/=-]{20,})/gi
/** A run long enough to be a key, with nothing beside it that makes it part of a path, an address or a name. */
const RUN = /(?<![\w./\\:@#%&?=+-])[A-Za-z0-9_-]{20,200}(?![\w./\\@%+-])/g
const ASSIGNED_RUN = /(?<![\w/\\?&])[A-Za-z_][A-Za-z0-9_]*\s?=\s?["']?([A-Za-z0-9_+/-]{20,200}={0,2})(?![\w./\\@%-])/g

export type FoundKey = {
  value: string
  /** What it looks like: "OpenAI API key", "Password". */
  what: string
  /** Its start and end, enough to know which one it is. */
  masked: string
  /** A name for its environment variable. */
  suggested: string
}

export function entropy(text: string): number {
  const counts = new Map<string, number>()
  for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1)
  let bits = 0
  for (const n of counts.values()) {
    const p = n / text.length
    bits -= p * Math.log2(p)
  }
  return bits
}

export function maskKey(secret: string): string {
  if (secret.length <= 8) return '•'.repeat(secret.length)
  return `${secret.slice(0, 4)}…${secret.slice(-2)}`
}

const kind = (c: string): number => (c >= '0' && c <= '9' ? 0 : c >= 'a' && c <= 'z' ? 1 : c >= 'A' && c <= 'Z' ? 2 : 3)

/** Upper case, lower case and digits mixed the way chance mixes them. Names made of words keep
 *  each kind together, so they change kind much less often. */
export function looksRandom(run: string): boolean {
  const letters = run.replace(/[^A-Za-z0-9]/g, '')
  if (letters.length < 20 || !/[a-z]/.test(letters) || !/[A-Z]/.test(letters) || !/\d/.test(letters)) return false
  let changes = 0
  for (let i = 1; i < letters.length; i++) if (kind(letters[i]!) !== kind(letters[i - 1]!)) changes++
  return changes / (letters.length - 1) >= 0.33 && entropy(letters) >= 3.5 && wordless(letters)
}

/** Code and settings that only mention a key: a variable, a call, a property, a path. */
const isReference = (v: string): boolean =>
  /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(v) || /^(?:[A-Za-z_$][\w$.]*[([]|[([{])/.test(v) || /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(v) ||
  /^(?:[A-Za-z]:)?[\\/]|^\.{1,2}[\\/]|:\/\/|^[@%$-]/.test(v) || /^sha\d+-/i.test(v)
const trimEnd = (v: string): string => v.replace(/[.,;:!?)\]}>]+$/, m => (m === '!' ? m : ''))

/** Everything in this text that looks like a key or password, once each. */
export function findKeys(text: string): FoundKey[] {
  const found: FoundKey[] = []
  const add = (value: string, what: string, at: number): void => {
    if (PLACEHOLDER.test(value) && what !== 'Private key') return
    if (found.some(f => f.value.includes(value) || value.includes(f.value))) return
    found.push({ value, what, masked: value.length < 16 ? `${value[0]}…${value.at(-1)}` : maskKey(value), suggested: nameBefore(text, at) ?? NAMES[what] ?? 'MY_KEY' })
  }
  for (const rule of [...MORE_RULES, ...KEY_RULES]) {
    if (rule.name === 'Password or key') continue
    for (const m of text.matchAll(rule.pattern)) {
      const value = rule.group === undefined ? m[0] : m[rule.group]!
      if (entropy(value) >= rule.minEntropy) add(value, rule.name, m.index + m[0].lastIndexOf(value))
    }
  }
  for (const m of text.matchAll(SAID_PASSWORD)) {
    const value = trimEnd(m[1]!)
    const kinds = new Set([...value].map(kind))
    if (value.length < 6 || isReference(value) || !/\d/.test(value) || kinds.size < 2) continue
    // "password 2fa-setup" and the like: words need more than one digit in them to count without a : or "is".
    if (!/(?:is|was|=>|[:=])\s*["'`]?$/.test(m[0].slice(0, m[0].length - m[1]!.length)) && kinds.size < 3) continue
    add(value, 'Password', m.index + m[0].indexOf(m[1]!))
  }
  for (const pattern of [SAID_KEY, BEARER]) {
    for (const m of text.matchAll(pattern)) {
      const value = trimEnd(m[1]!)
      if (value.length < 16 || isReference(value) || (value.match(/\d/g) ?? []).length < 3 || !/[A-Za-z]/.test(value) || entropy(value) < 3) continue
      if (!/^[A-Za-z0-9_.~+/=!@#$%^&*-]+$/.test(value) || !wordless(value)) continue
      add(value, 'API key or token', m.index + m[0].indexOf(m[1]!))
    }
  }
  for (const m of text.matchAll(ASSIGNED_RUN)) if (!/^sha\d+-/i.test(m[1]!) && looksRandom(m[1]!)) add(m[1]!, 'API key or token', m.index + m[0].indexOf(m[1]!))
  for (const m of text.matchAll(RUN)) if (!/^sha\d+-/i.test(m[0]) && looksRandom(m[0])) add(m[0], 'API key or token', m.index)
  return found
}

/** No long stretch that reads as words, as in "release-2026-12-18-Windows". */
function wordless(value: string): boolean {
  const words = (value.match(/[A-Z]?[a-z]{3,}/g) ?? []).reduce((n, w) => n + w.length, 0)
  return words / value.length < 0.5
}

/** `NAME=` or `NAME:` right before the value, when it reads as a variable's name. */
function nameBefore(text: string, at: number): string | null {
  const name = /([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["']?\s*[:=]\s*["'`]?$/.exec(text.slice(Math.max(0, at - 100), at))?.[1]
  return name === undefined || name === 'ANTHROPIC_API_KEY' || name === 'ANTHROPIC_AUTH_TOKEN' ? null : name
}

/** The text with each value replaced by its variable's name. */
export function swapKeys(text: string, swaps: ReadonlyArray<{ value: string; name: string }>): string {
  return swaps.reduce((t, s) => t.split(s.value).join(s.name), text)
}
