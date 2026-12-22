// Krisis: finish a review. The decisions in a work file become PLATO attestations
// (src/engine/krisis/identity.js), written out in one of two ways:
//
// - 'dataset' (the default): the subject dataset in PLATO JSON (place-centric) with the new
//   attestations appended to the places they are about. The dataset is converted by the pipeline
//   (run(), whatever format it came in), which hands each place to options.augment on its way to the
//   writer; then the version check (compare.js) reads the original as the earlier version and the new
//   file as the later, and anything it finds deleted or changed is a fault in the tools.
// - 'attestations': a PLATO document holding only the new attestations. It is attestation-centric
//   (attestation-centric.schema.json), the profile PLATO has for attesting evidence about places
//   that already exist without redefining them: each attestation names its place in `about`, and
//   the document's gazetteer names the dataset the places belong to. Nothing of the places is
//   copied, so the file cannot contradict the dataset it adds to.
//
// Once the review's suggestions have been exported as a candidate set (candidates.js), each answer
// points at the candidate it answers (promotedFrom, written by identity.js), and both outputs list,
// in their gazetteer's candidateSets, every candidate set a written answer points into. A candidate's
// address must be under the set last exported from the review, or under an earlier set given
// (options.candidates): anything else is refused, since an answer must never point at a set that
// does not hold its candidate.
import { Report } from '../report.js';
import { DataError, detect } from '../input.js';
import { run, CANDIDATE_SET_TEXT, Aborted, stoppable } from '../pipeline.js';
import { compare, attestationDigest } from '../compare.js';
import { KRISIS_TEXT, KRISIS_CANDIDATES, KRISIS_WITHDRAW, rowWords } from '../words.js';
import { readWork, filesDiffer, fileRecords, checkReviewer, NOT_READ_KINDS, excludedPlaces } from './work.js';
import { fileSha256 } from './digest.js';
import { readCandidateSet, setIriOf } from './candidates.js';
import { attestationsFrom, datasetSource, answerSource } from './identity.js';
import { earlierCollector, reconcile, baseFor, sameContributor, DRAFT_ANSWERS } from './withdraw.js';
import { collectWithdrawn, resolveWithdrawn } from '../../formats/shared.js';
import { jcs } from '../../formats/json2rdf.js';

export const OUTPUTS = ['attestations', 'dataset'];
const AC = 'https://w3id.org/plato/schemas/attestation-centric.schema.json';
const TEXT = {
  'work-unreadable': 'The work file cannot be used, so nothing was written',
  'no-reviewer': 'The review does not say who made it: give the reviewer\'s name, which each attestation records as its contributor. Nothing was written.',
  'bad-reviewer': 'The reviewer cannot be recorded as PLATO records a contributor, so nothing was written',
  'subjects-differ': 'The files given are not the ones this review was made of: the places may have changed since. Check the attestations before adding them.',
  'nothing-decided': 'No decision in this review makes an attestation (only "Same place" and "Different places" do), so there is nothing to write.',
  'not-valid': 'An attestation made from the review does not match the PLATO JSON Schema, which is a fault in the tools; please report it',
};

// Two column options are the same when each column has the same field and, a pattern column, the same pattern.
const sameColumn = (x, y) => (typeof x === 'string' || typeof y === 'string' ? x === y : x.field === y.field && x.pattern === y.pattern);
const sameMapping = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameColumn(a[k], b[k])); };

/** The name a review's outputs are made from: the subject dataset's, without its extension. */
const stemOf = (subjects, work, options) => (options.name || subjects?.files?.[0]?.name || work.subjects.files[0]?.name || 'review').replace(/\.(gz)$/i, '').replace(/\.[^.]+$/, '');

/**
 * Turn a review's decisions into attestations and write them. `subjects` is the subject dataset as
 * detect() describes it (compared with the files the review was made of, and read again for the
 * 'dataset' output), `work` a work file's object or text. options: output ('dataset', the default,
 * or 'attestations'), reviewer ({ name, orcid? }, else the work file's), date (to stamp every
 * attestation with, else each is dated by its decisions), name (the stem of the output's name),
 * base (spreadsheet tables: the base address of their places, as given to match()), columns (a table
 * of places: the mapping of its columns, else the one in the work file), othersTitle
 * (the other dataset's title, for the source the attestations cite, in place of the work file's),
 * candidates (candidate sets, objects or text: the one exported from the review, and any earlier set
 * holding a candidate left out of it; see candidateSetsOf).
 * Returns { report, outputs, attestations }, with `incomplete` when nothing could be written.
 */
