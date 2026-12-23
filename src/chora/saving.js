// Saving the dataset with the drawings added: the contributor, the save and what is said of it, and the file handed to the page.
import { CHORA_TRACE, choraDrawingNote, choraProblemText, choraSavedFormat, CHORA_TEXT, choraSaveText, formatName, fmtBytes, CHORA_HANDOVER, choraSaveProgress } from '../engine/words.js';
import { newGeometryAttestation } from '../engine/chora/draw.js';
import { esc } from './card.js';
import * as contributors from './contributor.js';
import { CARD_SAID, ADOPT_SAID as CHORA_ADOPT_PAGE } from '../engine/plain-panels.js';
import * as permissions from '../lib/permissions.js';
import * as tracing from '../engine/chora/trace.js';
import { draftAttestations, consultedParts } from '../engine/chora/adopt.js';
import * as traced from './traced.js';
// The tools' own version, for the notes of a shape traced with assistance.
import { version as toolsVersion } from '../../package.json';
import { $, chora, n, state, host, mapApi } from './shared.js';
import { request } from './engine.js';
import { fail } from './problems.js';
import { dataset, looking, files, open } from './dataset.js';
import { selectPlace } from './places.js';
import { renderCard } from './place-card.js';
import { keepDrafts, showDrafts, visibleDrafts } from './drawing.js';
import { settingsOf, renderTrace, keepTracings } from './tracing.js';
import { renderTraced } from './naming.js';
import { storageCheck, forgetSaved, outputFile, saveFile, keepSaved, forgetOtherSaved } from './storage.js';

// ---- Saving --------------------------------------------------------------------------------------
export function showSaving() {
  if (!dataset) return;
  $('saving').hidden = looking() && !chora.drafts.length && !$('save-result').childNodes.length;
  const own = chora.drafts.filter((d) => d.kind !== 'feature');
  const places = new Set(own.map((d) => d.placeId)).size;
  const adoptions = own.filter((d) => d.kind === 'adoption').length, drawings = own.length - adoptions;
  // The places traced from a map into a new dataset: one for each named, its parts counted with it.
  const tracedPlaces = new Set(chora.drafts.filter((d) => d.kind === 'feature').map((d) => d.placeId || d.id)).size;
  const what = [drawings ? `${n(drawings)} drawing${drawings === 1 ? '' : 's'} of ${n(places)} place${places === 1 ? '' : 's'}` : '', adoptions ? `${n(adoptions)} location${adoptions === 1 ? '' : 's'} adopted from a gazetteer` : '',
    tracedPlaces ? CHORA_TRACE.placesTraced(tracedPlaces) : ''].filter(Boolean).join(' and ');
  $('pending-total').textContent = chora.drafts.length
    ? `${what}, not yet saved. ${permissions.keepWorkingData() ? 'They are kept in this browser until you save.' : 'Save them before you leave: you chose not to keep working data between visits.'}`
    : chora.traceKey ? 'Nothing traced yet. Draw on the map, and name what you draw.' : 'Nothing drawn yet. Choose a place, and draw on the map.';
  $('save').disabled = !chora.drafts.length;
  const c = contributors.load();
  const line = $('contributor-line');
  line.hidden = !c;
  if (c) line.innerHTML = `Saving as <strong>${esc(c.name)}</strong>${c.orcid ? ` (<a href="${esc(c.orcid)}" rel="noopener noreferrer">${esc(c.orcid.replace('https://orcid.org/', ''))}</a>)` : ''} — <a href="#" id="chora-c-change">change</a> / <a href="#" id="chora-c-forget">forget me</a>`;
}
export function savingClicked(e) {
  if (e.target.id === 'chora-c-change') { e.preventDefault(); askContributor(); }
  if (e.target.id === 'chora-c-forget') { e.preventDefault(); contributors.forget(); showSaving(); }
}
function askContributor() {
  const c = contributors.load() || {};
  $('c-name').value = c.name || ''; $('c-orcid').value = c.orcid ? c.orcid.replace('https://orcid.org/', '') : '';
  $('c-error').hidden = true;
  $('c-who').textContent = CARD_SAID.who;   // in the words of the page as it now is
  $('contributor-form').hidden = false; $('contributor-line').hidden = true;
  $('c-name').focus();
}
let saveAfterAsking = false;
// "Make a map" asks the same form before the first download (the map's author is the contributor): it waits here.
let contributorWaiter = null;
export function contributorFor() {
  return new Promise((resolve) => {
    contributorWaiter?.(null);
    contributorWaiter = resolve;
    $('saving').hidden = false; askContributor();
    $('contributor-form').scrollIntoView({ block: 'nearest' });
  });
}
export function contributorGiven(e) {
  e.preventDefault();
  const c = contributors.fromForm($('c-name').value, $('c-orcid').value);
  if (c.error) { $('c-error').textContent = c.error; $('c-error').hidden = false; return; }
  contributors.remember(c);
  $('contributor-form').hidden = true;
  showSaving();
  if (contributorWaiter) { const w = contributorWaiter; contributorWaiter = null; w(c); }
  if (saveAfterAsking) { saveAfterAsking = false; saveDataset(); }
}
export const contributorCancelled = () => { saveAfterAsking = false; $('contributor-form').hidden = true; showSaving(); if (contributorWaiter) { const w = contributorWaiter; contributorWaiter = null; w(null); } };
export function saveClicked() {
  if (!contributors.load()) { saveAfterAsking = true; askContributor(); return; }
  saveDataset();
}

