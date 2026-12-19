/** What Delegatto does to claude.ai's page once the user allows it. Without that, none of this runs. */

/** Takes out what Delegatto already has: the list of chats, the space kept for it, and the chat's
 *  title. Also gives the chat the widest of claude.ai's own three widths. If claude.ai renames these, the page only goes back to looking like itself. */
export const FIT_CSS = `
.dframe-sidebar { display:none !important; }
.dframe-content-inner { padding-left:0 !important; }
.epitaxy-titlebar .cc-lined-title-group > :first-child { display:none !important; }
:root, [data-transcript-width] { --transcript-measure:1280px !important; }
`

/** The rest of a session's title bar. A button in Delegatto's header brings it back for its
 *  menu, changes, files and Share. */
export const REMOTE_BAR_CSS = `
.epitaxy-titlebar { display:none !important; }
/* The model and permissions, which Delegatto's header has. Its menu opens up there too. */
[data-cds="ChatComposerChin"] :is([data-cds="ModelSelector"], [data-testid="composer-mode-chip"]) { position:absolute !important; visibility:hidden !important; }
[data-cds-popup] > [role="presentation"][data-side]:has(> [role="menu"][data-cds="ModelSelector"]) { position:fixed !important; inset:8px 12px auto auto !important; transform:none !important; }
`

/** A session's side panel, with its environment and outputs, and the room kept for it. Claude.ai has
 *  one switch for the panel in every chat, so Delegatto keeps it on and hides it chat by chat. */
export const REMOTE_RAIL_CSS = `
[data-epitaxy-rail-column] { display:none !important; }
.code-column-beside-rail { margin-right:0 !important; }
[data-session-rail-overflow], [data-session-rail-overflow] * { --session-rail-w:0px !important; }
.epitaxy-titlebar button[aria-label="Session rail"] { display:none !important; }
`
/** Runs in the page. For when claude.ai has the panel switched off. */
export const OPEN_RAIL = `(() => { const b = document.querySelector('button[aria-label="Session rail"][aria-pressed="false"]'); if (b) b.click(); return b !== null })()`

/** What a session's page says under its message box. */
export interface PageControls {
  model: string | null
  /** The permission mode, and what its button there does, if it has one. */
  mode: string | null
  change: string | null
}
const MODE_CHIP = `[data-cds="ChatComposerChin"] [data-testid="composer-mode-chip"]`
/** Runs in the page, and reads only those two labels. */
export const SESSION_CONTROLS = `(() => {
  const model = document.querySelector('button[data-cds="ModelSelector"]'), chip = document.querySelector(${JSON.stringify(MODE_CHIP)})
  const button = chip && chip.querySelector('button')
  return {
    model: model ? (model.getAttribute('aria-label') || '').replace(/^Model: */, '') || null : null,
    mode: chip ? (chip.querySelector('[aria-hidden="true"]') || chip).textContent.trim() || null : null,
    change: button ? button.getAttribute('aria-label') : null
  }
})()`
export const pressControl = (which: 'model' | 'mode'): string =>
  `(() => { const b = document.querySelector(${JSON.stringify(which === 'model' ? 'button[data-cds="ModelSelector"]' : `${MODE_CHIP} button`)}); if (b) b.click(); return b !== null })()`
const MESSAGE_BOX = `document.querySelector('[data-cds="ChatComposerEditor"] [contenteditable="true"]')`
/** Runs in the page: puts the cursor in an empty message box. 'draft' when there's something in it. */
export const BOX_READY = `(() => { const e = ${MESSAGE_BOX}; if (!e) return 'missing'; if (e.textContent.trim() !== '' || e.querySelector('img')) return 'draft'; e.focus(); return 'ready' })()`
/** Whether the message box has exactly this. */
export const boxHas = (text: string): string => `(() => { const e = ${MESSAGE_BOX}; return !!e && e.textContent.trim() === ${JSON.stringify(text)} })()`
/** Null when the page doesn't have them, or has something else there. */
export function readControls(x: unknown): PageControls | null {
  if (typeof x !== 'object' || x === null) return null
  const { model, mode, change } = x as Record<string, unknown>
  const label = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v.length < 80)
  return label(model) && label(mode) && label(change) && (model !== null || mode !== null) ? { model, mode, change } : null
}

/** A design's page: claude.ai's bar over it and its Ask Claude bubble go, and the designer gets that room. The bar's
 *  title is in Delegatto's own, and a button there brings it back for Share and the rest. */
