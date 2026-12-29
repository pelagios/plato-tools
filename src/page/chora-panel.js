// Chora, the map, opened in the centre column and left (src/chora/app.js, loaded only then).
import { CHORA_HANDOVER } from '../engine/words.js';
import { normaliseScope } from '../engine/krisis/scope.js';
import { $, page, reduceMotion } from './shared.js';
import { choose, files, input } from './files.js';
import { keepChoice } from './kept.js';
import { tool, setHash, focusStep1 } from './tools.js';
import { leaveGeoref } from './georef-panel.js';
import { leaveChronos } from './chronos-panel.js';
import { methodos } from './methodos-host.js';
import { foldFiles } from './workflow-layout.js';
import { refusedToo, whgLookup } from './lookup-service.js';

export let chora = null;   // Chora, the map, once mounted (openChora): told the files chosen in step 1

// ---- Chora, the map, in the centre column (src/chora/app.js) -----------------------------------------
// Opened at #chora (its card, step 2's "Show on the map", the workflow's "Open Chora", or the address).
// The module, and with it MapLibre, Terra Draw and Allmaps, is loaded the first time it is opened, and
// only then (a chunk of its own: vite.config.js); it is mounted once, and shown and hidden after that, so
// that what it has open stays as it was. It shows the files chosen in step 1, and a dataset saved in it is
// chosen there (choraSaved). While it is shown, the rest of the centre is hidden but for the workflow's
// title and step 1, folded to its line once a file is chosen.
let choraLoading = null;
/** The base address in Options set, as if typed there: its own listeners (the preview made under it is let go) hear 'input' and 'change'. */
export function setOptionsBase(v) { if ($('base').value === v) return; $('base').value = v; for (const t of ['input', 'change']) $('base').dispatchEvent(new Event(t, { bubbles: true })); }
export const choraShown = () => !$('chora').hidden;
export const choraInHash = () => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).has('chora'); } catch { return false; } };
export async function openChora() {
  if (choraShown()) return;
  $('chora').hidden = false; document.body.dataset.chora = ''; toolsShown(false); methodos?.mapShown();
  leaveGeoref(); leaveChronos();   // one of them in the centre at a time
  $('toolbox').querySelector('.tool-link[href="#chora"]')?.setAttribute('aria-current', 'true');   // its card marked, as a tool's is when chosen
  if (files.length && input?.format && input.reason === undefined) foldFiles(true);   // step 1, its file recognised: one line above the map
  setHash(tool);
  // From the workflow's title, or step 1's line, down: what the map shows is said above it.
  const top = [$('workflow-head'), $('files'), $('chora')].find((e) => !e.hidden && e.getClientRects().length);
  top.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  $('chora-h').focus({ preventScroll: true });
  // Said where the map will be while its module and the map libraries arrive (some 20 s on a slow connection, the box
  // empty until then): the mount replaces it, or the failure below.
  if (!chora) { const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = 'Loading the map…'; $('chora-root').replaceChildren(p); }
  try {
    choraLoading ??= import('../chora/app.js').then((m) => (chora = m.mountChora($('chora-root'), {
      files: () => files,
      choose: (list) => { const dt = new DataTransfer(); for (const f of list) dt.items.add(f); $('picker').files = dt.files; choose(list); },
      saved: choraSaved,
      // A map made in Chora and downloaded ("Make a map", #37), from the files Chora had open: in a workflow at its step
      // "Make the map", that step's result (Methodos's mapped). A promise of what to say, in words, or null.
      exported: (files, base) => methodos.mapped(files, base),
      // The workflow's Scope (Methodos's), for adopting a location from WHG.
      scope: () => methodos.scope(),
      // WHG's lookup, the page's one (one queue, whoever asks); and what it does when a request is refused.
      lookup: () => whgLookup(), onRefused: (f) => refusedToo.add(f),
      settled: () => methodos.takenUp(),
      // Tracing a map into a new dataset: the workflow's step at hand (its step "trace" is done in Chora), the base
      // address in Options (its one store), the dataset made from the map kept as the user's own choice is, and the
      // map's outline made the workflow's lookup Scope (said in the tracker's Scope line).
      step: () => methodos.step(),
      base: () => $('base').value,
      setBase: (v) => setOptionsBase(v),
      keep: (list) => keepChoice(list),
      setScopeArea: (area) => methodos.setScope({ ...normaliseScope(methodos.scope()), where: { mode: 'area', area } }),
    })));
    await choraLoading;
  } catch (e) {
    choraLoading = null;
    // Said where the map would be. The browser keeps a module that failed to load as failed for the page's
    // life (Chromium: opened again, the same import fails at once), so the way to try again is a reload, which
    // comes back to the map (#chora).
    const said = Object.assign(document.createElement('p'), { className: 'warn', textContent: `The map could not be loaded (${e.message}). Reload the page to try again: it opens at the map.` });
    const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload the page' });
    again.onclick = () => location.reload();
    $('chora-root').replaceChildren(said, again);
    return;
  }
  if (choraShown()) chora.show();
}
export function leaveChora() {
  if (!choraShown()) return;
  chora?.hide();
  $('chora').hidden = true; delete document.body.dataset.chora; toolsShown(false); methodos?.mapShown();
  $('toolbox').querySelector('.tool-link[href="#chora"]')?.removeAttribute('aria-current');
  if (!document.body.dataset.workflow) foldFiles(false);   // step 1 open again, as outside a workflow it is
  setHash(tool);
}
/**
 * A dataset saved in Chora: the page's from now, chosen in step 1 as if just dropped (and kept, as the
 * user's own choice is), so that the other tools take it; and, in a workflow at Chora's step, that step's
 * result (Methodos's placed), when `base`, the dataset Chora had open, is the one that went to the step.
 * Returns what to say of it, in words.
 */
async function choraSaved(file, base, how = {}) {
  const dt = new DataTransfer(); dt.items.add(file); $('picker').files = dt.files;
  choose([file]); keepChoice([file]);
  const step = await methodos.placed([file], base, how);
  return [CHORA_HANDOVER.chosen(file.name), step].filter(Boolean).join(' ');
}
/**
 * The tools while the map is shown: folded away (the centre takes their rail from 78rem, and below it
 * their grid of cards is not shown under the map), or shown again with "Tools ▸", in their rail beside
 * the map, or below it. Leaving the map folds nothing: the page is as it was.
 */
function toolsShown(on) {
  if (on) document.body.dataset.choraTools = ''; else delete document.body.dataset.choraTools;
  $('chora-tools').setAttribute('aria-expanded', String(on));
}
// The tracker's "This step is done" pressed (methodos/page.js does what it says): remembered until the workflow goes on to another
// step (onStep), or for a few seconds, so that leaving the map follows saying so and nothing else.
let saidDoneTimer;
/** The map's own buttons; and the map opened, if the address says so. */
export function wireChora() {
  $('chora-tools').addEventListener('click', () => {
    const on = !document.body.hasAttribute('data-chora-tools');
    toolsShown(on);
    if (on && !$('toolbox').getBoundingClientRect().width) return;
    // Below 78rem the cards are under the map: brought into view.
    if (on && $('toolbox').getBoundingClientRect().top > innerHeight) $('toolbox').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  });
  $('chora-leave').addEventListener('click', () => { leaveChora(); focusStep1(); });
  $('methodos-done').addEventListener('click', () => { page.saidDone = true; clearTimeout(saidDoneTimer); saidDoneTimer = setTimeout(() => { page.saidDone = false; }, 8000); });
  if (choraInHash()) openChora();
}
