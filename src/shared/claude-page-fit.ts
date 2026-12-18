/** What Delegatto does to claude.ai's page once the user allows it. Without that, none of this runs. */

/** Takes out what Delegatto already has: the list of chats, the space kept for it, and the chat's
 *  title. If claude.ai renames these, the page only goes back to looking like itself. */
export const FIT_CSS = `
.dframe-sidebar { display:none !important; }
.dframe-content-inner { padding-left:0 !important; }
.epitaxy-titlebar .cc-lined-title-group > :first-child { display:none !important; }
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
