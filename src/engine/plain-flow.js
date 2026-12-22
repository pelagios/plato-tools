// How a workflow said in plain words (a recipe's `plain`: Map your data) is followed: which of its steps run by
// themselves, the headings its steps are listed under, what each step shows of the page, what is asked before work is
// lost, and how it ends. Beside src/engine/plain.js, which names things; this says what happens. Pure, so that it is
// tested in Node (test/plain-flow.test.js); src/methodos/page.js and src/app.js act on it. The recipe is not changed
// by any of it (its steps, their ids and its version are as they were), so a workflow begun before carries on.
import { fmtBytes } from './words.js';
import { NO_MATCH } from '../formats/flat.js';

const n = (k) => k.toLocaleString('en-GB');
const places = (k) => `${n(k)} ${k === 1 ? 'place' : 'places'}`;
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
/** The first few of a list of names, and how many more there are (of `total`, where the list is itself cut short): "Trafford, Over Hulton and 3 more". */
export function someOf(names, most = 6, total = names.length) {
  const shown = names.slice(0, most), more = total - shown.length;
  return `${shown.join(', ')}${more ? ` and ${n(more)} more` : ''}`;
}

// ---- The steps ---------------------------------------------------------------------------------------------
/**
 * The steps that ask nothing of anybody, by recipe: each runs by itself when the workflow comes to it from a step that
 * ended cleanly, and stops the workflow, as it always did, when it finds a problem. A step gone back to, taken up after a
 * reload, or stopped, waits to be pressed, so that nothing runs over and over. The step that records the decisions with
 * each place's region is not among them: it asks for the suggestions to be kept first.
 */
const BY_ITSELF = { 'map-your-data': new Set(['check', 'dataset', 'apply', 'again', 'compare']) };
export const runsItself = (recipe, id) => !!BY_ITSELF[recipe]?.has(id);
/** The step to go back to from `done` (the ids of the steps done, in order): the last one that was somebody's, not one that ran by itself. */
export const backTo = (recipe, done) => [...done].reverse().find((id) => !runsItself(recipe, id)) ?? null;

/** The headings the steps are listed under, in order. */
export const STAGES = ['Read your table', 'Find and decide', 'Locate and check', 'Download', 'Publish'];
const STAGE_OF = { 'read.columns': 0, lookup: 1, 'lookup.levels': 1, review: 1, 'wikidata.items': 1, apply: 1, 'relate.containment': 1, locate: 2, place: 2, compare: 2, 'map.view': 2 };
/**
 * The heading of each of `ops` (a workflow's operations, in order), as an index into STAGES. Checking and converting are
 * done twice: they read the table until something is looked up, check the result after that, and a conversion after the
 * check is the download.
 */
export function stagesOf(ops) {
  let at = 0;
  return ops.map((op) => {
    const stage = op.startsWith('publish.') ? 4 : op === 'convert' && at === 2 ? 3 : op === 'check' && at === 1 ? 2 : STAGE_OF[op] ?? at;
    at = Math.max(at, stage);
    return at;
  });
}

/**
 * What step 2's box (#action) shows at each operation: the ids and keys of its parts that are the step's own (src/app.js,
 * STEP_PARTS). A part not named is hidden, or in "More options (for experts)"; a step with none has no box at all.
 */
const SHOWS = {
  'read.columns': ['columns', 'reading', 'spellings', 'preview', 'base'],
  lookup: ['lookup'], 'lookup.levels': ['token'], review: [],
  'publish.report': ['publishing', 'options'], 'publish.mint': ['publishing', 'options'], 'publish.site': ['publishing', 'options'], 'publish.w3id': ['publishing', 'options'],
};
export const shows = (op) => SHOWS[op] || [];