export async function apply({ subjects, work, options = {} }, env) {
  return stoppable(options.signal, env, (e) => applying({ subjects, work, options }, e));
}
async function applying({ subjects, work, options }, env) {
  const rep = new Report();
  const progress = env.progress || (() => {});
  const t0 = Date.now();
  const fail = () => ({ report: rep.toJSON(), outputs: [], attestations: [], incomplete: true });
  const output = options.output || 'dataset';
  if (!OUTPUTS.includes(output)) throw new Error(`Not an output of a review: ${output}`);
  let w;
  try { w = typeof work === 'string' ? readWork(work) : readWork(JSON.parse(JSON.stringify(work))); }
  catch (e) { if (!(e instanceof DataError)) throw e; rep.error('work-unreadable', TEXT['work-unreadable'], e.message); return fail(); }
  const reviewer = options.reviewer || w.reviewer;
  if (!reviewer) { rep.error('no-reviewer', TEXT['no-reviewer']); return fail(); }
  try { checkReviewer(reviewer); } catch (e) { if (!(e instanceof DataError)) throw e; rep.error('bad-reviewer', TEXT['bad-reviewer'], e.message); return fail(); }
  // Spreadsheet tables' places take their addresses from the base address: another than the review's gives other places.
  const reviewedBase = w.match_parameters.base || undefined, base = options.base || undefined;
  if (subjects?.format === 'tables' && reviewedBase !== base) rep.warning('base-differs', KRISIS_TEXT.baseDiffers(reviewedBase, base));
  // A table of places is read by the mapping of its columns the review was made with, unless another is given (and said to differ).
  const reviewedColumns = w.match_parameters.columns, columns = options.columns || reviewedColumns;
  // Said both ways, as the base address is: a mapping given now to a review made by the guess differs as much as one made by another mapping.
  if (options.columns && (subjects?.format === 'csv' || subjects?.format === 'geojson') && (!reviewedColumns || !sameMapping(options.columns, reviewedColumns)))
    rep.warning('columns-differ', KRISIS_TEXT.columnsDiffer);
  options = { ...options, columns };
  // The dataset given may be the one this review's last Finish wrote (w.finished, below): it differs
  // from the files the review was made of by design, so it is not said to differ, and is said to be that.
  let ownOutput = null;
  if (subjects?.files) {
    const differ = await filesDiffer(w.subjects, subjects.files);
    const given = differ.length && subjects.files.length === 1 && w.finished?.length ? (await fileRecords(subjects.files))[0] : null;
    ownOutput = given && w.finished.find((f) => f.sha256 === given.sha256) || null;
    if (differ.length && !ownOutput) rep.add('warning', 'subjects-differ', TEXT['subjects-differ'], differ.join(', '), differ.length);
  }
  // The reviewer of this Finish against the one the work file was saved with, and the one its last Finish wrote as.
  const last = w.finished?.at(-1);
  for (const was of [w.reviewer, last?.reviewer]) {
    if (was && !sameContributor(was, reviewer)) { rep.warning('reviewer-differs', KRISIS_WITHDRAW.reviewerDiffers(was, reviewer)); break; }
  }
  const draftAnswers = options.draftAnswers ?? w.draft_answers ?? 'withdraw';
  if (!DRAFT_ANSWERS.includes(draftAnswers)) throw new DataError(KRISIS_WITHDRAW.notADraftChoice(draftAnswers));
  progress({ phase: 'applying', elapsedMs: Date.now() - t0 });
  // The source the attestations cite: the other dataset, by the title given now, else the work file's.
  // It is the source of the other dataset's candidates only: one looked up in a gazetteer cites the
  // gazetteer (attestationsFrom). A review of lookups alone has no other dataset (others: null).
  const given = typeof options.othersTitle === 'string' ? options.othersTitle.trim() : '';
  const others = w.others && (given ? { ...w.others, title: given, titleFrom: 'given' } : w.others);
  if (others?.titleFrom === 'file-name') rep.warning('others-title-is-file-name', KRISIS_TEXT.othersTitleIsFileName(others.title));
  // The candidate sets the answers point into: checked before anything is made.
  const sets = candidateSetsOf(w, options.candidates || [], env, rep);
  if (rep.toJSON().errors) return fail();
  // Krisis × Methodos: the places the reviewer leaves out of the dataset (row state 'exclude'): none of
  // their attestations is made, the dataset written leaves them out, and the version check is told to
  // expect exactly those missing. They are listed in the report (and all of them in `leftOut`).
  const leftOut = excludedPlaces(w), out = new Set(leftOut);
  for (const iri of leftOut) rep.add('warning', 'left-out-by-reviewer', rowWords.leftOutReport, iri);
  const answers = attestationsFrom(w, { reviewer, date: options.date, source: others ? datasetSource(others) : undefined }).filter((m) => !out.has(m.subject));
  // Krisis: a changed decision (withdraw.js). The dataset's own answers are read first: one this review
  // has already written, saying the same, is not written again; one a changed decision contradicts or
  // replaces is withdrawn in the same run (plato:Retracts, plato:Supersedes), never deleted.
  let earlier = null;
  if (subjects?.format && subjects.profile !== 'candidate-set') {
    const places = new Set([...answers.map((m) => m.subject), ...w.candidates.filter((c) => c.decision).map((c) => c.candidate_source)]);
    earlier = earlierCollector(places, collectWithdrawn);
    const r = await run({ input: subjects, action: 'check', options: { base: options.base, columns: options.columns, signal: options.signal, sink: earlier.sink } }, { ...env, progress: () => {} });
    if (r.aborted) throw new Aborted();
    if (r.incomplete) { rep.error('dataset-not-read', `${KRISIS_TEXT.datasetNotRead}: ${r.report.items.find((i) => i.kind === 'unreadable')?.examples[0] ?? ''}`); return fail(); }
  } else if (output === 'attestations') rep.warning('earlier-answers-not-read', KRISIS_WITHDRAW.notRead);
  // A draft whose review chose to replace (draft_answers), and only a draft: a published dataset's answers are withdrawn.
  const published = earlier?.header?.gazetteer?.status === 'published';
  if (draftAnswers === 'replace' && published) rep.warning('replace-not-for-published', KRISIS_WITHDRAW.replaceNotForPublished);
  const replace = draftAnswers === 'replace' && !!earlier && !published;
  const settled = reconcile({ work: w, made: answers, earlier: earlier?.atts ?? null, withdrawn: earlier ? resolveWithdrawn(earlier.withdrawals).status : new Map(),
    reviewer, date: options.date, sourceOf: (c) => (c ? answerSource(w, c, others ? datasetSource(others) : undefined) : undefined), leftOut: out, replace,
    base: baseFor({ base: options.base, header: earlier?.header, work: w }), context: env.resources.context, header: earlier?.header ?? {}, canAddress: output === 'dataset' });
  for (const p of settled.problems) rep.add(p.severity, p.kind, KRISIS_WITHDRAW[{ 'answer-bundles-others': 'bundlesOthers', 'withdrawn-with-undecided': 'withUndecided', 'answer-unaddressable': 'unaddressable', 'answer-unaddressed': 'unaddressedEarlier' }[p.kind]], p.example);
  const sc = settled.counts;
  if (sc.replaced && output !== 'dataset') rep.error('replace-needs-dataset', KRISIS_WITHDRAW.replaceNeedsDataset);
  if (rep.toJSON().errors) return fail();
  const made = settled.write;
  // Finished before, but the dataset given holds none of this reviewer's answers: the original, most likely,
  // where nothing can be withdrawn. Said, as the right dataset would have been read without a word.
  if (earlier && last && !ownOutput && !sc.ours) rep.warning('finished-before', KRISIS_WITHDRAW.finishedBefore(last));
  if (sc.unchanged) rep.add('warning', 'already-answered', KRISIS_WITHDRAW.unchanged, undefined, sc.unchanged);
  if (sc.unlinked) rep.add('warning', 'answers-not-relinked', KRISIS_WITHDRAW.unlinked, undefined, sc.unlinked);
  if (sc.retracted) rep.add('warning', 'answers-retracted', KRISIS_WITHDRAW.retracted, undefined, sc.retracted);
  if (sc.byName) rep.add('warning', 'answers-withdrawn-by-name', KRISIS_WITHDRAW.byName, undefined, sc.byName);
  if (sc.replaced) rep.add('warning', 'answers-replaced', KRISIS_WITHDRAW.replaced, undefined, sc.replaced);
  if (sc.addressed) rep.add('warning', 'answers-addressed', KRISIS_WITHDRAW.addressed, undefined, sc.addressed);
  if (sc.unaddressed) rep.add('warning', 'attestations-unaddressed', KRISIS_WITHDRAW.unaddressed, undefined, sc.unaddressed);
  // What the version check must find withdrawn, and taken out (by its own digests of what each says).
  const removing = [...settled.remove].flatMap(([place, list]) => list.map((x) => attestationDigest(env.resources.context, place, x.attestation, earlier?.header ?? {})));
  const withdrawing = { retracted: sc.retracted, superseded: 0, replaced: removing };
  const ofRegions = made.reduce((n, m) => n + (Object.hasOwn(work.regions || {}, m.subject) ? (m.attestation.identities || []).length : 0), 0);
  rep.counts = {
    attestations: made.length,
    matchAttestations: made.filter((m) => !m.attestation.negated && m.attestation.identities).length,
    distinctAttestations: made.filter((m) => m.attestation.negated).length,
    relations: made.reduce((n, m) => n + (m.attestation.identities || []).length, 0),
    ...(ofRegions ? { regionRelations: ofRegions } : {}),   // (those of the relations that are a region's, not a place's)
    ...(sc.unchanged ? { unchanged: sc.unchanged } : {}),
    ...(sc.retracted ? { retracted: sc.retracted } : {}),
    ...(sc.replaced ? { replaced: sc.replaced } : {}),
    ...(leftOut.length ? { leftOut: leftOut.length } : {}),
  };
  // A review that only leaves places out still writes the dataset (without them); with neither, there is nothing to write.
  if (!made.length && !((leftOut.length || sc.replaced) && output === 'dataset')) {
    if (sc.unchanged) rep.warning('nothing-new', KRISIS_WITHDRAW.nothingNew); else rep.warning('nothing-decided', TEXT['nothing-decided']);
    return { report: rep.toJSON(), outputs: [], attestations: [], leftOut };
  }
  if (sets.length) { rep.counts.candidateSets = sets.length; for (const iri of sets) rep.warning('publish-candidate-sets', KRISIS_CANDIDATES.publishSets, iri); }
  if (output === 'dataset') {
    // Each attestation is checked as the checker would check it in a place-centric dataset, before anything is
    // converted: the profile has no schema for an attestation alone, so it is checked under a place of its own.
    const V = env.resources.validators['place-centric'].entity;
    for (const { subject, attestation } of made) {
      if (!V({ '@id': subject, label: subject, attestations: [attestation] })) rep.error('not-valid', TEXT['not-valid'], `${subject}: ${V.errors.map((e) => `${e.instancePath} ${e.message}`).join('; ')}`);
    }
    if (rep.toJSON().errors) return fail();
    const r = await writeDataset({ subjects, made, work: w, options: { ...options, leftOut }, sets, give: settled.give, remove: settled.remove, withdrawing }, env, rep, fail);
    return { ...r, leftOut, ...(r.incomplete ? {} : { work: finished(w, r.finishedAs, { reviewer, draftAnswers, gazetteer: earlier?.header?.gazetteer?.['@id'] ?? w.subjects.uri }) }) };
  }

  if (sets.length && !w.subjects.uri) { rep.error('no-gazetteer-id', KRISIS_CANDIDATES.noGazetteerId); return fail(); }
  const doc = attestationsDocument(w, made, sets);
  // Each attestation is checked as the checker would check it: what is written must be valid PLATO.
  const V = env.resources.validators['attestation-centric'];
  for (const a of doc.attestations) if (!V.attestation(a)) rep.error('not-valid', TEXT['not-valid'], `${a.about}: ${V.attestation.errors.map((e) => `${e.instancePath} ${e.message}`).join('; ')}`);
  if (rep.toJSON().errors) return fail();
  const name = stemOf(subjects, w, options) + '.krisis-attestations.json', text = JSON.stringify(doc, null, 2) + '\n';
  const o = await env.output(name);
  o.write(text);
  const outputs = [await o.close()];
  progress({ phase: 'done', attestations: made.length, elapsedMs: Date.now() - t0 });
  const as = { output: name, sha256: await fileSha256(new File([text], name)) };
  return { report: rep.toJSON(), outputs, attestations: made, leftOut, work: finished(w, as, { reviewer, draftAnswers, gazetteer: w.subjects.uri }) };
}

