import actionscript from 'highlight.js/lib/languages/actionscript'
import ada from 'highlight.js/lib/languages/ada'
import apache from 'highlight.js/lib/languages/apache'
import applescript from 'highlight.js/lib/languages/applescript'
import armasm from 'highlight.js/lib/languages/armasm'
import asciidoc from 'highlight.js/lib/languages/asciidoc'
import autohotkey from 'highlight.js/lib/languages/autohotkey'
import awk from 'highlight.js/lib/languages/awk'
import brainfuck from 'highlight.js/lib/languages/brainfuck'
import clojure from 'highlight.js/lib/languages/clojure'
import cmake from 'highlight.js/lib/languages/cmake'
import coffeescript from 'highlight.js/lib/languages/coffeescript'
import crystal from 'highlight.js/lib/languages/crystal'
import d from 'highlight.js/lib/languages/d'
import dart from 'highlight.js/lib/languages/dart'
import delphi from 'highlight.js/lib/languages/delphi'
import django from 'highlight.js/lib/languages/django'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import dos from 'highlight.js/lib/languages/dos'
import elixir from 'highlight.js/lib/languages/elixir'
import elm from 'highlight.js/lib/languages/elm'
import erb from 'highlight.js/lib/languages/erb'
import erlang from 'highlight.js/lib/languages/erlang'
import excel from 'highlight.js/lib/languages/excel'
import fortran from 'highlight.js/lib/languages/fortran'
import fsharp from 'highlight.js/lib/languages/fsharp'
import gherkin from 'highlight.js/lib/languages/gherkin'
import glsl from 'highlight.js/lib/languages/glsl'
import gradle from 'highlight.js/lib/languages/gradle'
import groovy from 'highlight.js/lib/languages/groovy'
import haml from 'highlight.js/lib/languages/haml'
import handlebars from 'highlight.js/lib/languages/handlebars'
import haskell from 'highlight.js/lib/languages/haskell'
import haxe from 'highlight.js/lib/languages/haxe'
import http from 'highlight.js/lib/languages/http'
import julia from 'highlight.js/lib/languages/julia'
import latex from 'highlight.js/lib/languages/latex'
import lisp from 'highlight.js/lib/languages/lisp'
import matlab from 'highlight.js/lib/languages/matlab'
import nginx from 'highlight.js/lib/languages/nginx'
import nim from 'highlight.js/lib/languages/nim'
import nix from 'highlight.js/lib/languages/nix'
import ocaml from 'highlight.js/lib/languages/ocaml'
import openscad from 'highlight.js/lib/languages/openscad'
import pgsql from 'highlight.js/lib/languages/pgsql'
import powershell from 'highlight.js/lib/languages/powershell'
import processing from 'highlight.js/lib/languages/processing'
import prolog from 'highlight.js/lib/languages/prolog'
import properties from 'highlight.js/lib/languages/properties'
import protobuf from 'highlight.js/lib/languages/protobuf'
import puppet from 'highlight.js/lib/languages/puppet'
import qml from 'highlight.js/lib/languages/qml'
import reasonml from 'highlight.js/lib/languages/reasonml'
import sas from 'highlight.js/lib/languages/sas'
import scala from 'highlight.js/lib/languages/scala'
import scheme from 'highlight.js/lib/languages/scheme'
import smalltalk from 'highlight.js/lib/languages/smalltalk'
import stata from 'highlight.js/lib/languages/stata'
import stylus from 'highlight.js/lib/languages/stylus'
import tcl from 'highlight.js/lib/languages/tcl'
import thrift from 'highlight.js/lib/languages/thrift'
import twig from 'highlight.js/lib/languages/twig'
import verilog from 'highlight.js/lib/languages/verilog'
import vhdl from 'highlight.js/lib/languages/vhdl'
import vim from 'highlight.js/lib/languages/vim'
import x86asm from 'highlight.js/lib/languages/x86asm'
import { common, createLowlight } from 'lowlight'

/** Colors code in chats: blocks in replies, commands, edits, and files Claude reads. Only ever
 *  adds color, so the text always comes out exactly as it went in. */