// ---- What the workflow says --------------------------------------------------------------------------------
export const FLOW = {
  notATable: 'That file could not be read as a table. Choose a spreadsheet (.xlsx) or a CSV file.',
  nowUsing: (name) => `Now using ${name}, chosen just now.`,
  /** A table chosen that is not the one the workflow began with (`same`: it has the same name); `decided`, the decisions made so far. */
  otherTable: ({ name, first, same, decided }) => ({
    head: same ? `${name} has changed since you began.` : `This is a different file from the one you began with (${first}).`,
    text: `Start again with it? Your column choices are kept where the headings are the same.${decided ? ' Your match decisions so far are not.' : ''}`,
    yes: 'Start again with this file', no: 'Keep the first file' }),
  startedAgain: (name) => `Started again with ${name}.`,
  /** The check found locations the table gives that could not be read (`said`, words.js summary): the workflow waits for the user here. */
  lost: (said) => `${said} To put this right, press “Change the columns” in the list of steps. Or go on as it is.`,
  keptFirst: (name) => `Going on with ${name}, the file you began with.`,
  /** The step's own file, made by the workflow, chosen again by hand where another file has been put in its place. */
  goOnWith: { mine: (name) => `Go on with ${name}`, made: 'Continue with your prepared places' },
  compareAgain: 'Compare with your places as they were before matching',

  /** The review with no suggestion in it at all: what it may mean, and the three ways on. `scope`: the search was limited; `variants`: spellings were tried. */
  noneFound: ({ total, scope, variants }) => ({
    head: `WHG found no match for ${total === 1 ? 'your place' : `any of your ${places(total)}`}.`,
    text: variants && !scope ? 'Other spellings were tried too. You can go on without matches: your places keep everything your table says of them.'
      : `This often means that ${variants ? 'the Scope is too narrow' : `the names are historical spellings${scope ? ', or that the Scope is too narrow' : ''}`}. You can:`,
    again: 'Search again with spelling variants', scope: 'Change the Scope', on: 'Go on without matches' }),
  /** Above the review, when some places have no suggestion: which. */
  someNone: ({ total, none }) => `${n(total - none.length)} of your ${places(total)} ${total - none.length === 1 ? 'has' : 'have'} suggestions. ${n(none.length)} ${none.length === 1 ? 'has' : 'have'} none: ${someOf(none)}.`,
  /** The review said done with places still open. */
  stillOpen: (open) => ({ head: `${places(open)} still ${open === 1 ? 'has' : 'have'} suggestions you have not decided on.`,
    text: `${open === 1 ? 'It' : 'They'} will be left without a match. Go on?`, yes: 'Go on', no: 'Keep deciding' }),
  /** The step that takes the matched places' locations, in its row once done. */
  located: (k) => (k ? `${n(k)} ${k === 1 ? 'location' : 'locations'} added from your matches.` : 'No location was taken from the matches.'),
  nothingToSave: 'No matches to save. Your places go on as they are.',

  leave: 'Stop and discard…',
  stays: 'You can close this page and come back: your work is kept in this browser.',
  /** Asked before the workflow is thrown away. */
  discard: ({ decided = 0, made = 0 }) => {
    const lost = [decided ? `the ${decided === 1 ? 'decision' : `${n(decided)} decisions`} you made` : '', made ? 'the files made so far' : ''].filter(Boolean);
    return { head: 'Discard this work?', text: `Your spreadsheet is untouched. ${cap(lost.length ? lost.join(', and ') : 'your place in the steps')}${lost.length > 1 ? ',' : ''} will be deleted from this browser.`,
      save: 'Save a copy first', yes: 'Discard', no: 'Cancel' };
  },
  /** What this browser still holds once every step is done. */
  stillKept: (own, made, bytes) => `Still kept in this browser: ${[own ? (own === 1 ? 'your file' : `your ${own} files`) : '', made ? `${n(made)} working ${made === 1 ? 'file' : 'files'}` : ''].filter(Boolean).join(' and ')} (${fmtBytes(bytes)}).`,

  /** How the step at hand stands, in its row: why is said in the centre. */
  state: { running: 'Working…', waiting: '', stopped: 'Something to put right', failed: 'Did not finish', cancelled: 'Stopped by you' },
  /** A step that runs by itself, summed up in its row when it found nothing wrong. */
  checked: (total) => (total ? `Checked: ${places(total)}, nothing lost.` : 'Checked: nothing lost.'),
  toLookAt: (k) => `${n(k)} ${k === 1 ? 'thing' : 'things'} to look at.`,
  seeResult: 'Show its result',
  changeColumns: 'Change the columns',

  /** The last step: what its heading and button say, and what is said once the file is made but not yet on the computer. */
  download: { heading: 'Choose a format and download', button: 'Download', again: (name) => `Download ${name}`,
    notYet: (name) => `${name} is ready, but not yet on your computer. This step is done when you have downloaded it.` },
};
/** At the regions step: how many regions, at which levels (`levels`, their names, widest first), and what is done with them. */
export function regionOffer(count, levels) {
  const names = levels.map((l) => String(l).toLowerCase()), many = (w) => (/y$/.test(w) ? `${w.slice(0, -1)}ies` : /(sh|ch)$/.test(w) ? `${w}es` : /s$/.test(w) ? w : `${w}s`);
  const named = names.every((w) => !/^level \d+$/.test(w));
  const at = names.length === 1 ? '1 level' : `${names.length} levels`;
  const order = !named ? 'Find the widest first, then those inside them, then your places inside theirs.'
    : names.length === 1 ? `Find the ${many(names[0])} first, then your places inside them.`
      : `Find the ${many(names[0])} first, ${names.slice(1).map((w) => `then the ${many(w)} inside them`).join(', ')}, then your places inside their ${many(names.at(-1))}.`;
  return `Your places lie in ${n(count)} ${count === 1 ? 'region' : 'regions'} at ${at}${named ? ` (${names.join(', then ')})` : ''}. ${order}`;
}
export const FIND_REGIONS = 'Find the regions';

