/** What Delegatto does to claude.ai's page once the user allows it. Without that, none of this runs. */

/** Takes out what Delegatto already has: the list of chats, the space kept for it, and the chat's
 *  title. The title bar stays for its menu, changes, files and Share. If claude.ai renames these,
 *  the page only goes back to looking like itself. */
export const FIT_CSS = `
.dframe-sidebar { display:none !important; }
.dframe-content-inner { padding-left:0 !important; }
.epitaxy-titlebar .cc-lined-title-group > :first-child { display:none !important; }
`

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
