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
`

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
export interface PageLook { color: string; dark: boolean }
export function isPageLook(x: unknown): x is PageLook {
  const l = x as PageLook | null
  return typeof l === 'object' && l !== null && typeof l.color === 'string' && /^#[0-9a-f]{6}$/.test(l.color) && typeof l.dark === 'boolean'
}

/** Runs in claude.ai's page, and in the designer's frame. Gives its background the chat's color, by the
 *  variables both draw it from, so a design's own colors stay. Only while the page is as light or
 *  dark as the theme, or its text wouldn't show. If claude.ai renames them, it keeps its own. */
export const tintScript = (look: PageLook | null): string => `(() => {
  if (window.__delegattoTint) window.__delegattoTint()
  const look = ${JSON.stringify(look)}
  if (!look) return
  const root = document.documentElement
  const names = ['--cds-page-bg', '--cds-surface-1', '--om-bg-canvas', '--color-om-bg-canvas', '--df-bg-page', '--tile-shell-ground', ...(location.hostname === 'claude.ai' ? ['--bg'] : [])]
  // The designer starts its colors over on a second root inside the page.
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(':root, .cds-root { ' + names.map(n => n + ':' + look.color + ' !important;').join(' ') + ' }')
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
