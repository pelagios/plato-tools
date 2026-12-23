// The card of the place chosen, with the drawings and adoptions made for it (what the card writes of the dataset is card.js's).
import { ROLES, PRECISIONS } from '../engine/chora/draw.js';
import { esc, nameItem, badge, locations, relationItem, timeline, shapeWord, ROLE_WORDS } from './card.js';
import { CARD_SAID, ADOPT_SAID as CHORA_ADOPT_PAGE } from '../engine/plain-panels.js';
import { isPlaceIri } from '../engine/chora/adopt.js';
import { chora, $, adopt } from './shared.js';
import { selectPlace } from './places.js';
import { removeDraft, keepDrafts } from './drawing.js';
import { traceDraft, dropTrace } from './citing.js';

export function renderCard() {
  const v = chora.view, card = $('card');
  card.hidden = false;
  const fb = v.fallback || {};
  // A location given only relative to other places is recorded, and has nothing to draw.
  const none = v.relative?.length ? 'Located only relative to other places' : 'No location recorded';
  const where = v.geometries.length ? ''
    : fb.kind === 'related' ? `<p class="note">${none}; showing the places it is related to.</p>`
    : fb.kind === 'ccodes' ? `<p class="note">${none}; showing its countr${v.ccodes.length === 1 ? 'y' : 'ies'} (${esc(v.ccodes.join(', '))}).</p>`
    : `<p class="note">${none}, and nothing to place it by.</p>`;
  const list = (items, fn) => (items.length ? `<ul>${items.map((x) => `<li>${fn(x)}</li>`).join('')}</ul>` : '<p class="muted">None recorded.</p>');
  const mine = chora.drafts.filter((d) => d.placeId === v.id);
  card.innerHTML = `<h2 id="chora-card-h">${esc(v.label)}</h2>
    <p class="muted place-id">${esc(v.id)}${v.ccodes.length ? ` · ${esc(v.ccodes.join(', '))}` : ''}</p>${where}
    <h3>Names</h3>${list(v.names, nameItem)}
    <h3>Types</h3>${list(v.types, (x) => `${esc(x.label || '')}${badge(x.status)}`)}
    <h3>Locations</h3>${locations(v)}
    <h3>Related places</h3>${list(v.relations, relationItem)}
    <h3>Over time</h3>${timeline(v.timeline)}
    <h3>Sources</h3>${list(v.sources, (s) => (s.id && /^https?:/.test(s.id) ? `<a href="${esc(s.id)}" rel="noopener noreferrer">${esc(s.title || s.id)}</a>` : esc(s.title || s.id)))}
    ${v.withdrawn ? `<p class="muted">${esc(CARD_SAID.withdrawn(v.withdrawn))}</p>` : ''}
    <h3>Gazetteer</h3>
    <p><button type="button" id="adopt-find"${isPlaceIri(v.id) ? '' : ' disabled aria-describedby="adopt-why"'}>${esc(CHORA_ADOPT_PAGE.find)}</button>${isPlaceIri(v.id) ? '' : ` <span class="muted" id="adopt-why">${esc(CHORA_ADOPT_PAGE.noAddress)}</span>`}</p>
    <h3>Your drawings</h3>
    <p class="muted">${esc(CARD_SAID.draw)}</p>
    ${chora.drawError ? `<p class="warn" id="chora-draw-error">${esc(chora.drawError)}</p>` : ''}
    <ul class="pending">${mine.map(pendingItem).join('') || '<li class="muted">None yet.</li>'}</ul>`;
}
function pendingItem(d) {
  // An adoption (two attestations, or one when the place was already linked): removed whole, never in part.
  if (d.kind === 'adoption') {
    return `<li data-draft="${esc(d.id)}" data-adoption><span class="kind">${esc(CHORA_ADOPT_PAGE.pendingItem(d.candidate.name || d.candidate.id))}</span>
    <span class="muted">${esc(d.candidate.iri || d.candidate.id)}${d.feature ? `, ${esc(shapeWord(d.feature.geometry.type))}` : ''} · ${d.count === 1 ? 'the location' : 'the match and the location'}</span>
    <button type="button" data-remove>Remove</button></li>`;
  }
  const opt = (vals, cur, words) => vals.map((x) => `<option value="${x}"${x === cur ? ' selected' : ''}>${esc(words(x))}</option>`).join('');
  // A drawing traced from a historical map may mark where the map writes the name (a label anchor).
  const roles = ['Extent', 'FeaturePoint', 'RepresentativePoint', ...(d.trace ? ['LabelAnchor'] : [])].filter((r) => ROLES.includes(r));
  const from = d.traceOptions?.length || d.trace
    ? `<label>Traced from <select data-field="tracedFrom">${[...(d.traceOptions || []).filter((o) => o.key !== d.trace?.key), ...(d.trace ? [{ key: d.trace.key, title: d.trace.title }] : [])]
      .map((o) => `<option value="${esc(o.key)}"${o.key === d.trace?.key ? ' selected' : ''}>${esc(o.title || 'a historical map')}</option>`).join('')}<option value=""${d.trace ? '' : ' selected'}>the background map</option></select></label>` : '';
  return `<li data-draft="${esc(d.id)}"><span class="kind">${esc(KIND[d.geojson.type] || d.geojson.type)}</span>
    ${from}
    <label>What it marks <select data-field="role"><option value="">Not said</option>${opt(roles, d.role, (r) => (r === 'LabelAnchor' ? 'where the map writes its name' : ROLE_WORDS[r] || r))}</select></label>
    <label>How well known <select data-field="precision"><option value="">Not said</option>${opt(PRECISIONS, d.precision, (p) => p.replace('_', ' '))}</select></label>
    ${d.trace?.assisted ? `<p class="muted" data-assisted>Traced with assistance from: ${esc(d.trace.title || 'a historical map')}${d.trace.assisted.fromKey != null && d.trace.assisted.fromKey !== d.trace.key ? ` (proposed from the ink of: ${esc(d.trace.assisted.from || 'another map')})` : ''}</p>` : d.assistedUncited ? `<p class="muted" data-assisted>Proposed from the ink of: ${esc(d.assistedUncited.from || 'a historical map')} (not cited)</p>` : ''}
    ${d.traceNote ? `<p class="note" data-trace-note>${esc(d.traceNote)}</p>` : ''}
    ${d.consulted ? `<p class="note" data-consulted>${esc(CHORA_ADOPT_PAGE.consultedItem(d.consulted.name || d.consulted.record))}</p>` : ''}
    <button type="button" data-remove>Remove</button></li>`;
}
export const KIND = { Point: 'A point', LineString: 'A line', Polygon: 'An area' };
export function cardClicked(e) {
  if (e.target.closest('#adopt-find')) { if (chora.view) adopt.openFor(chora.view); return; }
  const a = e.target.closest('a[data-place]');
  if (a) { e.preventDefault(); selectPlace(a.dataset.place); return; }
  const rm = e.target.closest('button[data-remove]');
  if (rm) removeDraft(rm.closest('[data-draft]').dataset.draft);
}
export function cardChanged(e) {
  const sel = e.target.closest('select[data-field]');
  if (!sel) return;
  const d = chora.drafts.find((x) => x.id === sel.closest('[data-draft]').dataset.draft);
  if (!d) return;
  if (sel.dataset.field === 'tracedFrom') {
    // Chosen by the user: another map it lies on, or the basemap (no citation of any map).
    if (sel.value) traceDraft(d, { only: sel.value });
    else { dropTrace(d, null); keepDrafts(); renderCard(); }
    return;
  }
  // Chosen by the user: no longer the default a traced point was given.
  d[sel.dataset.field] = sel.value; d.defaulted = false; keepDrafts();
}
