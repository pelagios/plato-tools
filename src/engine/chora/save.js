// Saving Chora's drawings (decision D2): the whole dataset, place-centric, as PLATO JSON Lines if it
// was read from them (each line as it came), else as a PLATO JSON document, with each drawing appended
// to its place's attestations as a new attestation. Nothing that was
// there is changed: each record is written as it was read, and its attestations with it, with the
// new ones after them. Then the version check (Mneme, src/engine/compare.js) reads the input and the
// file just written, in the same run, and must find every earlier attestation unchanged and exactly
// the drawings added: the save is shown to have kept PLATO's append-only rule, not assumed to.
//
// Additions are checked against the pinned JSON Schema here, before anything is read: the pipeline
// checks what it reads, not what options.augment adds to it. And a file that cannot hold what was read
// (a line that could not be read, a record that could not be written, identity relations the writer
// could not hold) is refused as soon as that is known, before the version check, which is ~90% of a save's
// time (14 minutes for DEEP) and could only fail.
import { run, explainSchema } from '../pipeline.js';
import { compare, NOT_READ } from '../compare.js';
import { detect } from '../input.js';
import { Report } from '../report.js';
import { CHORA_TEXT, choraSavedFormat } from '../words.js';
import { checkGeoJSON, DrawError } from './draw.js';
import { keyer } from './store.js';

/**
 * Whether an addition may go into a place-centric dataset: null when it may, else why not, in words.
 * `validators` are the prepared ones (resources.validators, from prepare() in pipeline.js).
 */
export function checkAddition(attestation, validators) {
  if (!attestation || typeof attestation !== 'object' || Array.isArray(attestation)) return 'An addition is not an attestation.';
  for (const g of attestation.geometries || []) {
    if (!g || typeof g !== 'object' || g.geojson === undefined) continue;
    try { checkGeoJSON(g.geojson); } catch (e) { if (e instanceof DrawError) return e.message; throw e; }
  }
  // The place-centric schema has no attestation of its own, only one nested under a place, with the
  // rules that apply there (no `about`): so the addition is checked under a place of its own.
  const v = validators['place-centric'].entity;
  return v({ label: 'a place', attestations: [attestation] }) ? null : explainSchema(v.errors, false);
}

/** The name of the saved file: the input's, without its extension, then .chora.json, or .chora.jsonl for `target` 'plato-jsonl' (`word`: another word than chora, for a save that is not Chora's own: locate.js). */
export const savedName = (name, target = 'plato-json', word = 'chora') => String(name).replace(/\.gz$/i, '').replace(/\.[^./]+$/, '') + (target === 'plato-jsonl' ? `.${word}.jsonl` : `.${word}.json`);

// What a run reports when the file it wrote cannot hold what was read: part of the input not read
// (the kinds the version check calls not read, and a file that stops part-way). Mneme would fail each;
// the save need not wait for it.
const NOT_KEPT = new Set([...NOT_READ, 'unreadable']);
// What the writer itself left out, in the report of the writing only: the PLATO JSON (Lines) writer
// drops an attestation-shaped line of a place-centric file ('attestation-centric'), and the PLATO JSON
// writer loses the identity relations it held back where its working database cannot be had
// ('identity-relations-lost', which makes the run incomplete). The dataset was read; the file written
// has not got it.
const BY_WRITER = new Set(['attestation-centric', 'identity-relations-lost']);
const NOT_WRITTEN = new Set([...NOT_KEPT, ...BY_WRITER]);
/**
 * The items of a run's report that mean its output does not hold its input: none, for a save to go on.
 * `written`: the report is of the writing of the file, not of a reading.
 */
export const refusalOf = (report, { written = false } = {}) => (report?.items || []).filter((i) => (written ? NOT_WRITTEN : NOT_KEPT).has(i.kind));
/** The refusal in the save's report: one problem, with what the run said as its examples. */
const refuseNotKept = (rep, items, kind = 'chora-not-kept') => rep.add('error', kind, CHORA_TEXT[kind], items.map((i) => `${i.message}${i.count > 1 ? ` (${i.count.toLocaleString('en-GB')} times)` : ''}${i.examples?.[0] ? `: ${i.examples[0]}` : ''}`).join(' | ') || undefined);