const languages = { ...common, actionscript, ada, apache, applescript, armasm, asciidoc, autohotkey, awk, brainfuck, clojure, cmake, coffeescript, crystal, d, dart, delphi, django, dockerfile, dos, elixir, elm, erb, erlang, excel, fortran, fsharp, gherkin, glsl, gradle, groovy, haml, handlebars, haskell, haxe, http, julia, latex, lisp, matlab, nginx, nim, nix, ocaml, openscad, pgsql, powershell, processing, prolog, properties, protobuf, puppet, qml, reasonml, sas, scala, scheme, smalltalk, stata, stylus, tcl, thrift, twig, verilog, vhdl, vim, x86asm }
const low = createLowlight(languages)
/** Names highlight.js doesn't have, as the nearest language it does. */
const ALIASES: Record<string, string> = {
  vue: 'xml', svelte: 'xml', astro: 'xml', csproj: 'xml', xaml: 'xml', razor: 'xml', cshtml: 'xml', resx: 'xml', plist: 'xml',
  hlsl: 'glsl', shader: 'glsl', frag: 'glsl', vert: 'glsl', metal: 'cpp', cu: 'cpp', gdscript: 'python', gd: 'python', starlark: 'python', bzl: 'python',
  sol: 'javascript', solidity: 'javascript', zig: 'rust', tf: 'ini', hcl: 'ini', terraform: 'ini', env: 'ini', dotenv: 'ini', editorconfig: 'ini', cfg: 'ini', conf: 'ini',
  jsonc: 'json', json5: 'json', ndjson: 'json', jsonl: 'json', mdx: 'markdown', fs: 'fsharp', vb: 'vbnet', asm: 'x86asm', cl: 'lisp', el: 'lisp', pas: 'delphi', pascal: 'delphi',
  f: 'fortran', f95: 'fortran', tsql: 'sql', psql: 'pgsql', mysql: 'sql', sqlite: 'sql', mk: 'makefile', make: 'makefile', cmd: 'dos', bat: 'dos', batch: 'dos', console: 'bash', terminal: 'bash',
  sh: 'bash', zsh: 'bash', shell: 'bash', fish: 'bash', ksh: 'bash', bashrc: 'bash', mts: 'typescript', cts: 'typescript', proto: 'protobuf', pde: 'processing', ino: 'arduino', exs: 'elixir', jl: 'julia', m: 'objectivec', scm: 'scheme', objc: 'objectivec',
  psm1: 'powershell', psd1: 'powershell', v: 'verilog', sv: 'verilog'
}
/** Files known by their whole name. */
const FILES: Record<string, string> = { dockerfile: 'dockerfile', containerfile: 'dockerfile', makefile: 'makefile', gnumakefile: 'makefile', 'cmakelists.txt': 'cmake', gemfile: 'ruby', rakefile: 'ruby', 'nginx.conf': 'nginx', '.htaccess': 'apache', '.bashrc': 'bash', '.zshrc': 'bash', '.profile': 'bash', jenkinsfile: 'groovy' }

/** Past this it stays plain: coloring would hold up the chat. */
const MAX_CHARS = 100_000
const SHELL = new Set(['bash'])

export type CodeToken = { text: string; kind: string }

/** The language a name means, or null for one we don't color. */
export function languageOf(name: string): string | null {
  const n = name.trim().toLowerCase()
  if (n === '' || n === 'text' || n === 'txt' || n === 'plaintext') return null
  const to = Object.hasOwn(ALIASES, n) ? ALIASES[n]! : n
  return low.registered(to) ? to : null
}

export function languageOfFile(path: string): string | null {
  const name = path.split(/[\\/]/).pop()!.toLowerCase()
  if (Object.hasOwn(FILES, name)) return FILES[name]!
  if (/^\.env(\.|$)/.test(name)) return 'ini'
  if (/^dockerfile\./.test(name)) return 'dockerfile'
  const dot = name.lastIndexOf('.')
  return dot <= 0 || name.endsWith('.txt') ? null : languageOf(name.slice(dot + 1))
}

type Node = { type: string; value?: string; properties?: { className?: unknown }; children?: Node[] }
function flatten(nodes: Node[], kind: string, out: CodeToken[]): void {
  for (const n of nodes) {
    if (n.type === 'text') { if (n.value !== undefined && n.value !== '') out.push({ text: n.value, kind }) }
    else if (n.children !== undefined) {
      const own = Array.isArray(n.properties?.className) ? n.properties.className.join(' ') : ''
      flatten(n.children, own === '' ? kind : own, out)
    }
  }
}
function plainTokens(code: string, lang: string): CodeToken[] {
  if (code === '') return []
  const out: CodeToken[] = []
  flatten(low.highlight(lang, code).children as Node[], '', out)
  return out
}

