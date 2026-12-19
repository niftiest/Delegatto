// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BOX_READY, boxHas, DESIGN_TIDY, DESIGN_UNTIDY, isDesignFrame, isPageLook, NOTICE_SHOWN, PRESS_NOTICE, OPEN_RAIL, CHANGE_MODE, COMPACT, pickChoice, READ_CHOICES, readChoices, readControls, SESSION_CONTROLS, skinCss, tintScript } from '../../src/shared/claude-page-fit'

// Claude.ai runs these, so here they run as text too.
const run = (script: string): unknown => (0, eval)(script)
const notice = '<div><div><p>Sign in again to verify this device</p><p>Until then, Claude may not get messages you send from this device.</p></div><button id="go">Sign in</button><button aria-label="Dismiss">x</button></div>'

describe("claude.ai's sign-in notice", () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('is seen, and its own button pressed', () => {
    expect(run(NOTICE_SHOWN)).toBe(false)
    document.body.innerHTML = `<main><article>Hello</article>${notice}</main>`
    const pressed = vi.fn(); document.getElementById('go')!.addEventListener('click', pressed)
    expect(run(NOTICE_SHOWN)).toBe(true)
    expect(pressed).not.toHaveBeenCalled()
    expect(run(PRESS_NOTICE)).toBe(true)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('is not taken from a chat that only talks about it', () => {
    document.body.innerHTML = `<main><article>It said "Sign in again to verify this device". ${'More talk. '.repeat(60)}</article><footer><button>Sign in</button></footer></main>`
    expect(run(NOTICE_SHOWN)).toBe(false)
    expect(run(PRESS_NOTICE)).toBe(false)
  })
})

describe("the background of claude.ai's pages", () => {
  const root = document.documentElement
  const surface = (): string => /--cds-surface-1: ?([^ ;]+)/.exec(document.adoptedStyleSheets.flatMap(s => [...s.cssRules].map(r => r.cssText)).join(' '))?.[1] ?? ''
  afterEach(() => { run(tintScript(null)); root.removeAttribute('style') })

  it("is the chat's, and goes back to claude.ai's own", () => {
    root.style.colorScheme = 'dark'
    run(tintScript({ color: '#1b241f', dark: true }))
    expect(surface()).toBe('#1b241f')
    run(tintScript({ color: '#1f2630', dark: true }))
    expect(surface()).toBe('#1f2630')
    run(tintScript(null))
    expect(surface()).toBe('')
  })

  it('is left alone while the page is light and the theme dark, whose text would not show', async () => {
    root.style.colorScheme = 'light'
    run(tintScript({ color: '#1b241f', dark: true }))
    expect(surface()).toBe('')
    root.style.colorScheme = 'dark'
    await vi.waitFor(() => expect(surface()).toBe('#1b241f'))
    root.style.colorScheme = 'light'
    await vi.waitFor(() => expect(surface()).toBe(''))
  })

  const skin = { s1: '#161e1a', s2: '#222d27', s3: '#2b3831', line: '#121a16', tx: '#eef4ef', txt: '#d4dfd7', mu: '#8fa196', accent: '#23855d', accentHover: '#1c6d4c', onAccent: '#ffffff', mine: '#2c4a3c', font: '"Figtree Variable", sans-serif', mono: 'monospace', size: 14.5, bubbles: true, icon: { text: '✳', color: '#23855d' } }
  it("skins a chat's messages and message box like ours, and nothing in a design", () => {
    root.style.colorScheme = 'dark'
    run(tintScript({ color: '#1b241f', dark: true, skin }))
    const css = (): string => document.adoptedStyleSheets.flatMap(s => [...s.cssRules].map(r => r.cssText)).join('\n')
    expect(css()).not.toContain('ChatComposer')
    const sheet = skinCss(skin)
    for (const part of ['UserMessage', 'AssistantMessage', 'ChatComposer', '#2c4a3c', '#161e1a', 'Figtree']) expect(sheet).toContain(part)
    expect(skinCss({ ...skin, bubbles: false })).not.toContain('border-radius:14px 14px 14px 4px')
  })

  it('puts our names and Claude\'s avatar by the messages, but not in Terminal, which has none', () => {
    const sheet = skinCss(skin)
    expect(sheet).toContain('content:"\\2733 "'); expect(sheet).toContain('content:"Claude"'); expect(sheet).toContain('content:"You"')
    expect(skinCss({ ...skin, icon: { text: '', color: '#23855d', image: 'data:image/png;base64,AAAA' } })).toContain('url("data:image/png;base64,AAAA")')
    expect(skinCss({ ...skin, bubbles: false })).not.toContain('content:"Claude"')
  })
  it('gives the send button our color and arrow, on the layer claude.ai paints orange', () => {
    const send = '[data-testid="code-prompt-send-cell"] button:not([data-testid="code-prompt-stop"])'
    expect(skinCss(skin)).toContain(`${send} .cds-btn-paint { background:#23855d !important;`)
  })
  it("gives what claude.ai paints in its own orange our color", () => {
    for (const v of ['--cds-clay', '--cds-fill-brand', '--cds-fill-brand-icon-only']) expect(skinCss(skin)).toContain(`${v}:#23855d !important;`)
  })
  it('only takes an avatar it can trust there', () => {
    for (const icon of [{ text: 'x'.repeat(40), color: '#23855d' }, { text: '', color: 'red;}' }, { text: '', color: '#23855d', image: 'https://example.com/a.png' }, { text: '', color: '#23855d', image: 'data:image/png;base64,A")}' }]) {
      expect(isPageLook({ color: '#1b241f', dark: true, skin: { ...skin, icon } })).toBe(false)
    }
  })
  it('only takes a skin it can trust in a stylesheet', () => {
    expect(isPageLook({ color: '#1b241f', dark: true, skin })).toBe(true)
    for (const bad of [{ ...skin, tx: 'red' }, { ...skin, font: 'x;} body{' }, { ...skin, size: '9' }, { s1: '#161e1a' }]) expect(isPageLook({ color: '#1b241f', dark: true, skin: bad })).toBe(false)
  })

  it('only takes a plain color', () => {
    expect(isPageLook({ color: '#1b241f', dark: true })).toBe(true)
    for (const bad of [null, {}, { color: 'red;x', dark: true }, { color: '#1b241f', dark: 'yes' }]) expect(isPageLook(bad)).toBe(false)
  })
})

describe("the designer's own tools", () => {
  // Where each is: happy-dom lays nothing out. [left, top, width, height] in a 1000 x 800 page.
  const at = (id: string, box: [number, number, number, number]): void => {
    const [x, y, w, h] = box
    document.getElementById(id)!.getBoundingClientRect = () => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON: () => null })
  }
  const shown = (id: string): boolean => getComputedStyle(document.getElementById(id)!).display !== 'none'
  beforeEach(() => {
    Object.assign(window, { innerWidth: 1000, innerHeight: 800 })
    document.body.innerHTML = `
      <div id="top"><button id="pages">Page 1</button><button id="play" aria-label="Play"></button><button id="props" aria-label="Properties"></button><button id="notes" aria-label="Comments"></button><button id="share"><span>Share</span></button></div>
      <section id="design"><button id="theirShare">Share</button><button id="theirAsk">Ask Claude</button></section>
      <div id="spot"><div id="bar"><button>1</button><button>2</button><button>3</button><button>4</button><button id="ask">Ask Claude</button></div></div>`
    at('pages', [10, 8, 60, 28]); at('play', [800, 8, 28, 28]); at('props', [820, 8, 28, 28]); at('notes', [850, 8, 28, 28]); at('share', [900, 8, 70, 28])
    at('theirShare', [400, 300, 70, 28]); at('theirAsk', [400, 350, 70, 28])
    at('bar', [300, 750, 380, 34]); at('ask', [580, 753, 90, 28]); at('spot', [0, 740, 1000, 60]); at('design', [200, 200, 600, 400])
  })
  afterEach(() => { run(DESIGN_UNTIDY); vi.useRealTimers() })

  it('are hidden, but not the design, its pages or the way around it', () => {
    run(DESIGN_TIDY)
    expect(['share', 'notes', 'props', 'bar'].map(shown)).toEqual([false, false, false, false])
    expect(['pages', 'play', 'theirShare', 'theirAsk', 'design', 'spot'].map(shown)).toEqual([true, true, true, true, true, true])
    run(DESIGN_UNTIDY)
    expect(['share', 'notes', 'bar'].map(shown)).toEqual([true, true, true])
  })

  it('stay hidden when the designer draws them again, until wanted back', async () => {
    run(DESIGN_TIDY); run(DESIGN_TIDY)
    const again = document.createElement('button')
    again.id = 'again'; again.textContent = 'Share'
    document.getElementById('top')!.append(again)
    at('again', [900, 8, 70, 28])
    await vi.waitFor(() => expect(shown('again')).toBe(false))
    run(DESIGN_UNTIDY)
    expect(shown('again')).toBe(true)
  })

  it('are looked for only in the frame designs come in', () => {
    expect(isDesignFrame('https://ab12-cd.frame.claudeusercontent.com/_f/1/')).toBe(true)
    for (const no of ['https://claude.ai/artifact/a', 'https://claudeusercontent.com.evil.com/', 'http://a.claudeusercontent.com/', 'about:blank', '']) expect(isDesignFrame(no), no).toBe(false)
  })
})