/**
 * The work file with this Finish recorded (work.finished, the latest last: what was written, its
 * SHA-256, the dataset's address, the reviewer, when) and the draft choice made (draft_answers), so that
 * a later Finish can tell the dataset this one wrote from the original (finished-before, and no
 * subjects-differ for it). The page and the command line keep it (the page asks for the review to be saved again).
 */
function finished(w, as, { reviewer, draftAnswers, gazetteer }) {
  const at = new Date().toISOString();
  const entry = { at, output: as.output, sha256: as.sha256, ...(typeof gazetteer === 'string' ? { gazetteer } : {}), reviewer: { name: reviewer.name, ...(reviewer.orcid ? { orcid: reviewer.orcid } : {}) } };
  return { ...w, reviewer: w.reviewer ?? entry.reviewer, draft_answers: draftAnswers, finished: [...(w.finished || []), entry] };
}

/** The new attestations as an attestation-centric PLATO document, about the subject dataset's places, listing the candidate sets they answer. */
export function attestationsDocument(work, made, sets = []) {
  const gazetteer = { ...(work.subjects.uri ? { '@id': work.subjects.uri } : {}), title: work.subjects.title, ...(sets.length ? { candidateSets: sets } : {}) };
  return { $schema: AC, profile: 'attestation-centric', gazetteer, attestations: made.map(({ subject, attestation }) => ({ about: subject, ...attestation })) };
}

