// Krisis: the gazetteer lookup: its panel, what would be sent, the lookup run and carried on.
import { LOOKUP_WORDS, SCOPE_WORDS } from '../engine/words.js';
import { LOOKUP_SAID as LW } from '../engine/plain-review.js';
import { readable } from '../engine/input.js';
import { serialiseWork, candidatesOf } from '../engine/krisis/work.js';
import * as permissions from '../lib/permissions.js';
import { createLookup, WHG_ENDPOINT, isWhg, whgLang } from '../engine/gazetteer/index.js';
import { languageCombobox } from '../krisis/lang-combobox.js';
import { giveToken, noteInput } from '../lib/token-field.js';
import { runLookup, planLookup, serviceOf, iriFromTemplate, iriVia, manifestSettings, newWork, defaultChoice, PLACE_CHOICES, WHG_REQUESTS_A_DAY } from '../engine/krisis/lookup.js';
import { LOOKUP_SENT, ALLOW_WHG } from '../engine/plain.js';
import { lookupSends, lookUpButton, PLAIN_WHICH } from '../engine/plain-steps.js';
import { $, page, table, review, escapeHtml, isPlain } from './shared.js';
import { worker, buttons } from './run.js';
import { files, input } from './files.js';
import { mappingText, columnOptions, isTable } from './columns.js';
import { LOOKUP_STEPS } from './tools.js';
import { foldParts } from './plain-folds.js';
import { scopeUi, methodos, workflowStep } from './methodos-host.js';
import { workName, reviewer, matchOptions, beginReview } from './review.js';
import { render } from './review-place.js';
import { reorder } from './review-bulk.js';
import { manifests, token, gazetteerFetch, whgLookup, mayLookUp, needsLine, showTokenBox, focusToken, reviewWork, shortName, scrub, lookupSay, lookupFailed, anyAnswer, lookupState, refusedAt } from './lookup-service.js';
import { hasRegions, showRegionOffer, drawRegions } from './regions.js';
import { label, whenReleased } from '../lib/press.js';

// Krisis: gazetteer lookup (online, optional). The places of the dataset are looked up in WHG, or
// another reconciliation service, and what is found is added to the review on screen (or begins one).
// It runs HERE, on the page's thread, never in the worker (which is not under the page's policy), so
// that every request goes through the permissions module, and the token (permissions.token, its one
// keeper; the page holds no copy) goes nowhere but the Authorization header of a request to WHG: not
// into window.__plato, a work file, an address, the console or the words of an error. The page hands
// it to the shared WHG lookup when it changes (setToken; Forget calls clearToken), and never passes it
// anywhere else. The answers are merged into the work object after each batch, so "Save the review"
// works at any moment.
// Send is offered only once the service's permission ('gazetteer', 'whg' or its site) is allowed;
// until then the module's one line ("Needs permission: …", which opens the Permissions panel) is shown
// in its place, and the preview of what would be sent is still shown. A request the module refuses
// stops the lookup (permittedFetch aborts it with the PermissionError, runLookup words it).
export let gathered = null, placesWaiting = null, afterStop = null;

// The places of the dataset, with the links it states, read by the worker (gather()); once per choice of files.
export function gatherPlaces() {
  const base = $('base').value.trim() || undefined;
  // A table of places is read by the matching of its columns chosen, as Match reads it.
  // With the levels of its "within" columns (Krisis: region review), as Match sends them.
  const cols = isTable(input) && table.columns ? columnOptions() : undefined, colsText = cols ? mappingText(cols) : undefined;
  if (gathered && gathered.files === files && gathered.base === base && gathered.cols === colsText) return Promise.resolve(gathered);
  if (placesWaiting) return placesWaiting.promise;
  if (page.busy || !readable(input)) return Promise.resolve(null);
  page.busy = true; buttons(true);
  lookupSay(LW.reading);
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  placesWaiting = { promise, resolve, files, base, cols: colsText };
  worker.postMessage({ cmd: 'places', subjects: files, options: { base, ...(cols ? { columns: cols } : {}) } });
  return promise;
}
export function onPlaces(data) {
  const w = placesWaiting; placesWaiting = null;
  page.busy = false; buttons(!!page.looking);   // a lookup running keeps them disabled
  if (!page.looking && hasRegions() && !$('review').hidden && $('regions-level').querySelector('button:disabled')) drawRegions();   // (a review opened again while the places were being read was drawn with its buttons off)
  gathered = { files: w.files, base: w.base, cols: w.cols, subjects: data.subjects || null, places: data.places || null, regions: data.regions || [],
    unaddressed: data.places ? data.report?.counts?.unaddressed || 0 : 0 };   // the places with no id, which no lookup can take (S2, robust-R-07)
  lookupSay('');
  w.resolve(gathered);
}

