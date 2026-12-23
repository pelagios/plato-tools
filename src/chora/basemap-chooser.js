// The chooser of the background map, the relief over it, and what is said when one cannot be used (basemaps.js has the basemaps).
import { esc } from './card.js';
import * as basemaps from './basemaps.js';
import * as permissions from '../lib/permissions.js';
import { REMEMBERED_BASEMAP } from '../lib/permission-words.js';
// The shaded relief over Natural Earth (#37): whether this site has it, and its words.
import * as relief from './relief.js';
import { state, $, n, mapApi } from './shared.js';

// ---- Basemaps ------------------------------------------------------------------------------------
// A basemap from another site is used only once its permission is allowed (src/lib/permissions.js).
// Chosen before then, it is remembered as the one wanted, the map stays as it is, and one line says
// "Needs permission", opening the Permissions panel at it. Allowed, it can be used from the next load
// (the page's policy is written at load): the panel offers the reload, and what is open is kept.
// A pasted basemap is never used at load, nor when a permission changes, however it is remembered: only
// once the user has chosen it in this load, by a click (basemaps.automatic). Until then the map is on
// Natural Earth, and one line names it as the remembered choice, with a button to use it.
let basemapError = null;   // why the basemap chosen could not be used
let basemapRetry = false;  // that it is Natural Earth, this site's own, that did not arrive: said with "Try again"
let chosenHere = null;     // the pasted basemap the user chose in this load, as it was then: the only one that may be used
let listed = new Map();    // the basemaps as listed, by id: a click chooses what was shown, not what storage holds by then
export const currentNow = () => basemaps.current({ chosen: chosenHere });
export function unprotected(b) {
  basemapError = state.basemapError = `${b.name} cannot be used here: this browser did not show that it enforces the page’s protection, so the map stays on Natural Earth, from this site.`;
}
export function renderBasemaps() {
  const cur = currentNow(), want = basemaps.wanted();
  const waiting = want && !want.disabled && !want.local && !basemaps.permitted(want) && !basemaps.refused(want) && state.canary !== 'not-enforced' ? want : null;
  // A pasted basemap remembered as the choice, permitted, but not yet chosen in this load: named, with the button.
  const remembered = want && !waiting && !basemaps.automatic(want) && !want.disabled && basemaps.permitted(want) && want.id !== cur.id ? want : null;
  state.basemapRemembered = remembered?.id || null;
  listed = new Map([...basemaps.all(), ...(remembered ? [remembered] : [])].map((b) => [b.id, b]));
  $('basemap-name').textContent = cur.name;
  const groups = new Map();
  // A basemap set to Never in Permissions is not offered (and nothing says why: that is Never).
  for (const b of basemaps.all()) { if (basemaps.refused(b)) continue; if (!groups.has(b.group)) groups.set(b.group, []); groups.get(b.group).push(b); }
  // What is typed in the paste box survives the list being drawn again (a permission changed, say).
  const typed = $('paste')?.value || '';
  // The line asking for permission goes first, where it is seen without scrolling the list.
  $('basemap-options').innerHTML = (basemapError ? `<p class="warn" role="status">${esc(basemapError)}${basemapRetry ? ' <button type="button" class="link" id="chora-basemap-retry">Try again</button>' : ''}</p>` : '')
    + (remembered ? `<p class="needs-permission" id="chora-basemap-remembered">${esc(REMEMBERED_BASEMAP.line(remembered.name))} <button type="button" class="link" id="chora-use-remembered">${esc(REMEMBERED_BASEMAP.use)}</button></p>` : '')
    + '<div id="chora-basemap-needs"></div>' + [...groups].map(([g, bs]) => `<fieldset><legend>${esc(g)}</legend>${bs.map((b) => `<label class="${b.disabled ? 'disabled' : ''}">
      <input type="radio" name="basemap" value="${esc(b.id)}"${b.id === (waiting || cur).id ? ' checked' : ''}${b.disabled ? ' disabled' : ''}> ${esc(b.name)}${b.disabled ? ` <small>(${esc(b.disabled)})</small>` : ''}${b.note ? ` <small class="basemap-note">${esc(b.note)}</small>` : ''}
      ${b.group === 'Pasted' ? ` <button type="button" class="link" data-unpaste="${esc(b.id)}">remove</button>` : ''}</label>`).join('')}</fieldset>`).join('')
    + reliefOptions(cur)
    + `<form id="chora-paste-form"><label for="chora-paste">Add another background map: paste the web address of its style, or of its tiles (with {z}/{x}/{y} in it)</label>
      <input id="chora-paste" type="url" placeholder="https://…/style.json or https://…/{z}/{x}/{y}.png" autocomplete="off">
      <button type="submit">Add</button> <span id="chora-paste-error" class="warn"></span></form>`
    + (state.blocked ? `<p class="muted">Refused ${n(state.blocked)} request${state.blocked === 1 ? '' : 's'} to ${esc(state.blockedOrigins.join(', '))}, not the background map's site.</p>` : '');
  if (typed) $('paste').value = typed;
  // One line for each permission the basemap wanted still needs (a pasted style may name several sites).
  state.basemapWaiting = waiting?.id || null;
  if (waiting) {
    for (const [c, subj] of basemaps.subjectsOf(waiting)) {
      if (permissions.allowed(c, subj)) continue;
      const p = document.createElement('p');
      $('basemap-needs').appendChild(p);
      permissions.needs(p, c, subj, { added: waiting.group === 'Pasted' });
    }
  }
}
function want(b) {
  basemaps.choose(b);
  // Chosen by a click in this load: this pasted basemap, at this address, may now be used; a built-in one chosen ends that.
  chosenHere = basemaps.automatic(b) ? null : b;
  if (basemaps.permitted(b)) useBasemap(b);
  else { $('basemaps').open = true; renderBasemaps(); }
}
// ---- The shaded relief over Natural Earth (src/chora/relief.js) ----------------------------------------
// A tick in the chooser, under Natural Earth's own group, kept in this browser ('chora-relief'): a viewer's
// convenience, nothing more. Shown only on Natural Earth; where the site has no relief file it says so, unticked.
let reliefWant = (() => { try { return localStorage.getItem('chora-relief') === 'on'; } catch { return false; } })();
function reliefOptions(cur) {
  if (!cur?.local) return '';
  const r = state.relief || {}, off = r.available === false;
  return `<fieldset id="chora-relief-options"><legend>Over Natural Earth</legend><label${off ? ' class="disabled"' : ''}><input type="checkbox" id="chora-relief"${reliefWant && !off ? ' checked' : ''}${off ? ' disabled' : ''}> Shaded relief
    <small class="basemap-note">${esc(`From NASA SRTM and USGS GMTED2010, in the public domain; it covers ${relief.RELIEF.coverage}.`)}</small></label>
    ${off ? `<p class="muted" id="chora-relief-status">${esc(`Shaded relief is not available: ${r.why}.`)}</p>` : ''}</fieldset>`;
}
/** The relief on the map where it is wanted and Natural Earth is shown, once the site is known to have it; else off. */
async function applyRelief() {
  const onNe = basemaps.byId(state.basemap)?.local;
  if (!reliefWant || !onNe) { mapApi.setRelief(false); state.relief = { ...(state.relief || {}), on: false }; return; }
  const a = await relief.available();
  state.relief = { on: a.ok, available: a.ok, why: a.ok ? null : a.why };
  mapApi.setRelief(a.ok);
  if (!a.ok) renderBasemaps();
}
export function basemapChanged(e) {
  if (e.target.id === 'chora-relief') {
    reliefWant = e.target.checked;
    try { localStorage.setItem('chora-relief', reliefWant ? 'on' : 'off'); } catch { /* not kept: this load only */ }
    applyRelief();
    return;
  }
  if (e.target.name !== 'basemap') return;
  const b = listed.get(e.target.value);
  if (b && !b.disabled) want(b);
}
export function basemapClicked(e) {
  if (e.target.id === 'chora-basemap-retry') { basemapError = state.basemapError = null; basemapRetry = false; useBasemap(basemaps.byId('natural-earth')); return; }
  if (e.target.id === 'chora-use-remembered') { const w = listed.get(state.basemapRemembered); if (w) want(w); return; }
  if (e.target.dataset.unpaste) {
    const id = e.target.dataset.unpaste;
    basemaps.removePasted(id);
    if (chosenHere?.id === id) chosenHere = null;
    if (currentNow().id === id || state.basemap === id || basemaps.wanted() === null) want(basemaps.byId('natural-earth')); else renderBasemaps();
  }
}
export function basemapPasted(e) {
  e.preventDefault();
  const b = basemaps.fromPaste($('paste').value);
  if (!b) { $('paste-error').textContent = 'That is not an https address.'; return; }
  basemaps.addPasted(b);
  $('paste').value = '';   // added: nothing waits in the box now
  want(b);
}
export async function useBasemap(b) {
  if (!b.local) {
    basemapError = state.basemapError = null; basemapRetry = false;
    // Where the page's policy was not shown to be enforced, no other site is asked (src/lib/csp.js).
    if (!(await permissions.enforced())) { unprotected(b); b = basemaps.byId('natural-earth'); }
  }
  mapApi.use(basemaps.subjectsOf(b));
  let style;
  try { style = await basemaps.styleFor(b); } catch (e) {
    if (b.local) { console.warn(e); return localFailed(e.message); }
    return styleFailed(e.message, b);
  }
  // A pasted style says which sites it asks only once it has been read: those not yet allowed are
  // each given a "Needs permission" line, and the map stays as it is until they are.
  if (b.group === 'Pasted' && b.kind === 'style') {
    const origins = [...new Set([basemaps.originOf(b), ...basemaps.styleOrigins(style, b.url)])];
    if (origins.join() !== basemaps.originsOf(b).join()) { b = { ...b, origins }; basemaps.addPasted(b); if (basemaps.sameBasemap(b, chosenHere)) chosenHere = b; }
    if (!basemaps.permitted(b)) {
      const shown = basemaps.byId(state.basemap);
      $('basemaps').open = true;
      if (shown) { mapApi.use(basemaps.subjectsOf(shown)); renderBasemaps(); } else useBasemap(basemaps.byId('natural-earth'));
      return;
    }
    mapApi.use(basemaps.subjectsOf(b));
  }
  if (!b.local || basemaps.wanted()?.local) basemaps.choose(b);
  state.basemap = b.id;
  localSources = new Set(b.local ? Object.keys(style.sources || {}) : []);
  applyRelief();   // before the style loads: the relief goes in with it, on Natural Earth only
  mapApi.setStyle(style);
  renderBasemaps();
}
// A permission changed, here or in another tab: a basemap shown that is no longer allowed gives way to
// Natural Earth at once; one wanted that now may be used (allowed again within this load's policy) is
// used, if it is automatic or was chosen here (a change may come from another tab, or another page of
// the origin, which must not put a pasted basemap on the map).
export function basemapPermissionChanged() {
  const shown = basemaps.byId(state.basemap);
  if (shown && !shown.local && !basemaps.permitted(shown)) { useBasemap(basemaps.byId('natural-earth')); return; }
  const w = basemaps.wanted();
  if (w && !w.disabled && w.id !== state.basemap && basemaps.permitted(w) && (basemaps.automatic(w) || basemaps.sameBasemap(w, chosenHere))) { useBasemap(basemaps.automatic(w) ? w : chosenHere); return; }
  renderBasemaps();
}

// A basemap whose style cannot be loaded leaves no map to draw on: Natural Earth, from this site, instead.
export function styleFailed(why, b = basemaps.byId(state.basemap)) {
  if (!b || b.local) return;
  basemapError = state.basemapError = `${b.name} could not be loaded from ${basemaps.originOf(b)} (${why}), so the map is back on Natural Earth, from this site.`;
  $('basemaps').open = true;
  basemaps.choose(basemaps.byId('natural-earth'));
  useBasemap(basemaps.byId('natural-earth'));
}

// Natural Earth, this site's own, whose style or data did not arrive (a dropped connection): there is no other
// basemap to fall back to, and the map was left a plain blue-grey with nothing said. Said under the map, in the
// basemap's panel, opened, with a way to try again (the style and its data are asked for afresh). The
// sources of the style on the map that are Natural Earth's are kept in `localSources` (src/chora/map.js says which failed).
export let localSources = new Set();
export function localFailed(why) {
  if (basemapRetry) return;
  basemapError = state.basemapError = `The background map, Natural Earth, could not be downloaded from this site (${why}), so the map may be empty: check the connection.`;
  basemapRetry = true;
  $('basemaps').open = true;
  renderBasemaps();
}
