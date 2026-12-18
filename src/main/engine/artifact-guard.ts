/** Claude Code publishes to claude.ai without asking in auto mode, and sometimes outside it. This
 *  hook, which Claude Code calls around each use of its artifact tools, makes it ask. */

export const ASKS_REASON = 'This changes something on your claude.ai account.'
const PRE = 'delegatto-artifact-pre'
const POST = 'delegatto-artifact-post'

/** What only looks. Anything else asks, so a tool or action added later does too. */
const READS: Record<string, readonly string[]> = {
  Artifact: ['list', 'read', 'open', 'quickstart'],
  ArtifactComments: ['read', 'watch'],
  ArtifactData: ['get', 'list', 'query', 'profiles']
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export class ArtifactGuard {
  /** For the `initialize` request that starts a chat. */
  readonly hooks = {
    PreToolUse: [{ matcher: 'Artifact.*', hookCallbackIds: [PRE] }],
    PostToolUse: [{ matcher: 'Artifact.*', hookCallbackIds: [POST] }]
  }
  /** Published by this chat, so the user has already said yes to each. */
  private readonly allowed = new Set<string>()

  constructor(private readonly ask: () => boolean) {}

  /** The answer to a hook callback, or null when it isn't one of these. */
  answer(callbackId: unknown, input: unknown): object | null {
    if (callbackId !== PRE && callbackId !== POST) return null
    const call = isObj(input) ? input : {}
    const tool = typeof call.tool_name === 'string' ? call.tool_name : ''
    const args = isObj(call.tool_input) ? call.tool_input : {}
    // The tool publishes when no action is named.
    const action = typeof args.action === 'string' ? args.action : 'publish'
    const publishes = tool === 'Artifact' && action === 'publish'
    if (callbackId === POST) {
      if (publishes && isObj(call.tool_response) && typeof call.tool_response.url === 'string') this.allowed.add(call.tool_response.url)
      return {}
    }
    if (!this.ask() || READS[tool]?.includes(action) === true) return {}
    if (publishes && typeof args.url === 'string' && this.allowed.has(args.url)) return {}
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: ASKS_REASON } }
  }
}