export const DESIGN_FIT_CSS = `
#hdr, #top-edge, [data-resident-icon], [data-resident-seat] { display:none !important; }
#hdr ~ main { top:0 !important; bottom:0 !important; height:auto !important; }
`

/** The frame claude.ai shows a design in. */
export function isDesignFrame(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith('.claudeusercontent.com') } catch { return false }
}

/** The chat's background here, and whether the theme is a dark one. */
export interface PageLook { color: string; dark: boolean; skin?: PageSkin }
/** The rest of the theme, for a remote session's page to look like a chat here. */
export interface PageSkin {
  s1: string; s2: string; s3: string; line: string; tx: string; txt: string; mu: string
  accent: string; accentHover: string; onAccent: string
  /** The user's own bubble. */
  mine: string
  font: string; mono: string
  /** Of a message's text, in px. */
  size: number
  /** Terminal has none, and no names or avatars either. */
  bubbles: boolean
  /** Claude's avatar: a picture, or text on a color. */
  icon: { text: string; color: string; image?: string }
}
const isIcon = (x: unknown): boolean => {
  const i = x as PageSkin['icon'] | null
  return typeof i === 'object' && i !== null && typeof i.text === 'string' && i.text.length <= 16 && typeof i.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(i.color) &&
    (i.image === undefined || (typeof i.image === 'string' && /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(i.image)))
}
/** Text for a rule's `content`, spelled so nothing in it can end the rule. */
const cssText = (s: string): string => `"${[...s].map(c => `\\${c.codePointAt(0)!.toString(16)} `).join('')}"`
export const SKIN_COLORS = ['s1', 's2', 's3', 'line', 'tx', 'txt', 'mu', 'accent', 'accentHover', 'onAccent', 'mine'] as const
const isHex = (x: unknown): boolean => typeof x === 'string' && /^#[0-9a-f]{6}$/.test(x)
/** Font names only, with nothing that could end the rule they go in. */
const isFont = (x: unknown): boolean => typeof x === 'string' && x.length < 400 && /^[\w\s",'.-]+$/.test(x)
function isSkin(x: unknown): x is PageSkin {
  const s = x as PageSkin | null
  return typeof s === 'object' && s !== null && SKIN_COLORS.every(k => isHex(s[k])) && isFont(s.font) && isFont(s.mono) &&
    typeof s.size === 'number' && s.size > 5 && s.size < 60 && typeof s.bubbles === 'boolean' && isIcon(s.icon)
}
export function isPageLook(x: unknown): x is PageLook {
  const l = x as PageLook | null
  return typeof l === 'object' && l !== null && typeof l.color === 'string' && /^#[0-9a-f]{6}$/.test(l.color) && typeof l.dark === 'boolean' && (l.skin === undefined || isSkin(l.skin))
}

/** A chat here, on claude.ai's page: our colors by its color variables, then bubbles and the message
 *  box by the names its own parts carry (data-cds). Any it renames goes back to its own look. */
export function skinCss(s: PageSkin): string {
  const vars: Record<string, string> = {
    '--cds-text-primary': s.tx, '--cds-text-secondary': s.mu, '--cds-text-placeholder': s.mu, '--cds-text-accent': s.accent,
    '--cds-surface-popover': s.s2, '--cds-surface-2': s.s1, '--cds-surface-3': s.s2, '--cds-surface-panel': s.s1, '--cds-surface-sidebar': s.s1,
    '--cds-border': s.line, '--cds-border-line': s.line, '--cds-border-line-muted': s.line, '--cds-border-strong': s.s3,
    '--cds-bg-neutral': s.s2, '--cds-bg-neutral-hover': s.s3, '--cds-bg-user-message': s.mine,
    '--cds-role-accent-fill': s.accent, '--cds-role-accent-fill-hover': s.accentHover, '--cds-role-accent-on': s.onAccent,
    '--cds-font-sans': s.font, '--font-sans': s.font, '--font-ui': s.font, '--font-anthropic-sans': s.font, '--cds-font-mono': s.mono, '--font-mono': s.mono,
    '--transcript-measure': '9999px'
  }
  const bubble = `padding:11px 15px !important; font-size:${s.size}px !important; line-height:1.5 !important;`
  return `:root, .cds-root, [data-transcript-width] { ${Object.entries(vars).map(([k, v]) => `${k}:${v} !important;`).join(' ')} }
body, [data-cds="UserMessage"], [data-cds="AssistantMessage"], [data-cds="Prose"], [data-cds="ChatComposer"] { font-family:${s.font} !important; }
[data-cds="Prose"] :is(code, pre, pre *) { font-family:${s.mono} !important; }
[data-cds="Prose"] :not(pre) > code { background:${s.s3} !important; color:${s.txt} !important; border-color:transparent !important; }
[data-cds="Prose"] a { color:${s.accent} !important; }
${s.bubbles ? `
[data-cds="UserMessage"] .cds-message-bubble { ${bubble} max-width:620px !important; background:${s.mine} !important; color:${s.tx} !important; border-radius:14px 14px 4px 14px !important; }
[data-cds="AssistantMessage"] [data-cds="Prose"] { ${bubble} box-sizing:border-box; width:fit-content !important; max-width:min(780px, 100%) !important; background:${s.s1} !important; color:${s.txt} !important; border-radius:14px 14px 14px 4px !important; }
[data-cds="AssistantMessage"] [data-cds="Prose"]:has(table) { max-width:min(1180px, 100%) !important; }
[data-cds="AssistantMessage"] :is([data-cds="TurnStatus"], .epitaxy-summary-card-control-text) { max-width:780px !important; }
/* Who's talking, where a turn starts: claude.ai has a heading there for screen readers. */
.code-transcript-padding { padding-inline:60px 20px !important; }
[data-cds="AssistantMessage"]:has(> h3)::before { content:"Claude"; margin-bottom:5px; font:700 13px/1.4 ${s.font}; color:${s.accent}; }
[data-cds="AssistantMessage"]:has(> h3)::after { content:${s.icon.image === undefined ? cssText(s.icon.text) : '""'}; position:absolute; left:-40px; top:0; width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:15px; line-height:1; color:#fff; background:${s.icon.image === undefined ? s.icon.color : `center / cover url("${s.icon.image}")`}; }
[data-cds="UserMessage"]::before { content:"You"; align-self:flex-end; font:700 13px/1.4 ${s.font}; color:${s.txt}; }` : ''}
[data-cds="TurnStatus"] > [data-cds-row] { width:fit-content !important; max-width:100%; box-sizing:border-box; padding-inline:9px !important; margin-inline:0 !important; background:${s.bubbles ? s.s1 : 'transparent'}; border:1px solid ${s.line}; border-radius:${s.bubbles ? 6 : 0}px; }
[data-cds="TurnStatus"] > [data-cds-row], [data-cds="TurnStatus"] > [data-cds-row] * { font-family:${s.mono} !important; font-size:12px !important; }
[data-cds="TurnStatus"] > [data-cds-row-panel] .rounded-card { background:${s.s1} !important; border:1px solid ${s.line} !important; border-radius:5px !important; }
[data-epitaxy-chat-column] { max-width:none !important; padding-inline:18px !important; }
[data-cds="ChatComposer"] > [data-cds-part] { background:${s.s3} !important; border-radius:${s.bubbles ? 14 : 0}px !important; box-shadow:none !important; padding:10px !important; }
[data-cds="ChatComposer"] [data-cds="ChatComposerEditor"] { color:${s.tx} !important; }
[data-cds="ChatComposer"] .cds-composer-trailing [data-cds-variant="primary"] .cds-btn-back { background:${s.accent} !important; border-radius:50% !important; }`
}

/** Runs in claude.ai's page: adds a font from its file's contents, once. */
export const fontScript = (family: string, base64: string): string => `(() => {
  const family = ${JSON.stringify(family)}
  if ([...document.fonts].some(f => f.family.replace(/"/g, '') === family)) return
  const font = new FontFace(family, Uint8Array.from(atob(${JSON.stringify(base64)}), c => c.charCodeAt(0)), { weight: '100 900' })
  document.fonts.add(font)
  void font.load()
})()`

/** Runs in claude.ai's page, and in the designer's frame. Gives its background the chat's color, by the
 *  variables both draw it from, so a design's own colors stay. Only while the page is as light or
 *  dark as the theme, or its text wouldn't show. If claude.ai renames them, it keeps its own. */
export const tintScript = (look: PageLook | null): string => `(() => {
  if (window.__delegattoTint) window.__delegattoTint()
  const look = ${JSON.stringify(look === null ? null : { color: look.color, dark: look.dark })}
  if (!look) return
  const root = document.documentElement
  const names = ['--cds-page-bg', '--cds-surface-1', '--om-bg-canvas', '--color-om-bg-canvas', '--df-bg-page', '--tile-shell-ground', ...(location.hostname === 'claude.ai' ? ['--bg'] : [])]
  // The designer starts its colors over on a second root inside the page.
  const sheet = new CSSStyleSheet()
  const skin = location.hostname === 'claude.ai' ? ${JSON.stringify(look?.skin === undefined ? '' : skinCss(look.skin))} : ''
  sheet.replaceSync(skin + ' :root, .cds-root { ' + names.map(n => n + ':' + look.color + ' !important;').join(' ') + ' }')
  const others = () => [...document.adoptedStyleSheets].filter(s => s !== sheet)
  const system = matchMedia('(prefers-color-scheme: dark)')
  const apply = () => {
    const scheme = getComputedStyle(root).colorScheme || ''
    const dark = scheme.includes('dark') && (!scheme.includes('light') || system.matches)
    const on = document.adoptedStyleSheets.includes(sheet)
    if (on !== (dark === look.dark)) document.adoptedStyleSheets = on ? others() : [...others(), sheet]
  }
  const watch = new MutationObserver(apply)
  watch.observe(root, { attributes: true })
  system.addEventListener('change', apply)
  window.__delegattoTint = () => { watch.disconnect(); system.removeEventListener('change', apply); document.adoptedStyleSheets = others(); delete window.__delegattoTint }
  apply()
})()`

/** Runs in that frame. Hides the designer's Share, comments, properties and editing tools with Ask Claude,
 *  which belong to the chat here, and leaves the pages, playing and the way back. They're known
 *  by their words and by where they are, at the very top and bottom, so a design with a Share
 *  button of its own keeps it. Run again it does nothing. */
export const DESIGN_TIDY = `(() => {
  if (window.__delegattoTidy) return
  const hidden = []
  const hide = e => { if (hidden.includes(e)) return; hidden.push(e); e.style.setProperty('display', 'none', 'important') }
  const buttons = root => [...root.querySelectorAll('*')].flatMap(e => [...(e.matches('button, [role="button"]') ? [e] : []), ...(e.shadowRoot ? buttons(e.shadowRoot) : [])])
  const name = e => (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '').trim()
  const look = () => {
    for (const b of buttons(document)) {
      const n = name(b), r = b.getBoundingClientRect()
      if (r.width === 0 || hidden.includes(b)) continue
      if (r.bottom <= 48 && (/^share\\b/i.test(n) || /^properties$/i.test(n) || /\\bcomments?\\b/i.test(n))) hide(b)
      if (r.top < innerHeight - 90 || !/^ask claude\\b/i.test(n)) continue
      let bar = b.parentElement
      while (bar && bar.querySelectorAll('button, [role="button"]').length < 5) bar = bar.parentElement
      hide(bar && bar !== document.body && bar.getBoundingClientRect().height <= 80 ? bar : b)
    }
  }
  let timer = 0
  const watch = new MutationObserver(() => { if (!timer) timer = setTimeout(() => { timer = 0; look() }, 300) })
  watch.observe(document.documentElement, { childList: true, subtree: true })
  window.__delegattoTidy = () => { watch.disconnect(); clearTimeout(timer); for (const e of hidden) e.style.removeProperty('display'); delete window.__delegattoTidy }
  look()
})()`
export const DESIGN_UNTIDY = `(() => { if (window.__delegattoTidy) window.__delegattoTidy() })()`

// The notice's own button: a short box around it has the notice's words. A chat that quotes them doesn't.
const NOTICE_BUTTON = `[...document.querySelectorAll('button')].find(b => {
  if (b.textContent.trim() !== 'Sign in') return false
  for (let e = b.parentElement, i = 0; e && i < 6; e = e.parentElement, i++) {
    const t = e.textContent
    if (t.length > 400) return false
    if (t.includes('Sign in again to verify this device')) return true
  }
  return false
})`

/** Runs in the page, and answers only yes or no. */
export const NOTICE_SHOWN = `(() => ${NOTICE_BUTTON} !== undefined)()`
export const PRESS_NOTICE = `(() => { const b = ${NOTICE_BUTTON}; if (b) b.click(); return b !== undefined })()`