// ---- The review, counted -----------------------------------------------------------------------------------
/**
 * A review's places counted, from its work object: how many (`total`), the names of those with no suggestion (`none`),
 * how many still wait for a decision (`open`), how many decisions were made (`decided`) and matches accepted (`matched`),
 * the names of those with no match (`unmatched`), and whether saving it would write anything (`toSave`): a match, two
 * places said to be different, a region settled, a new Wikidata item, or an earlier answer to take back.
 */
export function reviewTally(work) {
  const others = new Set((work.candidates || []).map((c) => c.candidate_source)), by = new Map();
  for (const c of work.candidates || []) { if (!by.has(c.candidate_source)) by.set(c.candidate_source, []); by.get(c.candidate_source).push(c); }
  const looked = new Set((work.lookups || []).flatMap((l) => Object.keys(l.queries || {})));
  const mine = Object.keys(work.places || {}).filter((iri) => others.has(iri) || looked.has(iri) || !(work.others));
  const named = (iri) => work.places[iri]?.label || iri, kinds = (iri) => (by.get(iri) || []).map((c) => c.decision?.kind).filter(Boolean);
  const none = [], unmatched = [];
  let open = 0, matched = 0;
  for (const iri of mine) {
    const k = kinds(iri);
    if (!by.has(iri)) none.push(named(iri)); else if (!k.length) open++;
    if (k.includes('match')) matched++; else unmatched.push(named(iri));
  }
  const all = (work.candidates || []).map((c) => c.decision?.kind).filter(Boolean);
  return { total: mine.length, none, open, matched, unmatched, decided: all.length,
    toSave: all.some((k) => k === 'match' || k === 'distinct') || Object.values(work.regions || {}).some((r) => r?.outcome) || Object.keys(work.mint?.qids || {}).length > 0
      || (Array.isArray(work.finished) ? work.finished.length > 0 : !!work.finished) };
}

// ---- The end -----------------------------------------------------------------------------------------------
/** The name a table is known by to its owner, without its ending (and .gz): "my places.xlsx" is "my places". */
export const stemOf = (name) => String(name || 'my places').replace(/\.gz$/i, '').replace(/\.(xlsx|xlsm|xls|ods|csv|tsv|txt|json|geojson)$/i, '');
// What a file written at the last step is called: the user's own file's name, and what it is, by the end of the engine's name for it.
const CALLED = [['.flat.csv', 'matched', '.csv'], ['.lpf2.geojsonl', 'for WHG', '.geojsonl'], ['.lpf2.geojson', 'for WHG', '.geojson'], ['.lpf2.jsonl', 'for WHG', '.jsonl'], ['.lpf2.json', 'for WHG', '.json'],
  ['.jsonl', 'full', '.jsonl'], ['.json', 'full', '.json']];