// ---- the dataset, with the new attestations added -------------------------------------------------
// What the version check reports that a dataset only added to cannot have: something deleted or changed.
// A place left out by the reviewer is not among them (the version check is told to expect it missing),
// nor a source described only within it ('description-left-out', passed on as a warning); a
// description lost any other way is.
const CHANGED = new Set(['attestation-removed', 'attestation-changed', 'attestation-gone', 'attestation-readdressed', 'answered-both-ways', 'facet-changed', 'facet-removed', 'facet-added-to',
  'identity-removed', 'identity-changed', 'identity-gone', 'description-removed', 'description-changed']);
// What stops part of the dataset being read: the dataset written would then lack what was not.
const NOT_READ = new Set(['unreadable', ...NOT_READ_KINDS]);

/**
 * env, with each output also kept as Blob parts, so that the file can be read again for the version
 * check (env has no way to read an output back). The whole output is held until the check is done.
 */
function teeing(env, kept) {
  return { ...env, output: async (name, binary) => {
    const o = await env.output(name, binary);
    const parts = [];
    return {
      write: (s) => { parts.push(new Blob([s])); o.write(s); },
      writeBytes: (b) => { parts.push(new Blob([b])); o.writeBytes(b); },
      close: async () => { const r = await o.close(); kept.set(name, parts); return r; },
    };
  } };
}

