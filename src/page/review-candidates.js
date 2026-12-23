// Krisis: the review's suggestions exported as a candidate set, and the earlier sets given.
import { summary, KRISIS_CANDIDATES } from '../engine/words.js';
import { exportCandidates, readCandidateSet, serialiseCandidateSet } from '../engine/krisis/candidates.js';
import { datasetAddress } from '../engine/methodos/containment.js';
import { STAND_IN_BASE } from '../engine/agora/address.js';
import { plainExported } from '../engine/plain-panels.js';
import { $, state, page, review, isPlain } from './shared.js';
import { saveBlob } from './results.js';
import { workName } from './review.js';
import { render } from './review-place.js';

// Krisis: the suggestions exported as a candidate set (engine/krisis/candidates.js), made here on the
// page from the work object, which then stores each candidate's address (saved with the review). The
// earlier sets given are left out of it, and Finish passes both to apply.
export function candidatesStatus(text, warn = false) { const p = $('candidates-status'); p.textContent = text; p.hidden = !text; p.classList.toggle('warn', warn); }
export function wireCandidates() {
  $('earlier-candidates').onclick = () => $('earlier-candidates-file').click();
  $('earlier-candidates-file').onchange = async (e) => {
    const chosen = [...e.target.files]; e.target.value = '';
    if (!chosen.length) return;
    try { review.earlierSets = await Promise.all(chosen.map(async (f) => readCandidateSet(await f.text(), f.name))); candidatesStatus(KRISIS_CANDIDATES.earlierGiven(review.earlierSets.length)); }
    catch (err) { review.earlierSets = []; candidatesStatus(err.message, true); }
    state.earlierCandidateSets = review.earlierSets.map((s) => s.candidateSet['@id']);
  };
  $('export-candidates').onclick = () => { if (review.work && !page.busy) exportSuggestions(); };
}
/** The export: a file saved and said, or `quietly`, only the addresses it gives the review's suggestions. Returns why it could not be made, or null. */
export function exportSuggestions({ quietly = false } = {}) {
  let x;
  // A table converted under a base address is that dataset (as Agora takes it): with no address of its
  // own, its candidates are exported for the base address given in Options, and the review keeps it.
  // With no base address, a review with regions (minted under the temporary stand-in base, with the places) is exported for that base: minting moves it to the real one.
  const typed = datasetAddress($('base').value);
  const forBase = !review.work.subjects.uri && (typed || (Object.keys(review.work.regions || {}).length > 0 && STAND_IN_BASE));
  if (forBase) Object.assign(review.work.subjects, { uri: forBase, uriFrom: typed ? 'base' : 'stand-in' });
  // Every suggestion in the list last made: that list again, as it was (its date and its address), not another of the same.
  const last = review.work.candidate_sets?.at(-1), again = last && review.work.candidates.every((c) => c.iri?.startsWith(`${last['@id']}#`)) ? { setIri: last['@id'], issued: last.issued } : {};
  try { x = exportCandidates(review.work, { previousSets: review.earlierSets, ...again }); }
  catch (err) { if (forBase) { delete review.work.subjects.uri; delete review.work.subjects.uriFrom; } if (err?.name !== 'DataError') throw err; candidatesStatus(err.message, true); return err.message; }
  review.work = x.work; review.exportedSet = x.set;
  if (quietly) return null;
  const { problems, counted } = summary(x.report, 'candidates');
  candidatesStatus(isPlain() ? plainExported(x.report.counts) : `${problems} ${counted} ${KRISIS_CANDIDATES.saveReviewToo}`);
  const name = workName.replace(/\.krisis\.json$/i, '').replace(/\.json$/i, '') + '.candidates.json';
  if (x.set) saveBlob(new Blob([serialiseCandidateSet(x.set)], { type: 'application/json' }), name);
  Object.assign(state, { candidates: { setIri: x.setIri, leftOut: x.leftOut, set: x.set, name: x.set ? name : null } });
  render();
  return null;
}