async function saveDataset() {
  const contributor = contributors.load();
  let additions, newPlaces = [];
  try {
    // The features traced from a map into a new dataset: a new place for each named (traced.js), none unnamed.
    if (chora.drafts.some((d) => d.kind === 'feature')) {
      const np = traced.newPlacesOf(chora.drafts, { settingsOf, contributor, version: toolsVersion });
      if (np.unnamed.length) throw new Error(CHORA_TRACE.unnamedRefused(np.unnamed.length));
      newPlaces = np.newPlaces;
    }
    // A traced drawing cites the map and its georeference, and says so in its notes (trace.js).
    // An adoption gives its two attestations (one when the place was already linked), made now that the contributor is known.
    additions = chora.drafts.filter((d) => d.kind !== 'feature').flatMap((d) => {
      if (d.kind === 'adoption') {
        const r = draftAttestations(d, contributor);
        if (r.refused) throw new Error(`${CHORA_ADOPT_PAGE.pendingItem(d.candidate.name || d.candidate.id)}: ${r.refused.reason}`);
        return r.attestations.map((attestation) => ({ placeId: d.placeId, attestation }));
      }
      const drawn = { notes: choraDrawingNote({ basemap: d.basemap, zoom: d.zoom }) };
      return [{ placeId: d.placeId, attestation: newGeometryAttestation({
        geojson: d.geojson, role: d.role || undefined, precision: d.precision || undefined, contributor, created: d.drawnAt,
        ...(d.trace ? tracing.tracedParts(d.trace, { zoom: d.zoom, role: d.role, geometry: d.geojson, version: toolsVersion })
          : d.assistedUncited ? tracing.uncitedParts(d.assistedUncited, { zoom: d.zoom, geometry: d.geojson, version: toolsVersion })
          : d.consulted ? consultedParts(d.consulted, drawn.notes)
          : drawn) }) }];
    });
  } catch (e) { $('save-result').innerHTML = `<p class="warn">${esc(e.message)}</p>`; return; }
  const savedIds = new Set(chora.drafts.map((d) => d.id));
  $('save').disabled = true;
  $('save-result').innerHTML = ''; chora.offered = null;
  state.phase = 'saving'; state.saveProgress = [];
  Object.assign($('save-progress'), { hidden: false, textContent: 'Saving…' });
  await storageCheck('save', $('save-storage-warning'));
  let r;
  try { r = await request({ cmd: 'chora-save', files, additions, ...(newPlaces.length ? { newPlaces } : {}), contributor }, 'done'); } catch (e) { $('save').disabled = false; $('save-progress').hidden = true; return fail(e.message); }
  $('save').disabled = false;
  $('save-progress').hidden = true;
  $('phase').textContent = '';
  const added = r.report?.counts?.['attestations added'] ?? r.mneme?.report?.counts?.added ?? null;
  const passed = !!r.mneme?.passed;
  const out = (r.outputs || [])[0];
  const problems = (r.report?.items || []).filter((i) => i.severity === 'error');
  // The verdict in the words the command line uses too (src/engine/words.js), and on failure, why.
  const reasons = [...(r.mneme?.reasons || []), ...problems.map(choraProblemText)];
  // What the file is, and on a save that passes, what the writing of it reported: for a dataset that
  // was not place-centric PLATO JSON, what its conversion could not carry over, which Mneme, reading
  // the same input the same way, cannot see.
  const saving = choraSavedFormat(dataset.input);
  const converted = dataset.input?.format !== saving.target || dataset.input?.profile !== 'place-centric';
  const notes = (r.report?.items || []).filter((i) => i.severity !== 'error');
  const item = (i) => `<li>${esc(CHORA_TEXT[i.kind] || i.message)}${i.count > 1 ? ` (${n(i.count)})` : ''}${i.examples?.length ? ` <span class="muted">${esc(i.examples.slice(0, 3).join('; '))}</span>` : ''}</li>`;
  $('save-result').innerHTML = `<p class="${passed ? 'good' : 'warn'}">${esc(choraSaveText(r))}</p>`
    + (passed ? `<p>${converted ? `The dataset is ${esc(formatName(dataset.input))}: the saved file is a conversion of it to ${saving.words} (written place by place), with the drawings added.` : `The saved file is ${saving.words}, as the dataset is, with the drawings added.`}</p>`
      // Problems the writing found (a place the schema refuses, say) are shown even when the version
      // check passes: Mneme compares the attestations, and says nothing of them.
      + (problems.length ? `<p class="warn">${converted ? 'The conversion' : 'Writing it'} found problems in the dataset, which the saved file has too:</p><ul class="notes problems">${problems.map(item).join('')}</ul>` : '')
      + (notes.length ? `<p>${converted ? 'The conversion' : 'Writing it'} reported:</p><ul class="notes">${notes.map(item).join('')}</ul>` : '')
      : reasons.map((x) => `<p class="warn">${esc(x)}</p>`).join(''));
  if (passed && out) {
    // The file offered, and, once it has gone as a download, the way to let its drawings go: together,
    // so that both are withdrawn when the drawings change.
    const box = document.createElement('p'), b = document.createElement('button'); b.className = 'primary';
    b.textContent = `Save ${out.name} (${fmtBytes(out.size)})`;
    // The drawings in that file need not be kept here once it is on the user's disk; any others still are.
    const letGo = async (said) => {
      chora.offered = null; box.remove();
      const rest = chora.drafts.filter((d) => !savedIds.has(d.id));
      // The file the page has chosen (handed to it, and still chosen there) is Chora's dataset from now: what
      // is drawn next is added to it, and saved from it, the drawings let go here being in it.
      const mine = out.file && out.file === chora.handed && host.files?.().includes(chora.handed);
      if (mine) {
        await rebase(chora.handed, rest);
        $('save-result').insertAdjacentHTML('beforeend', `<p>${said} ${esc(chora.handed.name)} is open here now: what is drawn next is added to it.</p>`);
        return;
      }
      // The file is on the user's disk: one who keeps no working data has no copy of it left here.
      if (!permissions.keepWorkingData()) {
        navigator.storage.getDirectory().then((r) => r.getDirectoryHandle('chora-outputs')).then((d) => d.removeEntry(out.name)).catch(() => {});
        if (out.file) forgetSaved(out.file);
      }
      chora.drafts = rest; keepDrafts(); showDrafts(visibleDrafts()); if (chora.view) renderCard(); renderTraced(); renderTrace();
      $('save-result').insertAdjacentHTML('beforeend', `<p>${said} To add more, open ${esc(out.name)}.</p>`);
    };
    b.onclick = async () => {
      let done, file;
      try { file = out.file || await outputFile(out.name); done = await saveFile(file, out.name); } catch (e) {
        chora.offered = null; box.remove();
        $('save-result').insertAdjacentHTML('beforeend', `<p class="warn">${esc(out.name)} is no longer there to save (${esc(e.message)}): save again.</p>`);
        return;
      }
      if (done === true) letGo('Saved.');
      else if (done === 'download' && !box.querySelector('[data-clear]')) {
        // A download cannot be seen to finish: the drawings are kept, and the file still offered,
        // until the user says the file is on their disk.
        const c = document.createElement('button'); c.type = 'button'; c.dataset.clear = '';
        c.textContent = 'The download is complete: let these drawings go';
        c.onclick = () => letGo('The drawings in that file are no longer kept here.');
        box.append(' ', c, Object.assign(document.createElement('span'), { className: 'muted', textContent: ' If the download did not complete, save again.' }));
      }
    };
    box.appendChild(b);
    $('save-result').appendChild(box);
    chora.offered = box;
  }
  state.lastSave = { passed, added, outputs: r.outputs || [], mneme: r.mneme || null, report: r.report || null, converted };
  // The save tells the page whether it was a tracing's (places traced, from a map): only such a save does a workflow's step "trace".
  if (passed && out) await handOver(out, { traced: !!chora.traceKey && newPlaces.length > 0 });
  state.phase = 'saved';
}
/**
 * The dataset a save wrote is the page's from now: handed to it (host.saved, which chooses it in step 1),
 * from the file on the origin private file system, and what the page did with it said under the save.
 * While it does (a large file is read through, to know it by its SHA-256), the page says so.
 */
