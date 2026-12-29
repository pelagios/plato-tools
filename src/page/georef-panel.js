// The map-image tool, opened in the centre column and left (src/georef/app.js, loaded only then).
import { GEOREF_WORDS } from '../engine/words.js';
import { takeReloadFlag as georefReloadFlag, forgetUnlessKept as georefForgetUnlessKept } from '../lib/georef-kept.js';
import * as permissions from '../lib/permissions.js';
import { $, reduceMotion } from './shared.js';
import { tool, setHash, focusStep1 } from './tools.js';
import { leaveChora } from './chora-panel.js';
import { leaveChronos } from './chronos-panel.js';
import { scopeUi, methodos } from './methodos-host.js';
import { refusedToo, whgLookup } from './lookup-service.js';

// ---- A map image placed on the world map, in the centre column (src/georef/app.js) --------------------
// Opened at #georef (its card, or the address), as Chora is at #chora: the module, and with it the map
// libraries, is loaded the first time it is opened, and only then; it is mounted once, and shown and hidden
// after that, so that what it has open stays as it was. While it is shown (body[data-georef]) the rest of
// the centre and the tools are hidden; "Leave" gives the page back. It takes no file from step 1: the image
// is chosen in the tool, and kept by it (src/georef/store.js). Its name, in its card and heading, is written
// into the page as it is built or served (scripts/vite-tool-name.mjs), from the one place it is kept.
export let georef = null, georefLoading = null;
// What the tool keeps (its image and control points) honours "Keep my working data" whether or not the tool is opened
// in this visit: as the page starts it is let go, without loading the tool, unless working data is kept or this load
// is the reload that follows allowing a permission (src/lib/georef-kept.js), as the kept file is (keptAtStart).
const georefReloaded = georefReloadFlag();
const georefForgotten = georefForgetUnlessKept({ keeping: permissions.keepWorkingData(), reloaded: georefReloaded });
export function georefShown() { return !$('georef').hidden; }
export const georefInHash = () => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).has('georef'); } catch { return false; } };
export async function openGeoref() {
  if (georefShown()) return;
  $('georef').hidden = false; document.body.dataset.georef = '';
  leaveChora(); leaveChronos();   // one of them in the centre at a time
  // The workflow rail is hidden while the tool is shown (it has the page's width): with a workflow followed, "Back to your workflow" is beside "Leave".
  $('georef-back-workflow').hidden = $('methodos-tracker').hidden;
  $('toolbox').querySelector('.tool-link[href="#georef"]')?.setAttribute('aria-current', 'true');
  setHash(tool);
  $('georef').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  $('georef-h').focus({ preventScroll: true });
  if (!georef) { const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = GEOREF_WORDS.loading; $('georef-root').replaceChildren(p); }
  try {
    georefLoading ??= import('../georef/app.js').then((m) => {
      $('georef-root').replaceChildren();
      georef = m.mountGeoref($('georef-root'), {
        // The name route asks WHG through the page's one lookup (one queue, whoever asks; made with permissions.fetch), and is told when a request is refused.
        lookup: () => whgLookup(), onRefused: (f) => refusedToo.add(f),
        // Within the Scope in force (the workflow's while one is followed, else this tab's), edited in the page's own Scope editor.
        scope: () => scopeUi?.current() ?? null, editScope: (from) => scopeUi?.open(from),
        // A file saved there: in a workflow at its step for the tool's files, that does the step (Methodos's georefSaved).
        saved: (kind, name) => methodos?.georefSaved?.(kind, name) ?? null,
        // What the page did as it started with what the tool had kept (above): whether this load follows a reload for a permission, and the removal, if any, to wait for.
        reloaded: georefReloaded, forgotten: georefForgotten,
      });
    });
    await georefLoading;
  } catch (e) {
    georefLoading = null;
    // As for the map: a module that failed to load stays failed for the page's life, so the way to try again is a reload, which comes back here (#georef).
    const said = Object.assign(document.createElement('p'), { className: 'warn', textContent: `The tool could not be loaded (${e.message}). Reload the page to try again: it opens here.` });
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload the page' });
    again.onclick = () => location.reload();
    $('georef-root').replaceChildren(said, again);
    return;
  }
  if (georefShown()) georef.show();
}
/** The tool's card says, once the tool has been left with a map in hand, that the map is still kept in this browser (its name, and how many control points). */
function georefCardKept() {
  const card = $('toolbox').querySelector('.tool-link[href="#georef"]')?.closest('.tool');
  if (!card) return;
  const s = georef?.summary() ?? null, had = card.querySelector('.tool-kept');
  if (!s?.kept) { had?.remove(); return; }
  const p = had ?? Object.assign(document.createElement('p'), { className: 'tool-kept' });
  p.textContent = GEOREF_WORDS.cardKept(s.image, s.points);
  if (!had) card.querySelector('.tool-link').after(p);
}
export function leaveGeoref() {
  if (!georefShown()) return;
  georef?.hide();
  georefCardKept();
  $('georef').hidden = true; delete document.body.dataset.georef;
  $('toolbox').querySelector('.tool-link[href="#georef"]')?.removeAttribute('aria-current');
  setHash(tool);
}
/** The map-image tool's own buttons; and the tool opened, if the address says so. */
export function wireGeoref() {
  $('georef-leave').addEventListener('click', () => { leaveGeoref(); focusStep1(); });
  $('georef-back-workflow').addEventListener('click', () => { leaveGeoref(); $('methodos-tracker').scrollIntoView({ block: 'nearest', behavior: 'auto' }); $('methodos-tracker-h').focus({ preventScroll: true }); });
  if (georefInHash()) openGeoref();
}
