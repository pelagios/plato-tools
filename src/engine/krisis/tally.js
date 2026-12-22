// Krisis: where each place of a review stands, for the review's count, its lists and its order of going on (src/app.js).

/**
 * Each place's standing (`at`, a Map by address), and how many of each:
 *   open       a suggestion waits for a decision, and none is a match
 *   decided    a match, or every suggestion decided on, or set aside by its row state
 *   none       looked up, and nothing found (or, in a review with no lookup, nothing suggested)
 *   already    what was found is left out as known of it already (its match in the data, usually)
 *   unasked    not looked up, or never answered
 * with `suggested`, how many have a suggestion at all. The word on a place is its latest lookup that ANSWERED: a search
 * again that a gazetteer did not answer takes nothing from what an earlier one found, or found nothing of.
 */
export function tallyOf(work) {
  const has = new Map(), last = new Map(), at = new Map(), looked = (work.lookups || []).length > 0;
  for (const c of work.candidates) {
    const t = has.get(c.candidate_source) || { settled: false, waiting: false };
    if (!c.decision) t.waiting = true; else if (c.decision.kind === 'match') t.settled = true;
    has.set(c.candidate_source, t);
  }
  for (const l of work.lookups || []) for (const [iri, q] of Object.entries(l.queries)) if (q.state === 'answered') last.set(iri, q);
  const n = { total: 0, suggested: 0, open: 0, decided: 0, none: 0, already: 0, unasked: 0 };
  for (const [iri, place] of Object.entries(work.places)) {
    const t = has.get(iri), q = last.get(iri);
    const is = place.rowState || (t && (t.settled || !t.waiting)) ? 'decided' : t ? 'open' : !looked ? 'none' : !q ? 'unasked' : q.found ? 'already' : 'none';
    at.set(iri, is); n[is]++; n.total++; if (t) n.suggested++;
  }
  return { at, ...n };
}
