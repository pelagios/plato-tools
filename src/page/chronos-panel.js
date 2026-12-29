// Chronos, the reader of historical dates, opened in the centre column and left (src/chronos/app.js, loaded only then).
import { $, reduceMotion } from './shared.js';
import { tool, setHash, focusStep1 } from './tools.js';
import { leaveChora } from './chora-panel.js';
import { leaveGeoref } from './georef-panel.js';

// ---- A date as a source writes it, read into days, in the centre column (src/chronos/app.js) --------------------
// Opened at #chronos (its card, or the address), as Chora is at #chora: the module, and with it the tables of reigns, feasts
// and calendars (about 170 kB as sent), is loaded the first time it is opened, and only then; it is mounted once, and shown
// and hidden after that. While it is shown (body[data-chronos]) the rest of the centre and the tools are hidden; "Leave"
// gives the page back. The rest of the address is the question asked (#chronos=one&q=…), which the tool itself writes.
let chronos = null, loading = null;
export function chronosShown() { return !$('chronos').hidden; }
export const chronosInHash = () => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).has('chronos'); } catch { return false; } };
export async function openChronos() {
  if (chronosShown()) { chronos?.route(); return; }      // another question: a link followed, or Back
  $('chronos').hidden = false; document.body.dataset.chronos = '';
  leaveChora(); leaveGeoref();   // one of them in the centre at a time
  $('chronos-back-workflow').hidden = $('methodos-tracker').hidden;
  $('toolbox').querySelector('.tool-link[href="#chronos"]')?.setAttribute('aria-current', 'true');
  setHash(tool);
  $('chronos').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  $('chronos-h').focus({ preventScroll: true });
  if (!chronos) { const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = 'Loading the tables of reigns, feasts and calendars…'; $('chronos-root').replaceChildren(p); }
  try {
    loading ??= import('../chronos/app.js').then(async (m) => { chronos = await m.mountChronos($('chronos-root')); });
    await loading;
  } catch (e) {
    loading = null;
    // As for the map: a module that failed to load stays failed for the page's life, so the way to try again is a reload, which comes back here.
    const said = Object.assign(document.createElement('p'), { className: 'warn', textContent: `Chronos could not be loaded (${e.message}). Reload the page to try again: it opens here.` });
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload the page' });
    again.onclick = () => location.reload();
    $('chronos-root').replaceChildren(said, again);
    return;
  }
  if (chronosShown()) await chronos.show();
}
export function leaveChronos() {
  if (!chronosShown()) return;
  chronos?.hide();
  $('chronos').hidden = true; delete document.body.dataset.chronos;
  $('toolbox').querySelector('.tool-link[href="#chronos"]')?.removeAttribute('aria-current');
  setHash(tool);
}
/** Chronos's own buttons; and Chronos opened, if the address says so. */
export function wireChronos() {
  $('chronos-leave').addEventListener('click', () => { leaveChronos(); focusStep1(); });
  $('chronos-back-workflow').addEventListener('click', () => { leaveChronos(); $('methodos-tracker').scrollIntoView({ block: 'nearest', behavior: 'auto' }); $('methodos-tracker-h').focus({ preventScroll: true }); });
  if (chronosInHash()) openChronos();
}
