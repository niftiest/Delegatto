import { describe, expect, it } from 'vitest'
import { codeLines, codeTokens, languageOfFile, languageOf, guessLanguage } from '../src/renderer/code-color'

const text = (code: string, lang: string | null): string => codeTokens(code, lang).map(t => t.text).join('')
/** The kinds of color given to exactly this piece of text. */
const kind = (code: string, lang: string | null, piece: string): string => codeTokens(code, lang).filter(t => t.text.includes(piece)).map(t => t.kind).join(' ')

describe('coloring code', () => {
  it('never changes the text, whatever it is', () => {
    for (const [code, lang] of [['a <b> & "c"\n\n\tx', 'html'], ['print("hi")\r\n# é 🦭', 'python'], ['if (', 'ts'], ['plain', null], ['x', 'nope'], ['', 'js'],
      ["cd x; python - <<'E'\nimport glob\nE\necho \"$HOME\"", 'bash'], ['cat <<EOF\nnever closed', 'sh']] as const) expect(text(code, lang)).toBe(code)
  })

  it('knows the common languages by their usual names and file endings', () => {
    const names = 'js jsx ts tsx py rb go rs java kt swift c cpp cs fs vb php pl lua r jl scala groovy dart ex erl hs clj ml lisp sql psql html xml vue svelte css scss less json jsonc yaml yml toml ini env md bash sh zsh powershell ps1 bat cmd dockerfile makefile cmake nginx apache diff graphql proto tex matlab asm wasm vim glsl hlsl gdscript sol tf http awk gradle objc pascal fortran nix'.split(' ')
    expect(names.filter(n => languageOf(n) === null)).toEqual([])
    const files = { 'a/b.test.TSX': 'tsx', 'C:\\x\\Dockerfile': 'dockerfile', 'Makefile': 'makefile', 'x.csproj': 'xml', '.gitignore': null, 'photo.png': null, 'CMakeLists.txt': 'cmake', 'notes.txt': null, 'x.yml': 'yml', '.env.local': 'ini' }
    for (const [file, lang] of Object.entries(files)) expect([file, languageOfFile(file)]).toEqual([file, lang === null ? null : languageOf(lang)])
  })

  it('colors code inside a command as its own language', () => {
    const code = "cd /d/app; python - <<'E'\nfrom PIL import Image\nims=[]\nE\necho done"
    expect(kind(code, 'bash', 'import')).toContain('keyword')
    expect(kind(code, 'bash', 'cd')).toContain('built_in')
    expect(kind("node -e \"\nconst a = 1\n\"", 'bash', 'const')).toContain('keyword')
    expect(kind("cat > a.sql <<EOF\nSELECT 1\nEOF", 'bash', 'SELECT')).toContain('keyword')
    expect(kind("psql x <<SQL\nSELECT 1\nSQL", 'bash', 'SELECT')).toContain('keyword')
  })

  it('splits into lines, keeping a color that runs over several', () => {
    const lines = codeLines('/* one\ntwo */\nlet x', 'js')
    expect(lines.map(l => l.map(t => t.text).join(''))).toEqual(['/* one', 'two */', 'let x'])
    expect(lines[1]![0]!.kind).toContain('comment')
  })

  it('leaves something huge plain, so a chat stays quick', () => {
    const big = 'let a = 1\n'.repeat(30_000)
    expect(codeTokens(big, 'js')).toEqual([{ text: big, kind: '' }])
  })

  it('guesses an unnamed block only when it’s clearly code', () => {
    expect(guessLanguage('import os\n\ndef main():\n    for x in range(3):\n        print(x)\n\nif __name__ == "__main__":\n    main()')).toBe('python')
    expect(guessLanguage('{\n  "name": "x",\n  "ok": true\n}')).toBe('json')
    for (const plain of ['src/\n├── main/\n│   └── index.ts\n└── renderer/', 'Error: it broke\nat line 3', 'Name   Size\nfoo    12', 'one two three', 'A → B → C']) expect([plain, guessLanguage(plain)]).toEqual([plain, null])
  })
})