/**
 * The candidate sets a review's answers point into, as IRIs, in the order first pointed at: each
 * answered candidate's stored `iri` must be under the set last exported from the review
 * (work.candidate_sets) or under a set given in `given`, and, under a set given, be one of its
 * candidates, for the same places. A set given must be a valid candidate set for the dataset
 * reviewed. Errors go into `rep`; an answer to a candidate never exported is warned of.
 */
export function candidateSetsOf(w, given, env, rep) {
  const K = KRISIS_CANDIDATES;
  const V = env.resources?.validators?.['candidate-set'];
  const docs = [];
  given.forEach((g, i) => {
    let d;
    try { d = readCandidateSet(g, K.earlierSetN(i + 1)); }
    catch (e) { if (!(e instanceof DataError)) throw e; rep.error('candidate-set-unreadable', K.givenNotASet, e.message); return; }
    const id = d.candidateSet['@id'];
    if (V) {
      const { candidates, ...head } = d;
      if (!V.header(head)) rep.error('candidate-set-not-valid', K.givenNotValid, `${id}: ${V.header.errors.map((x) => `${x.instancePath} ${x.message}`).join('; ')}`);
      for (const c of candidates) if (!V.candidate(c)) rep.error('candidate-set-not-valid', K.givenNotValid, `${c['@id']}: ${V.candidate.errors.map((x) => `${x.instancePath} ${x.message}`).join('; ')}`);
    }
    if (d.candidateSet.candidatesFor !== w.subjects.uri) rep.error('candidate-set-for-another', K.givenForAnother, `${id}: ${d.candidateSet.candidatesFor}`);
    docs.push(d);
  });
  const latest = w.candidate_sets?.at(-1)?.['@id'];
  const givenIds = new Set(docs.map((d) => setIriOf(d.candidateSet['@id'])));
  const held = new Map();
  for (const d of docs) for (const c of d.candidates) held.set(c['@id'], c);
  const sets = [];
  let unexported = 0;
  for (const c of w.candidates) {
    if (!c.decision || c.decision.kind === 'not-this') continue;
    if (!c.iri) { if (w.candidate_sets?.length) unexported++; continue; }
    const s = setIriOf(c.iri);
    if (s !== latest && !givenIds.has(s)) { rep.error('candidate-not-under-set', K.notUnderSet, c.iri); continue; }
    if (givenIds.has(s)) {
      const x = held.get(c.iri);
      if (!x || x.subject !== c.candidate_source || x.object !== c.candidate_candidate) { rep.error('candidate-not-in-set', K.notInSet, c.iri); continue; }
    }
    if (!sets.includes(s)) sets.push(s);
  }
  if (unexported) rep.add('warning', 'answers-not-exported', K.notExported, undefined, unexported);
  return sets;
}