describe("a remote session's model, permissions and side panel", () => {
  beforeEach(() => { document.body.innerHTML = '' })
  const chin = '<div data-cds="ChatComposerChin"><button id="m" data-cds="ModelSelector" aria-label="Model: Opus 5.5 Medium"><span><span>Opus 5.5</span><span> Medium</span></span></button><span data-testid="composer-mode-chip"><span aria-hidden="true">Bypass permissions</span><span>Permission mode: Bypass permissions</span><button id="p" aria-label="Switch to Auto"></button></span><button id="c" aria-label="Context 173.4K / 400K (43%)"><span data-testid="composer-context-meter"></span></button></div>'
  const seen = { model: 'Opus 5.5', effort: 'Medium', mode: 'Bypass permissions', change: 'Switch to Auto', context: '43%', busy: false }

  it('are read from the row under the message box', () => {
    document.body.innerHTML = chin
    expect(readControls(run(SESSION_CONTROLS))).toEqual(seen)
    document.body.innerHTML = `${chin}<button data-testid="code-prompt-stop"></button>`
    expect(readControls(run(SESSION_CONTROLS))).toEqual({ ...seen, busy: true })
  })
  it('are left out when the page has none, or names them otherwise', () => {
    expect(readControls(run(SESSION_CONTROLS))).toBeNull()
    document.body.innerHTML = '<button data-cds="ModelSelector"><span>Haiku 5.5</span></button>'
    expect(readControls(run(SESSION_CONTROLS))).toEqual({ model: 'Haiku 5.5', effort: null, mode: null, change: null, context: null, busy: false })
    for (const odd of [true, null, 'x', { model: 3 }, { ...seen, model: 'y'.repeat(200) }]) expect(readControls(odd)).toBeNull()
  })
  it("changes the permission mode with the page's own button", () => {
    document.body.innerHTML = chin
    const p = vi.fn(); document.getElementById('p')!.addEventListener('click', p)
    expect(run(CHANGE_MODE)).toBe(true); expect(p).toHaveBeenCalledTimes(1)
    document.body.innerHTML = ''
    expect(run(CHANGE_MODE)).toBe(false)
  })

  /** Claude.ai's menu: it's only in the page while open, and so are the menus within it. */
  const withMenu = (): { picked: string[]; hidden: boolean[] } => {
    document.body.innerHTML = chin
    const out = { picked: [] as string[], hidden: [] as boolean[] }
    const m = document.getElementById('m')!; m.setAttribute('aria-expanded', 'false')
    const radio = (text: string, id: string | null, on = false): string => `<div role="menuitemradio" ${id === null ? '' : `data-model-id="${id}"`} aria-checked="${on}"><span>${text}</span><span>2</span></div>`
    const add = (cls: string, html: string): void => {
      const d = document.createElement('div'); d.className = cls; d.setAttribute('data-cds-popup', ''); d.innerHTML = `<div role="menu">${html}</div>`; document.body.append(d)
      out.hidden.push(getComputedStyle(d).visibility === 'hidden')
      d.querySelectorAll('[role=menuitemradio]').forEach(e => e.addEventListener('click', () => { out.picked.push(e.getAttribute('data-model-id') ?? e.querySelector('span')!.textContent!) }))
    }
    const close = (): void => { document.querySelectorAll('[data-cds-popup]').forEach(e => e.remove()); m.setAttribute('aria-expanded', 'false') }
    m.addEventListener('click', () => {
      if (m.getAttribute('aria-expanded') === 'true') { close(); return }
      m.setAttribute('aria-expanded', 'true')
      add('main', `${radio('Opus 5.5', 'opus', true)}${radio('Haiku 5.5', 'haiku')}<div role="menuitem" id="ef" aria-haspopup="menu"><span>Effort</span></div><div role="menuitem" id="mo" aria-haspopup="menu"><span>More models</span></div>`)
      document.getElementById('ef')!.addEventListener('click', () => { document.querySelector('.sub')?.remove(); add('sub', radio('Low', null) + radio('Medium', null, true)) })
      document.getElementById('mo')!.addEventListener('click', () => { document.querySelector('.sub')?.remove(); add('sub', radio('Opus 5', 'old')) })
    })
    return out
  }
  it('lists the models and efforts from its menu, out of sight, and closes it', async () => {
    const menu = withMenu()
    expect(readChoices(await run(READ_CHOICES))).toEqual({ models: [{ id: 'opus', label: 'Opus 5.5' }, { id: 'haiku', label: 'Haiku 5.5' }, { id: 'old', label: 'Opus 5' }], model: 'opus', efforts: ['Low', 'Medium'] })
    expect(menu).toEqual({ picked: [], hidden: [true, true, true] })
    expect(document.querySelector('[role=menu]')).toBeNull()
    expect(document.head.querySelector('[data-delegatto]')).toBeNull()
  })
  it('picks one there, from the menus inside it too', async () => {
    const menu = withMenu()
    expect(await run(pickChoice('model', 'haiku'))).toBe(true)
    expect(await run(pickChoice('model', 'old'))).toBe(true)
    expect(await run(pickChoice('effort', 'Low'))).toBe(true)
    expect(await run(pickChoice('model', 'gone'))).toBe(false)
    expect(menu.picked).toEqual(['haiku', 'old', 'Low'])
    expect(document.querySelector('[role=menu]')).toBeNull()
  })
  it('only takes a list it can show', () => {
    for (const odd of [null, {}, { models: [{ id: 1, label: 'x' }], model: null, efforts: [] }, { models: [], model: null, efforts: ['z'.repeat(200)] }]) expect(readChoices(odd)).toBeNull()
  })
  it("compacts with the page's own button, unless Claude is busy", async () => {
    document.body.innerHTML = chin
    const c = document.getElementById('c')!, compact = vi.fn(); let disabled = true
    c.setAttribute('aria-expanded', 'false')
    c.addEventListener('click', () => {
      const there = document.querySelector('[role=dialog]')
      if (there) { there.remove(); c.setAttribute('aria-expanded', 'false'); return }
      c.setAttribute('aria-expanded', 'true')
      const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.innerHTML = `<button>Skills</button><button ${disabled ? 'disabled' : ''}>Compact session</button>`
      d.lastElementChild!.addEventListener('click', compact); document.body.append(d)
    })
    expect(await run(COMPACT)).toBe(false); expect(compact).not.toHaveBeenCalled()
    disabled = false
    expect(await run(COMPACT)).toBe(true); expect(compact).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })
  it('finds the message box, and says when it has something in it', () => {
    expect(run(BOX_READY)).toBe('missing')
    document.body.innerHTML = '<div data-cds="ChatComposerEditor"><div id="e" contenteditable="true" tabindex="0"><p></p></div></div>'
    expect(run(BOX_READY)).toBe('ready')
    expect(document.activeElement!.id).toBe('e')
    expect(run(boxHas('Bye now'))).toBe(false)
    document.getElementById('e')!.innerHTML = '<p>Bye now</p>'
    expect(run(BOX_READY)).toBe('draft')
    expect(run(boxHas('Bye now'))).toBe(true)
  })
  it("opens the panel only where claude.ai has it closed", () => {
    document.body.innerHTML = '<button id="r" aria-label="Session rail" aria-pressed="true"></button>'
    const r = vi.fn(); const b = document.getElementById('r')!; b.addEventListener('click', r)
    run(OPEN_RAIL); expect(r).not.toHaveBeenCalled()
    b.setAttribute('aria-pressed', 'false')
    run(OPEN_RAIL); expect(r).toHaveBeenCalledTimes(1)
  })
})
