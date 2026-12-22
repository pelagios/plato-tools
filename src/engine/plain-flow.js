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
 * each place's region (`relate`) is one of them: the suggestions it needs kept first are kept by the save (src/app.js, finishReview).
 */
const BY_ITSELF = { 'map-your-data': new Set(['check', 'dataset', 'apply', 'relate', 'again', 'compare']) };
export const runsItself = (recipe, id) => !!BY_ITSELF[recipe]?.has(id);
/** The step to go back to from `done` (the ids of the steps done, in order): the last one that was somebody's, not one that ran by itself. */
export const backTo = (recipe, done) => [...done].reverse().find((id) => !runsItself(recipe, id)) ?? null;

/**
 * `list`, places each { name, within, row } of which some share a name (`seen`, how many times each name is in the whole
 * table): the names, with the region of one that has a namesake in brackets, or its row where the region does not tell it
 * from another of them.
 */
function toldApart(list, seen) {
  const key = (x) => JSON.stringify([x.name, x.within]), same = new Map();
  for (const x of list) same.set(key(x), (same.get(key(x)) || 0) + 1);
  return list.map((x) => {
    if ((seen.get(x.name) || 0) < 2) return x.name;
    const apart = x.within && same.get(key(x)) === 1 ? x.within : x.row;
    return apart ? `${x.name} (${apart})` : x.name;
  });
}
const more = (m, k) => m.set(k, (m.get(k) || 0) + 1);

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
  /** The check found locations the table gives that could not be read (`said`, words.js summary; `rows`, faultyRows below): the workflow waits for the user here, at the step whose button is called `next`. */
  lost: (said, rows = '', next = '') => `${[said, rows].filter(Boolean).join(' ')} To put this right, correct your file and choose it again, or press “Change the columns” in the list of steps.${next ? ` Or press “${next}” to go on without ${rows ? 'those locations' : 'them'}.` : ''}`,
  /** Back to the columns, after something was looked up: `decided`, how many decisions the review holds, or null where that is not known. */
  goBack: ({ decided = 0 } = {}) => ({ head: 'Go back to your columns?',
    text: `Your places would then have to be looked up again. The suggestions found so far${decided === 0 ? '' : decided === null ? ', and any decisions you made,' : `, and the ${decided === 1 ? 'decision' : `${n(decided)} decisions`} you made,`} would be deleted.`,
    yes: 'Go back, and delete them', no: 'Stay here' }),
  /** At the lookup gone back to, with the review as it was: the way on, and what to do. */
  goOnToReview: 'Go on to your suggestions',
  stillThere: 'Your suggestions are still here, with any decisions you made. Go on to them, or look places up again below.',
  keptFirst: (name) => `Going on with ${name}, the file you began with.`,
  /** The step's own file, made by the workflow, chosen again by hand where another file has been put in its place. */
  goOnWith: { mine: (name) => `Go on with ${name}`, made: 'Continue with your prepared places' },
  compareAgain: 'Compare with your places as they were before matching',

  /** The review said done with places still open. */
  stillOpen: (open) => ({ head: `${places(open)} still ${open === 1 ? 'has' : 'have'} suggestions you have not decided on.`,
    text: `${open === 1 ? 'It' : 'They'} will be left without a match. Go on?`, yes: 'Go on', no: 'Keep deciding' }),
  /** The step that takes the matched places' locations, in its row once done. */
  kept: 'Your matched places keep the locations in your table.',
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
  if (levels.length < 2) return `Your table names ${n(count)} ${count === 1 ? 'region' : 'regions'}. Find ${count === 1 ? 'it' : 'them'} first, then your places inside ${count === 1 ? 'it' : 'them'}.`;
  const names = levels.map((l) => String(l).trim().toLowerCase()), many = (w) => (/y$/.test(w) ? `${w.slice(0, -1)}ies` : /(sh|ch)$/.test(w) ? `${w}es` : /s$/.test(w) ? w : `${w}s`);
  const named = names.every((w) => !/^level \d+$/.test(w));
  const order = !named ? 'Find the widest first, then those inside them, then your places inside theirs.'
    : `Find the ${many(names[0])} first, ${names.slice(1).map((w) => `then the ${many(w)} inside them`).join(', ')}, then your places inside their ${many(names.at(-1))}.`;
  return `Your places lie in ${n(count)} ${count === 1 ? 'region' : 'regions'} at ${names.length} levels${named ? ` (${names.join(', then ')})` : ''}. ${order}`;
}
/**
 * Where the locations the check could not read are, from its report: "Row 6 of your file has “abc, def”, and 2 more rows."
 * (rows counted as a spreadsheet counts them, the headings among them: hermes/generic.js); '' where no row is named.
 */