/**
 * env, with `sets` added to the gazetteer's candidateSets in the header of the output `name` (the
 * place-centric PLATO JSON the pipeline writes: the header, then "spatialEntities":[, in its first
 * writes). The text is held until the header is complete, then written with the sets in it. `seen`
 * is told whether the header was found (found) and had an @id (id).
 */
function withCandidateSets(env, name, sets, seen, id) {
  if (!sets.length) return env;
  return { ...env, output: async (n, binary) => {
    const o = await env.output(n, binary);
    if (n !== name) return o;
    let held = '', done = false;
    return {
      write: (s) => {
        if (done) return o.write(s);
        held += s;
        const head = headerWithSets(held, sets, id);
        if (!head) return;
        done = true; seen.found = true; seen.id = head.id;
        o.write(head.text);
      },
      writeBytes: (b) => o.writeBytes(b),
      close: async () => { if (!done && held) o.write(held); return o.close(); },
    };
  } };
}
/**
 * The text with `sets` added to its header's gazetteer, once the header is all there; else null. A
 * gazetteer with no @id is given `id`, the address the review's candidates were exported for (its
 * candidatesFor: a table converted under a base address has none of its own until then); with no
 * `id` either, nothing is added (`id: false`).
 */
export function headerWithSets(text, sets, id) {
  const KEY = '"spatialEntities":[';
  for (let at = text.indexOf(KEY); at > 0; at = text.indexOf(KEY, at + 1)) {
    if (text[at - 1] !== ',') continue;
    let head;
    // The first place where what comes before closes as one object is the header's end: the key met
    // inside a header value would leave it open.
    try { head = JSON.parse(text.slice(0, at - 1) + '}'); } catch { continue; }
    const g = head.gazetteer;
    if (!g || typeof g !== 'object') return { text, id: false };
    if (typeof g['@id'] !== 'string') { if (typeof id !== 'string' || !id) return { text, id: false }; g['@id'] = id; }
    g.candidateSets = [...new Set([...(Array.isArray(g.candidateSets) ? g.candidateSets : []), ...sets])];
    const s = JSON.stringify(head);
    return { text: s.slice(0, -1) + ',' + text.slice(at), id: true };
  }
  return null;
}

