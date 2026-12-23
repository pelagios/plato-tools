// The places traced from a map: the form that names each, and the list of them.
import { CHORA_TRACE } from '../engine/words.js';
import * as traced from './traced.js';
import { scriptOf, kindType } from '../engine/chora/seed.js';
import { chora, $, root, state, adopt, mapApi, boxOf } from './shared.js';
import { request } from './engine.js';
import { dataset } from './dataset.js';
import { showDrafts, visibleDrafts, keepDrafts, removeDraft } from './drawing.js';
import { settingsOf, publishTrace, openBase, keepTracings, renderTrace } from './tracing.js';

const TRACED_PAGE = 50;   // of the list of what is traced

// The name form, over the map (decision 2): a drawing with no place chosen opens it; Enter adds the place, Cancel lets
// the drawing go; a drawing may instead be added to the place last named. "New place" opens it with nothing drawn yet.
export let naming = null;   // the name form ({ draftId, editing })
let lastNamed = null;   // the place last named (a drawing may be added to it instead)
function openNaming(draftId, { editing = false } = {}) {
  const d = draftId ? chora.drafts.find((x) => x.id === draftId) : null;
  const s = settingsOf(chora.traceKey) || {};
  const last = lastNamed && chora.drafts.find((x) => x.kind === 'feature' && x.placeId === lastNamed && !x.part);
  const name = d?.names?.[0];
  naming = { draftId: d ? d.id : null, editing };
  const what = editing ? CHORA_TRACE.whatEdit(d.placeLabel || name?.toponym || '') : !d ? CHORA_TRACE.whatNone
    : /Point$/.test(d.geojson.type) ? CHORA_TRACE.whatPoint : /LineString$/.test(d.geojson.type) ? CHORA_TRACE.whatLine : CHORA_TRACE.whatArea;
  const language = name?.language ?? s.language ?? '';
  $('name-panel').innerHTML = traced.nameForm({ what, toponym: name?.toponym || '', label: editing ? d.placeLabel : '', kind: editing ? d.types?.[0]?.label || '' : s.lastKind || '',
    language, script: name?.script || (scriptOf(language) ? s.script : ''), romanized: name?.romanized || '', addTo: d && !editing && last && last.id !== d.id ? last.placeLabel : null, editing });
  $('name-panel').hidden = false;
  publishTrace();
  $('name-toponym').focus();
}
/** A drawing made while the form waits for one ("New place"): it is the form's, and what was typed stays; else the form opens for it. */
export function attachOrOpen(id) {
  if (naming && !naming.draftId && !naming.editing) {
    naming.draftId = id;
    const d = chora.drafts.find((x) => x.id === id);
    $('name-what').textContent = /Point$/.test(d.geojson.type) ? CHORA_TRACE.whatPoint : /LineString$/.test(d.geojson.type) ? CHORA_TRACE.whatLine : CHORA_TRACE.whatArea;
    $('name-error').hidden = true;
    publishTrace();
    $('name-toponym').focus();
    return;
  }
  openNaming(id);
}
export function closeNaming() {
  naming = null;
  if (root) { $('name-panel').hidden = true; $('name-panel').replaceChildren(); }
  if (state) publishTrace();
}
/** "New place": no place chosen, the form open, the drawing to come (decision 2). */
export function newPlace() {
  if (state.placeId) {
    state.placeId = null; chora.view = null;
    for (const b of $('list').querySelectorAll('button[data-id]')) b.classList.remove('current');
    $('card').hidden = true; adopt.close(); mapApi.setPlace(null); mapApi.setContext(null);
    showDrafts(visibleDrafts());
  }
  openNaming(null);
}
export function namingInput(e) {
  if (e.target.id === 'chora-name-lang') {
    const lang = e.target.value.trim();
    $('name-script-box').innerHTML = traced.scriptChoice('chora-name-script', lang, '');
    $('name-roman-box').hidden = !scriptOf(lang);
  }
  if (e.target.id === 'chora-name-script') $('name-roman-box').hidden = e.target.value === 'Latn';
}
function namingError(words) { Object.assign($('name-error'), { hidden: false, textContent: words }); state.namingError = words; }
export async function namingSubmitted(e) {
  e.preventDefault();
  if (!naming) return;
  const d = naming.draftId ? chora.drafts.find((x) => x.id === naming.draftId) : null;
  const toponym = $('name-toponym').value.trim();
  if (!toponym) { namingError(CHORA_TRACE.needName); return; }
  if (!d) { namingError(CHORA_TRACE.needDrawing); return; }
  const language = $('name-lang').value.trim();
  if (language && !/^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/.test(language)) { namingError(CHORA_TRACE.badLanguage(language)); return; }
  const script = $('name-script')?.value || '';
  const romanized = $('name-roman-box').hidden ? '' : $('name-romanized').value;
  const label = $('name-label').value.trim() || toponym;
  const kind = $('name-kind').value.trim();
  const s = settingsOf(d.mapKey || chora.traceKey);
  // Its address, minted under the base address once (decision 8), by the address scheme, distinct from every other:
  // the dataset traced into's own (its uriSpace; the seed's is the settings' base), never the settings' or Options'.
  if (!d.placeId) {
    const base = dataset ? openBase() : s?.base;
    if (!base) { namingError(CHORA_TRACE.noOpenBase(dataset?.header?.title || dataset?.input?.name || '')); return; }
    try {
      const taken = chora.drafts.filter((x) => x.kind === 'feature' && x.placeId).map((x) => x.placeId);
      d.placeId = (await request({ cmd: 'chora-mint', base, label, romanized: romanized || undefined, taken }, 'chora-minted')).id;
    } catch (err) { namingError(err.message); return; }
  }
  d.names = [traced.nameOf({ toponym, language, script: scriptOf(language) ? script : '', romanized })];
  d.types = kind ? [kindType(kind)] : [];
  d.placeLabel = label; delete d.part;
  if (s && !naming.editing) { s.lastKind = kind; keepTracings(); }   // the last kind chosen is the next default (decision 7)
  lastNamed = d.placeId;
  state.lastNamed = { placeId: d.placeId, label };
  closeNaming();
  keepDrafts(); renderTraced(); renderTrace();
}
/** The drawing added to the place last named instead (a label's position, say): one more geometry of its one attestation. */
export function namingAddTo() {
  const d = naming?.draftId && chora.drafts.find((x) => x.id === naming.draftId);
  const to = lastNamed && chora.drafts.find((x) => x.kind === 'feature' && x.placeId === lastNamed && !x.part);
  if (!d || !to) return;
  Object.assign(d, { placeId: to.placeId, placeLabel: to.placeLabel, part: true, names: [], types: [], ...traced.addedPart(d.geojson) });
  closeNaming();
  keepDrafts(); renderTraced(); renderTrace();
}
export function namingCancelled() {
  const d = naming?.draftId && chora.drafts.find((x) => x.id === naming.draftId);
  const editing = naming?.editing;
  closeNaming();
  // A drawing not yet named goes (decision 2); a name being changed stays as it was.
  if (d && !editing && !d.placeId) removeDraft(d.id);
}
export function namingKey(e) { if (e.key === 'Escape') { e.preventDefault(); namingCancelled(); } }

