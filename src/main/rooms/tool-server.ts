/** Delegatto's own tool server for group chat members, hosted inside the app: Claude Code
 *  names it in `initialize.sdkMcpServers` and sends its JSON-RPC over the control channel as
 *  `mcp_message` requests. Nothing else runs; this answers one message at a time. */

export const ROOM_TOOL_SERVER = 'delegatto'

export type RoomTools = {
  /** Posts for the member whose chat this is; returns what to tell Claude. */
  post(sessionPk: number, text: string): string
  /** The room's latest posts, as text. */
  recent(sessionPk: number, limit: number): string
}

const TOOLS = [
  {
    name: 'room_post',
    description: 'Post to your group chat. Tag @member to hand work over or ask something, @all for everyone, @you for the user. Every @tag in the message gets the post, so name others without the @ when they needn\'t act. Keep it short; do the work in your own folder.',
    inputSchema: { type: 'object', properties: { message: { type: 'string', description: 'What to post, with @tags for who should get it.' } }, required: ['message'] }
  },
  {
    name: 'room_recent',
    description: 'The latest posts in your group chat, oldest first.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'How many posts, up to 50. Default 20.' } } }
  }
]

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (t: string, isError = false): object => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) })

/** The reply to one JSON-RPC message, or null for a notification (which gets none). */
export function handleMcp(message: unknown, ctx: { sessionPk: number }, tools: RoomTools): object | null {
  if (!isObj(message) || typeof message.method !== 'string') return null
  const id = message.id
  if (id === undefined || id === null) return null
  const ok = (result: object): object => ({ jsonrpc: '2.0', id, result })
  const params = isObj(message.params) ? message.params : {}
  switch (message.method) {
    case 'initialize':
      return ok({
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: ROOM_TOOL_SERVER, version: '1.0.0' }
      })
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: TOOLS })
    case 'tools/call': {
      const args = isObj(params.arguments) ? params.arguments : {}
      if (params.name === 'room_post') {
        const msg = typeof args.message === 'string' ? args.message.trim() : ''
        return ok(msg.length === 0 ? text('Nothing to post: message is empty.', true) : text(tools.post(ctx.sessionPk, msg)))
      }
      if (params.name === 'room_recent') {
        const asked = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.floor(args.limit) : 20
        return ok(text(tools.recent(ctx.sessionPk, Math.min(50, Math.max(1, asked)))))
      }
      return ok(text(`No tool named ${String(params.name)}.`, true))
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${message.method}` } }
  }
}
