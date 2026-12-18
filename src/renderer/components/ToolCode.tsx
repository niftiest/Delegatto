import { useMemo } from 'react'
import { Code, codeLines, isJson, languageOfFile, Tokens } from '../code-color'

/** A tool can carry megabytes, which would stall the chat. */
const MAX_SHOWN = 8000
const COMMANDS: Record<string, { lang: string; prompt: string }> = { Bash: { lang: 'bash', prompt: '$ ' }, PowerShell: { lang: 'powershell', prompt: 'PS> ' } }

const fieldOf = (input: unknown, name: string): string | null => {
  const v = typeof input === 'object' && input !== null ? (input as Record<string, unknown>)[name] : undefined
  return typeof v === 'string' ? v : null
}

/** What a tool was given: a command as you'd type it, anything else as JSON. */
export function ToolInput({ tool, input, className = '' }: { tool: string; input: unknown; className?: string }) {
  const command = Object.hasOwn(COMMANDS, tool) ? fieldOf(input, 'command') : null
  const rest = command === null ? input : Object.fromEntries(Object.entries(input as object).filter(([k]) => k !== 'command' && k !== 'description'))
  const json = command !== null && Object.keys(rest as object).length === 0 ? '' : JSON.stringify(rest, null, 2) ?? ''
  const description = command === null ? null : fieldOf(input, 'description')
  return <>
    {description !== null && description !== '' && <div className="tool-note">{description}</div>}
    {command !== null && <pre className={`tool-command ${className}`}><span className="tool-command-prompt">{COMMANDS[tool]!.prompt}</span><Code code={command.slice(0, MAX_SHOWN)} lang={COMMANDS[tool]!.lang} /></pre>}
    {json !== '' && <pre className={className}><Code code={json.slice(0, MAX_SHOWN)} lang="json" /></pre>}
  </>
}

/** What a tool answered. A file Claude read is in its own colors, and JSON in JSON's; other
 *  output could be anything, so it stays plain. */
export function ToolResultText({ tool, input, text }: { tool: string; input: unknown; text: string }) {
  const shown = text.slice(0, MAX_SHOWN)
  const path = tool === 'Read' ? fieldOf(input, 'file_path') : null
  const lang = path === null ? null : languageOfFile(path)
  const numbered = useMemo(() => {
    if (lang === null) return null
    // Claude Code numbers each line: "   12→text", or a tab in place of the arrow.
    const parts = shown.split('\n').map(line => /^(\s*\d+(?:→|\t))(.*)$/s.exec(line))
    const first = parts.indexOf(null)
    const count = first < 0 ? parts.length : first
    if (count === 0 || parts.slice(count).some(p => p !== null)) return null
    const code = codeLines(parts.slice(0, count).map(p => p![2]!).join('\n'), lang)
    return { lines: code.map((tokens, i) => ({ no: parts[i]![1]!, tokens })), after: shown.split('\n').slice(count) }
  }, [shown, lang])
  if (numbered === null) return <pre className="tool-result"><Code code={shown} lang={isJson(text) ? 'json' : null} /></pre>
  return (
    <pre className="tool-result">
      {numbered.lines.map((l, i) => <span key={i}>{i > 0 && '\n'}<span className="code-line-no">{l.no}</span><Tokens tokens={l.tokens} /></span>)}
      {numbered.after.length > 0 && `\n${numbered.after.join('\n')}`}
    </pre>
  )
}