/** The list of the features traced, a page at a time, the latest first (c, d). */
export function renderTraced() {
  if (!root) return;
  const all = chora.drafts.filter((d) => d.kind === 'feature').reverse();
  $('traced').hidden = !chora.traceKey && !all.length;
  const pages = Math.max(1, Math.ceil(all.length / TRACED_PAGE));
  chora.tracedAt = Math.min(chora.tracedAt, pages - 1);
  const from = chora.tracedAt * TRACED_PAGE, shown = all.slice(from, from + TRACED_PAGE);
  const labelOf = new Map(all.filter((d) => d.placeId && !d.part).map((d) => [d.placeId, d.placeLabel]));
  $('traced-count').textContent = CHORA_TRACE.listCount(all.length, from + 1, from + shown.length);
  $('traced-list').innerHTML = shown.map((d) => traced.tracedItem(d, { partOf: d.part ? labelOf.get(d.placeId) : null })).join('');
  $('traced-prev').disabled = chora.tracedAt === 0; $('traced-next').disabled = chora.tracedAt >= pages - 1;
  $('traced-prev').parentElement.hidden = all.length <= TRACED_PAGE;
  state.traced = { total: all.length, page: chora.tracedAt, shown: shown.map((d) => d.id) };
  publishTrace();
}
export function tracedClicked(e) {
  const li = e.target.closest('[data-draft]');
  if (!li) return;
  const d = chora.drafts.find((x) => x.id === li.dataset.draft);
  if (!d) return;
  if (e.target.closest('[data-remove]')) removeDraft(d.id);
  else if (e.target.closest('[data-name]')) openNaming(d.id);
  else if (e.target.closest('[data-edit]')) openNaming(d.id, { editing: true });
  else if (e.target.closest('[data-show]')) mapApi.fit(boxOf([d.geojson]), 14);
}
export function tracedChanged(e) {
  const sel = e.target.closest('select[data-field]');
  const d = sel && chora.drafts.find((x) => x.id === sel.closest('[data-draft]').dataset.draft);
  if (!d) return;
  // Chosen by the user: no longer the map's default (decision 6).
  d[sel.dataset.field] = sel.value; d.defaulted = false;
  keepDrafts(); renderTraced();
}