async function writeDataset({ subjects, made, work, options, sets = [], give = new Map(), remove = new Map(), withdrawing }, env, rep, fail) {
  const K = KRISIS_TEXT;
  if (!subjects?.format) { rep.error('no-dataset', K.noDataset); return fail(); }
  // A candidate set (PLATO 53c5a40) holds no places to add attestations to: refused, as the other tools
  // that read a dataset's records refuse it, before anything is written.
  if (subjects.profile === 'candidate-set') { rep.error('candidate-set-not-a-dataset', CANDIDATE_SET_TEXT['candidate-set-not-a-dataset']); return fail(); }
  const progress = env.progress || (() => {});
  const t0 = Date.now();
  // Each place's new attestations, appended when the pipeline hands the place over: once, should
  // the dataset give the same place twice.
  const bySubject = new Map(), met = new Set(), leaving = new Set(options.leftOut || []);
  for (const { subject, attestation } of made) (bySubject.get(subject) || bySubject.set(subject, []).get(subject)).push(attestation);
  const augment = (record) => {
    const id = record?.['@id'];
    if (leaving.has(id)) return null;   // left out by the reviewer (pipeline.js: nothing of it is written)
    if (!bySubject.has(id) || met.has(id)) return record;
    met.add(id);
    // An earlier answer withdrawn here that had no address is given the one its withdrawal points to
    // (withdraw.js), and nothing else in it changes.
    // In a draft whose review chose to replace them, an earlier answer it changes is taken out.
    const giving = give.get(id) || [], removing = remove.get(id) || [];
    const own = (record.attestations || []).flatMap((a) => {
      const t = (giving.length || removing.length) ? jcs(a) : null;
      const r = removing.find((x) => !x.done && x.text === t);
      if (r) { r.done = true; return []; }
      const g = giving.find((x) => !x.done && x.text === t);
      if (!g) return [a];
      g.done = true;
      return [{ '@id': g.id, ...a }];
    });
    return { ...record, attestations: [...own, ...bySubject.get(id)] };
  };
  const name = stemOf(subjects, work, options) + '.krisis-dataset.json';
  const kept = new Map();
  // The candidate sets the answers point into go into the header as it is written (the pipeline hands
  // a caller each record, not the header): withCandidateSets says what it found there.
  const header = { found: !sets.length, id: true };
  const r = await run({ input: subjects, action: 'convert', target: 'plato-json', options: { name, base: options.base, columns: options.columns, augment, signal: options.signal } }, withCandidateSets(teeing(env, kept), name, sets, header, work.subjects.uri));
  // Stopped by the caller (options.signal): the review's finishing is stopped (stoppable), not a dataset unreadable.
  if (r.aborted) throw new Aborted();
  if (!header.found) rep.error('candidate-sets-not-written', KRISIS_CANDIDATES.setsNotWritten);
  else if (!header.id) rep.error('no-gazetteer-id', KRISIS_CANDIDATES.noGazetteerId);
  // What the conversion says of the dataset. Its own problems are its own, not the review's: they
  // are counted, and the dataset is best checked by itself. What stopped it being read is not.
  let own = 0;
  for (const i of r.report.items) {
    if (NOT_READ.has(i.kind)) rep.add('error', 'dataset-not-read', `${K.datasetNotRead}: ${i.message}`, i.examples[0], i.count);
    else if (i.severity === 'error') own += i.count;
    else rep.add(i.severity, i.kind, i.message, i.examples[0], i.count);
  }
  if (own) rep.add('warning', 'dataset-has-problems', K.datasetHasProblems, undefined, own);
  if (subjects.format !== 'plato-json' || subjects.profile === 'attestation-centric') rep.add('warning', 'dataset-now-plato-json', K.datasetNowPlatoJson(subjects), name);
  for (const [subject, list] of bySubject) if (!met.has(subject)) rep.add('error', 'not-in-dataset', K.notInDataset, subject, list.length);
  for (const [subject, list] of [...give, ...remove]) if (list.some((x) => !x.done)) rep.add('error', 'not-append-only', K.notAppendOnly, subject);
  rep.counts.places = r.report.counts.places || 0;
  if (r.report.counts.regions) rep.counts.regions = r.report.counts.regions;
  const parts = kept.get(name);
  if (r.incomplete || !parts || rep.toJSON().errors) return fail();

  progress({ phase: 'checking', elapsedMs: Date.now() - t0 });
  const written = new File(parts, name);
  const c = await checkAppendOnly({ earlier: subjects, later: written, added: made.length, withdrawing, options: { ...options, expectMissing: options.leftOut } }, env, rep);
  const sha256 = await fileSha256(written);
  kept.clear();
  if (c.incomplete || rep.toJSON().errors) return fail();
  progress({ phase: 'done', attestations: made.length, elapsedMs: Date.now() - t0 });
  return { report: rep.toJSON(), outputs: r.outputs, attestations: made, finishedAs: { output: name, sha256 } };
}