/** The service chosen: WHG's, or another's by its address (and a template for its candidates' addresses). */
export function lookupService() {
  // The dataset's language is WHG's alone: one that is not a code refuses the lookup, as the command line's --lang does.
  if (document.querySelector('input[name="lookup-service"]:checked')?.value !== 'other') { const bad = langProblem(); return bad ? { problem: bad } : { service: serviceOf(WHG_ENDPOINT), whg: true }; }
  const endpoint = $('lookup-endpoint').value.trim();
  let service;
  try { if (!/^https:\/\//i.test(endpoint)) throw new Error(); service = serviceOf(endpoint); } catch { return { problem: LW.badEndpoint }; }
  if (isWhg(endpoint)) { const bad = langProblem(); return bad ? { problem: bad } : { service: serviceOf(WHG_ENDPOINT), whg: true }; }
  const t = $('lookup-iri').value.trim();
  if (t) { try { iriFromTemplate(t); } catch { return { problem: LW.badTemplate }; } }
  return { service, whg: false, template: t || null };
}
export function lookupOptions(extra = {}) {
  const km = parseFloat($('lookup-near-km').value), apart = parseFloat($('lookup-disagree-km').value);
  return { places: $('lookup-places').value, allNames: $('lookup-all-names').checked, variants: $('lookup-variants').checked, countries: $('lookup-countries').checked,
    ...(apart > 0 ? { disagreeKm: apart } : {}),
    nearKm: $('lookup-near').checked && km > 0 ? km : null, maxDistanceKm: matchOptions().maxDistanceKm, lang: lookupLang(), scope: scopeUi?.current() ?? null, ...extra };
}
/** The dataset's language, as typed in the lookup panel, or null: the lookup sends WHG its code (whg.js whgLang). */
export function lookupLang() {
  const v = $('lookup-lang').value.trim();
  return v && whgLang(v) ? v : null;
}
/** The words refusing the dataset's language when it is typed and is not a code WHG can be sent, or null. */
export function langProblem() {
  const v = $('lookup-lang').value.trim();
  return v && !whgLang(v) ? LW.badLang(v) : null;
}
/** Put text into el, the example codes it names (en, la, ang) shown as code, as in the field's label. */
function withCodes(el, text) {
  // Only the words' own phrase, the last in the text (a typed value, quoted before it, is never chipped, even if it holds the phrase).
  const t = String(text), at = t.lastIndexOf(LW.langExamplesText);
  if (at < 0) return el.replaceChildren(t);
  const chip = (code) => { const c = document.createElement('code'); c.className = 'code-chip'; c.textContent = code; return c; };
  const [a, b, c] = LW.langExamples;
  el.replaceChildren(t.slice(0, at), chip(a), ', ', chip(b), ' or ', chip(c), t.slice(at + LW.langExamplesText.length));
}
/**
 * Say beside the field, as it is typed, whether the dataset's language can be sent; not while the
 * typeahead offers languages for what is typed (a name being typed to find its code is not yet wrong),
 * but once it offers none, and when the field is left.
 */
export function showLangProblem() {
  const bad = langProblem(), el = $('lookup-lang-problem'), finding = $('lookup-lang').getAttribute('aria-expanded') === 'true';
  withCodes(el, bad && !finding ? bad : ''); el.hidden = !bad || finding;
  $('lookup-lang').setAttribute('aria-invalid', bad ? 'true' : 'false');
}
/**
 * The places a lookup would take and what it would send, planned by runLookup()'s own planLookup, in
 * requests of the size of the lookup that would send them: WHG's shared one (whose size is the first
 * caller's, Chora's perhaps), or for another service the module's default, as lookUp() makes it.
 */
export function planFor(svc, opts, places) {
  return planLookup({ lookup: svc.whg ? whgLookup() : null, work: reviewWork(), places,
    options: { ...opts, service: svc.service, type: svc.whg ? undefined : manifests.get(svc.service.endpoint)?.type || undefined } });
}

// Scope's types (each with its narrower ones) can be hundreds of ids: a query shows them as "[241 AAT ids]",
// and the ids themselves are listed once below the queries, folded (what is sent is unchanged).
const shortTypes = (q) => (Array.isArray(q.types) && q.types.length > 3 ? { ...q, types: SCOPE_WORDS.typesElided(q.types.length) } : q);
function typesSent(first) {
  const lists = [...new Set(first.filter((q) => Array.isArray(q.types) && q.types.length > 3).map((q) => q.types.join(' ')))];
  return lists.map((l) => { const ids = l.split(' '); return `<details class="lookup-types"><summary>${escapeHtml(SCOPE_WORDS.typesSent(ids.length))}</summary><code>${escapeHtml(ids.join(', '))}</code></details>`; }).join('');
}
// The choice of places: after a match, those it found nothing for; once a lookup has run, those not answered.
export function fillChoices() {
  const sel = $('lookup-places'), want = defaultChoice(reviewWork()), words = isPlain() ? PLAIN_WHICH : LOOKUP_WORDS.choices;
  sel.innerHTML = PLACE_CHOICES.map((k) => `<option value="${k}"${k === want ? ' selected' : ''}>${escapeHtml(words[k])}</option>`).join('');
  foldParts(isPlain());
}
/** The preview: places, queries, requests, the share of WHG's allowance, and the first queries exactly as sent. */
// Each refresh is numbered: one overtaken while it waited for the places draws nothing, so an older
// preview (made before the dataset's language was refused, say) never covers a newer one.
let previewRun = 0;
const existingReview = () => !!reviewWork() && !$('review').hidden;
/**
 * In a scholar-facing workflow, a lookup whose gazetteer is not yet allowed has one button, under the step's title: to allow
 * it (or, set to Never, to open Permissions, where that was said; or, allowed but not yet in this load's policy, to load the
 * page again), with what allowing it does. Elsewhere the module's one line stands (needsLine).
 */
function allowShown(svc) {
  const card = $('lookup-allow-card'), on = isPlain() && !!LOOKUP_STEPS[workflowStep?.op] && !svc.problem && !mayLookUp(svc) && !!svc.whg;
  card.hidden = !on;
  if (!on) return;
  const st = permissions.state('gazetteer', 'whg'), w = ALLOW_WHG[st === 'never' ? 'never' : st === 'allowed' ? 'reload' : 'allow'];
  label($('lookup-allow'), w.button); $('lookup-allow-why').textContent = w.why(permissions.keepWorkingData());
  // Allowed by this click and no other, in the one place the page records it (the host's allowWhg, methodos-host.js).
  $('lookup-allow').onclick = () => (st === 'never' ? permissions.open({ focus: permissions.keyOf('gazetteer', 'whg') }) : methodos.allowWhgHere(st !== 'allowed'));
  methodos?.onePrimary?.();
}
export const refreshPreview = () => whenReleased(drawPreview);   // (never while a button is held: Send would be disabled under the pointer)
async function drawPreview() {
  const box = $('lookup-preview'), send = $('lookup-send'), run = ++previewRun;
  if (!$('lookup').open) return;
  const svc = lookupService();
  send.disabled = true;
  // Send is offered once the permission allows it; until then, the module's one line in its place.
  needsLine($('lookup-permission'), svc);
  // (In a scholar-facing workflow one button is offered: not Send beside the one that looks up the rest, nor before the regions are settled, nor beside theirs.)
  allowShown(svc);
  send.hidden = !mayLookUp(svc) || (isPlain() && (!$('lookup-resume').hidden || workflowStep?.op === 'lookup.levels' || (hasRegions() && !$('review').hidden)));
  methodos?.onePrimary?.();
  if (svc.problem) { const w = document.createElement('p'); w.className = 'warn'; withCodes(w, svc.problem); box.replaceChildren(w); $('lookup-expert-sent').replaceChildren(); return; }
  if (!readable(input) && !reviewWork()) { box.innerHTML = `<p>${escapeHtml(LW.noDataset)}</p>`; $('lookup-expert-sent').replaceChildren(); return; }
  const g = await gatherPlaces();
  if (run !== previewRun) return;
  const places = g?.places ?? null;
  if (!places && !reviewWork()) { box.innerHTML = `<p class="warn">${escapeHtml(page.busy ? LW.busy : LW.placesNotRead)}</p>`; return; }
  showRegionOffer(g);   // Krisis: region review
  const planned = planFor(svc, lookupOptions(), places), p = planned.preview;
  const lines = LOOKUP_WORDS.preview(p);
  // In a scholar-facing workflow the queries are in the lookup's fold, under a line of its own.
  const folded = isPlain();
  if (svc.whg) lines.splice(1, 0, LW.share(p.requests, WHG_REQUESTS_A_DAY));
  if (!places) lines.push(LOOKUP_WORDS.linksUnknown);
  // Places the table gave no id are not among `places`: said, with how many, and what to do, where the lookup shows it.
  const noIds = places ? g?.unaddressed || 0 : 0;
  if (noIds && places.length) lines.push(LOOKUP_WORDS.someNoIds(noIds));
  const nothing = noIds && !places.length ? LOOKUP_WORDS.allNoIds(noIds) : LOOKUP_WORDS.noPlaces;
  // The dataset's language, where the preview names it, is shown as code.
  const said = lines.map(escapeHtml).join(' '), at = p.lang ? ` sent as ${escapeHtml(p.lang)}, ` : null;
  // The queries exactly as sent: under the preview's words; in a scholar-facing workflow, in the lookup's fold (plainWords), under a line that says what they are.
  const queries = p.first.length ? `<ol class="lookup-queries">${p.first.map((q) => `<li><code>${escapeHtml(JSON.stringify(shortTypes(q)))}</code></li>`).join('')}</ol>` + typesSent(p.first) : '';
  box.innerHTML = `<p>${at ? said.replace(at, ` sent as <code class="code-chip">${escapeHtml(p.lang)}</code>, `) : said}</p>`
    + (p.first.length ? (folded ? '' : queries) : `<p${nothing === LOOKUP_WORDS.noPlaces ? '' : ' class="warn" id="lookup-no-ids"'}>${escapeHtml(nothing)}</p>`);
  $('lookup-expert-sent').innerHTML = folded && queries ? `<p class="lookup-sent">${escapeHtml(LOOKUP_SENT)}</p>${queries}` : '';
  label(send, LW.send(p.queries, shortName(svc.service)));
  // In a scholar-facing workflow: what leaves the computer said whole and once, beside the button; the rest folded (plain-steps.js, lookupSends).
  if (folded && p.queries) {
    const keys = [...new Set(planned.queries.flatMap((q) => Object.keys(q.params || {})))];
    const w = lookupSends(p, { keys, whg: !!svc.whg, name: shortName(svc.service), perDay: svc.whg ? WHG_REQUESTS_A_DAY : null, within: hasRegions() && workflowStep?.op === 'lookup' }), para = (t) => (t ? `<p>${escapeHtml(t)}</p>` : '');
    box.innerHTML = `<p class="lookup-sends">${escapeHtml(w.sent)}</p>${para([w.wait, w.cost].filter(Boolean).join(' '))}${para([...w.notes, noIds ? LOOKUP_WORDS.someNoIds(noIds) : ''].filter(Boolean).join(' '))}`
      + `<details class="lookup-more"><summary>Details</summary><ul>${w.details.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></details>`;
    label(send, lookUpButton(p.places, shortName(svc.service)));
  }
  send.disabled = !p.queries || !!page.looking;
  // Gone back to with its answers kept: with nothing left to ask, the way on is "Go on to your suggestions", not a Send of nothing.
  if (isPlain() && !p.queries && existingReview()) { send.hidden = true; methodos?.onePrimary?.(); }
  // `scope`: the keys of the Scope this preview was drawn with, so that a check can wait for the preview of the Scope in force (it is drawn again, asynchronously, after each change).
  lookupState({ preview: { places: p.places, queries: p.queries, requests: p.requests, first: p.first, scope: p.scope?.keys ?? [], noIds } });
}

/**
 * Look places up. With nothing given, as the panel says; `only` (IRIs) for one place from the review
 * screen, with `query` the name to send instead of its label, or `allNames` to send its other names.
 */
export async function lookUp({ only = null, query = null, allNames, variants, which, unscoped = false } = {}) {
  if (page.looking) return;
  if ($('whg-token').value.trim()) commitToken();
  const svc = lookupService();
  if (svc.problem) { $('lookup').open = true; return lookupSay(svc.problem, true); }
  // Not allowed (not decided, or Never): nothing is sent; the panel shows the one line, whose button opens Permissions.
  if (!mayLookUp(svc)) {
    // Methodos: a workflow at its lookup waits for the permission, and says so.
    if (!only) { methodos.began({ op: 'lookup', files }); methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' }); }
    $('lookup').open = true; lookupSay('');
    needsLine($('lookup-permission'), svc); allowShown(svc);
    ($('lookup-allow-card').hidden ? $('lookup-permission').querySelector('button') : $('lookup-allow'))?.focus();
    return;
  }
  if (svc.whg && !token.get()) { lookupSay(LW.needToken, true); focusToken(); return; }
  const g = await gatherPlaces();
  const places = g?.places ?? null;
  const existing = reviewWork();
  if (!existing && !g?.subjects) return lookupSay(readable(input) ? LW.placesNotRead : LW.noDataset, true);
  // A name typed for one place is sent instead of its label, and what it finds is added beside the place's candidates (runLookup's query).
  // "Look it up again without Scope" (one place, asked for by the user, never done by itself): nothing of the Scope is sent.
  const opts = lookupOptions({ ...(which ? { places: which } : {}), ...(only ? { places: 'all', only } : {}), ...(allNames !== undefined ? { allNames } : {}), ...(variants !== undefined ? { variants } : {}), ...(only && query ? { query } : {}), ...(only && unscoped ? { scope: null } : {}) });
  let lookup;
  // Another service's candidates' addresses: by the template given, else by its manifest's view.url (read below).
  const template = { template: svc.template ?? null };
  try {
    // WHG's is the shared lookup, which already has the token (passToken); another service is sent none.
    lookup = svc.whg ? whgLookup() : createLookup({ endpoint: svc.service.endpoint, token: null, shared: false, iri: iriVia(template), fetch: gazetteerFetch });
  } catch (e) { return lookupSay(scrub(e.message), true); }
  const w = existing || newWork(g.subjects, { reviewer: reviewer() });
  // Krisis: region review. A plain lookup seeds no regions: they are seeded when the region review is begun
  // (startRegions), so a place looked up here is never shown waiting for regions it was not looked up within.
  const name = existing ? workName : `${(files[0]?.name || 'review').replace(/\.gz$/i, '').replace(/\.[^.]+$/, '')}.krisis.json`;
  const before = new Set(w.candidates.map((c) => c.id));
  const service = shortName(svc.service);
  page.looking = new AbortController();
  afterStop = null;
  if (!only) methodos.began({ op: 'lookup', files });   // Methodos: a whole lookup is the lookup step's run; one place's is not
  $('lookup-send').disabled = true; $('lookup-stop').hidden = false; $('lookup-resume').hidden = true;
  buttons(true);   // as while the worker runs: Match, Check, Resume and the rest would take the review away under the lookup
  lookupSay(LW.sending(service));
  lookupState({ running: true, done: 0, total: null, stopped: null, summary: null, single: !!only });
  const show = () => {
    if (isPlain() && !only && !existing && !anyAnswer(w)) return;   // nothing answered: there is nothing to review, and no review is opened
    review.bulkPlan = review.tallied = null; if (review.work !== w || $('review').hidden) beginReview(w, name, { focus: false }); else { reorder(); render(false); }
  };
  let result = null, fault = false, settings = null;
  if (!svc.whg) {
    // Its type, and its address template unless one was given, from its manifest (asked for without a token).
    try { settings = await manifestSettings(lookup, { signal: page.looking.signal }); } catch { settings = null; }
    if (settings?.read) manifests.set(svc.service.endpoint, settings);
    if (settings?.template && !template.template) template.template = settings.template;
  }
  try {
    result = await runLookup({ lookup, work: w, places, options: { ...opts, service: svc.service, ...(settings?.type ? { type: settings.type } : {}) }, signal: page.looking.signal,
      onBatch: ({ done, total }) => { lookupSay(LW.progress({ done, total }, service)); lookupState({ done, total }); show(); } });
  } catch (e) {
    fault = true;
    console.error('Krisis lookup:', scrub(e?.stack || e?.message || e));
  } finally {
    page.looking = null;
    $('lookup-stop').hidden = true;
    buttons(page.busy);
  }
  if (isPlain() && only && variants && !query && result && !result.stopped) { const has = new Set(w.candidates.map((c) => c.candidate_source)); review.searchedAgain = { asked: only.length, found: only.filter((iri) => has.has(iri)) }; }
  show();
  const stopped = fault ? { kind: 'fault', message: null } : result.stopped;
  const failed = stopped && isPlain() ? LOOKUP_WORDS.failure(stopped, result?.record.counts, service, refusedAt(stopped)) : null;
  // Methodos: the lookup's work, as a file, is the step's result; stopped part-way, it is what the step had done.
  if (!only) {
    const made = new File([serialiseWork(w)], name, { type: 'application/json' });
    const partial = failed && !anyAnswer(w) ? undefined : made;   // (nothing answered: nothing done to begin from)
    if (!stopped) methodos.ended({ op: 'lookup', work: made, report: { errors: 0, items: [] } });
    else if (stopped.kind === 'stopped') methodos.ended({ op: 'lookup', cancelled: true, partial });
    else if (stopped.kind === 'permission') methodos.ended({ op: 'lookup', waiting: 'the gazetteer to be allowed in the Permissions panel; then look the places up again.' });
    else methodos.ended({ op: 'lookup', error: failed?.head || LOOKUP_WORDS.stopped(stopped), partial });
  }
  const said = [];
  if (settings && !settings.read) said.push(LOOKUP_WORDS.noManifest);
  if (result) { const sum = LOOKUP_WORDS.summary(result.record.counts, svc.service.title); said.push(sum.problems, sum.counted); }
  // A stop's message is the gazetteer module's, which it has cleaned of the token.
  if (stopped) said.push(LOOKUP_WORDS.stopped(stopped), LW.kept);
  if (failed) lookupFailed(failed); else lookupSay(said.join(' '), !!stopped);
  lookupState({ running: false, stopped: stopped?.kind || null, summary: failed ? `${failed.head} ${failed.rest}` : said.join(' '), counts: result?.record.counts || null });
  fillChoices();
  // One button to go on with: the places not answered, where some were; else Send, as it was.
  if (stopped && stopped.kind !== 'fault' && !(failed && !anyAnswer(w))) await offerResume(svc);
  await refreshPreview();
  if (stopped?.kind === 'auth') focusToken();   // a field in a closed panel cannot take the focus
  // After one place's lookup, the focus goes to the first new candidate, if any.
  if (only && review.order[review.cursor] && only.includes(review.order[review.cursor])) {
    const fresh = candidatesOf(review.work, review.order[review.cursor]).findIndex((c) => !before.has(c.id));
    if (fresh >= 0) { review.current = fresh; render(false); $('review-place').querySelector(`li.candidate[data-id="${CSS.escape(candidatesOf(review.work, review.order[review.cursor])[fresh].id)}"]`)?.focus(); }
  }
}
/**
 * After a stop: Resume takes the places not yet answered, with the same settings. It is shown only while
 * the permission allows a lookup (after a 'permission' stop, not until it is allowed again: called again
 * on every change of permission), so that it is never a button that does nothing.
 */
export async function offerResume(svc) {
  const g = await gatherPlaces();
  if (page.looking) return;   // Send pressed while the places were gathered: Resume stays hidden during the run
  const p = planFor(svc, lookupOptions({ places: 'pending' }), g?.places ?? null).preview;
  const b = $('lookup-resume');
  if (!p.queries) { b.hidden = true; return; }
  afterStop = true;
  label(b, isPlain() ? LOOKUP_WORDS.others(p.places) : LW.resume(p.queries)); b.hidden = !mayLookUp(svc);
}
/** Give what was typed in the token field (never what a browser filled in: token-field.js), for the tab. */
export function commitToken() { giveToken(token, $('whg-token')); }
export function wireLookup() {
  $('review-place').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-look]'); if (!b) return;
    const iri = review.order[review.cursor], look = b.dataset.look;
    if (look === 'find') { review.findFor = iri; review.basisFor = null; render(); }
    else if (look === 'cancel') { review.findFor = null; render(true); }
    else if (look === 'names') lookUp({ only: [iri], allNames: true });
    else if (look === 'again') lookUp({ only: [iri] });
    else if (look === 'unscoped') lookUp({ only: [iri], unscoped: true });
  });
  $('review-place').addEventListener('submit', (e) => {
    if (!e.target.matches('form.find-form')) return;
    e.preventDefault();
    const query = $('find-query').value.trim(), iri = review.order[review.cursor];
    if (!query) return $('find-query').focus();
    review.findFor = null;
    lookUp({ only: [iri], query });
  });
  $('lookup').addEventListener('toggle', () => { if ($('lookup').open) { fillChoices(); refreshPreview(); } });
  // One click for "places without a gazetteer link" (lookup.js 'nolink'); the preview then says how many.
  label($('lookup-only-unlinked'), LW.onlyUnlinked);
  $('lookup-only-unlinked').onclick = () => { $('lookup-places').value = 'nolink'; refreshPreview(); };
  $('lookup').addEventListener('change', (e) => {
    if (e.target.id === 'whg-token') return commitToken();
    // Another choice than the one that stopped: Send takes it, and "Look up the other …" goes.
    if (isPlain() && e.target.id !== 'whg-token') { afterStop = null; $('lookup-resume').hidden = true; }
    if (e.target.name === 'lookup-service') { document.querySelector('.lookup-other').hidden = e.target.value !== 'other'; review.tokenAsked = false; showTokenBox(); }
    refreshPreview();
  });
  $('lookup').addEventListener('input', (e) => {
    if (e.target.id === 'whg-token') return noteInput(e);   // only what is typed or pasted is taken, never a browser's autofill
    if (e.target.id === 'lookup-lang') showLangProblem();
    if (e.target.id === 'lookup-endpoint') showTokenBox();
    if (e.target.type === 'number' || e.target.type === 'url' || e.target.id === 'lookup-iri' || e.target.id === 'lookup-lang') refreshPreview();
  });
}
export function wireLookupButtons() {
  languageCombobox($('lookup-lang'), { onClose: () => whenReleased(showLangProblem) });
  $('lookup-send').onclick = () => lookUp();
  $('lookup-stop').onclick = () => page.looking?.abort();
  $('lookup-resume').onclick = () => { $('lookup-resume').hidden = true; if (afterStop) lookUp({ which: 'pending' }); };
}