/** What a command runs the code it's handed as. */
const RUNS: Array<[RegExp, string]> = [
  [/(?:^|[\s/\\])(?:python[\d.]*|py|uv run)(?:\.exe)?(?=\s|$)/, 'python'], [/(?:^|[\s/\\])(?:node|deno|bun|tsx)(?:\.exe)?(?=\s|$)/, 'javascript'],
  [/(?:^|\s)(?:psql|sqlite3|mysql|mariadb|sqlcmd|duckdb)(?=\s|$)/, 'sql'], [/(?:^|[\s/\\])(?:pwsh|powershell)(?:\.exe)?(?=\s|$)/i, 'powershell'],
  [/(?:^|\s)ruby(?=\s|$)/, 'ruby'], [/(?:^|\s)perl(?=\s|$)/, 'perl'], [/(?:^|\s)php(?=\s|$)/, 'php'], [/(?:^|\s)(?:bash|sh|zsh|ssh)(?=\s|$)/, 'bash']
]
/** The language of what follows this much of a command line, going by its last command. */
function innerLanguage(line: string): string | null {
  const file = /(?:>>?|\btee(?:\s+-a)?)\s*["']?([^\s"'<>|;&]+)/.exec(line)
  const last = line.split(/&&|\|\||[;|]/).pop()!
  return (file === null ? null : languageOfFile(file[1]!)) ?? RUNS.find(([re]) => re.test(last))?.[1] ?? null
}
/** A shell command, with code inside it (a heredoc, or python -c "…") in that code's own colors. */
function shellTokens(code: string, lang: string): CodeToken[] {
  const out: CodeToken[] = []
  let at = 0
  const push = (end: number, as: string): void => { out.push(...plainTokens(code.slice(at, end), as)); at = end }
  const find = /<<-?[ \t]*(["']?)(\w+)\1|[ \t]-(?:c|e|Command)[ \t]+(["'])/g
  for (let m = find.exec(code); m !== null; m = find.exec(code)) {
    const line = code.slice(code.lastIndexOf('\n', m.index) + 1, m.index)
    let start: number, end: number
    if (m[2] !== undefined) {
      const eol = code.indexOf('\n', find.lastIndex)
      if (eol < 0) break
      start = eol + 1
      const close = new RegExp(`^[ \\t]*${m[2]}[ \\t]*\\r?$`, 'm').exec(code.slice(start))
      end = close === null ? code.length : start + close.index
      // What comes after the marker can name the file: cat <<EOF > a.sql
      const inner = innerLanguage(line + code.slice(find.lastIndex, eol))
      if (inner !== null) { push(start, lang); push(end, inner) }
    } else {
      start = find.lastIndex
      end = start
      while (end < code.length && code[end] !== m[3]) end += m[3] === '"' && code[end] === '\\' ? 2 : 1
      const inner = innerLanguage(line)
      if (inner !== null && end < code.length) { push(start - 1, lang); out.push({ text: m[3]!, kind: 'hljs-string' }); at = start; push(end, inner); out.push({ text: m[3]!, kind: 'hljs-string' }); at = end + 1; end++ }
    }
    find.lastIndex = Math.max(end, find.lastIndex)
  }
  push(code.length, lang)
  return out
}

const cache = new Map<string, CodeToken[]>()
/** Code as colored pieces. `lang`: any name or file ending; null or unknown stays plain. */
export function codeTokens(code: string, lang: string | null): CodeToken[] {
  const as = lang === null ? null : languageOf(lang)
  if (as === null || code.length > MAX_CHARS) return code === '' ? [] : [{ text: code, kind: '' }]
  const key = `${as}\n${code}`
  const known = cache.get(key)
  if (known !== undefined) return known
  let out: CodeToken[]
  try {
    out = SHELL.has(as) ? shellTokens(code, as) : plainTokens(code, as)
    // Coloring must never change what's shown.
    if (out.map(t => t.text).join('') !== code) out = [{ text: code, kind: '' }]
  } catch { out = [{ text: code, kind: '' }] }
  if (cache.size >= 300) cache.delete(cache.keys().next().value!)
  cache.set(key, out)
  return out
}

/** The same, line by line. */
export function codeLines(code: string, lang: string | null): CodeToken[][] {
  const lines: CodeToken[][] = [[]]
  for (const { text, kind } of codeTokens(code, lang)) {
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([])
      if (part !== '') lines.at(-1)!.push({ text: part, kind })
    })
  }
  return lines
}

export function isJson(text: string): boolean {
  const t = text.trim()
  if (!/^[[{]/.test(t) || t.length > MAX_CHARS) return false
  try { JSON.parse(t); return true } catch { return false }
}

const COMMANDS = new Set(('npm npx pnpm yarn bun node deno git gh cd ls cp mv rm mkdir cat echo export source chmod chown sudo apt apt-get brew pip pip3 python python3 py uv uvx curl wget ssh scp docker '
  + 'kubectl helm terraform cargo rustup go dotnet make cmake claude adb winget choco scoop grep rg sed awk find tar unzip systemctl journalctl psql sqlite3 ffmpeg code touch tail head kill ps netsh ipconfig ping').split(' '))
/** Signs that a block is one language, checked in order. */
const SIGNS: Array<[string, (code: string) => boolean]> = [
  ['json', isJson],
  ['diff', c => /^(?:diff --git |@@ -\d.* @@)/m.test(c)],
  ['php', c => /^\s*<\?(?:php\b|=)/.test(c) || /^\s*\$\w+(?:->\w|\[|\s*=[^=]).*;\s*$|\$this->/m.test(c)],
  ['xml', c => /^\s*<(?:!doctype|\?xml|[a-z][\w:-]*(?:\s+[\w:@.-]+=|\s*\/?>))/i.test(c) && /<\/[\w:-]+>|\/>/.test(c)],
  ['cpp', c => /^\s*#include\s*[<"]/m.test(c)],
  ['csharp', c => /^\s*(?:using [\w.]+;|namespace [\w.]+\s*[;{]?\s*$)/m.test(c)],
  ['java', c => /^\s*(?:import (?:static )?[\w.]+(?:\.\*)?;|package [\w.]+;)/m.test(c)],
  ['go', c => /^package \w+\s*$/m.test(c) || /^func (?:\([^)]*\) )?\w+\(.*\{\s*$/m.test(c)],
  ['rust', c => /^\s*(?:pub )?(?:async )?fn \w+.*\{\s*$/m.test(c) || /^\s*let mut \w+/m.test(c)],
  ['python', c => /^\s*(?:from [\w.]+ import \w|import [\w.]+(?: as \w+)?\s*$|(?:async )?def \w+\(.*:\s*$|class \w+(?:\(.*\))?:\s*$)/m.test(c)],
  ['typescript', c => /^\s*(?:import .*from ['"]|export (?:default |const |function |async |class |type |interface )|(?:const|let) [\w{[][^=\n]*= ?\S|(?:async )?function \w+\([^$)]*\))/m.test(c)],
  ['sql', c => /^\s*(?:SELECT\s|INSERT INTO\s|UPDATE \S+ SET\s|CREATE (?:TABLE|INDEX|VIEW)\s|ALTER TABLE\s|DELETE FROM\s|WITH \w+ AS\s)/.test(c)],
  ['powershell', c => /^\s*(?:\$[\w:]+\s*=\s|(?:Get|Set|New|Remove|Start|Stop|Invoke|Write|Test|Add|Import|Export|Enable|Disable|Select|Where|ForEach|Copy|Move|Restart)-[A-Z]\w+)/m.test(c)],
  ['css', c => /^[.#:@*\w][^{}\n]*\{/m.test(c) && /^\s*[\w-]+:\s*[^;{}\n]+;/m.test(c)],
  ['bash', c => {
    if (/^#!.*\b(?:ba|z|da)?sh\b/.test(c)) return true
    // Every line has to be a command, so output with a command in it stays plain.
    const lines = c.replace(/\\\r?\n/g, ' ').split('\n').map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#'))
    return lines.length > 0 && lines.every(l => COMMANDS.has(l.replace(/^\$ /, '').split(/\s/)[0]!))
  }]
]
/** The language of a block that doesn't say, or null unless it's clear: plain text in colors
 *  reads worse than code without them. highlight.js's own guess was right for only 58% of
 *  the named blocks in real chats. */
export function guessLanguage(code: string): string | null {
  // Box drawings and arrows are diagrams and file trees.
  if (code.length > 20_000 || /[\u2500-\u257f\u2192]/.test(code)) return null
  return SIGNS.find(([, is]) => is(code))?.[0] ?? null
}

/** Colored code, to go inside a <pre> or <code>. */
export function Code({ code, lang }: { code: string; lang: string | null }) {
  return <Tokens tokens={codeTokens(code, lang)} />
}
export function Tokens({ tokens }: { tokens: CodeToken[] }) {
  return <>{tokens.map((t, i) => t.kind === '' ? t.text : <span key={i} className={t.kind}>{t.text}</span>)}</>
}