/**
 * The version check of a dataset written with new attestations: `earlier` is the subject dataset (as
 * detect() describes it), `later` the File written. It must find nothing deleted or changed, and
 * `added` attestations added. What it finds goes into `rep` (errors 'not-append-only', 'not-checked'
 * and 'not-all-added'), and its counts into rep.counts.versionCheck. Returns compare()'s result.
 */
export async function checkAppendOnly({ earlier, later, added, withdrawing, options = {} }, env, rep) {
  const K = KRISIS_TEXT;
  // A published dataset never minted (none of its attestations addressed) is still finished into: compared by what its attestations say (allowUnaddressed).
  const c = await compare({ earlier, later: await detect([later]), options: { base: options.base, columns: options.columns, allowUnaddressed: true, ...(options.expectMissing?.length ? { expectMissing: options.expectMissing } : {}),
    ...(withdrawing?.replaced?.length ? { expectRemoved: withdrawing.replaced } : {}) } }, env);
  for (const i of c.report.items) {
    if (CHANGED.has(i.kind)) {
      rep.add('error', 'not-append-only', `${K.notAppendOnly} ${i.message}`, i.examples[0], i.count);
      for (const x of i.explained || []) rep.explain('not-append-only', x.example, x.earlier, x.later);
    } else if (i.kind === 'expected-missing-present' || i.kind === 'expected-removed-published' || i.kind === 'expected-removed-unknown') rep.add('error', 'not-append-only', `${K.notAppendOnly} ${i.message}`, i.examples[0], i.count);
    else if (i.kind === 'expected-missing-unknown') i.examples.forEach((x, j) => rep.add('warning', i.kind, i.message, x, j ? 0 : i.count));   // a stale "leave out": said, not passed in silence
    else if (i.kind === 'description-left-out') i.examples.forEach((x, j) => rep.add('warning', i.kind, i.message, x, j ? 0 : i.count));   // a source that went with a place left out
    else if (i.kind === 'unreadable' || i.kind === 'version-not-read') rep.add('error', 'not-checked', `${K.notChecked}: ${i.message}`, i.examples[0], i.count);
    else if (i.kind === 'not-compared') rep.add('warning', i.kind, i.message, i.examples[0], i.count);
  }
  const k = c.report.counts;
  if (k.earlier !== undefined) {
    rep.counts.versionCheck = { earlier: k.earlier, later: k.later, unchanged: k.unchanged, changed: k.changed, lost: k.lost, added: k.added, ...(k.leftOut !== undefined ? { leftOut: k.leftOut } : {}) };
    if (k.added !== added) rep.add('error', 'not-all-added', K.notAllAdded(added, k.added));
    // Every earlier answer the review withdraws, withdrawn in the dataset written, by the version check's own count.
    if (withdrawing) {
      if (k.retracted || k.superseded || withdrawing.retracted) Object.assign(rep.counts.versionCheck, { retracted: k.retracted, superseded: k.superseded });
      if (k.replaced !== undefined) rep.counts.versionCheck.replaced = k.replaced;
      const want = withdrawing.retracted + (withdrawing.superseded || 0), got = (k.retracted || 0) + (k.superseded || 0);
      if (k.retracted !== withdrawing.retracted || k.superseded !== (withdrawing.superseded || 0)) rep.add('error', 'not-all-withdrawn', KRISIS_WITHDRAW.notAllWithdrawn(want, got));
      if ((k.replaced || 0) !== (withdrawing.replaced?.length || 0)) rep.add('error', 'not-all-withdrawn', KRISIS_WITHDRAW.notAllReplaced(withdrawing.replaced?.length || 0, k.replaced || 0));
    }
  }
  return c;
}