async function handOver(out, how = {}) {
  if (!host.saved) return;
  let file;
  try { file = await keepSaved(out.name); } catch { return; }
  out.file = chora.handed = file;
  const busy = Object.assign(document.createElement('p'), { className: 'muted', id: 'chora-handing', textContent: CHORA_HANDOVER.busy });
  busy.setAttribute('role', 'status');
  $('save-result').append(busy);
  state.handingOver = { said: busy.textContent };
  let said = null;
  try { said = await host.saved(file, files, how); } catch (e) { said = CHORA_HANDOVER.failed(e.message); } finally { busy.remove(); }
  forgetOtherSaved();
  if (said) $('save-result').append(Object.assign(document.createElement('p'), { className: 'note', id: 'chora-handed', textContent: said }));
  state.handedOver = { name: file.name, size: file.size, said };
}
// A save's steps, shown under its button, and kept for tests, one entry for each step and phase.
export function saveProgress(p) {
  const text = choraSaveProgress(p);
  $('save-progress').textContent = text;
  const key = [p.save, p.version || '', p.again ? 'again' : '', p.phase || ''].join('|');
  const list = (state.saveProgress ||= []);
  if (list.at(-1)?.key === key) list[list.length - 1].text = text; else if (list.length < 100) list.push({ key, text });
}

/**
 * The file a save wrote, handed to the page and still chosen there, opened as Chora's dataset once the
 * drawings it holds are let go (its "Save" done): the next save builds on it, so that it holds what was
 * saved before too. The drawings made since the save are carried over; the place and the view stay.
 */
async function rebase(file, rest) {
  const m = mapApi.map, camera = { center: m.getCenter().toArray(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() };
  const place = state.placeId, last = state.lastSave, given = state.handedOver, key = chora.traceKey;
  chora.drafts = []; keepDrafts();   // the old dataset's: those saved are in the file, the rest go with it
  // Traced from a map: the file saved is traced from it from now, and the dataset made from the map is not needed again.
  if (key && chora.tracings.seeds[key]) { delete chora.tracings.seeds[key]; keepTracings(); }
  await open([file], { traceKey: key });
  chora.handed = file;
  if (rest.length) { chora.drafts = [...chora.drafts, ...rest]; keepDrafts(); showDrafts(visibleDrafts()); renderTraced(); }
  Object.assign(state, { lastSave: last, handedOver: given, rebased: file.name });
  if (place && dataset) await selectPlace(place);
  m.jumpTo(camera);
}
