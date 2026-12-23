// A press on a button begun while a field is still being typed in. The field's `change` (and its `focusout`) comes between
// the press and its release, as the focus leaves it: what the page draws then may take the button from under the pointer,
// and the browser then hears no click, and the press does nothing. Measured (Playwright's builds, December 2026):
// - every browser: the button replaced (innerHTML, outerHTML); Chromium too: moved, or disabled as the pointer is released;
// - WebKit (Safari) too: the button's words written again with textContent, even the very same words, for its text node is replaced.
// So: a button's words are put with label(), which changes the text node there; and what a field's change draws again waits,
// with whenReleased(), until the press under way is over (what it means for the state is done at once: the click reads it).

/** Put `text` on the button `el`: nothing is written when it says so already, and else its text node is kept (above). */
export function label(el, text) {
  const words = String(text ?? ''), node = el.firstChild;
  if (el.textContent === words) return;
  if (node?.nodeType === 3 && !node.nextSibling) node.data = words; else el.textContent = words;
}

let pressed = false;
const waiting = new Set();
/**
 * Run `fn` now; or, while a button is held down, once it is released and its click has been heard. The same function asked for
 * several times meanwhile runs once. A promise of what it returns.
 */
export function whenReleased(fn) {
  if (!pressed) return Promise.resolve(fn());
  return new Promise((resolve) => {
    for (const w of waiting) if (w.fn === fn) { w.then.push(resolve); return; }
    waiting.add({ fn, then: [resolve] });
  });
}
function released() {
  if (!pressed) return;
  pressed = false;
  // The click is dispatched with the release, before any timer.
  setTimeout(() => {
    if (pressed) return;   // pressed again at once: what waits, waits for that
    const all = [...waiting]; waiting.clear();
    for (const { fn, then } of all) { let r; try { r = fn(); } catch (e) { console.error(e); } for (const t of then) t(r); }
  }, 0);
}
/** Listen for the presses of `win`: once, as the page starts. Only a button's, a summary's or a link's: no other press is taken away by what is drawn. */
export function listenForPresses(win = window) {
  win.addEventListener('pointerdown', (e) => { if (e.target.closest?.('button, summary, a[href]')) pressed = true; }, true);
  for (const t of ['pointerup', 'pointercancel', 'dragend', 'blur', 'pagehide']) win.addEventListener(t, (e) => { if (t !== 'blur' || e.target === win) released(); }, true);
  // Released outside the window, where no event says so: seen at the next movement with nothing held.
  win.addEventListener('pointermove', (e) => { if (pressed && e.buttons === 0) released(); }, true);
}