/**
 * A record with its additions after its own attestations; the record read is not changed. `key` is
 * keyer()'s: null for a record that is not a place, which is passed through as it is. A place the
 * dataset gives twice under one @id gets its additions once, at the first, as Chora's store shows it.
 */
function appendTo(rec, key, byPlace, placed, unlisted, firsts) {
  const adds = key === null || placed.has(key) ? null : byPlace.get(key);
  if (!adds) return rec;
  // Attestations that are not a list cannot have drawings put after them without replacing them: the
  // record is left as it was, and the save refused (save(), which looks for such a place first).
  if (!listed(rec)) { unlisted.set(key, rec); return rec; }
  placed.add(key);
  // A place with no attestation until now: the version check, which counts the places attestations are about, counts it as one more.
  if (!(rec.attestations || []).length) firsts.add(key);
  return { ...rec, attestations: [...(rec.attestations || []), ...adds] };
}
/** Whether a record's attestations are a list, or absent (a place with none yet). */
const listed = (rec) => rec.attestations === undefined || Array.isArray(rec.attestations);
/** A place refused for its attestations, as the report names it: its label and key. */
const refuse = (rep, key, rec) => rep.error('chora-attestations-not-a-list', CHORA_TEXT['chora-attestations-not-a-list'], typeof rec?.label === 'string' && rec.label ? `${rec.label} (${key})` : key);

/**
 * Write the dataset with its additions (byPlace: place key -> [attestation]) to `name`: a conversion
 * to `target` (PLATO JSON Lines or JSON) by run(), whose options.augment is given each place-centric record, in the order a
 * sink is given them, and puts its additions after its own attestations. The places are counted as
 * Chora's store counts them (keyer, in store.js), so a place without an @id is found by its position
 * here as there. makeWriter names the file from options.name, so the output is `name`. Returns run()'s
 * result.
 */
function writeWithAdditions(input, byPlace, placed, unlisted, env, name, target, newPlaces = [], firsts = new Set()) {
  const keyOf = keyer();
  return run({ input, action: 'convert', target, options: { name, augment: (rec) => appendTo(rec, keyOf(rec), byPlace, placed, unlisted, firsts), ...(newPlaces.length ? { extraRecords: newPlaces } : {}) } }, env);
}
/**
 * env, with the name of each output the run opens kept in `opened`. A run stopped part-way (a
 * DataError) closes what it opened (run() in pipeline.js) and returns no outputs, so the names it was
 * opened under are what save() removes it by.
 */
function naming(env, opened) {
  return { ...env, output: async (name, ...a) => { opened.push(name); return env.output(name, ...a); } };
}

// What the version check must find for the save to stand: nothing of the earlier version lost or
// changed, whatever the dataset's status (an unpublished dataset gets these as warnings, and a save
// must keep them all the same), and exactly the additions added. Chora adds attestations and nothing
// else, so what identifies or describes a place (always warnings, since either may be corrected in a
// new version) must not change either.
const BREACHES = new Set(['attestation-removed', 'attestation-changed', 'attestation-gone', 'facet-changed', 'facet-removed',
  'identity-removed', 'identity-changed', 'identity-gone', 'description-changed', 'description-removed', 'version-not-read', 'unreadable']);
/**
 * Mneme's verdict on a save: `later` (a File: the saved document) against `input`, with `added`
 * attestations expected new, and `places` places (a save that adds places traced from a map: exactly
 * that many more places have attestations, by the version check's own count). Returns { passed, report, reasons }.
 */
export async function verify(input, later, added, env, { places = 0 } = {}) {
  // A published dataset never minted (none of its attestations addressed) is still drawn on: compared by what its attestations say (allowUnaddressed).
  const r = await compare({ earlier: input, later: await detect([later]), options: { allowUnaddressed: true, ...(places ? { countPlaces: true } : {}) } }, env);
  const rep = r.report, c = rep.counts || {};
  const reasons = [];
  if (r.incomplete) reasons.push('a version could not be read to the end');
  // A dataset with no attestations yet (a list of places to locate) leaves the version check nothing
  // to compare, which it reports as a problem. For a save that is the one problem allowed: the counts
  // below must still show exactly the drawings added, and nothing else.
  const errors = rep.items.filter((i) => i.severity === 'error' && !(i.kind === 'nothing-to-compare' && c.earlier === 0)).reduce((n, i) => n + i.count, 0);
  if (errors) reasons.push(`${errors} problem${errors === 1 ? '' : 's'}`);
  for (const i of rep.items) if (BREACHES.has(i.kind) && i.severity !== 'error') reasons.push(`${i.kind} (${i.count})`);
  if (c.earlier === undefined) reasons.push('nothing was compared');
  else {
    if (c.lost || c.changed) reasons.push(`${c.lost} lost, ${c.changed} changed`);
    if (c.added !== added || c.later !== c.earlier + added) reasons.push(`${c.added} added where ${added} were expected`);
    if (places && (!c.places || c.places.later - c.places.earlier !== places)) reasons.push(`${c.places ? c.places.later - c.places.earlier : 'no'} places added where ${places} were expected`);
  }
  return { passed: reasons.length === 0, report: rep, reasons };
}

