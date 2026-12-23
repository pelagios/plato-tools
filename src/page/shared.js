// What the page's modules share: a few small helpers; the state published for automated tests (window.__plato); and what more
// than one module changes, in three objects. A variable that one module alone changes is that module's, exported, and read by
// the others through their import of it (which cannot change it). The modules use one another's functions both ways round (a
// file chosen begins a workflow, a workflow chooses a file), so none calls another's as it is loaded: all begins in src/app.js.

export const $ = (id) => document.getElementById(id);
export const state = (window.__plato = { phase: 'loading' });

export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
// The fragment holds the tool chosen (#tool=<key>), or, while Chora is shown, #chora.
export const hashParam = (name) => { try { return new URLSearchParams(location.hash.replace(/^#/, '')).get(name); } catch { return null; } };
export const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Whether the workflow followed is a scholar-facing one, said in plain words (a recipe's `plain`: src/methodos/page.js sets the tracker's data-plain). */
export const isPlain = () => document.body.dataset.plain !== undefined;

/** The run, and where the page stands. */
export const page = {
  busy: false,             // a run is under way (or a Cancel is being cleared up after, or a dataset's places are being read)
  runOp: null,             // the Methodos operation of the run under way (src/methodos/page.js), told when it ends
  looking: null,           // the gazetteer lookup under way (its AbortController), or null
  // The result of the run that did an earlier step, once the workflow has gone on (workflowMode): `lingering`
  // while it is still shown, labelled as that step's, until the user first acts on the new step; then `parked`,
  // put away and summed up in its step's row of the tracker. Each { step, words, label }.
  lingering: null, parked: null,
  saidDone: false,         // the tracker's "This step is done" has just been pressed (chora-panel.js)
};

/** The table of places chosen, and how it is read (columns.js). */
export const table = {
  columns: null,           // its columns, as the worker read them and the user has matched them
  columnsAsked: 0,         // the number of the last request for them: an answer to another is stale
  // Krisis: the request for the columns of a resumed review, and the matching the review was made with, as text (undefined: not known yet).
  reviewColumnsAsked: 0, reviewMapping: undefined,
  // The rows the user says are no places (the total at the table's foot), each { row, cells }: its number in the file and what it held; and whether the total found was kept.
  totalFor: null, withoutRows: [], totalKept: false,
  firstRowOn: true,        // the first row of a table that may have no headings is read as a place (columns.js, firstRowOption)
};

/** The match review on the page (review.js), and the region review (regions.js). */
export const review = {
  work: null,              // the work object: every decision is written into it at once
  order: [], cursor: 0,    // the places in the order they are gone through, and the one shown
  current: 0,              // the suggestion of it that the keys act on
  basisFor: null, findFor: null,   // the suggestion whose basis, and the place whose search, is being typed
  allDone: false,
  unsaved: 0,              // decisions made since the review began or was last saved (a reload would lose them)
  // How many of `unsaved` a workflow already holds: the count as it stood when the workflow last went on from a step whose
  // result is the review (methodos-host.js, onStep). Decisions made since are in this page alone.
  handedOver: 0,
  tallied: null,           // where each place stands, as last read (tally)
  lastDecision: null,      // the decision just moved on from ({ iri, was, what }: was, the decisions as they stood before it)
  browsing: null,          // the review looked at place by place although nothing was found
  searchedAgain: null,     // what searching again for places with no suggestion came to: { asked, found }
  lastBulk: null, bulkPlan: null,   // the last bulk accept, to be undone; and what the next would accept (guardedPlan)
  exportedSet: null, earlierSets: [],   // the candidate set exported here, and the earlier ones given (review-candidates.js)
  offeredFile: null,       // the file opened while other progress is kept, for "Use what is kept" (review-kept.js)
  regionLevel: null,       // the level of regions shown, or 'places'
  // The region review looks up in WHG whatever service is chosen: when it asks for the token, the field is shown until the service is chosen again.
  tokenAsked: false,
};
