// The list of the dataset's places, and the place chosen from it: its card and its locations on the map.
import { placeFeatures, contextFeatures } from './map.js';
import { esc } from './card.js';
import { vagueFeatures } from './vague.js';
import { bboxOf, unionBbox } from '../engine/chora/geo.js';
import { pageRequest, answers } from './queue.js';
import { chora, $, state, n, mapApi, adopt, boxOf } from './shared.js';
import { request } from './engine.js';
import { fail } from './problems.js';
import { looking } from './dataset.js';
import { renderCard } from './place-card.js';
import { showDrafts, visibleDrafts } from './drawing.js';

// ---- The place list ------------------------------------------------------------------------------
// A page goes on from the place before it (keyset paging): `starts` holds where each page so far
// began, so Previous goes back one, and a new query starts again. Which page to ask for is worked out
// when the request is sent, from the page the reply before it showed, so that Next clicked twice
// goes on two pages (pageRequest in queue.js). A new query is sent only if no later one was typed
// before it could be; Next and Previous are each sent, for the query there when they were clicked,
// unless the box holds another by then. A reply is shown only if it is for the query its request was
// made for, and that is the query in the box (folded, as the search compares).
const PAGE = 50;
let total = 0;
let starts = [0], nextAfter = null;   // where each page of the list shown so far begins (after which place), and where the next would
export let listedOwn = null;   // whether the list shown is of the user's own places alone
export async function search(to = 'first') {
  const asked = chora.query;
  let req = null;
  const r = await request(() => {
    req = pageRequest(to, { asked, box: $('q').value, starts, nextAfter });
    if (req) listedOwn = looking();
    return req && { cmd: 'chora-search', q: req.q, after: req.pages[req.pages.length - 1], limit: PAGE, own: looking() };
  }, 'chora-results', to === 'first' ? { latestOf: 'search' } : undefined);
  if (!r) return;   // a later search was asked for before this one was sent, or the box changed first
  if (!answers(r, req.q, $('q').value)) return;   // not for this request, or the box holds another query now
  const pages = req.pages;
  starts = pages; nextAfter = r.next; total = r.total;
  state.lastSearch = { q: r.q, after: pages[pages.length - 1], next: r.next, total: r.total, shown: r.items.map((p) => p.id) };
  const at = (pages.length - 1) * PAGE;
  $('found').textContent = total ? `${req.q ? `${n(total)} found` : `${n(total)} places`}${total > PAGE ? `, showing ${n(at + 1)}–${n(at + r.items.length)}` : ''}.` : 'No place has that in its name.';
  const pending = new Set(chora.drafts.map((d) => d.placeId));
  $('list').innerHTML = r.items.map((p) => `<li><button type="button" class="place${p.id === state.placeId ? ' current' : ''}" data-id="${esc(p.id)}">${esc(p.label || p.id)}`
    + `${p.matched ? ` <span class="also">— also ${esc(p.matched)}</span>` : ''}${p.ccodes?.length ? ` <span class="muted">${esc(p.ccodes.join(', '))}</span>` : ''}${p.hasGeometry ? '' : ' <span class="tag">no location</span>'}${pending.has(p.id) ? ' <span class="tag pending">drawn</span>' : ''}</button></li>`).join('');
  $('prev').disabled = pages.length === 1; $('next').disabled = r.next === null;
  $('prev').parentElement.hidden = total <= PAGE;
}

// ---- One place -----------------------------------------------------------------------------------
export async function selectPlace(id) {
  let r;
  try { r = await request({ cmd: 'chora-place', id }, 'chora-place'); } catch (e) { return fail(e.message); }
  if (!r.view) return fail(`This dataset has no place ${id}.`);
  chora.view = r.view;
  state.placeId = id;
  chora.drawError = state.drawError = null;
  for (const b of $('list').querySelectorAll('button[data-id]')) b.classList.toggle('current', b.dataset.id === id);
  renderCard();
  showCard();
  const vague = vagueFeatures(chora.view);
  mapApi.setPlace(placeFeatures(chora.view), vague);
  state.vague = { marks: vague.features.filter((f) => f.geometry.type === 'Point').length, circles: vague.features.filter((f) => f.geometry.type === 'Polygon').length };
  $('map-key').hidden = false;
  mapApi.setContext(contextFeatures(chora.view, await countries(chora.view), (chora.view.ccodes || []).map((c) => [c, ccodeBoxes?.[c]]).filter(([, b]) => b)));
  showDrafts(visibleDrafts());
  adopt.placeShown(chora.view);
  const mine = chora.drafts.filter((d) => d.placeId === id && d.geojson).map((d) => d.geojson);
  // The place's own geometries and their circles of uncertainty together, so that a circle is seen
  // whole when the place is chosen: a point alone would be fitted at zoom 9, where 25 km is some 650
  // pixels from it.
  const circles = chora.view.fallback?.kind === 'geometry' ? vague.features.filter((f) => f.geometry.type === 'Polygon').map((f) => bboxOf(f.geometry)) : [];
  const box = chora.view.fallback?.bbox ? unionBbox([chora.view.fallback.bbox, ...circles]) : null;
  mapApi.fit(box || (mine.length ? boxOf(mine) : null), chora.view.fallback?.kind === 'ccodes' ? 6 : 9);
  $('draw-tools').hidden = false;
  state.phase = 'place';
}

/**
 * The card of the place chosen, brought into view: beside the map, where the panel scrolls on its own, by
 * scrolling the panel alone, so that the page and the map stay where they are; with the panel under the
 * map (a narrow column), by scrolling the page to it.
 */
function showCard() {
  const panel = $('panel'), card = $('card'), behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  if (getComputedStyle(panel).overflowY !== 'visible') panel.scrollBy({ top: card.getBoundingClientRect().top - panel.getBoundingClientRect().top, behavior });
  else card.scrollIntoView({ block: 'start', behavior });
}

// The outlines of a place's countries, from Natural Earth on this site, fetched once when first needed.
let countriesFc = null, ccodeBoxes = null;
async function countries(v) {
  if (v.geometries.length || v.fallback?.kind !== 'ccodes' || !v.ccodes?.length) return [];
  try {
    countriesFc ??= await (await fetch('./basemap/countries.geojson')).json();
    ccodeBoxes ??= await (await fetch('./basemap/ccodes.json')).json();
  } catch { return []; }
  return countriesFc.features.filter((f) => v.ccodes.includes(f.properties?.iso));
}