/**
 * Save `additions` ([{ placeId, attestation }]) into the dataset `input` (as detect() describes it).
 * options:
 * - name: the input's name, for the saved file's (default: the first file's);
 * - contributor: given to each addition that does not say who made it;
 * - hasPlace(key): whether the dataset has the place, when the caller knows (Chora's store); without
 *   it the dataset is read once first to find out, so that nothing is written for a missing place;
 * - record(key): the place's record, when the caller has it (Chora's store), so that a place whose
 *   attestations are not a list is refused before anything is written, as the first reading does;
 * - reopen(output): the written file as a File, for the version check (hosts differ);
 * - discard(output): remove a file written and refused (hosts differ), so that it holds no storage;
 * - readReport: the report of the dataset's reading when the caller has it (Chora's store), so that one
 *   that could not all be read is refused before anything is written;
 * - readIncomplete: that reading was cut short, or could not read part of its input (Chora's store,
 *   loaded.incomplete): refused before anything is written, with readReport's errors as why;
 * - attestations: how many the dataset has, when the caller knows, for the progress of the writing;
 * - word: the word in the saved file's name, in place of "chora" (savedName), for a save that is not Chora's own;
 * - newPlaces: places the dataset does not have, to be added after its own ([{ '@id', label,
 *   attestations }]: the places traced from a map into a new dataset, seed.js). Each is checked as an
 *   addition is, and refused if the dataset has a place of its address already; an addition whose placeId
 *   is one of them goes into it, after its own attestations. The version check then expects exactly
 *   their attestations added too, and that many more places.
 * The file is PLATO JSON Lines for a dataset read from them, else PLATO JSON (choraSavedFormat).
 * Progress goes to env.progress, each event saying which step of the save it is (`save`: 'finding',
 * 'writing', 'checking') and, where known, how many attestations that step will read (`total`).
 * Returns { report, outputs, mneme: { passed, report, reasons } | null, incomplete? }.
 */