/** The name a file is downloaded under: "my places, matched.csv" for the engine's "my places.krisis-dataset.located.flat.csv"; `target`, the format asked for. */
export function downloadName(table, made, target = '') {
  const gz = /\.gz$/i.test(made) ? '.gz' : '', bare = made.replace(/\.gz$/i, ''), stem = stemOf(table);
  if (/^lpf2/.test(target)) return `${stem}, for WHG${/\.[^.]+$/.exec(bare)?.[0] || ''}${gz}`;
  if (target && !/^(table-flat|plato-jsonl?)$/.test(target)) return `${stem}, ${{ tables: 'spreadsheet tables', ntriples: 'full' }[target] || 'Linked Places'}${/\.[^.]+$/.exec(bare)?.[0] || ''}${gz}`;
  const as = CALLED.find(([end]) => bare.toLowerCase().endsWith(end));
  return as ? `${stem}, ${as[1]}${as[2]}${gz}` : made;
}

/** The records of a CSV text, each a list of its cells (quotes doubled inside quotes, as the flat table writes them). */
function* csvRows(text) {
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; yield row; row = []; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); yield row; }
}
/**
 * What the spreadsheet holds, counted from its own text: the places, those matched, those with a location, and the names of
 * those with no match. In the user's own columns (formats/flat.js, ownLayout) the result's columns come after theirs, told
 * apart where theirs has the same heading, and the names are under `name`, the heading they gave them.
 */
export function flatTally(text, name = null) {
  const rows = csvRows(text.replace(/^\ufeff/, '')), head = rows.next().value || [], at = (h) => head.indexOf(h);
  const after = (h) => head.findLastIndex((x) => x === h || new RegExp(`^${h.replace(/[()]/g, '\\$&')} \\(from PLATO tools\\)( 2)*$`).test(x));
  const own = at('match_status') < 0, status = own ? after('match link') : at('match_status'), lat = own ? after('latitude') : at('lat'), wkt = own ? after('shape (WKT)') : at('geometry_wkt');
  const region = own ? after('is a region') : at('is_region'), label = own ? at(name) : at('label');
  const out = { total: 0, matched: 0, located: 0, unmatched: [] };
  for (const r of rows) {
    if (r.length < 2 || (region >= 0 && /^(yes|true|1)$/i.test(r[region] || ''))) continue;
    out.total++;
    if (r[status] && r[status] !== NO_MATCH) out.matched++; else out.unmatched.push(r[label] || r[0]);
    if (r[lat] || r[wkt]) out.located++;
  }
  return out;
}

/** Those counts as they are kept with the last step: the names of the first few with no match, and how many there are (`missing`). */
export const brief = ({ total, matched, located, unmatched }) => ({ total, matched, ...(Number.isInteger(located) ? { located } : {}), missing: unmatched.length, unmatched: unmatched.slice(0, 6) });

/**
 * The card a finished workflow ends on. `file`, what was downloaded; `target`, its format; `counts`, as flatTally or
 * reviewTally counts them (`located` only where it is known).
 */
export function endCard({ file, target, counts }) {
  const what = target === 'table-flat' ? 'Your spreadsheet' : /^lpf2/.test(target || '') ? 'Your file for WHG' : 'Your file';
  const c = counts || null, missed = c?.unmatched || [], missing = c?.missing ?? missed.length;
  return {
    head: `${what} is ready: ${file}`,
    counted: c?.total ? `${places(c.total)}: ${n(c.matched)} matched${Number.isInteger(c.located) ? `, ${n(c.located)} with a location` : ''}.` : '',
    missed: missing ? `No match: ${someOf(missed, 6, missing)}.` : '',
    again: target === 'table-flat' ? 'Download the spreadsheet again' : 'Download it again',
    also: { full: 'Download the full dataset', fullNote: 'Everything, with who decided each match: keep this one to carry on later or to publish.',
      map: 'Make a map image', whg: 'A file for WHG', sheet: 'A spreadsheet', other: 'Another format' },
    back: missing ? `Go back to the ${missing === 1 ? 'one' : n(missing)} without a match` : '',
    another: 'Start another list', save: 'Save the project', saveNote: 'To carry on another day, or on another computer.',
    leaves: 'What this file leaves out', report: 'The full report',
  };
}
