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
const load = () => (loading ??= import('../chronos/app.js').then(async (m) => { chronos = await m.mountChronos($('chronos-root')); }).catch((e) => { loading = null; throw e; }));
/** Its Table view, for "Read my table" to have a column of dates read (column-dates.js): loaded, and not shown. */
export async function chronosTable() {
  await load();
  if (!chronos.ready()) throw new Error('Chronos did not load: check your connection and reload the page');
  return chronos.table;
}
let use = null;
/** That view shown, with the table handed to it; `then` is what "Use these days" does. */
export async function openChronosTable(then) {
  use = then;
  try { history.replaceState(history.state, '', location.pathname + location.search + '#chronos=table'); } catch { /* the address is as it was */ }
  await openChronos();
}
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
    await load();
  } catch (e) {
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
  chronos?.hide(); chronos?.table.release();
  $('chronos').hidden = true; delete document.body.dataset.chronos;
  $('toolbox').querySelector('.tool-link[href="#chronos"]')?.removeAttribute('aria-current');
  setHash(tool);
}
/** Chronos's own buttons; and Chronos opened, if the address says so. */
export function wireChronos() {
  $('chronos-root').addEventListener('click', (e) => { if (e.target.id === 'chronos-table-use') use?.(); });
  $('chronos-leave').addEventListener('click', () => {
    const back = chronos?.table.handed();      // a table handed over: back to its columns, nothing changed
    leaveChronos();
    const at = back && (document.querySelector('[data-days-column]') || $('columns-days'));
    if (at) { at.scrollIntoView({ block: 'center' }); at.focus({ preventScroll: true }); } else focusStep1();
  });
  $('chronos-back-workflow').addEventListener('click', () => { leaveChronos(); $('methodos-tracker').scrollIntoView({ block: 'nearest', behavior: 'auto' }); $('methodos-tracker-h').focus({ preventScroll: true }); });
  if (chronosInHash()) openChronos();
}
