/** SQL (over `messages m`) for a row that is something you or Claude actually wrote: not a
 *  tool call or result, a thought, a background-task ping, or one of Claude Code's own notes.
 *  The chat list's preview, its order and its unread mark all go by these rows. */
export const CONVERSATION_TEXT = `
  m.is_sidechain = 0 AND m.text IS NOT NULL AND m.text <> ''
  -- Claude Code's synthetic background-task pings, injected as user rows.
  AND m.text NOT LIKE '<task-notification>%'
  -- Claude Code's own notes about a stopped turn, not anyone's words.
  AND m.rewound = 0 AND m.text NOT LIKE '[Request interrupted by user%'
  AND m.text <> 'No response requested.'
  AND COALESCE(m.model, '') <> '<synthetic>'
  -- The CLI's own context notes, for chats indexed before these rows were
  -- recognised (see jsonl/synthetic.ts for newer ones).
  AND m.text NOT LIKE '<local-command%'
  AND m.text NOT LIKE '<command-%'
  AND m.text NOT LIKE '<bash-%'
  AND m.text NOT LIKE '<system-reminder>%'
  AND m.text NOT LIKE '[Image: %'
  AND m.text NOT LIKE 'Base directory for this skill:%'
  AND m.text NOT LIKE 'This session is being continued from a previous conversation%'
`

/** When a chat last had such a message, for `sessions` row `?`. */
export const LAST_MESSAGE_TS = `(SELECT MAX(m.ts) FROM messages m WHERE m.session_pk = ? AND ${CONVERSATION_TEXT})`