export function faultyRows(report) {
  const items = (report?.items || []).filter((i) => ['generic-coordinate-not-number', 'generic-coordinate-range', 'generic-coordinate-missing', 'generic-gridref-invalid', 'generic-wkt-invalid'].includes(i.kind));
  const given = items.flatMap((i) => i.examples || []).map((x) => /^row (\d+)(?:, [^:]*)?: (.+)$/s.exec(x)).filter(Boolean);
  if (!given.length) return '';
  const total = Math.max(given.length, items.reduce((k, i) => k + (i.count || 0), 0)), [a, b] = given, rest = total - Math.min(2, given.length);
  return `Row ${a[1]} of your file has “${a[2]}”${b ? `${rest ? ',' : ' and'} row ${b[1]} “${b[2]}”` : ''}${rest ? `, and ${n(rest)} more ${rest === 1 ? 'row' : 'rows'}` : ''}.`;
}
const oneLevel = (name) => { const w = String(name || '').trim().toLowerCase(); return w && !/^level \d+$/.test(w) ? ` (${w})` : ''; };
/** The regions step's one button: how many it looks up; `level`, the name of the level they are of, where there are several. */
export const lookUpRegions = (k, level = '') => `Look up ${n(k)} ${k === 1 ? 'region' : 'regions'}${oneLevel(level)} in WHG`;
/** What is said while regions are open, round the names of the first of them (each a way to its card); `levels`, how many levels there are. */
export const regionsOpen = (k, levels = 1) => ({ head: `${n(k)} ${k === 1 ? 'region' : 'regions'} still to decide:`,
  tail: `${k === 1 ? 'Choose' : 'For each, choose'} a suggestion, or “None of these” to look for its places ${levels > 1 ? 'in the region above it' : 'everywhere'}.` });
/** Said once they are looked up. */
export const regionsLooked = (k) => `${n(k)} ${k === 1 ? 'region' : 'regions'} looked up.`;
/** Once every region (of a level, by name, where there are several) is settled: said above the way on. */
export const regionsDecided = (k, level = '') => (k === 1 ? `The region${oneLevel(level)} is decided.` : `All ${n(k)} regions${oneLevel(level)} decided.`);

// ---- The review, counted -----------------------------------------------------------------------------------
/** Whether a review holds an answer for a place (its regions apart): a suggestion, or a lookup that found none. */
export function anyAnswer(work) {
  const places = work.places || {}, mine = (iri) => Object.hasOwn(places, iri) && !Object.hasOwn(work.regions || {}, iri);
  return (work.candidates || []).some((c) => mine(c.candidate_source)) || (work.lookups || []).some((l) => Object.entries(l.queries || {}).some(([iri, q]) => mine(iri) && q.state === 'answered'));
}
/** What tells a place of the review from another of its name: the region its card shows, and its row or its id. */
function apartOf(iri, place) {
  let id = iri.replace(/^.*[/#]/, '');
  try { id = decodeURIComponent(id); } catch { /* as it stands */ }
  const row = /^row-(\d+)$/.exec(id), at = (place?.given || []).find(([k]) => k === 'row')?.[1];
  return { within: (place?.given || []).find(([k]) => k === 'within')?.[1] || '', row: row ? `row ${at || row[1]}` : id };
}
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
  const none = [], left = [], seen = new Map();
  let open = 0, matched = 0;
  for (const iri of mine) {
    const k = kinds(iri);
    if (!by.has(iri)) none.push(named(iri)); else if (!k.length) open++;
    if (k.includes('match')) matched++; else left.push({ name: named(iri), ...apartOf(iri, work.places[iri]) });
    more(seen, named(iri));
  }
  const unmatched = toldApart(left, seen);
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
 * apart where theirs has the same heading, and the names are under `name`, the heading they gave them, and the regions under
 * `within` (their headings): those with no match that share a name are told apart by them, or by the row.
 */
export function flatTally(text, name = null, within = []) {
  const rows = csvRows(text.replace(/^\ufeff/, '')), head = rows.next().value || [], at = (h) => head.indexOf(h);
  const after = (h) => head.findLastIndex((x) => x === h || new RegExp(`^${h.replace(/[()]/g, '\\$&')} \\(from PLATO tools\\)( 2)*$`).test(x));
  const own = at('match_status') < 0, status = own ? after('match link') : at('match_status'), lat = own ? after('latitude') : at('lat'), wkt = own ? after('shape (WKT)') : at('geometry_wkt');
  const region = own ? after('is a region') : at('is_region'), label = own ? at(name) : at('label');
  const out = { total: 0, matched: 0, located: 0, unmatched: [] }, left = [], seen = new Map(), regions = own ? within.map(at).filter((i) => i >= 0) : [];
  for (const r of rows) {
    if (r.length < 2 || (region >= 0 && /^(yes|true|1)$/i.test(r[region] || ''))) continue;
    out.total++;
    if (r[status] && r[status] !== NO_MATCH) out.matched++;
    else left.push({ name: r[label] || r[0], within: regions.map((i) => r[i]).filter(Boolean).join(', '), row: `row ${n(out.total + 1)} of this file` });   // (the file's own rows: an empty row of the user's table is not in it, so the review's "row 6 of the sheet" can be its row 5)
    more(seen, r[label] || r[0]);
    if (r[lat] || r[wkt]) out.located++;
  }
  out.unmatched = toldApart(left, seen);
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
