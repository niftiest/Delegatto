import { serverTool } from '../../shared/designs'

/** Claude Code publishes to claude.ai without asking in auto mode, and sometimes outside it. This
 *  hook, which Claude Code calls around each use of its artifact tools, makes it ask. It also
 *  explains /design, /visual-designer and /slides inside a sentence, which Claude Code leaves as plain text. */

export const ASKS_REASON = 'This changes something on your claude.ai account.'
const PRE = 'delegatto-artifact-pre'
const POST = 'delegatto-artifact-post'
const PROMPT = 'delegatto-artifact-prompt'

/** /design or /slides inside a sentence, and not in a path. Leading, it's the command itself. */
const MENTIONED = /\s\/(design|slides|visual-designer)(?![\w/:.-]*[\w/:-])/
const meaning = (named: string, name: string): string => `The user's message names /${named}. That is the command for making a ${name === 'design' ? 'design' : 'slide deck'} on claude.ai, and not a skill or the frontend-design skill. Unless you have a skill with exactly that name, do what the command does: call the Artifact tool with {"action":"quickstart","intent":"${name}"} and follow what it returns (or, if your artifact tools are the claude-artifacts ones, call list_types, then create_from_type with the ${name === 'design' ? 'Design' : 'Slides'} type), using the rest of the message as the brief. Make it there, and change the project's own code only if the user asks for that too.`

/** What only looks. Anything else asks, so a tool or action added later does too. */
const READS: Record<string, readonly string[]> = {
  Artifact: ['list', 'read', 'open', 'quickstart'],
  ArtifactComments: ['read', 'watch'],
  ArtifactData: ['get', 'list', 'query', 'profiles']
}
/** The same for the claude-artifacts server, which a signed-in account gets as well. */
const SERVER_READS = new Set(['guide', 'list_types', 'describe_type', 'describe_capabilities', 'list_artifacts', 'list_files', 'list_assets',
  'get_artifact', 'read_artifact', 'read_shared_artifact', 'read_file', 'read_asset', 'read_declaration', 'read_comments', 'read_all_comments',
  'db_get', 'db_list', 'db_query', 'db_profiles', 'db_usage', 'db_whoami', 'db_rules_get'])
/** Filling in a page: fine without another question once the user let the chat make or change it. */
const SERVER_FILLS = new Set(['publish_files', 'edit_version', 'upload_asset', 'authorize_upload'])
const MATCHER = 'Artifact.*|mcp__claude-artifacts.*'

const decide = (permissionDecision: 'allow' | 'ask'): object =>
  ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, ...(permissionDecision === 'ask' ? { permissionDecisionReason: ASKS_REASON } : {}) } })

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export class ArtifactGuard {
  /** For the `initialize` request that starts a chat. */
  readonly hooks = {
    PreToolUse: [{ matcher: MATCHER, hookCallbackIds: [PRE] }],
    PostToolUse: [{ matcher: MATCHER, hookCallbackIds: [POST] }],
    UserPromptSubmit: [{ hookCallbackIds: [PROMPT] }]
  }
  /** Published by this chat, so the user has already said yes to each. */
  private readonly allowed = new Set<string>()

  constructor(private readonly ask: () => boolean) {}

  /** The answer to a hook callback, or null when it isn't one of these. */
  answer(callbackId: unknown, input: unknown): object | null {
    if (callbackId !== PRE && callbackId !== POST && callbackId !== PROMPT) return null
    const call = isObj(input) ? input : {}
    if (callbackId === PROMPT) {
      const prompt = typeof call.prompt === 'string' ? call.prompt.trimStart() : ''
      const name = MENTIONED.exec(prompt)?.[1]
      return name === undefined ? {} : { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: meaning(name, name === 'slides' ? name : 'design') } }
    }
    const tool = typeof call.tool_name === 'string' ? call.tool_name : ''
    const args = isObj(call.tool_input) ? call.tool_input : {}
    const onServer = serverTool(tool)
    if (onServer === null && !tool.startsWith('Artifact')) return {}
    // The tool publishes when no action is named.
    const action = onServer ?? (typeof args.action === 'string' ? args.action : 'publish')
    const fills = onServer !== null ? SERVER_FILLS.has(action) : tool === 'Artifact' && action === 'publish'
    if (callbackId === POST) {
      if (fills || onServer === 'create_from_type') for (const id of madeIn(call.tool_response)) this.allowed.add(id)
      return {}
    }
    if (onServer !== null ? SERVER_READS.has(action) : READS[tool]?.includes(action) === true) return decide('allow')
    const page = onServer !== null ? args.slug : args.url
    if (fills && typeof page === 'string' && this.allowed.has(page)) return decide('allow')
    return this.ask() ? decide('ask') : {}
  }
}

/** The page a call answered with: its address, and the name the server knows it by. */
function madeIn(response: unknown): string[] {
  const parts = Array.isArray(response) ? response : [response]
  return parts.flatMap((part: unknown): string[] => {
    let found = part
    if (isObj(part) && typeof part.text === 'string') { try { found = JSON.parse(part.text) } catch { return [] } }
    return isObj(found) ? [found.url, found.slug].filter(v => typeof v === 'string') : []
  })
}