export async function save(input, additions, env, options = {}) {
  const rep = new Report();
  const t0 = Date.now(), progress = env.progress || (() => {});
  // Each step's progress, marked as the save's, with the time since the save began.
  const step = (save, total) => ({ ...env, progress: (p) => progress({ ...p, save, ...(total ? { total } : {}), elapsedMs: Date.now() - t0 }) });
  const fail = () => ({ report: rep.toJSON(), outputs: [], mneme: null, incomplete: true });
  // Every addition is checked, and grouped by its place, before anything is read or written.
  const byPlace = new Map();
  // The places to add (newPlaces), each checked as a place-centric place of its own, its attestations as additions.
  const fresh = new Map();
  for (const [i, rec0] of (options.newPlaces || []).entries()) {
    const id = rec0 && typeof rec0['@id'] === 'string' ? rec0['@id'] : null;
    const where = `new place ${i + 1}${id ? ` (${id})` : ''}`;
    if (!id || !/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/.test(id)) { rep.error('chora-new-place-invalid', CHORA_TEXT['chora-new-place-invalid'], `${where}: it has no address`); continue; }
    if (fresh.has(id)) { rep.error('chora-new-place-invalid', CHORA_TEXT['chora-new-place-invalid'], `${where}: two new places have this address`); continue; }
    const atts = (Array.isArray(rec0.attestations) ? rec0.attestations : []).map((a) => (a && typeof a === 'object' && a.contributor === undefined && options.contributor ? { ...a, contributor: options.contributor } : a));
    const why = atts.map((a) => checkAddition(a, env.resources.validators)).find(Boolean)
      || (env.resources.validators['place-centric'].entity({ ...rec0, attestations: atts }) ? null : explainSchema(env.resources.validators['place-centric'].entity.errors, false));
    if (why) { rep.error('chora-new-place-invalid', CHORA_TEXT['chora-new-place-invalid'], `${where}: ${why}`); continue; }
    fresh.set(id, { ...rec0, attestations: atts });
  }
  for (const [i, add] of (additions || []).entries()) {
    const where = `drawing ${i + 1}${add && add.placeId ? ` (${add.placeId})` : ''}`;
    if (!add || typeof add.placeId !== 'string' || !add.placeId) { rep.error('chora-addition-invalid', CHORA_TEXT['chora-addition-invalid'], `${where}: it names no place`); continue; }
    let a = add.attestation;
    if (a && typeof a === 'object' && a.contributor === undefined && options.contributor) a = { ...a, contributor: options.contributor };
    const why = checkAddition(a, env.resources.validators);
    if (why) { rep.error('chora-addition-invalid', CHORA_TEXT['chora-addition-invalid'], `${where}: ${why}`); continue; }
    // A drawing added to a place traced in this save goes into that place, after its own attestations.
    if (fresh.has(add.placeId)) { fresh.get(add.placeId).attestations.push(a); continue; }
    (byPlace.get(add.placeId) || byPlace.set(add.placeId, []).get(add.placeId)).push(a);
  }
  // A new place is added for what is attested of it: one with nothing would be a label alone.
  for (const [id, r] of fresh) if (!r.attestations.length) rep.error('chora-new-place-invalid', CHORA_TEXT['chora-new-place-invalid'], `${id}: nothing traced of it`);
  if (rep.toJSON().errors) return fail();
  // A place the dataset does not have: reported now, not found missing in the file afterwards.
  // And a place whose attestations are not a list (a dataset the schema would refuse, which Chora
  // still opens): its drawings could only replace them, so nothing is written. The first of a place
  // given twice is the one looked at, as it is the one the drawings go to.
  let missing, taken;
  const unlisted = new Map();
  if (options.hasPlace) {
    missing = [...byPlace.keys()].filter((k) => !options.hasPlace(k));
    taken = [...fresh.keys()].filter((k) => options.hasPlace(k));
    if (options.record) for (const k of byPlace.keys()) { const rec = missing.includes(k) ? null : options.record(k); if (rec && !listed(rec)) unlisted.set(k, rec); }
  } else {
    const seen = new Set(), keyOf = keyer();
    const r = await run({ input, action: 'check', options: { sink: { header() {}, event(ev) {
      if (ev.type !== 'record') return;
      const k = keyOf(ev.value);
      if (k !== null && byPlace.has(k) && !seen.has(k)) { seen.add(k); if (!listed(ev.value)) unlisted.set(k, ev.value); }
      if (k !== null && fresh.has(k)) seen.add(k);
    }, async close() {} } } }, step('finding', options.attestations));
    if (r.incomplete) {
      const cut = r.report.items.find((i) => i.kind === 'unreadable');
      // A file cut short says where; a reader that read on past part of its input it could not read
      // (a sheet of the tables) says why in its errors.
      if (cut) rep.error('chora-unreadable', CHORA_TEXT['chora-unreadable'], cut.examples[0]);
      else refuseNotKept(rep, r.report.items.filter((i) => i.severity === 'error'), 'chora-unreadable');
      return fail();
    }
    missing = [...byPlace.keys()].filter((k) => !seen.has(k));
    taken = [...fresh.keys()].filter((k) => seen.has(k));
    options = { ...options, readReport: r.report };
  }
  // A dataset whose reading was cut short, or read on past part of its input it could not read (a
  // sheet of the tables): what was read is not the whole dataset, so a file of it would not be either.
  // Said first, as the dataset not read to the end, with that reading's errors as why.
  if (options.readIncomplete) { refuseNotKept(rep, (options.readReport?.items || []).filter((i) => i.severity === 'error'), 'chora-unreadable'); return fail(); }
  // And one read to the end that could not all be read (a line that is not JSON): refused before
  // anything is written, as a file that could not hold it.
  const unread = refusalOf(options.readReport);
  if (unread.length) { refuseNotKept(rep, unread); return fail(); }
  for (const k of missing) rep.error('chora-no-such-place', CHORA_TEXT['chora-no-such-place'], k);
  for (const k of taken) rep.error('chora-place-exists', CHORA_TEXT['chora-place-exists'], k);
  for (const [k, rec] of unlisted) refuse(rep, k, rec);
  if (missing.length || taken.length || unlisted.size) return fail();

  const { target } = choraSavedFormat(input);
  const name = savedName(options.name || input.name || input.files[0].name, target, options.word);
  const placed = new Set();
  progress({ save: 'writing', attestations: 0, ...(options.attestations ? { total: options.attestations } : {}), elapsedMs: Date.now() - t0 });
  const opened = [];
  const newPlaces = [...fresh.values()], firsts = new Set();
  const w = await writeWithAdditions(input, byPlace, placed, unlisted, naming(step('writing', options.attestations), opened), name, target, newPlaces, firsts);
  const report = w.report;
  // A place the dataset gives twice is an error of its check's, and no fault of the save: its drawings go to the
  // first, and a new place never takes an address in use. So it is a warning here, or the file, which holds all it
  // should, would be refused by what follows (locate.js, a workflow's step).
  for (const i of report.items) if (i.kind === 'duplicate-place-id' && i.severity === 'error') { i.severity = 'warning'; report.errors -= i.count; }
  const added = [...byPlace.values()].reduce((s, l) => s + l.length, 0) + newPlaces.reduce((s, r) => s + r.attestations.length, 0);
  // The files written, or, from a run that ended with no outputs (stopped part-way, or knowingly
  // short), the file it was writing: run() has closed it, and it is removed here, by the name it was
  // opened under and the name expected.
  const discard = async () => {
    if (!options.discard) return;
    const names = new Set((w.outputs || []).map((o) => o.name));
    if (!names.size) { for (const n of opened) names.add(n); names.add(name); }
    for (const n of names) { try { await options.discard({ name: n }); } catch { /* gone already, or never made */ } }
  };
  // Found only in the writing (the caller knew the place, not its record): the file written is not offered.
  if (unlisted.size) { await discard(); for (const [k, rec] of unlisted) refuse(rep, k, rec); return fail(); }
  // A write that stopped part-way, a reader that could not read part of its input (a sheet of the
  // tables), or a writer that left its file knowingly short: the file is not offered, and the report
  // says so first, then why. The dataset not read to the end, unless it was and the writer is why.
  if (w.incomplete) {
    await discard();
    const byWriter = report.items.some((i) => i.kind === 'unreadable') ? [] : report.items.filter((i) => i.kind === 'identity-relations-lost');
    if (byWriter.length) refuseNotKept(rep, byWriter);
    else rep.error('chora-unreadable', CHORA_TEXT['chora-unreadable']);
    const r = rep.toJSON();
    return { report: { ...report, errors: report.errors + r.errors, items: [...r.items, ...report.items] }, outputs: [], mneme: null, incomplete: true };
  }
  // A file that does not hold what was read: refused now, not after the version check has read it all.
  const notKept = refusalOf(report, { written: true });
  if (notKept.length) {
    await discard();
    refuseNotKept(rep, notKept);
    const r = rep.toJSON();
    return { report: { ...report, errors: report.errors + r.errors, items: [...r.items, ...report.items] }, outputs: [], mneme: null, incomplete: true };
  }
  for (const k of byPlace.keys()) if (!placed.has(k)) { report.items.push({ severity: 'error', kind: 'chora-not-placed', message: CHORA_TEXT['chora-not-placed'], count: 1, examples: [k] }); report.errors++; }
  report.counts['attestations added'] = added;

  if (!options.reopen) throw new Error('save() needs options.reopen to read the saved file back for the version check');
  const earlier = report.counts.attestations;
  progress({ save: 'checking', version: 'earlier', phase: 'reading', attestations: 0, ...(earlier ? { total: earlier } : {}), elapsedMs: Date.now() - t0 });
  // The version check reads the dataset, then the file written, which has the additions besides.
  const checking = { ...env, progress: (p) => progress({ ...p, save: 'checking', ...(earlier ? { total: p.version === 'later' ? earlier + added : earlier } : {}), elapsedMs: Date.now() - t0 }) };
  // The places the check is to find more of: the new ones, and any of the dataset's own given its first attestation now.
  const mneme = await verify(input, await options.reopen(w.outputs[0]), added, checking, { places: newPlaces.length ? newPlaces.length + firsts.size : 0 });
  return { report, outputs: w.outputs, mneme };
}
