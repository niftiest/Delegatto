/** Settings > Environment variables: the user's own, as Windows keeps them. Never carries
 *  values: those are asked for one at a time. */
export type EnvVar = {
  name: string
  /** Other programs depend on it, so it can be seen here but not changed. */
  locked: boolean
  /** Delegatto itself runs on it, so a change takes effect when it next starts. */
  afterRestart: boolean
}
export type EnvResult = { ok: true; vars: EnvVar[] } | { ok: false; error: string }

/** What a new variable can be called. Any shell can read a name like this. */
export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
/** With one of these set, Claude Code signs in with it instead of the user's plan. */
export const CLAUDE_SIGN_IN_VARS: ReadonlySet<string> = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'])
