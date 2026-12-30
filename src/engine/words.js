// What the tools say about a run, in the browser (src/app.js) and in the terminal (bin/), so that
// both give the same messages in the same words.
import { conservation } from './hermes/figures-text.js';
import { displayDate } from '../lib/years.js';
/** A distance said roundly: "about 4 km"; under 1 km, "about 800 m" (to the nearest 10 m, and never "about 0 m"). */
export const roughKm = (km) => (km >= 0.995 ? `about ${Math.round(km).toLocaleString('en-GB')} km` : `about ${Math.max(10, Math.round(km * 100) * 10)} m`);
export function fmtBytes(n) { return n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' bytes'; }
export function fmtTime(ms) { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; }
export const FORMAT_NAMES = { tables: 'PLATO spreadsheet tables', 'plato-json': 'a PLATO JSON document', 'plato-jsonl': 'PLATO JSON Lines', ntriples: 'RDF (N-Triples)', nquads: 'RDF (N-Quads)', turtle: 'RDF (Turtle)', lpf: 'a Linked Places Format FeatureCollection', 'lpf-seq': 'a Linked Places Format sequence', 'w3c-annotations': 'W3C Web Annotations (as Recogito exports them)' };
FORMAT_NAMES.tei = 'a TEI XML edition';
FORMAT_NAMES.csv = 'a table of places (CSV), its columns matched to PLATO';
FORMAT_NAMES.geojson = 'plain GeoJSON (not Linked Places Format), its properties matched to PLATO';
/** What a detected input is, in words: "PLATO JSON Lines (place-centric)". */
export const formatName = (input) => (input.format === 'csv' && input.container === 'workbook' ? sheetName(input) : FORMAT_NAMES[input.format]) + (input.profile ? ` (${input.profile})` : '') + (input.lpfVersion === 2 ? ', version 2' : '') + withGeorefs(input);
// Hermes: a sheet of a workbook that is not PLATO's tables, read as a table of places.
const sheetName = ({ sheet }) => `a table of places${sheet !== undefined ? ` (the sheet “${sheet}” of a workbook)` : ' (a workbook)'}, its columns matched to PLATO`;
// Hermes: a Recogito export chosen with the georeferences of its maps, and their manifests (plural is below).
function withGeorefs({ georefs, manifests }) {
  if (!georefs?.length && !manifests?.length) return '';
  const parts = [georefs?.length ? plural(georefs.length, 'georeference', 'georeferences') : '', manifests?.length ? plural(manifests.length, 'IIIF manifest', 'IIIF manifests') : ''].filter(Boolean);
  return `, with ${parts.join(' and ')} to place its regions`;
}

// A count in words, singular for one: "1 place", "2 places", "1 identity relation".
const ONE = { 'earlier attestations': 'earlier attestation', 'earlier candidates': 'earlier candidate', annotations: 'annotation', places: 'place', attestations: 'attestation', 'identity relations': 'identity relation', candidates: 'candidate', triples: 'triple', 'triples written': 'triple written', 'table rows': 'table row', observations: 'Data Cube observation' };
const MANY = { observations: 'Data Cube observations' };
ONE['place names'] = 'place name';
ONE.rows = 'row'; ONE.features = 'feature'; ONE['regions on images'] = 'region on an image';
// The candidates of the candidate sets given with a check (Elenchos: --candidates), read beside its input.
ONE['candidates given'] = 'candidate in the candidate sets given'; MANY['candidates given'] = 'candidates in the candidate sets given';
const count = (n, what) => `${n.toLocaleString('en-GB')} ${n === 1 ? ONE[what] || what : MANY[what] || what}`;

/**
 * What the page and the command line add to a PLATO pin that is not the head of PLATO's main branch
 * (`npm run vendor -- --ref NAME`): a draft, which must never pass for a release. Empty otherwise.
 */
export const draftNote = (v) => (v?.draft ? `DRAFT: PLATO's ${v.ref} branch, not a release` : '');

/** A progress event in words: "Loading into the working database: 1,000 triples (3 s)". */
export function progressText(p) {
  const bits = [];
  if (p.triples) bits.push(count(p.triples, 'triples'));
  if (p.rows) bits.push(count(p.rows, 'rows'));
  if (p.places) bits.push(count(p.places, 'places'));
  if (p.attestations) bits.push(count(p.attestations, 'attestations'));
  const phase = { reading: 'Reading', loading: 'Loading into the working database', checking: 'Checking the tables', indexing: 'Indexing', writing: 'Writing', done: 'Finishing', read: 'Read', comparing: 'Comparing the two versions' }[p.phase] || KRISIS_PHASES[p.phase] || p.phase;
  // The version check reads two inputs, one after the other, and says which it is on.
  const which = p.version ? `${p.version === 'earlier' ? 'Earlier' : 'Later'} version${p.again ? ', again, to see what changed' : ''}: ` : p.dataset ? `${KRISIS_DATASETS[p.dataset]}: ` : '';
  return `${which}${phase}${bits.length ? ': ' + bits.join(', ') : ''} (${fmtTime(p.elapsedMs || 0)})`;
}

/**
 * The two halves of a report's summary: "2 problems found." and "Read 3 places, 5 attestations."
 * A comparison of two versions (`action` 'compare') counts other things, in other words.
 */
export function summary(report, action) {
  const c = report.counts;
  if (action === 'compare') return compareSummary(report);
  if (action === 'publish') return publishSummary(report);
  if (action === 'match') return matchSummary(report);
  if (action === 'apply') return applySummary(report);
  if (action === 'revise') return reviseSummary(report);
  if (action === 'candidates') return candidatesSummary(report);
  if (action === 'datacube') return datacubeSummary(report);
  // The regions a table's places lie in, minted as places (Hermes, generic.js), are among the places, and said apart.
  const regions = (k) => (k === 'places' && c.regions ? ` (${c.regions.toLocaleString('en-GB')} of them ${c.regions === 1 ? 'a region' : 'regions'})` : '');
  // The regions of an export read with georeferences (pipeline.js annotationSource): how many of them were placed.
  const onImages = (k) => (k === 'annotations' && c['regions on images'] ? `, ${(c['regions placed'] || 0).toLocaleString('en-GB')} of ${count(c['regions on images'], 'regions on images')} placed on a map` : '');
  const counted = ['annotations', 'place names', 'rows', 'features', 'places', 'attestations', 'identity relations', 'candidates', 'candidates given', 'triples', 'triples written', 'table rows', 'observations'].filter((k) => c[k]).map((k) => count(c[k], k) + regions(k) + onImages(k)).join(', ');
  const nErr = report.errors;
  // A table of figures says what became of every cell of its columns of figures (hermes/figures-text.js).
  const cells = conservation(c);
  // Locations the table gives and none, or not all, of which could be read (hermes/generic.js): never under "No problems found."
  const lost = c['locations lost'], gave = c['locations given'];
  const lostWords = !lost ? null : lost < gave ? `${lost.toLocaleString('en-GB')} of the ${gave.toLocaleString('en-GB')} locations your table gives could not be read.`
    : `Your ${count(gave, 'places')} ${gave === 1 ? 'was' : 'were'} read, but ${gave === 1 ? 'its coordinates' : 'none of their coordinates'} could${gave === 1 ? ' not' : ''} be: ${(report.items || []).find((i) => i.kind === 'generic-no-location-read')?.examples[0] ?? 'they are'} ${lostWhy(report)}.`;
  const kept = !lost && (report.items || []).find((i) => i.kind === 'generic-coordinates-kept');
  const keptWords = kept ? `Your places have no location: ${kept.examples.map((x) => `“${x.slice(0, x.lastIndexOf(': '))}”`).join(' and ')} ${kept.examples.length > 1 ? 'look' : 'looks'} like coordinates, but could not be read as degrees.` : null;
  return {
    problems: nErr ? `${nErr.toLocaleString('en-GB')} problem${nErr === 1 ? '' : 's'} found.` : lostWords || keptWords || 'No problems found.',
    counted: [nErr ? lostWords || keptWords : null, counted ? `Read ${counted}.` : '', cells].filter(Boolean).join(' '),
    ...(lostWords || keptWords ? { warn: true } : {}),
  };
}

/** Why the locations of a table were lost, in a few words after the first of them, from the losses reported. */
function lostWhy(report) {
  const has = (k) => (report.items || []).some((i) => i.kind === k);
  if (has('generic-coordinate-not-number')) return 'is not a number of degrees this tool can read';
  if (has('generic-coordinate-range')) return 'is not a latitude and longitude on the earth';
  if (has('generic-coordinate-missing')) return 'is only half of a latitude and longitude';
  if (has('generic-gridref-invalid')) return 'is not a grid reference this tool can read';
  return 'is not a location this tool can read';
}
/** What changed in one example of a version check, a line for each statement only one version makes. */
export function explainedLines(x) {
  return [...x.earlier.map((t) => `Only in the earlier version: ${t}`), ...x.later.map((t) => `Only in the later version: ${t}`)];
}

/**
 * The summary of a version check: whether the append-only rule holds, and what became of the earlier
 * attestations, or, for two copies of a candidate set (counts.of 'candidates'), of its candidates.
 */
function compareSummary(report) {
  const c = report.counts, n = (x) => (x || 0).toLocaleString('en-GB'), what = c.of === 'candidates' ? 'candidates' : 'attestations';
  if (c.earlier === undefined) return { problems: 'The two versions could not be compared.', counted: '' };
  const parts = [`${n(c.unchanged)} unchanged`];
  if (c.changed) parts.push(`${n(c.changed)} changed`);
  if (c.lost) parts.push(`${n(c.lost)} no longer there`);
  const withdrawn = [c.retracted ? `retracts ${n(c.retracted)}` : '', c.superseded ? `replaces ${n(c.superseded)}` : ''].filter(Boolean).join(' and ');
  const nErr = report.errors;
  return {
    problems: nErr ? `${n(nErr)} problem${nErr === 1 ? '' : 's'} found.`
      : c.unchanged === c.earlier ? 'Nothing was deleted or changed.' : 'The append-only rule is not broken, but see the warnings.',
    counted: `Of ${count(c.earlier, `earlier ${what}`)}, ${parts.join(', ')}. The later version has ${count(c.later, what)}, ${n(c.added)} of them new${withdrawn ? `; it ${withdrawn} of the earlier ones` : ''}.`,
  };
}

/** The summary of the Data Cube check (Arithmos): whether any constraint failed, and what was checked, with its count. */
function datacubeSummary(report) {
  const c = report.counts, nErr = report.errors, checks = c.checks || [];
  const failed = checks.filter((x) => x.status === 'fail' && x.blocks).length, warned = checks.filter((x) => x.status === 'fail' && !x.blocks).length;
  return {
    problems: nErr ? `${failed.toLocaleString('en-GB')} ${failed === 1 ? 'constraint' : 'constraints'} failed (${nErr.toLocaleString('en-GB')} ${nErr === 1 ? 'problem' : 'problems'}).` : 'No constraint failed.',
    counted: checks.length ? `Checked ${count(c.observations || 0, 'observations')} against ${count(checks.length, 'constraints')}${warned ? `, ${warned === 1 ? 'one of which warns' : `${warned} of which warn`}` : ''}.` : '',
  };
}

/**
 * The summary of a part of publishing (Agora): whether anything stops publication, and what the
 * part counted. Each part counts in its own words (report.counts.said, a list of short phrases).
 */
function publishSummary(report) {
  const nErr = report.errors, said = report.counts.said || [];
  return {
    problems: nErr ? `${nErr.toLocaleString('en-GB')} problem${nErr === 1 ? '' : 's'} to fix before publishing.` : 'Nothing stops publication.',
    counted: said.length ? said.join(' ') : '',
  };
}

/** The report's groups, in order, with a title and a line saying what each means, for `action` 'check', 'convert' or 'compare'. */
export function groups(action) {
  const checking = action === 'check';
  if (action === 'publish') return [
    { severity: 'error', title: 'Problems', intro: 'These stop the dataset being published as it is.' },
    { severity: 'warning', title: 'Warnings', intro: 'Worth fixing: the dataset can be published, but is harder to find, cite or reuse.' },
  ];
  if (action === 'match' || action === 'apply') return krisisGroups(action);
  if (action === 'datacube') return [
    { severity: 'error', title: 'Problems', intro: 'These make the Data Cube wrong, or the figures in it: fix them before it is published.' },
    { severity: 'warning', title: 'Warnings', intro: 'Worth a look: none of these stops the Data Cube being used, and a sum that fails is sometimes the source\'s own arithmetic.' },
    { severity: 'note', title: 'What was checked', intro: 'Each constraint, with the number of things it evaluated: one with nothing to evaluate is not tested, and never counted as passed.' },
  ];
  if (action === 'revise') return [
    { severity: 'error', title: 'Problems', intro: 'Nothing was written because of these.' },
    { severity: 'warning', title: 'Warnings', intro: 'What the revision did, each named: worth a look before the revised dataset is published.' },
    { severity: 'loss', title: 'Not carried over', intro: 'The revised dataset is PLATO JSON, which has no place for these, so they are left out of it.' },
  ];
  if (action === 'candidates') return candidatesGroups();
  if (action === 'compare') return [
    { severity: 'error', title: 'Problems', intro: 'These break the append-only rule: once a dataset is published, its attestations are added to, never deleted or changed; once a candidate set is issued, its candidates are never deleted or changed.' },
    { severity: 'warning', title: 'Warnings', intro: 'Worth a look; none of these breaks the rule.' },
  ];
  return [
    { severity: 'error', title: 'Problems', intro: 'These must be fixed for the data to be valid PLATO.' },
    { severity: 'warning', title: 'Warnings', intro: 'Worth a look; the data can still be used.' },
    { severity: 'loss', title: checking ? 'Would not be carried over' : 'Not carried over',
      intro: checking ? 'PLATO JSON has no place for these, so a conversion to it would leave them out.' : 'The target format has no place for these, so they are left out.' },
    // A conversion's notes (the flat table's, src/formats/flat.js): what a reader of the output should know.
    checking ? { severity: 'note', title: 'Notes', intro: 'Not problems: what this check could not do with what it was given, and how to let it.' }
      : { severity: 'note', title: 'Notes', intro: 'Not problems, and nothing to fix: what to know when reading the output.' },
  ];
}

// ---- Hermes: matching the columns of a table of places (a CSV file, or plain GeoJSON) to PLATO ----
// The page shows the guess (src/engine/hermes/columns.js, guessColumns) as a table, one choice for
// each column, before anything is checked or converted. The fields are named in plain words here;
// the JSON saved and loaded keeps the engine's own names (the format --columns takes).
/** Each choice a column can be given, in the order the page offers them. `properties` is never one. */
export const COLUMN_CHOICES = {
  name: 'Name', alternativeNames: 'Alternative names', latitude: 'Latitude', longitude: 'Longitude',
  wkt: 'Point or shape, as WKT text', geometry: 'Point or shape, as GeoJSON', gridref: 'Grid reference (Ordnance Survey, Irish Grid)', id: 'Place id', address: "Place's web address",
  type: 'Kind of place', language: 'Language of the name', source: 'Source', locator: 'Where in the source (page, passage)', date: 'Date, as the source writes it',
  start: 'Earliest date', end: 'Latest date', within: 'Region it lies in', split: 'Regions, to split into levels',
  featureClass: 'Feature class (A, H, L, P, R, S, T)', aatType: 'Kind of place, as a Getty AAT identifier', matches: 'Same place elsewhere (web addresses, or wd: gn: ids)', countryCodes: 'Country codes (two letters)', description: 'Description of the place',
  note: 'Keep as a note', skip: "Don't carry over",
};
export const COLUMN_WORDS = {
  heading: 'Which column holds what',
  intro: (geojson) => `These are guesses, made from the ${geojson ? 'names of the properties' : 'column headings'} and the first rows. Check each one and change any that is wrong before you check or convert the file. A column kept as a note is carried over as “column: value” in the notes; one you choose not to carry over is named in the report.`,
  caption: (file, geojson) => `The ${geojson ? 'properties' : 'columns'} of ${file}, three examples of each, and what each will be read as`,
  column: 'Column', examples: 'Examples from the file', readAs: 'Read as', why: 'Why',
  selectLabel: (col) => `Read the column “${col}” as`,
  noExamples: 'empty in the first rows',
  youChose: 'your choice',
  saved: 'as the saved matching says',
  movedTo: (field, col) => `kept as a note, as ${field} is now the column “${col}”, and only one column can be`,
  looking: 'Reading the columns…',
  /** A workbook read as a table of places: which of its sheets is read. */
  sheetLabel: 'Sheet to read',
  sheetTip: 'Only one sheet of a workbook is read. Choosing another reads its columns again; the report names the sheets not read.',
  sheetHidden: (name) => `${name} (hidden)`,
  save: 'Save this matching', load: 'Use a saved matching…', loadLabel: 'A saved matching',
  saveNote: 'Saved as JSON, the file can be used again here, or given to the command line with --columns.',
  base: 'Each place id becomes a web address under the web address given in Options.',
  loaded: (name) => `Using the matching saved in ${name}.`,
  notJson: (name) => `${name} cannot be used: it is not a saved matching (a JSON object of column names, each with what it is read as, in UTF-8).`,
  missing: (col) => `The saved matching does not mention the column “${col}”, so it is kept as a note.`,
  unknown: (col) => `The saved matching mentions a column this file does not have, “${col}”; that part of it is not used.`,
  unusable: (example) => `Part of the saved matching cannot be used, so that column is kept as a note: ${example}.`,
  cannotRead: (message) => `The columns could not be read: ${message}`,
  noIds: 'These places will have no web addresses: they can be checked and converted, but not published or linked until they have ids. Choose a column as the place id, or add one.',
  /**
   * A table with no column of ids or addresses (D1, Stephen 13 Nov 2026): one press numbers the rows.
   * The ids are plain (row-1, row-2…), never made from the names, and are said to be made up.
   */
  noIdsOffer: 'Your table has no column of ids, and a place needs an id to be looked up, linked or published. If it has one, choose “Place id” for that column. If not, the rows can be numbered for you.',
  numberRows: 'Number the rows',
  numberRowsTip: 'Adds a made-up id to each row: row-1, row-2… in the order of the rows in your file. Technical term: a local identifier, from which each place’s web address is made.',
  numberRowsNote: 'The numbers follow the order of the rows, so rows added or moved later change them: keep the file in this order, or add a column of ids of your own when you can.',
  /** The made column's name in the table of columns, and the control that takes it away. */
  rowNumberColumn: 'id (made up: the row’s number)',
  removeNumbers: 'Remove the numbers',
  /** Said once in the report of a run whose ids are the rows' numbers. */
  rowNumberIds: 'The ids of these places are made up: each is its row’s number in the file (row-1, row-2…), because the table has no column of ids and you asked for the rows to be numbered. They follow the order of the rows, so rows added or moved later change them.',
  /** No column is the name or the address: no row can become a place (Hermes's reader ends in "Not one row became a place"). */
  noName: "No column is read as the place's name yet. Under “Read as”, choose Name for the column that holds the names.",
  /** The row the headings are in, where a title stands above them (hermes/heading-row.js): the row read, and the other that may be. */
  headingsFrom: (row) => `The headings are read from row ${row}.${row > 1 ? ' What stands above it is left out.' : ''}`,
  headingsSeem: (row) => `The headings seem to be in row ${row}, not row 1.`,
  headingsUse: (row) => `Use row ${row} as the headings`,
  headingsField: 'The headings are in row', headingsRead: 'Read them from this row',
  /** The columns headed as coordinates and kept as notes (columns.js, keptCoordinates: { column: why }), said once, with why the first is. */
  coordinatesKept: (kept) => {
    const cols = Object.keys(kept), [first] = cols, why = kept[first].replace(/^.*? reads as (latitude|longitude), but /, '').replace(/, so it is kept in the notes$/, '').replace(/^its /, 'the ');
    return `${cols.map((h) => `“${h}”`).join(' and ')} ${cols.length > 1 ? 'look' : 'looks'} like coordinates, but no place has a location from ${cols.length > 1 ? 'them' : 'it'}. In “${first}”, ${why}.`;
  },
  headingsKeep: (row) => `No, row ${row} is right`,
  /** How many places the table has, said as soon as it is read (tableCounts). */
  counted: ({ places, rows, columns, empty, unnamed }) => {
    const n = (k, one, more) => `${k.toLocaleString('en-GB')} ${k === 1 ? one : more}`;
    const left = [empty ? n(empty, 'empty row', 'empty rows') : '', unnamed ? `${n(unnamed, 'row', 'rows')} with no name` : ''].filter(Boolean).join(' and ');
    return `${places === undefined ? n(rows, 'row', 'rows') : n(places, 'place', 'places')}, ${n(columns, 'column', 'columns')}${left ? ` (${left} skipped)` : ''}`;
  },
  /** Beside a column kept as a note whose values look like dates (columns.js, datedColumns): said, and one press reads it so. */
  datesLook: 'These look like dates.',
  namesLook: 'These look like other names for the same places.',
  namesUse: 'Read as other names',
  namesUseLabel: (col) => `Read the column “${col}” as other names`,
  datesUse: 'Read as the date',
  /** A date column whose words are more than years: its days can be worked out by Chronos (src/page/column-dates.js). */
  datesWorded: (example) => `Some of these are not plain years, such as “${example.length > 60 ? `${example.slice(0, 59)}…` : example}”. They are kept in your source’s words, with no earliest or latest day.`,
  datesWork: 'Work out the days',
  datesWorkLabel: (col) => `Work out the days of the dates in the column “${col}”`,
  datesWorking: 'Working out the days…',
  datesFailed: (why) => `The days could not be worked out (${why}). Your table is as it was.`,
  datesAdded: 'worked out by Chronos from the date',
  datesDone: (name, { rows, empty, read, toChoose, refused }) => [`${name} is your table with the days added.`,
    `${read === rows - empty ? (read === 1 ? 'The one date has' : `All ${read} dates have`) : `${read} of ${rows - empty} dates ${read === 1 ? 'has' : 'have'}`} days.`,
    toChoose ? `${toChoose} ${toChoose === 1 ? 'waits' : 'wait'} for you to choose a reading, and ${toChoose === 1 ? 'is' : 'are'} kept as written.` : '',
    refused ? `${refused} could not be read, and ${refused === 1 ? 'is' : 'are'} kept as written.` : ''].filter(Boolean).join(' '),
  datesHome: (place) => `A date that names no place and no ruler was read as one from ${place}.`,
  datesChange: 'Change how they are read',
  datesSave: (name) => `Save ${name}`,
  datesUseLabel: (col) => `Read the column “${col}” as the date`,
  /** A column read as a latitude or longitude, not one of whose examples can be read as degrees. */
  noDegrees: (col, field, example) => `No example in the column “${col}” can be read as a ${field} in degrees (${example}), so no place would have a location from it. Put the numbers into decimal degrees, such as 51.75, or keep the column as a note.`,
  latOnly: 'A column is read as latitude but none as longitude, so no place will have a location from them. Choose the longitude column too, or keep the latitude as a note.',
  lonOnly: 'A column is read as longitude but none as latitude, so no place will have a location from them. Choose the latitude column too, or keep the longitude as a note.',
  /** A column of a gazetteer's ids for which a pattern is suggested (columns.js, guessColumns `suggested`), until it is confirmed. */
  patternSuggested: (col, pattern, cli) => `The column “${col}” seems to hold a gazetteer's ids, but they are not read as web addresses until you confirm the pattern that makes them, ${pattern}: ${cli ? `give it as {"field": "address", "pattern": "${pattern}"} in the mapping given with --columns` : 'tick “Make web addresses” in its row'}.`,
  /** The row control that confirms a suggested pattern. */
  usePattern: 'Make web addresses',
  usePatternLabel: (col, pattern) => `Make the web addresses of the column “${col}” with ${pattern}`,
  /** A region the place lies in (columns.js, "within"): its level, beside the choice. Levels count from the widest. */
  level: 'Level',
  levelLabel: (col) => `The level of the region in the column “${col}”: 1 is the widest`,
  levelTip: 'Regions are numbered from the widest: 1 for the widest (a country, say), then 2, 3… for the regions inside it. Choosing a level another column has swaps the two.',
  levelSwapped: (col, level) => `your choice: level ${level}, swapped with the column “${col}”`,
  /** A column of several regions in one cell, split into levels (columns.js, "split"). */
  splitOn: 'Split on', splitOnLabel: (col) => `What separates the parts of the column “${col}”`,
  splitLevels: 'Levels, narrowest first', splitLevelsLabel: (col) => `The levels the parts of the column “${col}” go to, narrowest first`,
  splitName: "The first part is the place's name",
  splitTip: 'A cell such as “Rotherhithe, Surrey, England” is split where the separator is. Its parts, narrowest first, go to the levels given (1 is the widest): 3, 2, 1 for a parish, a county and a country. Parts beyond the levels given are named in the report.',
  splitLevelsBad: 'Give the levels as whole numbers of 1 or more, each once, separated by commas, narrowest first, such as 3, 2, 1.',
  splitSeparatorEmpty: 'Give what separates the parts, such as a comma.',
  sameLevel: (cols, level) => `${cols.map((c) => `“${c}”`).join(' and ')} are both at level ${level}, and each level is one column: the second is kept as a note. Give each region a level of its own.`,
  gazetteerNotAddress: (col, cli) => `The column “${col}” is named for a gazetteer or a web address, but no column is read as the place's web address, so no row will be linked to a gazetteer's place: each is read as a new place. If “${col}” holds the places' addresses, ${cli ? 'map it to "address" in the mapping given with --columns' : 'choose “Place\'s web address” for it'}.`,
};
/**
 * The warnings a matching deserves before it is used, in words: a column named for a gazetteer
 * (`gazetteer`, columns.js's gazetteerColumns) when no column is the address, no ids or addresses,
 * half a coordinate pair.
 */
export function columnWarnings(mapping, gazetteer = [], suggested = {}, patterns = {}, levels = {}, splits = {}) {
  const fields = new Set(Object.values(mapping || {}));
  const out = gazetteerWarnings(mapping, gazetteer, { suggested, patterns });
  // Two regions at one level (a "within" column's, or a split's parts').
  const at = new Map();
  for (const [h, f] of Object.entries(mapping || {})) {
    const ls = f === 'within' && Object.hasOwn(levels, h) ? [levels[h]] : f === 'split' && Object.hasOwn(splits, h) ? splits[h].levels : [];
    for (const l of ls) at.set(l, [...(at.get(l) || []), h]);
  }
  for (const [l, cols] of at) if (new Set(cols).size > 1) out.push(COLUMN_WORDS.sameLevel([...new Set(cols)], l));
  if (!fields.has('name') && !fields.has('address')) out.push(COLUMN_WORDS.noName);
  if (!fields.has('address') && !fields.has('id')) out.push(COLUMN_WORDS.noIds);
  if (fields.has('latitude') && !fields.has('longitude')) out.push(COLUMN_WORDS.latOnly);
  if (fields.has('longitude') && !fields.has('latitude')) out.push(COLUMN_WORDS.lonOnly);
  return out;
}
/**
 * A warning for each column named for a gazetteer or a web address when no column is read as the
 * address; `cli` words it for the command line. A column with a pattern suggested for its ids
 * (`suggested`, columns.js) and not yet confirmed (`patterns`) is pointed at that pattern instead.
 */
export function gazetteerWarnings(mapping, gazetteer = [], { cli = false, suggested = {}, patterns = {} } = {}) {
  const m = mapping || {}, s = suggested || {}, p = patterns || {};
  const pending = Object.keys(s).filter((h) => Object.hasOwn(m, h) && !Object.hasOwn(p, h));
  // With a column read as the address, only that column's own ids, if it has a pattern still to confirm.
  if (Object.values(m).includes('address')) return pending.filter((h) => m[h] === 'address').map((h) => COLUMN_WORDS.patternSuggested(h, s[h].pattern, cli));
  return [...pending.map((h) => COLUMN_WORDS.patternSuggested(h, s[h].pattern, cli)),
    ...gazetteer.filter((h) => Object.hasOwn(m, h) && !pending.includes(h)).map((h) => COLUMN_WORDS.gazetteerNotAddress(h, cli))];
}
/** A problem with a saved matching (columns.js, resolveColumns: { kind, example }) in words. */
export function columnProblem(p) {
  if (p.kind === 'generic-mapping-missing-column') return COLUMN_WORDS.missing(p.example);
  if (p.kind === 'generic-mapping-unknown-column') return COLUMN_WORDS.unknown(p.example);
  return COLUMN_WORDS.unusable(p.example);
}

// ---- Hermes: a pasted list of names ---------------------------------------------------------------
// The box under the drop zone (src/app.js): a list pasted, one name a line, is read as a table of
// places of one column, "name" (src/engine/hermes/pasted.js), as a file dropped would be.
export const PASTE_WORDS = {
  summary: 'Or paste a list of names',
  label: 'Paste a list of names, one per line',
  use: 'Use this list',
  note: 'Read as a table of places with two columns, “id” (made from each name) and “name”, as a file dropped here would be.',
  empty: 'There are no names to use: paste one name on each line.',
};

// ---- Hermes: Reading options --------------------------------------------------------------------
// The page's one fieldset of reading options (src/app.js), shown only for a format that has some:
// a TEI edition, or a table of places (CSV or plain GeoJSON). Every control is off until chosen; what
// each one does is said in the report (LOSS_TEXT), not here.
export const READING_WORDS = {
  legend: 'Reading options',
  listPlaces: "Read the list of places, each place's first name as its headword",
  headerPlaces: "Read the places in the header (found at, made at), as the editors' words",
  commentaryPlaces: "Read place names in the commentary and notes, as the editors' words",
  sameId: 'Rows with the same id are one place',
  /**
   * A table of one column whose first row is not a heading these tools know (input.js, headingDoubt):
   * ticked beforehand, so that a list of names with no heading keeps its first name; unticked, the
   * first row names the column, as in any other table.
   */
  firstRowIsPlace: 'The first row is a place, not a heading',
  firstRowTip: 'Your file has one column, and its first row is not a heading these tools know (such as “name” or “place”), so it is read as the first place. If the first row is a heading, untick this. Technical term: a table with no header row.',
  /** Said once in the report of a run where nobody said which the first row is (the command line; the page always says). */
  headingDoubt: 'This file has one column, and its first row is not a heading these tools know (such as “name” or “place”), so it may be a place, not a heading. It was read as the heading, so it is not among the places. If it is a place, add a first row “name” above it; on the page, the Reading option “The first row is a place, not a heading” does the same. The example gives the first row.',
  /** Said once in the report of a run read so. */
  firstRowReport: 'The first row of the file was read as a place, not as a heading, as the Reading options say. If the first row is a heading, untick “The first row is a place, not a heading” and run this again.',
  /** Refused: the checkbox ticked with no column read as the place id. */
  sameIdNoId: 'Rows can be one place only when a column is read as the place id. Choose one in the table above first.',
  keysCaption: 'Keys with no web address: make one from each key with a pattern',
  keyPrefix: 'Prefix', keyCount: 'Place names', keyExamples: 'Examples', keyPattern: 'Pattern', keyUse: 'Use',
  noPrefix: '(none)',
  keyPatternLabel: (prefix) => `The pattern for keys ${prefix ? `with the prefix “${prefix}”` : 'with no prefix'}`,
  keyUseLabel: (prefix) => `Use the pattern for keys ${prefix ? `with the prefix “${prefix}”` : 'with no prefix'}`,
  /** A pattern ticked with nothing in it. */
  keyEmpty: (prefix) => `Give a pattern for keys ${prefix ? `with the prefix “${prefix}”` : 'with no prefix'}, or untick it.`,
  keysUnread: (message) => `The keys could not be read: ${message}`,
};

// ---- Hermes: the preview of the first records -------------------------------------------------------
// `plato-tools preview` and the page's "Preview the first 10 records" (src/engine/hermes/preview.js):
// the first records a run reads, shown as PLATO JSON, with what was lost from them so far. A preview
// writes nothing and checks nothing as a whole, and says so wherever it is shown.
const records = (n) => (n === 1 ? 'record' : 'records');
export const PREVIEW_WORDS = {
  button: (n) => `Preview the first ${n} records`,
  tip: 'Reads only the first records, as a conversion reads them, and shows them as PLATO JSON with what was lost from them so far. Nothing is checked as a whole, and nothing is written.',
  heading: 'Preview',
  losses: 'Losses so far',
  noLosses: 'Nothing has been lost from what was read so far.',
  none: 'No records were read.',
  pending: 'Reading the first records…',
  jsonLabel: 'The records, as PLATO JSON',
  /**
   * The line above a preview: "first N of M records" where the whole input was read (so M is known),
   * else "the first N records read; the rest not read". The input is never read to the end to count it.
   */
  line: ({ count, total }) => `${total === null || total === undefined ? `the first ${count.toLocaleString('en-GB')} ${records(count)} read; the rest not read` : `first ${count.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')} ${records(total)}`}; nothing checked or written`,
  /** A format with no preview: said plainly. */
  refused: (what) => `A preview is made only of a table of places (a CSV file, plain GeoJSON or a sheet of a workbook), a TEI edition, or W3C Web Annotations; this is ${what}, which is not previewed. Check or convert it instead.`,
  limit: (given) => `The number of records to preview must be a whole number of at least 1; "${given}" is not.`,
  failed: (message) => `No preview could be made: ${message}`,
  // Why a preview is partial (complete: false), each said where it applies.
  stopped: (n) => `Reading stopped after the first ${n.toLocaleString('en-GB')} ${records(n)}: the rest of the file was not read, so nothing after them, and no problem in it, is shown.`,
  regrouped: "A conversion gathers these attestations by the place each is about once the whole file has been read; here they are shown one by one, as they are read, and a place's other attestations may come later in the file.",
  sameId: 'Rows with the same id are read as one place, and each such place is made once every row has been read, so none is shown here.',
  teiPending: (n) => `${n.toLocaleString('en-GB')} place ${n === 1 ? 'name' : 'names'} read so far ${n === 1 ? 'points' : 'point'} to a <place> later in the file (ref="#…"), and ${n === 1 ? 'waits' : 'wait'} for it, so ${n === 1 ? 'is' : 'are'} not shown: a run gives ${n === 1 ? 'it' : 'them'} after that <place>, which can be near the end of the file.`,
  teiHeld: (n) => `${n.toLocaleString('en-GB')} place ${n === 1 ? 'name' : 'names'} read so far ${n === 1 ? 'is' : 'are'} held until it is known whether the text has an edition div (${n === 1 ? 'it' : 'they'} may be the editors' words), so ${n === 1 ? 'is' : 'are'} not shown.`,
  unreadable: (message) => `The file could not be read past a problem, so the preview stops there: ${message}`,
};

// ---- Hermes: grouping similar spellings for lookup (src/engine/hermes/cluster.js) -------------------
// Grouping never changes the source's spellings: a group the user ticks gives its members a spelling
// to look the place up by, carried beside the record and noted in its attestation.
const listed = (xs, most = 10) => (xs.length > most ? `${xs.slice(0, most).join(', ')} and ${xs.length - most} more` : xs.join(', '));
export const CLUSTER_WORDS = {
  methods: { fingerprint: 'Same letters and words (case, accents, punctuation and word order ignored)', 'ngram-fingerprint': 'Same pairs of letters (spacing ignored too; groups more, wrongly too)', phonetic: 'Sounds alike (Cologne phonetics; groups the most, wrongly too)' },
  // The note on each attestation whose value was grouped: `others` the group's other spellings.
  note: (others, chosen, column) => `${column ? `The column "${column}" grouped` : 'Grouped'} for lookup with: ${listed(others)} (spelling chosen: ${chosen})`,
  unknownMethod: (m, methods) => `"${m}" is not a way of grouping spellings; the ways are ${methods.join(', ')}.`,
  notAnObject: 'The groups of spellings must be one JSON object, {"column name": {"method": "fingerprint", "groups": [{"chosen": "…", "members": ["…", "…"]}]}}.',
  columnShape: (c) => `The groups of spellings for the column "${c}" must be an object with a list of "groups".`,
  groupShape: (c, n) => `Group ${n} of the spellings for the column "${c}" must have a "chosen" spelling and a list of "members", each a spelling.`,
  memberTwice: (c, m) => `The spelling "${m}" is in two groups for the column "${c}", so which spelling it is looked up by cannot be told. Keep it in one group.`,
  // The report: groups for a column the file does not have.
  noColumnKind: 'Groups of spellings for a column the file does not have were not used',
  // The page.
  button: 'Group similar spellings…',
  tip: 'Finds spellings in one column that may be the same name (Rotherhith, Rotherhithe), for you to group so that the place is looked up by one spelling. Nothing is changed unless you tick a group, and the names in the PLATO file always keep the source’s spelling.',
  legend: 'Group similar spellings for lookup',
  intro: 'Tick a group to look its spellings up by the spelling chosen. The names in the PLATO file keep the source’s own spellings; each grouped row gets a note saying what it was grouped with.',
  columnLabel: 'Column', methodLabel: 'How', find: 'Find groups', close: 'Close',
  finding: 'Reading the column…',
  none: (column, n) => `No spellings in "${column}" group together this way (${n.toLocaleString('en-GB')} different ${n === 1 ? 'value' : 'values'} read).`,
  found: (k, column, n) => `${k.toLocaleString('en-GB')} ${k === 1 ? 'group' : 'groups'} of similar spellings in "${column}" (${n.toLocaleString('en-GB')} different values read). None is used until you tick it.`,
  caption: (column) => `Groups of similar spellings in "${column}"`,
  use: 'Use', spellings: 'Spellings (rows)', chosen: 'Look up as',
  useLabel: (chosen) => `Use the group looked up as “${chosen}”`,
  chosenLabel: (first) => `The spelling to look up the group of “${first}” by`,
  chosenEmpty: 'Give a spelling to look the group up by, or untick it.',
  ticked: (n) => (n ? `${n} ${n === 1 ? 'group' : 'groups'} ticked: ${n === 1 ? 'its' : 'their'} rows are looked up by the spelling chosen.` : 'No group is ticked, so no spelling is grouped.'),
  loaded: (n, columns) => `${n} ${n === 1 ? 'group' : 'groups'} of spellings loaded with the matching, for ${columns.map((c) => `"${c}"`).join(', ')}.`,
  cannotRead: (message) => `The column could not be read: ${message}`,
  // A ticked group that "Find groups" did not find again: kept, still ticked, after the groups found.
  savedNotFound: 'From the saved matching, not found this way.',
  tickedNotFound: 'Ticked before, not found this way.',
  carried: (n) => `${n.toLocaleString('en-GB')} ticked ${n === 1 ? 'group' : 'groups'} not found this way ${n === 1 ? 'is' : 'are'} kept at the end of the list, still ticked.`,
};

// Krisis: review screen
// What the page says while matches are reviewed one subject place at a time (src/app.js).
const IDENTITY_WORDS = { exactMatch: 'the same place', closeMatch: 'much the same place', related: 'a related place' };
export const review = {
  /** "12 of 340 places reviewed; this is place 13." */
  progress: ({ reviewed, total }, at) => `${reviewed.toLocaleString('en-GB')} of ${count(total, 'places')} reviewed${at ? `; this is place ${at.toLocaleString('en-GB')}` : ''}.`,
  /** Coordinates, longitude and latitude, as "51.4545° N, 2.5879° W"; or that there are none. */
  point: (p) => (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    ? `${Math.abs(p[1]).toFixed(4)}° ${p[1] < 0 ? 'S' : 'N'}, ${Math.abs(p[0]).toFixed(4)}° ${p[0] < 0 ? 'W' : 'E'}` : 'no coordinates'),
  /** Other names than the label: "Also: Bristow, Brigstowe"; empty when there are none. */
  names: (label, names) => { const other = [...new Set((names || []).filter((n) => n && n !== label))]; return other.length ? `Also: ${other.join(', ')}` : ''; },
  /** How alike and how far: "names 93% alike, 1.2 km apart"; "names 88% alike, qualifier rule: Chipping, …" when only that rule suggested it. */
  facts: (c) => [`names ${Math.round((c.similarity_score || 0) * 100)}% alike`,
    ...(c.rule === 'qualifier' ? [`qualifier rule: ${c.qualifier}`] : []),
    Number.isFinite(c.distance_km) ? `${c.distance_km < 10 ? c.distance_km.toFixed(1) : Math.round(c.distance_km).toLocaleString('en-GB')} km apart` : 'distance not known'].join(', '),
  /** A decision taken, in words: "Decided: the same place (exact match)". */
  decision: (d) => !d ? 'Not decided yet'
    : d.kind === 'match' ? `Decided: ${IDENTITY_WORDS[d.identityType] || d.identityType}`
    : d.kind === 'not-this' ? 'Decided: not this one'
    : `Decided: different places, because ${d.basis}`,
  candidates: (n) => (n ? `${n === 1 ? 'One candidate' : `${n} candidates`} in the other dataset:` : 'No candidates in the other dataset.'),
  /** A place of the other dataset already accepted as the same as another of yours (work.js acceptedFor): said, never refused. */
  acceptedFor: (labels) => `Already accepted for ${labels.join(', ')}.`,
  /** A candidate of the other dataset whose kind of place conflicts with yours (work.js kindOfCandidate): ranked after the others, never left out. */
  kindConflict: (theirs, yours) => `Ranked down: ${theirs}, where yours is ${yours}; after the other candidates. Decide on it yourself.`,
  basisLabel: 'Why are these different places? Say what shows it: this is recorded with the attestation.',
  basisNeeded: 'Say why they are different places before recording it.',
  none: 'No matches were suggested, so there is nothing to review. With a lower threshold for how alike names must be, or a greater distance, there may be some.',
  allDone: 'Every place has been reviewed. Finish to make the attestations, or choose "all places" to look again.',
  nameNeeded: 'Give your name first: each attestation records who made it.',
  badOrcid: 'Your ORCID is not written as one: it is sixteen digits in four groups, the last of which may be an X, such as 0000-0002-1825-0097, or the same as a web address, https://orcid.org/0000-0002-1825-0097. Correct it in the options, or leave it empty: until then the review cannot be saved or finished.',
  saved: (name) => `Saved the review as ${name}.`,
  /** When a resumed review was made from other files than those chosen now. */
  differs: (names) => `This review was made from other files than the ones chosen: ${names.join(', ')}. Its places may no longer match the data.`,
  noDataset: 'Choose the dataset this review was made from first; it is needed to finish.',
  /** A review resumed before any dataset is chosen. */
  noDatasetYet: 'No dataset is chosen yet. You can look through the review, but to finish it, choose the dataset it was made from, then resume the review again.',
  /** A review resumed with files chosen that are not data these tools read. */
  notRecognisedYet: 'The files chosen were not recognised as data these tools read. You can look through the review, but to finish it, choose the dataset it was made from, then resume the review again.',
  /** Finish pressed with files chosen that are not data these tools read: the reviewer is still in the review. */
  notRecognisedAtFinish: 'The files chosen were not recognised as data these tools read, so the review cannot be finished with them. Save the review, choose the dataset it was made from, and resume the saved review to finish it.',
  /** A dataset given to matching that is not data these tools read ('subjects' or 'others'). */
  notRecognised: (which) => `${which === 'subjects' ? 'Your dataset' : 'The other dataset'} was not recognised as data these tools read, so nothing was matched`,
  /** The options' lists of qualifiers (src/engine/krisis/qualifiers.js), one checkbox each. */
  qualifierLegend: 'Matching: names that differ only by a qualifier (Chipping Ongar and Ongar)',
  qualifierNote: 'A pair of names that differ only by a word or phrase on a list chosen here is suggested at 0.88, and marked "qualifier rule" in the review. Only words that rarely mark a separate place are listed. Lists marked unmeasured have not been tried on real data.',
  /** One list's checkbox: "French (unmeasured)". */
  qualifierList: (l) => `${l.label}${l.status === 'unmeasured' ? ' (unmeasured)' : ''}`,
  /** Beside the column choices of a table while a review is open, when they cannot be changed. */
  columnsLocked: 'Locked while a review is open: the review reads the dataset by the matching of columns it was made with.',
};

// Krisis: the review's progress kept in this browser as it is made (src/lib/review-progress.js): the one
// line under "Save the review", and its buttons. `where`: 'browser' (between visits) or 'tab' (working
// data is not kept between visits). `at`: when what is kept was last changed.
const keptAt = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const keptWhere = (where) => (where === 'tab' ? 'for this tab only (your working data is not kept between visits)' : 'in this browser');
export const REVIEW_KEPT = {
  kept: (where) => `Your progress in this review is kept ${keptWhere(where)} as you go, and put back when you open the review here again. It is sent nowhere. Save the review to have it in a file.`,
  restored: ({ at, reviewed, fileReviewed }, where) => `Your progress kept ${where === 'tab' ? 'for this tab' : 'in this browser'} on ${keptAt(at)} has been put back: ${count(reviewed, 'places')} reviewed, where the file opened has ${fileReviewed.toLocaleString('en-GB')}. It is kept ${keptWhere(where)} as you go, and sent nowhere.`,
  offered: ({ at, reviewed, fileReviewed }, where) => `${where === 'tab' ? 'This tab' : 'This browser'} keeps other progress in this review, from ${keptAt(at)}: ${count(reviewed, 'places')} reviewed, where the file opened has ${fileReviewed.toLocaleString('en-GB')}. It is not put back unless you ask, and is replaced when you next decide.`,
  cleared: 'Cleared: nothing of this review is kept in this browser now. What is on the page stays, and is kept again from your next decision; to see the file as it was saved, open it again.',
  notKept: 'This browser would not keep your progress in this review: save the review to keep it.',
  /**
   * The review is longer than the tab's storage has room for (with "keep working data" off; or IndexedDB refused): it is
   * in the page alone. `chars`: how long it is as kept. Said as a warning: what is lost and when, and the two ways out.
   */
  tooBig: ({ chars }) => `This review is too big to be kept for this tab: ${chars >= 5_500_000 ? `it is about ${Math.round(chars / 1e6).toLocaleString('en-GB')} million characters, and the browser gives a tab room for about 5 million` : 'the browser has no room left in this tab’s storage for it'}. `
    + 'Your decisions are on this page only: reloading the page or closing the tab loses any that are not saved. Save the review to have them in a file, or turn on “Keep my working data between visits” (in Permissions): the review is then kept in this browser, where there is far more room.',
  clear: 'Clear what is kept',
  use: 'Use what is kept',
  /** A review opened from what this browser kept, with no file chosen (the offer below): what was put back, and that no file has it. */
  reopened: ({ at, reviewed }, where) => `Your review as it was kept ${where === 'tab' ? 'for this tab' : 'in this browser'} on ${keptAt(at)} has been put back: ${count(reviewed, 'places')} reviewed. No file has this yet: save the review to have it in one. It is kept ${keptWhere(where)} as you go, and sent nowhere.`,
  /**
   * The offer made as the page opens with no review on it: a match review begun outside a workflow, kept here and never
   * saved to a file (src/lib/review-progress.js, latestOffer). Never made with "keep working data" off.
   */
  offer: {
    heading: 'A review you did not save is kept in this browser',
    what: ({ name, at, reviewed, total }) => `${name}, as you left it on ${keptAt(at)}: ${reviewed.toLocaleString('en-GB')} of ${count(total, 'places')} reviewed. No file has these decisions, and they have been sent nowhere.`,
    open: 'Open the review kept in this browser',
    later: 'Not now',
    discard: 'Discard it',
    laterSaid: 'It stays kept: it is offered again when you next open this page, and put back if you open its file.',
    discarded: (name) => `Discarded: nothing of ${name} is kept in this browser now.`,
    gone: 'That review is no longer kept in this browser (it was cleared, here or in another tab).',
  },
};

// Krisis: matching. What the match review (src/engine/krisis/) says, on the page and the command line.
const KRISIS_PHASES = { matching: 'Comparing the names', applying: 'Making the attestations', checking: 'Checking the new dataset with the version check', revising: 'Revising against the previous release' };
const KRISIS_DATASETS = { subjects: 'Places to match', others: 'Other dataset' };
const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** The summary of a matching: how many places were compared, and how many suggestions were found for how many. */
function matchSummary(report) {
  const c = report.counts, nErr = report.errors;
  if (c.subjects === undefined) return { problems: 'The two datasets could not be matched.', counted: '' };
  const already = [c.linked ? `${plural(c.linked, 'pair')} already linked` : '', c.judgedDifferent ? `${plural(c.judgedDifferent, 'pair')} already said to be different places` : '',
    c.tooFar ? `${plural(c.tooFar, 'pair')} alike in name but further apart than the greatest distance` : ''].filter(Boolean);
  return {
    problems: nErr ? `${plural(nErr, 'problem')} found.` : c.candidates ? `${plural(c.candidates, 'possible match', 'possible matches')} to review.` : 'No possible matches found.',
    counted: `Compared ${plural(c.subjects, 'place')} with ${plural(c.others, 'place')} of the other dataset; ${plural(c.suggestedFor, 'place has', 'places have')} suggestions.`
      + (already.length ? ` Not suggested: ${already.join('; ')}.` : ''),
  };
}
/**
 * The summary of a revision (Mneme, src/engine/revise.js): what it kept, replaced, retracted and added, in the
 * engine's own line (counts.said), and what the version check found of the dataset written.
 */
function reviseSummary(report) {
  const c = report.counts, nErr = report.errors, said = c.said || [], v = c.versionCheck;
  if (c.attestations === undefined) return { problems: nErr ? `${plural(nErr, 'problem')} found.` : '', counted: '' };
  const checked = v ? ` The version check against the previous release (${plural(v.earlier, 'attestation')}) found nothing deleted or changed: the revised dataset has ${plural(v.later, 'attestation')}, ${v.added.toLocaleString('en-GB')} of them new${v.retracted || v.superseded ? `; it ${[v.retracted ? `retracts ${v.retracted.toLocaleString('en-GB')}` : '', v.superseded ? `replaces ${v.superseded.toLocaleString('en-GB')}` : ''].filter(Boolean).join(' and ')} of the earlier ones` : ''}.` : '';
  return {
    problems: nErr ? `${plural(nErr, 'problem')} found.` : 'The new version was revised: nothing published is deleted or changed.',
    counted: said.join(' ') + checked,
  };
}
/** The summary of finishing a review: the attestations made, and with the dataset output, what the version check found. */
function applySummary(report) {
  const c = report.counts, nErr = report.errors, v = c.versionCheck;
  if (c.attestations === undefined) return { problems: nErr ? `${plural(nErr, 'problem')} found.` : '', counted: '' };
  // Krisis: a changed decision withdraws the earlier answer (withdraw.js), and one made again is not written again.
  const made = `Made ${plural(c.attestations, 'new attestation')}: ${c.matchAttestations.toLocaleString('en-GB')} accepting ${plural(c.relations - c.distinctAttestations, 'match', 'matches')}, ${c.distinctAttestations.toLocaleString('en-GB')} saying that two places are different${c.retracted ? `, ${c.retracted.toLocaleString('en-GB')} withdrawing an earlier answer (plato:Retracts)` : ''}.`
    + (c.replaced ? ` ${plural(c.replaced, 'earlier answer was', 'earlier answers were')} taken out of the draft and replaced.` : '')
    + (c.unchanged ? ` ${plural(c.unchanged, 'decision was', 'decisions were')} in the dataset already, saying the same, and not written again.` : '');
  if (!v) return { problems: nErr ? `${plural(nErr, 'problem')} found.` : c.attestations ? 'The review was made into attestations.' : 'Nothing to write.', counted: made };
  const kept = v.changed || v.lost ? `the version check found ${[v.changed ? `${plural(v.changed, 'attestation')} changed` : '', v.lost ? `${plural(v.lost, 'attestation')} no longer there` : ''].filter(Boolean).join(' and ')}`
    : 'the version check found nothing deleted or changed';
  return {
    problems: nErr ? `${plural(nErr, 'problem')} found.` : 'The review was added to the dataset.',
    counted: `${made} The dataset of ${plural(c.places || 0, 'place')} had ${plural(v.earlier, 'attestation')}, and has ${v.later.toLocaleString('en-GB')} with ${v.added.toLocaleString('en-GB')} added; ${kept}.`,
  };
}
function krisisGroups(action) {
  return action === 'match' ? [
    { severity: 'error', title: 'Problems', intro: 'These stopped places being matched: a place that is not matched is not suggested.' },
    { severity: 'warning', title: 'Warnings', intro: 'Worth a look; the suggestions can still be reviewed.' },
  ] : [
    { severity: 'error', title: 'Problems', intro: 'Nothing was written because of these.' },
    { severity: 'warning', title: 'Warnings', intro: 'Worth a look before the attestations are added to the dataset.' },
    { severity: 'loss', title: 'Not carried over', intro: 'The dataset written is PLATO JSON, which has no place for these, so they are left out of it.' },
  ];
}
/** The note each attestation a review makes carries, saying how it came about. */
export function krisisNote(kind, algorithm) {
  return kind === 'match'
    ? `Accepted by the reviewer in a match review (PLATO tools, Krisis), from suggestions made by comparing names (${algorithm}).`
    : `The reviewer judged these to be different places in a match review (PLATO tools, Krisis), rejecting a suggestion made by comparing names (${algorithm}).`;
}
/**
 * The note an attestation made from a language model's suggestion carries (src/engine/hermes/text/
 * attest.js and dataset.js): who suggested it, with which prompt and when, and that a person confirmed
 * it (and linked it to a place, when `linked`); the model's guess at the kind of place when the reviewer
 * did not confirm one; and the span the model gave when the reviewer adjusted it. A name the reviewer
 * added (`addedBy`) says that, and that no model suggested it.
 */
export function hermesTextNote({ model, provider, prompt, date, kindGuess, adjustedFrom, addedBy = false, linked = true }) {
  let n = addedBy
    ? `Added by the contributor, who marked it in the text: no model suggested it (${date})${linked ? '; linked by the contributor' : ''}.`
    : `Suggested by ${model} (${provider}), prompt ${prompt}, ${date}; confirmed ${linked ? 'and linked ' : ''}by the contributor.`;
  if (kindGuess) n += ` The model's guess at the kind of place, not confirmed: ${kindGuess}.`;
  if (adjustedFrom) n += ` The contributor adjusted the span from characters ${adjustedFrom[0]} to ${adjustedFrom[1]}.`;
  return n;
}
/** Words of a work file of place names in a text (src/engine/hermes/text/work.js, dataset.js). */
export const TEXT_WORDS = {
  /** The rights statement of a copy of a work file for sharing, when none was given with the text. */
  noRights: "No statement of the text's rights was given when this file was made: the quotations in it are the contributor's to answer for.",
  /** The dataset made of the names confirmed in a text (src/engine/hermes/text/dataset.js). */
  dataset: {
    noReviewer: 'Name the reviewer before making the dataset: each attestation names the person who confirmed the name.',
    noBase: 'Give the base address the places found in the text have their addresses under: a web address such as https://example.org/my-places/. Each place found in the text has no address of its own, and the lookup records what the gazetteer matches it with against this one.',
    nothingConfirmed: ({ suggested, rejected, undecided }) => `No name in the text has been confirmed: ${suggested} suggested, ${rejected} rejected, ${undecided} not yet decided. Nothing was written: confirm at least one name in the review.`,
    title: (source) => `Places in ${source}`,
    description: (source, reviewer) => `Made by PLATO tools from the place names ${reviewer} confirmed in ${source}, found by a language model or added by the reviewer: one place for each distinct spelling, and one attestation for each confirmed occurrence, citing the characters of the text. A place has no identification yet, unless the reviewer gave an address.`,
  },
  /** What a copy for sharing holds in place of the text. */
  quotedContext: "The text itself is not in this file. The passages quoted around each name are short, and are under the text's own rights, stated with them.",
};
/** What finishing a review with the dataset output says (src/engine/krisis/apply.js), and matching's own warnings. */
export const KRISIS_TEXT = {
  /** A list of qualifiers asked for that there is not (src/engine/krisis/qualifiers.js). */
  noSuchQualifierList: (id, known) => `There is no list of qualifiers "${id}": the lists are ${known.join(', ')}, or none.`,
  qualifierListsNotArray: (given) => `The lists of qualifiers are given as a list of their ids, such as ["fr"], not ${JSON.stringify(given)}.`,
  /** The other dataset gives no title, so the attestations would cite it by its file's name. */
  othersTitleIsFileName: (name) => `The other dataset does not give its title, so each attestation of this review would cite it as its source by its file's name, ${name}, and a published attestation is never changed. Give the other dataset's title (in the options on the page, or --others-title on the command line) before you finish.`,
  noDataset: 'Choose the dataset this review was made from: the new attestations are added to it. Nothing was written.',
  datasetNotRead: 'The dataset could not be read to the end, so it was not written with the new attestations',
  datasetHasProblems: 'The dataset has problems of its own, which finishing a review does not list or change. The new attestations were still added; check the dataset by itself to see them.',
  /** The subject dataset came in another format than a PLATO JSON document. */
  datasetNowPlatoJson: (input) => `Your dataset is ${formatName(input)}; the dataset written with the new attestations is a PLATO JSON document (place-centric), whatever format it came in. What PLATO JSON has no place for is listed below, if anything.`,
  notInDataset: 'A place the review made attestations about is not in the dataset, so its attestations have nowhere to go and nothing was written. Is this the dataset the review was made of? The example gives the place.',
  notAppendOnly: 'The version check found that the dataset written does not keep all of the original, which is a fault in the tools (please report it); nothing was written.',
  notChecked: 'The dataset written could not be checked with the version check, so nothing was written',
  /** The base address given to finish a review of spreadsheet tables is not the one it was matched with. */
  baseDiffers: (reviewed, given) => `The review was made with ${reviewed ? `the base address ${reviewed}` : 'no base address'} for the places of your spreadsheet tables, and ${given ? `${given} is given now` : 'none is given now'}, so the places may not have the addresses the review gives them. Give the same base address as when matching.`,
  /** A mapping of a table's columns given to finish a review is not the one the review was made with. */
  columnsDiffer: 'The columns of your table are read as given now, which is not how they were read when matching: the places may not be the ones the review was made of. Use the same matching of columns as when matching.',
  /** A mapping of a table's columns given to match by is not one a work file can keep. */
  columnsNotAMapping: 'The matching of columns given is not one: it must be {"column name": "field"}, each column given the name of a field (or, made into web addresses, {"field": "address", "pattern": "…{id}…"}).',
  /** The version check does not find every new attestation in the dataset written. */
  notAllAdded: (made, added) => `The review made ${plural(made, 'new attestation')}, but the version check finds ${plural(added || 0, 'attestation')} added to the dataset written, which is a fault in the tools (please report it); nothing was written.`,
};
// Krisis: a decision changed after its answer was written (src/engine/krisis/withdraw.js).
export const KRISIS_WITHDRAW = {
  retractNote: 'Withdrawn by the reviewer, who changed this decision in a match review (PLATO tools, Krisis).',
  unchanged: 'Decisions this review has already written into the dataset, saying the same, are not written again. The count says how many.',
  nothingNew: 'Every decision of this review that makes an attestation is in the dataset already, saying the same, so there is nothing new to write.',
  retracted: 'Earlier answers of this review that a changed decision no longer holds are withdrawn (plato:Retracts), not deleted: the dataset keeps them, so that what it said before can still be read, and the new answer, if any, is written beside each. The count says how many.',
  unlinked: 'Answers this review wrote before its suggestions were exported as a candidate set do not point at the candidates they answer (promotedFrom). That is not a change of decision, so nothing new is written for them, and they stay as they were. The count says how many.',
  byName: 'Earlier answers withdrawn here were recognised as yours by your name alone, as one of you (the answer, or this Finish) gives no ORCID. Each retraction is made in the name the answer was made in. Check that they are yours. The count says how many.',
  replaced: 'This dataset is not published, and the review chose to replace earlier answers (in the Finish area): those a changed decision no longer holds are taken out, and the new answers written in their place, so the dataset keeps no record of them. The count says how many.',
  replaceNotForPublished: 'The review chose to replace earlier answers, but this dataset is published, and a published answer is never taken out: changed decisions withdraw the earlier answers instead (plato:Retracts).',
  replaceNeedsDataset: 'The review chose to replace earlier answers, which can only be taken out of the dataset written, not out of a file of the new attestations only. Nothing was written. Finish with the dataset written (the default), or choose to withdraw them.',
  notADraftChoice: (v) => `What to do with an earlier answer in a dataset not yet published is "withdraw" or "replace", not ${JSON.stringify(v)}.`,
  reviewerDiffers: (was, now) => `This review was saved, or last finished, by ${was.name}${was.orcid ? ` (${was.orcid})` : ''}, and is finished now by ${now.name}${now.orcid ? ` (${now.orcid})` : ''}. Earlier answers are withdrawn only when they are the reviewer's own, so the answers of the other will be left as they are. Check the reviewer's name and ORCID.`,
  finishedBefore: (last) => `This review was finished before (${last.output}${last.at ? `, ${last.at.slice(0, 10)}` : ''}), but the dataset given holds none of its answers: it may be the dataset the review was made of, not the one written. Finished on it, a decision changed since cannot withdraw the earlier answer. If that dataset was published or kept, finish on it instead.`,
  recorded: 'This Finish is recorded in the review (what was written, and by whom), so that a later Finish can tell the dataset it wrote: save the review again.',
  notAllReplaced: (want, got) => `The review takes out ${plural(want, 'earlier answer')}, but the version check finds ${plural(got || 0, 'answer')} taken out of the dataset written, which is a fault in the tools (please report it); nothing was written.`,
  addressed: 'Earlier answers withdrawn here had no web address of their own (@id), which a withdrawal must point to: each is given the address Agora\'s minting would give it, and nothing else in it changes. The count says how many.',
  unaddressed: 'Places of this review are not under the dataset\'s base address, so the attestations about them are given no web address (@id) here, and a later change of decision cannot withdraw them. Give the dataset its base address (its uriSpace, or the base address in the options). The count says how many attestations.',
  notRead: 'The dataset was not given, so the answers this review may already have written into it could not be read: if a decision has changed since, the earlier answer is not withdrawn. Finish with the dataset chosen.',
  bundlesOthers: 'An earlier answer of yours that a changed decision contradicts also says that the place is the same as places this review did not suggest for it, so withdrawing it would withdraw those too. Nothing was written. Withdraw it by hand, or decide on those places in this review. The example names the answer and those places.',
  withUndecided: 'An earlier answer withdrawn because a decision changed also names places this review no longer decides on (a decision taken back), and is withdrawn with them. Decide on them again if they still hold. The example names the place and those places.',
  unaddressable: 'An earlier answer of yours that a changed decision contradicts has no web address (@id), and its place is not under the dataset\'s base address, so it cannot be given one and nothing can withdraw it. Nothing was written. Give the dataset its base address (its uriSpace, or the base address in the options). The example names the place.',
  unaddressedEarlier: 'An earlier answer of yours that a changed decision contradicts has no web address (@id), which a withdrawal must point to, and a file of the new attestations only cannot give it one. Nothing was written. Finish with the dataset written (the default), which gives it its address, or give the dataset addresses with Agora\'s minting first. The example names the place.',
  notAllWithdrawn: (want, got) => `The review withdraws ${plural(want, 'earlier answer')}, but the version check finds ${plural(got || 0, 'answer')} withdrawn in the dataset written, which is a fault in the tools (please report it); nothing was written.`,
};
// Krisis: the suggestions exported as a candidate set (src/engine/krisis/candidates.js), and the
// answers that point back at them (promotedFrom), on the page and the command line.
/** "3 candidates were already published …": the count of candidates an export left out. */
const leftOutText = (n) => `${plural(n, 'candidate was', 'candidates were')} already published in an earlier candidate set and ${n === 1 ? 'is' : 'are'} left out of this one; answers to ${n === 1 ? 'it point at its earlier IRI' : 'them point at their earlier IRIs'}.`;
export const KRISIS_CANDIDATES = {
  leftOut: leftOutText,
  allLeftOut: (n) => `Every candidate of this review was already published in an earlier candidate set, so there is nothing new to publish and no candidate set was written. ${leftOutText(n)}`,
  workFileOnly: 'What the work file keeps for the review (each suggestion\'s distance and description of the other place, the decisions, the reviewer\'s place in the review) is not part of a candidate set and is not exported: a candidate records only what the software suggested. The decisions become attestations when the review is finished.',
  noDatasetIri: 'The dataset of the places matched has no address of its own (its gazetteer has no @id), and a candidate set must say which dataset its suggestions are for. Give the dataset an @id in its gazetteer header, match again, and export then.',
  noCandidates: 'This review has no suggestions, so there is no candidate set to export.',
  badIssued: (d) => `The date of issue must be written as YYYY-MM-DD, not ${d}.`,
  badSetIri: (iri) => `The candidate set's address must be a web address (an IRI), not ${iri}.`,
  setIriTaken: (iri) => `The address ${iri} is an earlier candidate set's, given as such; a new set needs an address of its own.`,
  notASet: (where) => `${where} is not a PLATO candidate set: it must have the profile candidate-set, a candidateSet with an @id, and candidates each with an @id, subject, object and algorithmVersion.`,
  earlierSetN: (n) => `Earlier candidate set ${n}`,
  previousNotGiven: (iris) => `This review was last exported against ${iris.length === 1 ? 'an earlier candidate set' : 'earlier candidate sets'}, ${iris.join(', ')}, which ${iris.length === 1 ? 'is' : 'are'} not given now. Give ${iris.length === 1 ? 'it' : 'them'} again: without ${iris.length === 1 ? 'it' : 'them'}, candidates already published would be published again.`,
  earlierForAnother: (iri, theirs, ours) => `The earlier candidate set ${iri} is for another dataset (${theirs}), not for ${ours}.`,
  noAlgorithm: (id) => `Candidate ${id} does not say which software suggested it (algorithm_version).`,
  noGeneratedAt: (id) => `Candidate ${id} does not say when it was suggested (generated_at).`,
  sameHash: (h) => `Two suggestions are the same: they have the same place, the same other place, the same software and the same settings, so they are one suggestion, and no candidate set was written. (Both hash to ${h}.)`,
  earlierExportNotGiven: 'This review was exported before, as the candidate set named here, which is not given now as an earlier set. If that set was published, give it as an earlier candidate set and export again: otherwise its candidates are published a second time, under new addresses. If it was not published, this set replaces it.',
  /** The candidate set's title and description. */
  title: (subjects, others, issued) => `Matches suggested for ${subjects} in ${others}, ${issued}`,
  /** What a review by gazetteer lookup only sought its suggestions in, for the title and description. */
  gazetteers: (titles) => (titles.length ? titles.join(', ') : 'a gazetteer'),
  description: (subjects, others, algorithm) => `What PLATO tools (Krisis) suggested by comparing names (${algorithm}), as it suggested it, for the places of ${subjects} in ${others}. What the reviewer made of each suggestion is in the dataset, in the attestations whose identity relations point here through promotedFrom.`,
  // Finishing a review that was exported (apply.js).
  notUnderSet: 'A suggestion the review answers has an address that is not under the candidate set last exported from this review, nor under an earlier candidate set given, so nothing was written. Export the suggestions again, or give the candidate set the address belongs to.',
  notInSet: 'A suggestion the review answers is not in the candidate set given that its address belongs to, or is there for other places, so nothing was written. Is this the candidate set exported from this review?',
  givenNotASet: 'A candidate set given is not one these tools can point into, so nothing was written',
  givenForAnother: 'A candidate set given is for another dataset than the one reviewed, so nothing was written',
  givenNotValid: 'A candidate set given does not match the PLATO JSON Schema for candidate sets, so nothing was written',
  noGazetteerId: 'The dataset written has no address of its own (its gazetteer has no @id), so it cannot list the candidate sets its new attestations answer (candidateSets), and nothing was written. Give the dataset an @id in its gazetteer header.',
  setsNotWritten: 'The candidate sets the new attestations answer could not be added to the dataset\'s header, which is a fault in the tools (please report it); nothing was written.',
  notExported: 'Some of the suggestions the review answers are in no candidate set exported from it, so their answers do not say which suggestion they answer (promotedFrom). Export the suggestions again before finishing to include them.',
  publishSets: 'The new attestations answer suggestions in these candidate sets, and point at them (promotedFrom). Publish each candidate set wherever the dataset is published, so that the answers can be followed to what they answer.',
  // The page (src/app.js, the review screen).
  earlierGiven: (n) => `${plural(n, 'earlier candidate set')} given: ${n === 1 ? 'its' : 'their'} candidates will be left out of the set exported.`,
  saveReviewToo: 'Save the review as well: it now records each candidate\'s address, which finishing points at.',
};
/** The summary of exporting a candidate set: how many candidates it holds, and how many were left out. */
function candidatesSummary(report) {
  const c = report.counts, nErr = report.errors;
  if (c.candidates === undefined) return { problems: nErr ? `${plural(nErr, 'problem')} found.` : 'The candidate set could not be made.', counted: '' };
  if (!c.candidates) return { problems: 'No candidate set was written: every candidate was published already.', counted: leftOutText(c.leftOut) };
  return {
    problems: nErr ? `${plural(nErr, 'problem')} found.` : 'The suggestions were exported as a candidate set.',
    counted: `It holds ${plural(c.candidates, 'candidate')}${c.lengthened ? `, ${plural(c.lengthened, 'of which has', 'of which have')} a longer address to tell it from another` : ''}.${c.leftOut ? ' ' + leftOutText(c.leftOut) : ''}`,
  };
}
const candidatesGroups = () => [
  { severity: 'error', title: 'Problems', intro: 'No candidate set was written because of these.' },
  { severity: 'warning', title: 'Warnings', intro: 'Worth a look before the candidate set is published.' },
  { severity: 'loss', title: 'Not exported', intro: 'A candidate set has no place for these.' },
];
/** What a run says when its caller stopped it (options.signal, in src/engine/pipeline.js). */
export const RUN_TEXT = {
  stopped: 'Stopped before the end, as asked: only what was read before then was checked, and nothing was written',
};
// ---- Chora (the map viewer and editor) -----------------------------------------------------------
/**
 * What a drawing's notes say of how it was made, since PLATO has no term for it: "Drawn by hand on
 * the Natural Earth basemap at zoom 9 in PLATO tools (Chora)". A pasted basemap is not named: its
 * site may be a private one, and the notes are published with the dataset.
 */
export const PASTED_BASEMAP = 'a basemap pasted by the contributor';
export const choraDrawingNote = ({ basemap = 'Natural Earth', zoom } = {}) =>
  `Drawn by hand on ${basemap === PASTED_BASEMAP ? basemap : `the ${basemap} basemap`}${Number.isFinite(zoom) ? ` at zoom ${Math.round(zoom)}` : ''} in PLATO tools (Chora)`;

// Adopting a location from a gazetteer match (src/engine/chora/adopt.js). Both notes give the record's
// address verbatim, so that the two attestations of one adoption can be paired by their text.
/** A record as the notes name it: its address, then its name, upstream source and id there. */
// A WHG record of its own (namespace whg) is named with its contributed dataset: its name and id, which outlast a re-upload's change of record id.
const ownRecord = (sourceName, dataset) => `the gazetteer's own record${sourceName || dataset ? `, from dataset ${[sourceName ? `"${sourceName}"` : null, dataset ? `(${dataset})` : null].filter(Boolean).join(' ')}` : ''}`;
const recordWords = ({ record, name, sourceName, namespace, localId, dataset }, more = []) =>
  `${record} (${[name ? `"${name}"` : null, namespace ? `upstream source: ${sourceName ? `${sourceName} (${namespace})` : namespace}` : ownRecord(sourceName, dataset), localId ? `id ${localId}` : null, ...more].filter(Boolean).join('; ')})`;
/** The identity's notes. */
export const choraAdoptIdentityNote = (r) =>
  `Accepted in PLATO tools (Chora) when adopting the location of World Historical Gazetteer record ${recordWords(r)}. The location copied from the record is a separate attestation.`;
/**
 * The copied geometry's notes. `licence` and `whgLicence` are SPDX ids or null; `fallback` says the
 * record could not be fetched and WHG's representative point was taken instead; `linked` that the
 * identity was already in the dataset, so none was recorded with this.
 */
export const choraAdoptGeometryNote = ({ licence, whgLicence, fetched, fallback = false, linked = false, ...r }) => {
  const record = recordWords(r, [`licence ${licence || 'not stated'}`, `World Historical Gazetteer's own licence: ${whgLicence || 'not stated'}`]);
  return `${fallback ? `World Historical Gazetteer's representative point for record ${record}, copied` : `Copied from World Historical Gazetteer record ${record}`}, fetched ${String(fetched).slice(0, 10)};`
  + `${fallback ? " the record itself could not be fetched, so this is only WHG's representative point, not the record's geometry;" : ''}`
  + ' coordinates rounded to 7 decimal places; in PLATO tools (Chora). '
  + (linked ? 'The identity with this record was already recorded in the dataset.' : 'The identity with this record is a separate attestation.');
};
/**
 * The notes of a location taken with those of the other matched places, in one go (chora/locate.js). `r` names the
 * record (as choraAdoptGeometryNote's); `licence` its source's SPDX id or null; `answered` when the gazetteer gave
 * the answer the location was in (with `fromRecord`, when the record itself was read); `identityType` how the
 * review recorded the match, which this does not change; `batch` the one go it was part of; `unknownBy` the name of
 * whoever chose to use a source whose licence is not stated, for this batch (recorded here, on the location itself);
 * `passedOver` the other records the place was matched to, none of which may be used, each { record, why }.
 */
const LOCATE_PASSED = { 'unknown-licence': 'no licence is stated for its source', 'not-redistributable': 'its source does not allow copying', 'no-location': 'it has no location on record',
  related: 'matched as related, not as the same place', 'several-locations': 'it gives more than one location', 'bad-location': 'its location cannot be held as it is', 'no-record': 'it has no address in the gazetteer' };
export const locateGeometryNote = ({ licence, whgLicence, answered, fromRecord = false, identityType, batch, unknownBy = null, passedOver = [], ...r }) => {
  const record = recordWords(r, [`licence ${licence || 'not stated'}`, `World Historical Gazetteer's own licence: ${whgLicence || 'not stated'}`]);
  return `${fromRecord ? `Copied from World Historical Gazetteer record ${record}` : `World Historical Gazetteer's representative point for record ${record} (one point standing for the place, not the record's full shape), copied from its answer to the lookup`}, of ${String(answered).slice(0, 10)};`
    + ` coordinates rounded to 7 decimal places; in PLATO tools, with the locations of the other matched places (batch ${batch}).`
    + ` The review had recorded this record as a match (${identityType}); only the location is added here, and how the two are matched is not changed.`
    + (passedOver.length ? ` The place was matched to ${passedOver.length + 1} records; this is the only one whose location may be used (not used: ${passedOver.map((x) => `${x.record}, ${LOCATE_PASSED[x.why] || x.why}`).join('; ')}).` : '')
    + (unknownBy ? ` The gazetteer does not state a licence for this record's source: ${unknownBy} chose to use it all the same, for this batch.` : '');
};
const nPlaces = (n, word = 'place') => `${n.toLocaleString('en-GB')} ${n === 1 ? word : `${word}s`}`;
/**
 * What taking the matched places' locations would do, in one sentence, before anything is done (chora/locate.js,
 * the counts of a plan): "Use the locations of 5 of 7 matched places; 1 has no location on record; 1 left out
 * because its licence is not stated." Every place matched is in exactly one of the counts. `leftWhy` (a plan's:
 * { <status>: n }) says why the places left for the person are, each in its own words; without it, only how many.
 */
export function locateWords(c, leftWhy = null) {
  const n = (k) => c?.[k] || 0, s = (k, one, many) => (n(k) === 1 ? one : many);
  const head = n('use') ? `Use the locations of ${n('use').toLocaleString('en-GB')} of ${nPlaces(n('matched'), 'matched place')}`
    : n('matched') ? `None of the ${nPlaces(n('matched'), 'matched place')} has a location that can be used` : 'No place was matched in the review, so there is no location to use';
  const parts = [
    n('located') ? `${n('located')} already ${s('located', 'has', 'have')} a location` : null,
    n('noLocation') ? `${n('noLocation')} ${s('noLocation', 'has', 'have')} no location on record` : null,
    n('unknownLicence') ? `${n('unknownLicence')} left out because ${s('unknownLicence', 'its', 'their')} licence is not stated` : null,
    n('notRedistributable') ? `${n('notRedistributable')} left out because ${s('notRedistributable', 'its source does', 'their sources do')} not allow copying` : null,
    n('leftForYou') ? `${n('leftForYou')} left for you to place by hand${leftWhy && Object.keys(leftWhy).length ? ` (${Object.entries(leftWhy).map(([k, m]) => `${m}: ${LOCATE_TEXT.why[k] || k}`).join('; ')})` : ''}` : null,
    n('notRecorded') ? `${n('notRecorded')} skipped because ${s('notRecorded', 'its match is', 'their matches are')} not recorded in this dataset` : null,
  ].filter(Boolean);
  return [head, ...parts].join('; ') + '.';
}
/** What the step that takes the matched places' locations says (chora/locate.js; src/methodos/page.js). */
export const LOCATE_TEXT = {
  'work-unreadable': 'The review cannot be read, so no location was taken',
  'no-name-for-choice': 'Using a source with no licence stated is your choice, recorded in your name with each such location: give your name (“Your name”, under the review), and press again. Nothing was written.',
  notAsked: 'Nobody was asked whether to take the matched places\' locations, so none was taken: the dataset is as it was.',
  declined: 'The matched places\' locations were not taken: the dataset is as it was.',
  /** What a location is, said before any is taken. */
  point: 'Each location is the one point the gazetteer gives for the record (its representative point), not the record\'s full shape.',
  /** In whose name the locations will be recorded, said beside the button. */
  who: (name, fromReview) => (name ? `They will be recorded in the name of ${name}${fromReview ? ', the reviewer named in the review (no name is held on this page)' : ''}.` : 'No name is held yet: give yours (“Your name”, under the review) before you press.'),
  'no-name': 'Each location is recorded in the name of whoever took it: give your name (as for the review), and try again. Nothing was written.',
  'bad-name': 'The name given cannot be recorded with the locations, so nothing was written',
  'dataset-not-read': 'The dataset could not be read to the end, so no location was taken',
  'not-kept': 'The dataset written with the locations did not pass the check that nothing else in it changed, so it is not kept',
  nothing: 'No matched place has a location that can be used, so the dataset is as it was.',
  located: 'Already has a location, so nothing was added.',
  noLocation: 'The gazetteer gave no location for the record matched.',
  unknownLicence: 'Left out: the gazetteer does not state a licence for the record\'s source.',
  notRedistributable: 'Left out: the record\'s source does not allow it to be copied.',
  leftForYou: 'Left for you to place by hand.',
  notRecorded: 'Skipped: the match is not recorded in this dataset as one of this review\'s.',
  why: {
    'several-matches': 'more than one record was matched, each with a location',
    'several-locations': 'the record gives more than one location',
    'bad-location': 'the record\'s location cannot be held as it is',
    related: 'the record was matched as related, not as the same place',
    'no-record': 'the record matched has no address in the gazetteer',
  },
  /** Beside the box that lets a source with no stated licence be used. */
  unknownLabel: (n) => `Use ${n === 1 ? 'it' : 'them'} anyway (recorded)`,
  /** The box's own words: how many ticking it would add, and, of the places left out for the licence, how many it would not. */
  unknownBox: (adds, left) => `${adds} left out because ${adds === 1 ? 'its' : 'their'} licence is not stated: use ${adds === 1 ? 'it' : 'them'} anyway (recorded)`
    + (left > adds ? `. The other ${left - adds} would then have more than one location that may be used, and ${left - adds === 1 ? 'stays' : 'stay'} left for you` : ''),
  unknownWarning: 'The gazetteer does not say under what licence these may be reused. If you use them, your name and this choice are written into the note of each of those locations, where anyone reusing your data can read it.',
  go: (n) => `Use the locations of ${nPlaces(n)}`,
  skip: (n) => (n ? 'Go on without them' : 'Go on'),
  done: (n, name, unknown) => `The locations of ${nPlaces(n)} were added, each with where it came from (${name}).${unknown ? ` ${unknown} of them from a source whose licence is not stated, by your choice, which is recorded with each.` : ''}`,
  undone: (title) => `The locations are taken out again: the workflow is back at “${title}”, with the dataset as it was before them.`,
};
/** What an adoption tells the person adopting, beside the attestations (adopt.js, notes), by kind. */
export const CHORA_ADOPT_TEXT = {
  'already-linked': 'This place is already recorded as the same as this record, so only its location is added.',
  'loosely-linked': 'This place is already linked to this record, but not as the same place: using the record here records that it is.',
  'licence-restricted': (spdx) => `The record's source is licensed ${spdx}; this may bear on how the copied location can be reused.`,
  'licence-unknown': "The gazetteer does not say under what licence the record's source may be reused.",
  'unstable-id': "This is one of the gazetteer's own records, whose id may change if its dataset is uploaded again: its name and dataset are kept in the notes.",
  'representative-point-only': "The record could not be fetched, so only the one point the gazetteer gives for the record is offered, not the record's own shape.",
  // Refusals: nothing is recorded. ('geometry' and 'when' give their own reasons.)
  'no-address': 'This place has no web address of its own in the dataset, so nothing can be recorded about it here. Give it one first.',
  denied: 'The dataset already says this place and this record are different places. To change that, review the matches again, under “Find in gazetteers”.',
  unavailable: "The record's source does not allow the gazetteer to pass it on, so nothing is copied: the record was consulted, not copied. You can draw the location yourself, citing the record as evidence.",
  'no-geometry': "There is no location to use: choose one of the record's locations.",
  'no-record': 'This suggestion has no address in the gazetteer, so it cannot be used.',
  'same-address': "This place's address is the record's own, so it is already that record: only its location is added.",
  error: (why) => `This could not be used: ${why}`,
  /** A lookup or a record fetch that gave no answer (adopt.js lookupProblem). */
  problem: {
    quota: "The World Historical Gazetteer's allowance of requests for today is spent. Your token is kept: try again tomorrow.",
    auth: 'The World Historical Gazetteer refused the token. Give it again (from your WHG profile), or forget it.',
    permission: 'The World Historical Gazetteer is not allowed in Permissions now, so nothing was sent.',
    rate: 'The World Historical Gazetteer still refused the search as one too many after waiting. Try again in a minute.',
    network: 'The World Historical Gazetteer could not be reached. Try again when it can.',
    server: 'The World Historical Gazetteer refused or failed the request. Try again later.',
    unanswered: 'The World Historical Gazetteer did not answer this search; this is not a finding that it has no such place. Try again.',
  },
};
/** Where an adopt search looks, in words (adopt.js adoptScope): "within Lancashire (WHG gn:2644974), in GB", or ''. */
const scopeWords = ({ labels = [], ids = [], countries = [] } = {}) => [
  labels.length ? `within ${labels.join(' or ')} (WHG ${ids.join(', ')})` : '',
  countries.length ? `in ${countries.join(' or ')}` : '',
].filter(Boolean).join(', ');
/** Chora's panel for adopting a location (src/chora/adopt-ui.js), in words. */
/**
 * The WHG token's field, the same on the main page's lookup panel and Chora's adopt panel
 * (src/lib/token-field.js): empty with where to get the token, then masked with where it is kept.
 */
export const TOKEN_FIELD = {
  label: 'Your WHG token',
  placeholder: 'From your profile on whgazetteer.org',
  mask: '••••••••',
  remember: 'Remember my token',
  forget: 'Forget the token',
  /** Beside the field once a token is given: where it is kept. */
  remembered: 'Token remembered in this browser',
  forTab: 'Token kept for this tab only',
  /** The same place, once the gazetteer has refused it: until another is given. */
  refused: 'This token was refused',
  /** Under the field, always: how to give it, and that forgetting it does not revoke it (never a message on Forget). */
  help: 'Press Enter to use it in this tab only, or Remember my token to keep it in this browser. Forgetting a token does not revoke it: only regenerating it in your WHG profile does.',
  /** The last of that alone, once there is a token (in a scholar-facing workflow). */
  revoke: 'Forgetting a token does not revoke it: only regenerating it in your WHG profile does.',
  /** Before that: where to get one, whose link opens in a new tab (src/lib/token-field.js, tokenHelpHtml). */
  get: { before: 'No token yet? Sign in at ', site: 'whgazetteer.org', href: 'https://whgazetteer.org/', tab: ' (opens in a new tab)', after: ' (the account is free), open your profile, and copy the token shown there.' },
};
export const CHORA_ADOPT_PAGE = {
  find: 'Find in a gazetteer…',
  /** Why the button is disabled, shown beside it. */
  noAddress: 'This place has no web address of its own in your data yet, so a gazetteer’s record cannot be used for it: give it one first.',
  heading: 'Find in the World Historical Gazetteer',
  queryLabel: 'The name to look for',
  /**
   * What a search sends besides the name (#32), said beside it: the type, the name's language (its own tag,
   * when the name typed is one of the place's), and where it looks (adopt.js adoptScope), or nowhere in particular.
   */
  sends: ({ lang, ...scope }) => {
    const where = scopeWords(scope);
    return `Sent: the name, with the type Place${lang ? `, its language (${lang})` : ''}, ${where ? `looked for only ${where}` : 'looked for everywhere'}.`;
  },
  where: (scope) => scopeWords(scope),
  noName: 'Type a name to look for: nothing is sent without one.',
  widen: 'Search everywhere',
  narrow: (where) => `Search ${where} again`,
  noneWithin: (where) => `The gazetteer found nothing of that name ${where}. Nothing wider is searched unless you ask.`,
  notApplied: (where) => `The gazetteer could not look ${where} (it has no outline of the region), so it answered nothing. Nothing wider is searched unless you ask.`,
  tokenNeeded: 'Give your WHG token first: WHG answers only searches that carry one. It is kept as Permissions says.',
  send: 'Look up',
  sending: 'Asking the World Historical Gazetteer…',
  close: 'Close',
  /** How the candidates are ordered (adopt.js rankCandidates), said once above them. */
  order: { point: "In order of distance from this place's own location.", box: (from) => `Those inside the area of ${from === 'related' ? 'the places it is related to' : 'its countries'} first, each group in the gazetteer's order.`, none: "Nothing to measure distance from: the gazetteer's own order." },
  none: 'The gazetteer found nothing of that name.',
  caveat: 'Nothing is chosen for you: the gazetteer’s score only compares each suggestion with its best one, and its confidence is about the name alone.',
  distance: (km) => `${km.toLocaleString('en-GB')} km away`,
  inside: 'inside the area', outside: 'outside the area',
  noCoords: 'no coordinates given, so not on the map',
  sameSpelling: 'same spelling',
  linked: 'Already recorded in your dataset as the same place as this record.',
  loose: 'Already linked to this record in your dataset, but not as the same place.',
  denied: 'Your data says this is a different place (to change that, review the matches again, under “Find in gazetteers”).',
  krisisUnsaved: 'Decisions made in the review of matches, and not yet saved into the file open here, are not seen.',
  preview: 'Show the record',
  useLocation: 'Use its location',
  notThis: 'Not this one',
  different: 'Different places? Record it in the review of matches ↗',
  dismissed: (n) => `${n === 1 ? 'One suggestion' : `${n.toLocaleString('en-GB')} suggestions`} set aside as not this one, for this visit only.`,
  fetching: 'Fetching the record…',
  geometries: "The record's locations: choose one",
  role: 'What it marks',
  basis: 'Why they are the same place (optional, kept with your decision)',
  adopt: 'Use it: this place is that record, and is located there',
  adoptLinked: 'Use the record’s location',
  consulted: 'This record was consulted, not copied: its source does not allow it to be passed on.',
  drawInstead: 'Draw it yourself, citing the record as consulted',
  drawArmed: (name) => `Draw on the map: the next drawing for this place cites ${name} as consulted.`,
  adopted: (n) => `Taken: ${n === 2 ? 'the match and the location are' : 'the location is'} waiting to be saved.`,
  pendingItem: (name) => `Location taken from ${name}`,
  consultedItem: (name) => `Cites ${name} as consulted (nothing copied from it)`,
  when: (t) => `dated ${t}`,
  noRecordGeometry: 'The record gives no location.',
  repOnly: 'the one point WHG gives for the record',
  cluster: 'This place is linked to a WHG cluster page; whether it holds this record is not known.',
  cancelDraw: 'Cancel',
  reloadLoses: 'The gazetteer search on screen, and its answers (anything taken from it is kept).',
};
/** A hand-drawing's notes, after how it was drawn, for a record consulted and not copied (adopt.js consultedParts). */
export const choraConsultedNote = (r) =>
  `Drawn consulting World Historical Gazetteer record ${recordWords(r)}, whose source does not allow it to be passed on: nothing was copied from it.`;
/**
 * A run refused because another tab of the main page holds the working files: the browser lets one
 * tab at a time hold them (src/engine/worker.js, sqlitePool), and its own words for that are not ours.
 */
export const POOL_BUSY = 'Another tab of PLATO tools in this browser is working on a file. Wait for it to finish, or close it, then try again.';
/** After Cancel, the run it ended still held the working files when the new engine gave up waiting (worker.js, afterCancel). */
export const CANCEL_RELEASING = "The cancelled run's files are still being released; try again in a moment.";
/** This tab could not let go of the working files it was granted in part (worker.js, letGo). */
export const POOL_STUCK = 'PLATO tools could not free its storage in this tab. Reload the page and try again.';
/**
 * The browser refuses the page its private file storage (navigator.storage.getDirectory(), which every run
 * writes its working files to: src/engine/worker.js): Firefox in a private window, and any browser without
 * it. Said by the main page as it loads, in place of the run buttons, and by Chora; the browser's own
 * words name an API, not a remedy.
 */
export const NO_STORAGE = 'This browser window does not let the page keep working files, so the tools cannot run here: use an ordinary window, not a private one.';
/** Whether an error's words are that refusal: Firefox's, SQLite's (no storage at all), and a browser's for a `navigator.storage` that is not there. */
export const storageRefused = (message) =>
  /Security error when calling GetDirectory|Missing required OPFS APIs|navigator\.storage|reading 'getDirectory'|Storage directory access is denied/.test(String(message ?? ''));
/**
 * The browser has the file storage, but not the part of it the engine needs: its worker writes its working
 * files and every output through FileSystemFileHandle.createSyncAccessHandle() (src/engine/worker.js), which
 * GNOME Web and other WebKitGTK browsers lack ("Backend does not support this operation"), or it has no
 * navigator.storage at all. Asked for as the page loads (src/app.js, engineProbe), and said in place of the
 * run buttons, which stay off; a private window is not the matter, so NO_STORAGE's remedy is not given.
 */
export const NO_ENGINE_STORAGE = 'This browser cannot run the tools: it lacks the file storage they keep their working files in. Use a current Chrome, Edge or Firefox.';
/** Whether an error's words are that lack, met by a run (or by Chora's engine) all the same. */
export const engineStorageLacking = (message) =>
  /Backend does not support this operation|createSyncAccessHandle is not a function|createSyncAccessHandle is undefined/.test(String(message ?? ''));
/**
 * The browser's allowance of storage for this site ran out while a run wrote its result (src/engine/output-file.js):
 * nothing is kept of it, and no step is done by it. Until November 2026 the result was cut short and called good.
 */
export const NO_ROOM = 'This browser has no room left for the result, so nothing was written: free some of the storage it allows this site, or use the command line for a file of this size.';
/** Whether an error's words are that: the engine's own, the browser's (QuotaExceededError), or SQLite's of its working database. */
export const noRoom = (message) => String(message ?? '') === NO_ROOM || /QuotaExceededError|database or disk is full/.test(String(message ?? ''));
/**
 * Chora's map is drawn with WebGL (MapLibre), which a browser may have turned off, or a window may be without
 * (a remote desktop, a virtual machine, Firefox's "resist fingerprinting", a graphics driver it refuses). The map
 * is not made; Chora's panel says so, and its engine starts all the same, so that the dataset, its places and their
 * cards, the gazetteer and the save still work (src/chora/app.js, src/chora/map.js).
 */
export const NO_WEBGL = 'The map cannot be shown: it needs the browser’s 3D graphics (WebGL), which this browser or window has turned off. The rest of the tools work: the places can still be found, read and saved here.';
/** The engine's own files (its script, SQLite's WebAssembly, PLATO's schemas, all from this site) did not arrive: the connection, not the data. Nothing is stuck. */
export const NOT_DOWNLOADED = 'The tools could not be downloaded: check the connection and press the button again.';
/**
 * Whether an error's words are a failed download of those files: SQLite's abort when its WebAssembly does
 * not arrive ("Aborted(NetworkError: … Failed to load '…/sqlite3-….wasm'.). Build with -sASSERTIONS for more
 * info."; WebKit's names no file: "Aborted(NetworkError:  A network error occurred.)…"), a module that could not be fetched, and each browser's words for a fetch that got no answer.
 */
export const downloadFailed = (message) =>
  /^Aborted\(NetworkError\b|\.wasm\b.*(Failed to load|failed|NetworkError)|(Failed to load|failed to asynchronously prepare|NetworkError)[^\n]*\.wasm\b|both async and sync fetching of the wasm failed|dynamically imported module|Importing a module script failed|NetworkError when attempting to fetch resource|^(TypeError: )?(Failed to fetch|Load failed)\.?$/i.test(String(message ?? '').trim());
/** How a drawing traced from a historical map was made; it follows georefNote's fixed template, after it (src/engine/chora/trace.js). */
export const choraTracingNote = ({ zoom } = {}) =>
  `Traced by hand from a georeferenced historical map${Number.isFinite(zoom) ? ` at zoom ${Math.round(zoom)}` : ''} in PLATO tools (Chora).`;
/**
 * Why Chora does not open what was chosen as a dataset (src/engine/worker.js, chora-load): the readers'
 * reason, but for a georeference, whose reason on the main page (input.js GEOREF_REASON) is to drop it
 * with the Recogito export it places; on Chora it is shown under Historical maps.
 */
export const CHORA_GEOREF_REASON = 'This file is a georeference, not a dataset: it records where a scanned historical map sits on the modern map (a IIIF Georeference Annotation). To show the map, paste it, or its address, under Historical maps, and open a dataset here to draw on.';
export const choraLoadFailure = (input) => (input?.format === 'georef' ? CHORA_GEOREF_REASON : input?.reason);
/**
 * How a drawing traced WITH ASSISTANCE from a historical map was made: a shape proposed from the map's
 * ink, then accepted or edited by hand. This is the one place its words are made (a citation of the
 * software may later be added beside it); it follows georefNote's sentences (src/engine/chora/trace.js).
 * The shape is attested, not computed: a person accepted it. `a` is the draft's trace.assisted: { mode
 * 'area' | 'line', params (tolerance, colour, bridge), scale (1/s of full resolution: the last part's),
 * scales (each part's, a line carried on from several clicks), epsilon (image pixels), gaps (a line's,
 * jumped), holes: { dropped } (an area's holes left out when it was accepted: a drawing is an outline) };
 * `edits` countEdits' { moved, added, removed, proposed }; `version` the tools'; `uncited`, the title of
 * the map it was proposed from when it has since been moved off that map (so the map is not cited);
 * `proposedFrom`, the title of the map it was proposed from when that is not the map cited (or the one whose
 * citation was dropped): it was moved onto another map and traced from that ('' when its title is not known).
 */
export function choraAssistedNote(a, edits, { version, zoom, uncited = null, proposedFrom = null } = {}) {
  const p = a.params || {};
  const by = a.mode === 'area' ? 'filling an area' : 'following a line';
  const tol = a.mode === 'area' || p.colour ? `tolerance ${fmt(p.tolerance)}` : 'by its darkness';
  const scales = (a.scales?.length ? a.scales : [a.scale]).filter(Number.isFinite);
  const lo = Math.min(...scales), hi = Math.max(...scales);
  const at = scales.length && lo !== hi ? `at 1/${lo} to 1/${hi}` : `at 1/${scales.length ? lo : a.scale}`;
  const eps = a.epsilon > 0 ? `simplified to within ${fmt(a.epsilon)} image pixels` : 'not simplified';
  const gaps = a.mode === 'area'
    ? (p.bridge > 0 ? `, gaps of up to ${fmt(p.bridge * a.scale)} image pixels bridged` : '')
    : `, ${a.gaps || 0} gap${a.gaps === 1 ? '' : 's'} bridged`;
  const n = a.holes?.dropped || 0;
  const holes = n > 0 ? `; its ${n} hole${n === 1 ? '' : 's'} left out, as drawings are outlines;` : ',';
  const done = !edits || (!edits.moved && !edits.added && !edits.removed)
    ? 'accepted as proposed'
    : `edited by hand: moved ${edits.moved}, added ${edits.added}, removed ${edits.removed}, of ${edits.proposed} proposed`;
  const off = uncited !== null ? ` Its citation of the map it was traced from${uncited ? ` (“${uncited}”)` : ''} was dropped: the drawing was moved off that map, or that map could not place it, or the basemap was chosen instead.` : '';
  return `Traced with assistance in PLATO tools (Chora)${version ? ` ${version}` : ''}${Number.isFinite(zoom) ? ` at zoom ${Math.round(zoom)}` : ''}: proposed from ${proposedFrom === null ? 'the map\'s ink' : proposedFrom ? `the ink of “${proposedFrom}”` : 'the ink of another map'} by ${by} (${tol}, ${at} of full resolution, ${eps}${gaps})${holes} then ${done}.${off}`;
}
const fmt = (x) => (Number.isFinite(x) ? String(Math.round(x * 100) / 100) : '?');
/**
 * What the ink panel says of a shape proposed (src/chora/ink.js): `mode` 'area' | 'line', `scale` (read at 1/scale of
 * full resolution), `gaps` jumped, `holes` (an area's), `ends` (a line's last part: why each end stopped, as the engine's
 * follow gives it; 'fork' where it stopped at a fork it could not judge, its end drawn back to where the two ways part).
 */
export function inkProposedText({ mode, scale, gaps = 0, holes = 0, ends = null }) {
  const forks = mode === 'line' && Array.isArray(ends) ? ends.filter((e) => e === 'fork').length : 0;
  const found = `${gaps ? `, ${gaps} gap${gaps === 1 ? '' : 's'} jumped (dotted)` : ''}${holes ? `, with ${holes} hole${holes === 1 ? '' : 's'}` : ''}`;
  const some = ['', 'a fork', 'two forks', 'three forks', 'four forks'][forks] ?? `${forks} forks`;
  const fork = forks ? ` It stopped short of ${some} it could not judge (two ways on, alike): Shift-click the way the line goes to carry it on.` : '';
  return `${mode === 'area' ? 'An area' : 'A line'} proposed (dashed orange), read at 1/${scale} of full resolution${found}.${fork} Enter accepts it, Esc lets it go${mode === 'line' && !forks ? '; Shift-click carries the line on' : ''}.`;
}
/**
 * The ends of a line proposed from one or more clicks (src/chora/ink.js: a Shift-click carries a line on, as another
 * result): every result's ends in order, so that a fork any one of them stopped at is still said after the line is
 * carried on past another; null when no result knows its ends (an older worker's).
 */
export function lineEnds(results) {
  const known = results.filter((r) => Array.isArray(r?.ends));
  return known.length ? known.flatMap((r) => r.ends) : null;
}
/** The sentence a feature traced carries when its uncertainty radius is the one the user gave for the map (src/chora/traced.js). */
export const choraTracedRadiusNote = (km) => `Its uncertainty radius (${km} km) is the tracer's own estimate for this map, not computed.`;
/**
 * Tracing a historical map into a new dataset, in Chora (src/chora/traced.js and app.js; Stephen's decisions
 * of 14 October 2026): the panel, its settings, the name form over the map, and the list of what is traced.
 */
export const CHORA_TRACE = {
  heading: 'Trace into a new dataset',
  intro: 'Trace a map shown into a dataset of its own: each feature you trace becomes a place, named as the map writes it, and cites the map and its georeference.',
  noMap: 'Add a georeferenced map above, and trace it into a new dataset of its own.',
  button: 'Trace into a new dataset',
  intoOpen: 'Trace it into the dataset open',
  tracingThis: 'Being traced: see “Trace into a new dataset” below.',
  workflowStep: "This workflow's step: add the map under Historical maps, then trace it into a new dataset (“Trace into a new dataset”). Its save does the step.",
  settingsFor: (title) => `Tracing “${title || 'a historical map'}” into a new dataset. Settled once, for the map; each can be changed for one place as you go.`,
  baseQuestion: 'Web address for your identifiers: your places will have their web addresses under it',
  baseHelp: 'Needed: every place you trace is given its address under it as you name it. It is the “Web address for your identifiers” in Options, which this changes too.',
  baseFixed: 'Fixed now: the dataset traced into is made, under it.',
  baseOfOpen: "The web address the dataset open gives for its own identifiers, as its file gives it: every place traced into it is given its address under it, whatever Options say.",
  beginInto: 'Trace into it',
  noOpenBase: (title) => `“${title || 'The dataset open'}” does not say under what web address its places are published, so a place traced into it could not be given an address of its own. Give the dataset that address (in its file: uriSpace in PLATO JSON, or base_uri on a spreadsheet's about sheet) and open it again, or trace the map into a new dataset of its own with no dataset open.`,
  titleFixed: "The dataset's own title, as its file gives it.",
  titleQuestion: "The dataset's title",
  dateQuestion: "The map's date, as you would cite it",
  dateHelp: "Filled in from the map's own date where its description gives one. It is written as the map's date, as you give it, with its years read from it.",
  dateEach: 'Date each place by the map: what it shows is as of then',
  languageQuestion: 'The language of the names on the map (a code: en, la, fr…)',
  languageHelp: 'Given to every name you trace, and changed for one name in the form where it differs.',
  scriptQuestion: 'The names are written in',
  latinScript: 'Latin letters (a romanised form)',
  defaultsSummary: 'What each feature marks, and how well it is known, until you say otherwise',
  defaultsHelp: 'A point stands for the place, a line or an area is the extent of the feature (a route only where you say so), each approximate. Each can be changed for one feature in the list.',
  radiusQuestion: 'An uncertainty radius of your own for this map, in km (optional)',
  radiusHelp: "Given to every feature you trace, and said in its notes to be your estimate. The georeference's own error is said in the notes, and never made the radius.",
  outlineQuestion: "Look the places up within the map's outline: the gazetteer lookup's Scope becomes the area the map covers",
  begin: 'Make the dataset, and trace',
  keepSettings: 'Keep these settings',
  needBase: 'Give the web address for your identifiers: one beginning https://, under which every place traced is given its own.',
  badLanguage: (v) => `“${v}” is not a language code such as en, la or fr: correct it, or leave it empty.`,
  badRadius: 'The uncertainty radius must be a distance in kilometres, 0 or more, or empty.',
  tracing: (map, dataset, n, unnamed) => `Tracing “${map}” into “${dataset}”: ${n.toLocaleString('en-GB')} place${n === 1 ? '' : 's'} traced${unnamed ? `, ${unnamed.toLocaleString('en-GB')} not named yet` : ''}.`,
  howTo: 'Draw a point, line or area on the map with no place chosen, or press “New place”: name it, and press Enter. Cancel lets the drawing go.',
  newPlace: 'New place',
  resume: (title) => `Go on tracing “${title || 'the map'}”: the dataset made from it, not yet saved`,
  mapGone: (title) => `“${title || 'The map'}” is not shown now: add it again under Historical maps to trace from it. What is drawn meanwhile is drawn on the background map, and cites no map.`,
  changeSettings: 'Change the settings',
  stopTracing: 'Stop tracing',
  scopeSet: (n) => `The lookup's Scope is the map's outline, ${n.toLocaleString('en-GB')} corners: the gazetteer is asked only for places within it. It is shown under Scope, and can be changed there.`,
  scopeNot: (why) => `The map's outline could not be made the lookup's Scope (${why}): set its area under Scope if you want one.`,
  listHeading: 'Traced from the map',
  listCount: (n, from, to) => (n ? `${n.toLocaleString('en-GB')} traced${n > to - from + 1 ? `, showing ${from.toLocaleString('en-GB')}–${to.toLocaleString('en-GB')}` : ''}, the latest first.` : 'Nothing traced yet.'),
  notNamed: 'Not named yet',
  nameIt: 'Name it',
  notTraced: 'drawn on the background map, not traced from the map',
  defaulted: "(the map's defaults)",
  radiusMine: (km) => `radius ${km} km, your estimate`,
  partOf: (name) => `Part of “${name}”`,
  edit: 'Edit the name',
  whatPoint: 'A point drawn: name the place it marks, as the map writes it.',
  whatLine: 'A line drawn: name the feature, as the map writes it.',
  whatArea: 'An area drawn: name the place, as the map writes it.',
  whatNone: 'Name the new place, and draw it on the map: a point, a line or an area. Then press Enter.',
  whatEdit: (name) => `Changing the name of “${name}”.`,
  toponymQuestion: 'The name, as the map writes it',
  labelQuestion: 'Its label in lists',
  labelHelp: '(how it is shown in lists, not what the map says: the name, unless you change it)',
  labelPlaceholder: 'the name, as written',
  kindQuestion: 'What kind of place it is',
  nameLanguage: 'The language of the name',
  romanizedQuestion: 'A romanised form of the name',
  addPlace: 'Add the place',
  saveName: 'Keep the changes',
  addTo: (name) => `Add to “${name}” instead`,
  discard: 'Cancel: let the drawing go',
  needName: 'Give the name as the map writes it.',
  needDrawing: 'Draw the place on the map first: a point, a line or an area.',
  unnamedRefused: (n) => `${n.toLocaleString('en-GB')} feature${n === 1 ? ' traced is' : 's traced are'} not named yet, so nothing was saved: name ${n === 1 ? 'it' : 'them'} in the list “Traced from the map”, or remove ${n === 1 ? 'it' : 'them'}.`,
  placesTraced: (n) => `${n.toLocaleString('en-GB')} place${n === 1 ? '' : 's'} traced from the map`,
};
/** What a Chora save reports of itself (src/engine/chora/save.js), by kind. */
export const CHORA_TEXT = {
  'chora-addition-invalid': 'A drawing could not be added, because PLATO would not accept it as it is, so nothing was saved',
  'chora-no-such-place': 'A drawing is for a place this dataset does not have, so nothing was saved. Open the dataset the drawing was made on.',
  'chora-place-exists': 'A place traced as new has the address of a place the dataset has already, so nothing was saved. Name it again, and it is given an address of its own',
  'chora-new-place-invalid': 'A place traced as new could not be added, because PLATO would not accept it as it is, so nothing was saved',
  'chora-not-placed': 'A drawing did not reach its place in the saved file, so the file must not be used.',
  'chora-attestations-not-a-list': 'A drawing is for a place whose statements are not held as a list, as PLATO requires, so the drawing could only replace them, and nothing was saved. Correct that place in the dataset first',
  'chora-unreadable': 'The dataset could not be read to the end, so it was not saved',
  'chora-in-another-tab': 'The map is already open in another tab of this browser. Close it, or use that one.',
  'chora-mneme-failed': 'The version check found that the saved file does not keep everything the dataset said exactly as it was, or does not add exactly the drawings. Do not use it.',
  'chora-not-kept': 'The saved file could not hold the dataset exactly as it was read, so it was not checked, kept or offered, and nothing was saved. Why:',
};
/**
 * A problem of a save, in words for the page: its text (CHORA_TEXT, else its message), then its first
 * examples after a colon, unless the text ends with one of its own.
 */
export function choraProblemText(i) {
  const text = CHORA_TEXT[i.kind] || i.message;
  return i.examples?.length ? `${text}${text.endsWith(':') ? ' ' : ': '}${i.examples.slice(0, 3).join('; ')}` : text;
}
/**
 * What becomes of the dataset a save in Chora wrote (src/chora/app.js, handOver; src/app.js, choraSaved):
 * it is the page's from then, chosen in step 1 for the other tools.
 */
export const CHORA_HANDOVER = {
  busy: 'Choosing it in “Choose your data”…',
  chosen: (name) => `${name} is chosen in “Choose your data”, for the other tools.`,
  failed: (why) => `It could not be chosen in “Choose your data” (${why}): choose it there by hand.`,
};
/**
 * The storage warning, for `when` 'load' or 'save', from storageShort() (src/engine/chora/storage.js):
 * what is needed, what is left, and what to do about it.
 */
export function choraStorageWarning(when, { need, free, quota }) {
  const left = `this browser has only ${fmtBytes(Math.max(0, Math.round(free)))} left for this site (of the ${fmtBytes(quota)} it allows)`;
  return when === 'save'
    ? `Saving needs about ${fmtBytes(Math.round(need))} of the browser's storage, for the file and the version check's working copy, and ${left}. The save may stop part-way. Free some disk space, then save.`
    : `Opening this dataset needs about ${fmtBytes(Math.round(need))} of the browser's storage, for the map's working copy of it, and ${left}. It may stop part-way. Free some disk space, or use an ordinary window: a private one keeps its storage in memory and allows very little.`;
}
/**
 * What a Chora save writes, for a dataset as detect() describes it: JSON Lines as JSON Lines, since PLATO
 * has that format and it keeps each line as it came; anything else as a PLATO JSON document.
 */
export function choraSavedFormat(input) {
  return input?.format === 'plato-jsonl' ? { target: 'plato-jsonl', words: 'PLATO JSON Lines' } : { target: 'plato-json', words: 'PLATO JSON' };
}
/**
 * A step of a Chora save in words, from a progress event that says which (`save`, set by save.js):
 * "Saving, step 1 of 2, writing the file: 700,000 of 1,414,328 attestations (1 min 5 s)".
 */
export function choraSaveProgress(p) {
  const n = (x) => x.toLocaleString('en-GB');
  const what = p.attestations !== undefined ? `${n(p.attestations)}${p.total ? ` of ${n(p.total)}` : ''} statement${p.attestations === 1 && !p.total ? '' : 's'}`
    : p.triples ? `${p.phase === 'indexing' ? 'indexing' : 'loading'} ${count(p.triples, 'triples')}`
    : p.rows ? `${p.phase === 'checking' ? 'checking the tables' : 'loading the tables'}: ${count(p.rows, 'rows')}`
    : p.phase === 'checking' ? 'checking the tables'
    : p.places ? count(p.places, 'places') : '';
  const time = ` (${fmtTime(p.elapsedMs || 0)})`;
  if (p.save === 'finding') return `Saving: first reading the dataset, to find the places drawn on${what ? `: ${what}` : ''}${time}`;
  if (p.save === 'writing') return `Saving, step 1 of 2, writing the file${what ? `: ${what}` : ''}${time}`;
  const check = 'Saving, step 2 of 2, the version check';
  if (p.phase === 'comparing') return `${check}, comparing the two${time}`;
  if (p.phase === 'done') return `${check}, finishing${time}`;
  const which = p.version === 'later' ? 'the file written' : 'the dataset as opened';
  return `${check}, ${p.again ? 'again, to show what changed, ' : ''}reading ${which}${what ? `: ${what}` : ''}${time}`;
}
/** A Chora save's outcome in one line, for the page and the command line. */
export function choraSaveText(result) {
  const n = result.report?.counts?.['attestations added'] || 0;
  if (!result.mneme) return 'Nothing was saved.';
  const p = result.report?.counts?.['places added'] || 0;
  const places = p ? ` and ${p.toLocaleString('en-GB')} new place${p === 1 ? '' : 's'}` : '';
  return result.mneme.passed
    ? `Saved, with ${n.toLocaleString('en-GB')} new statement${n === 1 ? '' : 's'} about your places${places}; the version check confirms that everything the dataset said before is there as it was.`
    : CHORA_TEXT['chora-mneme-failed'];
}

// Krisis: gazetteer lookup. What looking places up in a gazetteer says (src/engine/krisis/lookup.js),
// on the page and the command line.
/** The note an attestation carries when its judgement is on a candidate a gazetteer's service found. */
export function krisisLookupNote(kind, title, algorithm) {
  return kind === 'match'
    ? `Accepted by the reviewer in a match review (PLATO tools, Krisis), from candidates found by looking the place up in ${title} (${algorithm}).`
    : `The reviewer judged these to be different places in a match review (PLATO tools, Krisis), rejecting a candidate found by looking the place up in ${title} (${algorithm}).`;
}
const STOPPED = {
  auth: "The lookup stopped: the gazetteer refused the token, or today's allowance of requests is spent. Check the token, and resume the lookup (tomorrow, if the allowance is spent).",
  rate: 'The lookup stopped: the gazetteer still refused the queries as too many after waiting. Resume it later.',
  unavailable: 'The lookup stopped: the gazetteer may not pass on what was asked for.',
  network: 'The lookup stopped: the gazetteer could not be reached. Resume it when it can.',
  server: 'The lookup stopped: the gazetteer refused or failed a request. Resume it later.',
  stopped: 'The lookup was stopped. What was answered is kept; resume it to look up the rest.',
  suspect: 'The lookup stopped: the gazetteer answered nothing at all to any query of the first batch, which is more likely a filter or setting it did not take than places it does not have. Those places are marked not answered, not "no match". Check the filters and settings. If they are right, send the same places again with the same settings (resume the lookup): their empty answers are then accepted as genuine, and the lookup goes on.',
  fault: 'The lookup stopped because of a fault in the tools (please report it). What was answered before it is kept.',
};
/** Why a lookup stopped when the permissions module refused a request (src/lib/permissions.js, PermissionError's kind). */
const REFUSED_LOOKUP = {
  address: 'The lookup stopped: the service asked for something from a site its permission does not cover, so nothing was sent there.',
  never: 'The lookup stopped: this gazetteer is set to Never in Permissions, so nothing more was sent.',
  undecided: 'The lookup stopped: this gazetteer is not allowed in Permissions now, so nothing more was sent. Allow it there, then resume the lookup.',
  reload: 'The lookup stopped: this gazetteer was allowed after the page loaded, and can be asked once the page is reloaded. Save the review, reload the page, and resume it.',
  unprotected: "The lookup stopped: this browser did not show that it enforces the page's protection, so no other site is asked from this page.",
  moved: 'The lookup stopped: the gazetteer sent the request on elsewhere, which is not followed, so its answer was not used.',
  network: 'The lookup stopped: the gazetteer could not be reached; it may not allow other sites to read it. Resume it when it can.',
};

export const LOOKUP_WORDS = {
  /** Why a lookup stopped ({ kind, message } from runLookup), with what the gazetteer said. */
  stopped: (s) => (s.kind === 'permission' ? REFUSED_LOOKUP[s.refused] || REFUSED_LOOKUP.undecided : s.kind === 'suspect' && s.scoped ? SCOPE_WORDS.suspect
    : s.kind === 'quota' ? LOOKUP_WORDS.dailyLimit(s.resetsAt)
    : (STOPPED[s.kind] || STOPPED.server) + (s.message ? ` (${s.message})` : '')),
  /** The same, for each kind of refusal by the permissions module. */
  refused: REFUSED_LOOKUP,
  /**
   * A lookup that stopped by a failure (`stopped`, of runLookup) with some or none of its places answered (`counts`), as the
   * page says it: { head, rest, details }; `button`, the words of the button that sends it again. Where nothing was answered it says that first, and what to do; never "no possible
   * matches", which is a finding about the places, and there is none. `details`: what the service itself said.
   */
  failure(stopped, counts, service = 'WHG', button = '') {
    const all = counts?.places || 0, answered = counts?.answered || 0, details = stopped.message || '';
    const auth = `Check that you copied all of it from your profile on whgazetteer.org, paste it again, and ${button ? `press “${button}”` : 'look them up again'}.${answered ? '' : " If it worked earlier today, you may have used up today's allowance: try again tomorrow."}`;
    if (answered) {
      const why = stopped.kind === 'auth' ? ` It no longer accepts your token, or today's allowance is used up: check the token, or carry on tomorrow.`
        : stopped.kind === 'quota' ? ` ${LOOKUP_WORDS.dailyLimit(stopped.resetsAt)}` : stopped.kind === 'network' ? ' Check that you are connected to the internet, then carry on.'
          : ['stopped', 'permission', 'suspect', 'fault'].includes(stopped.kind) ? ` ${LOOKUP_WORDS.stopped({ ...stopped, message: null })}` : ' Your work is safe; carry on in a few minutes.';
      return { head: `${stopped.kind === 'stopped' ? 'The lookup was stopped' : `${service} stopped answering`} after ${answered.toLocaleString('en-GB')} of your ${plural(all, 'place')}.`,
        rest: `${answered === 1 ? 'That one is' : `Those ${answered.toLocaleString('en-GB')} are`} kept.${stopped.kind === 'stopped' ? '' : why}`, details };
    }
    if (stopped.kind === 'auth') return { head: `${service} did not accept your token.`, rest: auth, details };
    if (stopped.kind === 'network' || (stopped.kind === 'permission' && stopped.refused === 'network')) return { head: `${service} could not be reached.`, rest: 'Are you connected to the internet? None of your places were looked up. Your work is safe.', details };
    if (stopped.kind === 'server') return { head: `${service} is not answering properly at the moment.`, rest: 'None of your places were looked up. Your work is safe; try again in a few minutes.', details };
    return { head: 'None of your places were looked up.', rest: LOOKUP_WORDS.stopped({ ...stopped, message: null }), details };
  },
  /** While a request that had no answer is tried again. */
  retrying: 'No answer yet. Trying again…',
  /** The button that looks up the places not yet answered. */
  others: (n) => (n === 1 ? 'Look up the other one' : `Look up the other ${n.toLocaleString('en-GB')}`),
  /** The fold that holds what the service said of a failure. */
  details: 'Details',
  /**
   * The day's allowance of requests spent (whg.js dailyLimit, A15): when it resets (an ISO date-time; WHG's is
   * always the next midnight UTC), said in the reader's own time and zone ("01:00 BST on 13 October 2026"),
   * or "tomorrow" when the service did not say. `timeZone` is for the tests. The token is not at fault, and is kept.
   */
  dailyLimit: (resetsAt, timeZone) => {
    const t = typeof resetsAt === 'string' && Number.isFinite(Date.parse(resetsAt)) ? new Date(resetsAt) : null;
    const tz = timeZone ? { timeZone } : {};
    const when = t ? `at ${t.toLocaleTimeString('en-GB', { ...tz, hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })} on ${t.toLocaleDateString('en-GB', { ...tz, day: 'numeric', month: 'long', year: 'numeric' })}` : 'tomorrow';
    return `The lookup stopped: WHG's daily limit for this token is reached; it resets ${when}. What was answered is kept, and your token is kept: resume the lookup then.`;
  },
  /** The places a lookup takes, as the options name them. */
  choices: {
    unmatched: 'places with no candidates yet', all: 'all places',
    pending: 'places not yet looked up, or not answered', unlinked: 'places not yet linked to the gazetteer',
    nolink: 'places without a gazetteer link',
  },
  /** A place answered with no candidates: which names were sent, so that "none" is read for what it is. */
  notFound: (q) => (q.sent.length > 1 ? `No candidates (label and ${plural(q.sent.length - 1, 'other name')}).` : 'No candidates (label only).')
    + (q.placeholders ? ` ${LOOKUP_WORDS.placeholders(q.placeholders)}` : ''),
  /** Records whose only name is a cataloguing placeholder (Krisis placeholders.js; WHG place#216), left out. */
  placeholders: (n) => `${plural(n, 'record', 'records')} whose only name is a placeholder (such as "Oknoname 037068 Dam") ${n === 1 ? 'was' : 'were'} left out.`,
  /** A place the gazetteer did not answer: not "no match". */
  unanswered: 'The gazetteer did not answer for this place; this is not a finding that it has no match. Look it up again.',
  far: (km) => `further than ${km.toLocaleString('en-GB')} km`,
  /** A candidate's licence (lookup.js licenceOf), or that it is not known. */
  licence: (l) => (!l ? 'licence unknown' : [l.spdx || 'licence not named', l.commercial === false ? 'non-commercial' : '', l.derivatives === false ? 'no derivatives' : '',
    l.redistributable === false ? 'not to be passed on' : '',
    l.commercial === null || l.derivatives === null || l.redistributable == null ? 'terms partly unknown' : ''].filter(Boolean).join(', ')),
  gazetteerFigures: 'The gazetteer\'s own score is relative to its best answer for that query, and its confidence measures the name only: neither says the place is the same.',
  noToken: (variable) => `The World Historical Gazetteer needs a token: set ${variable} in the environment (from your WHG profile). It is never given on the command line.`,
  tokenOnCommandLine: 'the token is never given on the command line, where it would be kept in the shell\'s history and seen by other programs: set WHG_TOKEN in the environment instead (for another service, name the variable that holds its token with --token-env).',
  tokenOverHttp: 'a token is never sent over http://, where anyone on the way could read it: give the service\'s https:// address.',
  tokenEnvMissing: (name) => `--token-env names ${name}, which is not set in the environment.`,
  /** Another service whose manifest could not be read (lookup.js manifestSettings). */
  noManifest: "The service's manifest (what it says of itself) could not be read, so queries are sent to it without a type, and a candidate's id is made into a web address only by the template given, if any.",
  linksUnknown: 'The dataset was not read, so candidates it already links to a place, or says are different places, could not be left out.',
  noPlaces: 'No places to look up with this choice.',
  /** Places the table gave no id (S2, robust-R-07): none can be looked up, or some are left out. "Number the rows" is the Columns panel's button. */
  allNoIds: (n) => `None of your ${n === 1 ? 'place' : `${n.toLocaleString('en-GB')} places`} can be looked up yet: the table gave ${n === 1 ? 'it no id' : 'them no ids'}, and a match is recorded against a place's id. Go back to the columns and press “Number the rows”, or choose a column as the place id.`,
  someNoIds: (n) => `${plural(n, 'more place has', 'more places have')} no id, and ${n === 1 ? 'is' : 'are'} left out: a match is recorded against a place's id. To include ${n === 1 ? 'it' : 'them'}, go back to the columns and press “Number the rows”, or choose a column as the place id.`,
  /** The preview, before anything is sent: how much is asked, and the first queries exactly. */
  preview(p, { perDay = null } = {}) {
    const lines = [`Would look up ${plural(p.places, 'place')} in ${p.service.title}: ${plural(p.queries, 'query', 'queries')} in ${plural(p.requests, 'request')}`
      + (perDay ? ` (the gazetteer allows ${perDay.toLocaleString('en-GB')} requests a day)` : '') + '.'];
    lines.push(p.allNames ? 'Each place is looked up by its label and each of its other names, one query for each.' : 'Each place is looked up by its label only.');
    lines.push(p.filters.length ? `Filters: ${p.filters.map((f) => (f === 'countries' ? "the place's own countries" : `within about ${p.nearKm.toLocaleString('en-GB')} km of its point (answered from the gazetteer's upstream sources only)`)).join(' and ')}. A filter leaves out every candidate outside it, the right one too if the data is wrong.` : 'No filters: nothing is left out by country or distance.');
    if (p.areaOnly) lines.push('Only records with an outline are asked for: a region is matched to an area, never to a point, so that the places within it can be looked up inside it.');
    if (p.scope) lines.push(SCOPE_WORDS.preview(p.scope));
    if (p.lang) lines.push(`A name with no language of its own is sent as ${p.lang}, the dataset's language.`);
    if (p.withoutLanguage) lines.push(`${plural(p.withoutLanguage, 'query is', 'queries are')} sent with no language: the name has none of its own${p.lang ? '' : ', and no language is set for the dataset'}.`);
    if (p.sendsCoordinates) lines.push("The places' coordinates are sent.");
    if (p.countryHints) lines.push(`${plural(p.countryHints, 'place has', 'places have')} a country from your table's country column. It is not sent, and leaves nothing out: candidates in that country are listed first when their names match about as well as the best.`);
    if (p.withoutCountries) lines.push(`${plural(p.withoutCountries, 'place has', 'places have')} no countries, and ${p.withoutCountries === 1 ? 'is' : 'are'} looked up without that filter.`);
    if (p.withoutName) lines.push(`${plural(p.withoutName, 'place has', 'places have')} no name (only a web address), and ${p.withoutName === 1 ? 'is' : 'are'} not looked up: an address is never sent as a name.`);
    if (p.withoutPoint) lines.push(`${plural(p.withoutPoint, 'place has', 'places have')} no coordinates, and ${p.withoutPoint === 1 ? 'is' : 'are'} looked up without the distance filter.`);
    if (p.first.length) lines.push(`The first ${p.first.length === 1 ? 'query' : `${plural(p.first.length, 'query', 'queries')}`}, as sent:`);
    return lines;
  },
  /** The summary of a lookup: what was found, and what was not suggested and why. */
  summary(c, service) {
    const skipped = [c.skipped.noIri ? `${plural(c.skipped.noIri, 'candidate')} without a web address` : '', c.skipped.linked ? `${plural(c.skipped.linked, 'candidate')} already linked` : '',
      c.skipped.denied ? `${plural(c.skipped.denied, 'candidate')} already said to be a different place` : '', c.skipped.decided ? `${plural(c.skipped.decided, 'candidate')} already decided in this review` : '',
      c.skipped.duplicate ? `${plural(c.skipped.duplicate, 'candidate')} already suggested` : '',
      c.skipped.placeholder ? `${plural(c.skipped.placeholder, 'record')} whose only name is a placeholder (such as "Oknoname 037068 Dam")` : ''].filter(Boolean);
    const rest = [c.withoutName ? `${plural(c.withoutName, 'place was', 'places were')} not looked up, having no name (only a web address)` : '',
      c.unanswered ? `${plural(c.unanswered, 'place was', 'places were')} not answered, and can be looked up again` : '',
      c.scopeNotApplied ? `for ${plural(c.scopeNotApplied, 'place')} the gazetteer did not apply the distance filter, so its candidates are not filtered by distance` : '',
      c.stopped ? `${plural(c.stopped, 'place was', 'places were')} not looked up before the lookup stopped` : '',
      c.refsDisagree ? `${plural(c.refsDisagree, 'place has its', 'places have their')} own gazetteer link far from WHG's best candidate, flagged for you` : '',
      c.refsUnresolved ? `for ${plural(c.refsUnresolved, 'place')} the record its own gazetteer link names was not among WHG's answers, or has no point, so it could not be checked` : ''].filter(Boolean);
    return {
      problems: c.added ? `${plural(c.added, 'possible match', 'possible matches')} to review${c.far ? `, ${c.far.toLocaleString('en-GB')} of them far away` : ''}.` : c.answered === 0 && c.places ? 'None of your places were looked up.' : 'No possible matches found.',
      counted: `Looked up ${plural(c.places, 'place')} in ${service}, with ${plural(c.queries, 'query', 'queries')}; ${plural(c.answered, 'place was', 'places were')} answered, ${c.notFound.toLocaleString('en-GB')} with no candidates.`
        + (rest.length ? ` ${rest.join('; ')}.` : '') + (skipped.length ? ` Not suggested: ${skipped.join('; ')}.` : ''),
    };
  },
};
/** Krisis: gazetteer lookup on the page (src/app.js): the panel, the progress, and the review screen's additions. */
const pct = (part, whole) => { const x = (100 * part) / whole; return x > 0 && x < 1 ? 'under 1%' : `${Math.round(x).toLocaleString('en-GB')}%`; };
const LANG_EXAMPLES = ['en', 'la', 'ang'];
const LANG_EXAMPLES_TEXT = `${LANG_EXAMPLES[0]}, ${LANG_EXAMPLES[1]} or ${LANG_EXAMPLES[2]}`;
export const lookupPage = {
  whg: 'WHG',
  /** The one click that chooses "places without a gazetteer link" (lookup.js 'nolink'). */
  onlyUnlinked: 'Only places without a gazetteer link',
  /**
   * A place's own gazetteer address checked against WHG (lookup.js refCheck: work.places[iri].ref), on its
   * review screen: the record the address names and WHG's best candidate, with the distance between them; or
   * why it could not be checked. The address is kept whatever this says.
   */
  refCheck: (r) => {
    if (!r) return '';
    const at = (g) => `${g.label ? `${g.label}, ` : ''}${g.id}${Array.isArray(g.point) ? `, at ${review.point(g.point)}` : ''}`;
    const km = (n) => `${n.toLocaleString('en-GB')} km`;
    if (r.state === 'disagrees') return `Your gazetteer link names ${at(r.record)}; WHG's best candidate, ${at(r.best)}, is ${km(r.distance_km)} from it, more than ${km(r.limit_km)}. Your link is kept as the place's own; decide on WHG's candidates yourself: they are not accepted in bulk.`;
    if (r.state === 'agrees') return `Your gazetteer link names ${at(r.record)}; WHG's best candidate is ${km(r.distance_km)} from it, within ${km(r.limit_km)}.`;
    if (r.state === 'unchecked') return `Your gazetteer link names ${at(r.record)}; WHG gave no other candidate with a point to compare it with.`;
    return r.why === 'no-point' ? `Your gazetteer link names ${r.id}, whose record in WHG has no point, so WHG's candidates could not be compared with it; your link is kept, and nothing is flagged.`
      : `Your gazetteer link names ${r.id}, which WHG did not give among its answers, so WHG's candidates could not be compared with it; your link is kept, and nothing is flagged.`;
  },
  reading: 'Reading the places of your dataset…',
  noDataset: 'Choose your dataset first: its places are what is looked up.',
  placesNotRead: 'The places of your dataset could not be read, so there is nothing to look up.',
  busy: 'Wait for the work in hand to finish, then look up.',
  needToken: 'Give your WHG token first: WHG answers only queries that carry one.',
  /** The one line in place of Send (and of Find on the review screen) while the service's permission is set to Never, and its button, which opens Permissions there. */
  never: (name) => `Not allowed: ${name} is set to Never in Permissions.`,
  openPermissions: 'Permissions…',
  badEndpoint: "Give the reconciliation service's address, beginning https://.",
  /** The dataset's language, typed, that is not a code WHG can be sent (whg.js whgLang): nothing is sent until it is put right. */
  badLang: (v) => `"${v}" is not a language code such as ${LANG_EXAMPLES_TEXT}, so nothing is sent: correct it, or empty the field to send names with no language.`,
  /** The example codes the panel names ("en, la or ang"), which the page shows as code, and only them (never what was typed). */
  langExamples: LANG_EXAMPLES,
  langExamplesText: LANG_EXAMPLES_TEXT,
  /** The language field's typeahead (src/krisis/lang-combobox.js): its list's name, and what it says, politely, of what it offers. */
  langList: 'Language codes',
  langOffered: (n) => (n ? `${plural(n, 'language')} suggested; Up and Down to choose.` : 'No language suggested.'),
  badTemplate: "Give how to make a candidate's address from its id, with {{id}} in it, such as https://www.wikidata.org/wiki/{{id}}; or leave it empty.",
  /** The share of WHG's daily allowance a lookup would use. */
  share: (requests, perDay) => `That is ${pct(requests, perDay)} of WHG's allowance of ${perDay.toLocaleString('en-GB')} requests a day.`,
  /** The button that sends the lookup. */
  send: (n, service) => `Send ${plural(n, 'query', 'queries')} to ${service}`,
  sending: (service) => `Sending to ${service}…`,
  /** The progress line while a lookup runs. */
  progress: ({ done, total }, service) => `${done.toLocaleString('en-GB')} of ${plural(total, 'place')} looked up in ${service}…`,
  /** The button that takes up a stopped lookup again. */
  resume: (n) => `Resume: send ${plural(n, 'query', 'queries')}`,
  kept: 'What was answered is kept in the review below, and can be saved now.',
  /** Where the candidates of a group came from. */
  from: (title) => `From ${title}`,
  fromOthers: (title) => `From ${title}, the other dataset`,
  candidates: (n) => (n ? `${n === 1 ? 'One candidate' : `${n} candidates`}:` : 'No candidates yet.'),
  /** The gazetteer's own figures for a candidate, labelled as its own. */
  figures: (g, service) => {
    const parts = [g.score != null ? `score ${g.score.toLocaleString('en-GB')} (relative to the best in this search)` : '',
      g.confidence != null ? `confidence ${g.confidence.toLocaleString('en-GB')} (name only)` : ''].filter(Boolean);
    return parts.length ? `${service}'s own figures: ${parts.join(', ')}. Neither says it is the same place.` : '';
  },
  described: (service, text) => `${service} describes it: ${text}`,
  /**
   * Whether a candidate is in the country the place's table gives (lookup.js countryCheck: { name, agrees,
   * theirs }), '' when the table gives none. The country only ordered the candidates; none was left out.
   */
  country: (k) => (!k ? '' : k.agrees === true ? `In the country the table gives (${k.name}).`
    : k.agrees === false ? `Not in the country the table gives (${k.name}): ${k.theirs.join(', ')}.`
      : `The gazetteer records no country for it; the table gives ${k.name}.`),
  /** A candidate's kind of place (#20): its types, an AAT id by WHG's label for it, a source's code as a code; or not known. */
  kindLabel: 'Kind of place:',
  kindUnknown: 'type unknown',
  /** What a candidate's kind did to its rank (kinds.js kindFit; lookup.js rankGazetteer), naming the place's kind as the dataset says it. */
  kindMatch: (theirs, yours) => `${theirs} is the kind of place yours is (${yours}), or a narrower kind: it comes first among records of one place (within 2 km of each other).`,
  kindConflict: (theirs, yours) => `Ranked down: ${theirs}, where yours is ${yours}; after the other candidates as near. Never accepted in bulk; decide on it yourself.`,
  /** A candidate far away: shown, marked, never hidden. */
  far: (km) => `Far: ${LOOKUP_WORDS.far(km)}`,
  /** A candidate's licence, from the attribution the service sent; a warning when it limits use, and "licence unknown" never shown as fine. */
  licence: (l) => {
    const text = `Licence of its source: ${LOOKUP_WORDS.licence(l)}`;
    if (!l) return `${text}. Check its source's terms before you use its data.`;
    if (l.commercial === false || l.redistributable === false) return `${text}. Check the terms before you use or pass on its data.`;
    return `${text}.`;
  },
  licenceWarns: (l) => !l || l.commercial === false || l.redistributable === false,
  /** Single-place lookups on the review screen. */
  find: (service) => `Find this place in ${service}…`,
  findLabel: (lang = null) => `The name to look for. You may change it; only this name is sent, with ${lang ? `its own language tag, else the dataset's language (${lang})` : 'its own language tag, if it has one'}. What it finds is added to the candidates already here, which it does not replace.`,
  findSend: 'Send 1 query',
  tryNames: (n) => `Not found? Try its other names (${plural(n, 'query', 'queries')})`,
  again: 'Look it up again',
  /** Scope: one place's lookup again, with nothing of the Scope sent (never done by itself). */
  unscoped: 'Look it up again without Scope',
  /** What a lookup said about this place, when it found nothing or could not answer. */
  state: (service, q) => (q.scoped?.length && q.failedClosed ? `${service}: ${SCOPE_WORDS.notApplied}`
    : q.scoped?.length && q.suspect ? `${service}: ${SCOPE_WORDS.suspectRow}`
    : q.scoped?.length && q.state === 'answered' && !q.found ? `${service}: ${SCOPE_WORDS.emptyRow(q.scoped)}`
    : q.state === 'answered' ? `${service}: ${LOOKUP_WORDS.notFound(q)}`
    : q.state === 'unanswered' ? `${service}: ${LOOKUP_WORDS.unanswered}`
    : `${service}: the lookup stopped before this place was looked up; this is not a finding that it has no match. Look it up again.`),
  /** What finishing will cite: one attestation per source. */
  cites: (sources) => (sources.length
    ? `Finishing makes one attestation for each source a place's decisions rest on, citing ${sources.map((s) => (s['@id'] ? `${s.title} (${s['@id']})` : s.title)).join('; ')}.`
    : 'Nothing is decided yet, so finishing would make no attestations.'),
};

// Krisis × Methodos (#28): WHG's guards, the bulk accept, query variants, flags, notes and row states
// (src/engine/krisis/guards.js, names.js queryVariants, work.js; the review screen in src/app.js).
const guardFigures = (g) => (g.exact ? 'exact title' : [g.score != null ? `score ${g.score.toLocaleString('en-GB')}` : '',
  g.confidence != null ? `confidence ${g.confidence.toLocaleString('en-GB')}` : g.dice != null ? `names ${Math.round(g.dice * 100)}% alike by WHG's measure` : ''].filter(Boolean).join(', '));
const GUARD_FAILS = {
  'not-top': 'not the top of its answer', 'head-word': 'found only by its head word', weak: 'neither an exact title nor a score of 90 or more',
  withheld: 'withheld: the name is too unlike', tie: 'tied with another candidate', 'not-recorded': 'looked up before the guard was recorded; look it up again to judge it',
};
/** The first choice of the review's "Show" list (index.html, #review-filter), as the bulk accept's words name it; test/krisis-guards.test.js holds the two together. */
export const GUARD_SHOW = 'places still to decide';
export const guardWords = {
  /** The basis each decision of the bulk accept carries, naming the guard (recorded with the attestation). */
  basis: (g) => `Accepted in bulk by the reviewer as passing WHG's guard (${guardFigures(g)}).`,
  /** The badge of a candidate that passes: "Passes WHG's guard: exact title", "…: score 94, confidence 41". */
  passes: (g) => `Passes WHG's guard: ${guardFigures(g)}`,
  /** Why a looked-up candidate does not pass. */
  fails: (reason) => `Does not pass WHG's guard: ${GUARD_FAILS[reason] || reason}`,
  orderLabel: 'Order',
  orders: { file: 'As in the file', guards: "WHG's guards first" },
  /** The bulk accept's button, and the type chosen beside it. */
  accept: (n) => `Accept the ${n.toLocaleString('en-GB')} that pass WHG's guards`,
  typeLabel: 'as',
  none: "No place has exactly one candidate passing WHG's guards and no decision yet.",
  /** After the bulk accept: how many, and that they are the reviewer's. */
  accepted: (n) => `${n.toLocaleString('en-GB')} accepted as yours.`,
  undo: 'Undo',
  undone: (n) => `${n.toLocaleString('en-GB')} taken back; any you changed since are kept.`,
  /** A place left out of the bulk accept for having namesakes where it was looked for (#31), on its own screen. */
  namesakes: (n, region) => `${n.toLocaleString('en-GB')} places of this name ${region ? `in ${region}` : 'where it was looked for'}: left for you, not accepted in bulk.`,
  /** A place left out because another of its candidates bears one of the other names its row gives. */
  otherNamed: (name) => `Another candidate is called “${name}”, one of the other names your table gives this place: left for you, not accepted in bulk.`,
  /**
   * Those the bulk accept did not take, and why, in the reviewer's terms: the distance set (l.km, when all
   * the far ones were judged by one), up to three of the reviewer's own names for each reason (l.examples:
   * [{ why, name }]), and where to find them: the review's "Show" list, GUARD_SHOW its first choice.
   */
  leftOut: (l, several = 0, tied = [], flagged = 0, named = 0) => [
    l.total ? (() => {
      const n = (k) => k.toLocaleString('en-GB');
      const named = (why) => {
        const names = [...new Set((l.examples || []).filter((x) => x.why === why && x.name).map((x) => x.name))];
        if (!names.length) return '';
        const more = l[why] - Math.min(names.length, 3);
        return ` (${names.slice(0, 3).join(', ')}${more > 0 ? ` and ${n(more)} more` : ''})`;
      };
      const reasons = [
        ['far', `the gazetteer's place is more than ${typeof l.km === 'number' ? `${n(l.km)} km` : 'the greatest distance you set'} from where your table puts yours`],
        ['ccodes', "the gazetteer's place is in another country than yours"],
        ['kind', "the gazetteer's place is another kind of place than yours, a lake for a town, say"],
      ].filter(([why]) => l[why]);
      const said = reasons.map(([why, text]) => `${reasons.length > 1 ? `for ${n(l[why])}, ` : ''}${text}${named(why)}`).join('; ');
      return `${n(l.total)} not accepted: ${said}. Choose '${GUARD_SHOW}' above to settle ${l.total === 1 ? 'it' : 'them'} yourself.`;
    })() : '',
    several ? `${several.toLocaleString('en-GB')} ${several === 1 ? 'place has' : 'places have'} more than one passing, and ${several === 1 ? 'is' : 'are'} left to you.` : '',
    guardWords.ties(tied),
    named ? `${named.toLocaleString('en-GB')} ${named === 1 ? 'place has' : 'places have'} another candidate bearing one of the other names your table gives, and ${named === 1 ? 'is' : 'are'} left to you.` : '',
    flagged ? `${flagged.toLocaleString('en-GB')} ${flagged === 1 ? 'place has its own gazetteer link' : 'places have their own gazetteer link'} far from WHG's best candidate, and ${flagged === 1 ? 'is' : 'are'} left to you.` : ''].filter(Boolean).join(' '),
  /** The places left out for namesakes (#31), from how many places of its name each has: "1 place has 2 candidates of its name …". */
  ties: (tied = []) => {
    if (!tied.length) return '';
    const n = tied.length, least = Math.min(...tied), same = tied.every((c) => c === least);
    if (n === 1) return `1 place has ${least.toLocaleString('en-GB')} candidates of its name where it was looked for, and is left to you.`;
    return `${n.toLocaleString('en-GB')} places have ${least.toLocaleString('en-GB')}${same ? '' : ' or more'} candidates of their name where they were looked for, and are left to you.`;
  },
  /** The command line's dry run of a review: the count only; it never accepts. */
  dryRun: (n, l, several = 0, tied = [], named = 0) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'place has' : 'places have'} exactly one candidate passing WHG's guards and would be accepted (${[
    `${l.total.toLocaleString('en-GB')} more left out as far, in another country or of another kind of place`,
    `${several.toLocaleString('en-GB')} with more than one passing`,
    `${tied.length.toLocaleString('en-GB')} with candidates of their name where they were looked for`, ...(named ? [`${named.toLocaleString('en-GB')} with another candidate of one of their other names`] : [])].join(', ')}). Accepting them is done on the page only.`,
};
export const variantWords = {
  option: "Also send forms of each name (inverted, alternatives, without brackets, and its head word last), each as a query of its own (at most 10 a place; the preview shows the cost). A candidate found only by a head word never passes WHG's guards.",
  how: { given: 'as given', inverted: 'inverted', alternative: 'an alternative', brackets: 'without brackets', 'head-word': 'its head word' },
  /** Which form of the name found a candidate. */
  foundBy: (text, how) => `Found by ${variantWords.how[how] || how}: ${text}`,
};
export const rowWords = {
  flag: 'Flag', flagged: 'Flagged',
  noteLabel: 'Note (kept in the review only, never written to the dataset)',
  noteSave: 'Keep the note',
  stateLabel: 'This place',
  states: { reconcile: 'Reconcile', filter: 'Keep without reconciling', exclude: 'Leave out of the dataset' },
  /** In the report of finishing, and the version check's expectation. */
  leftOutReport: 'Left out of the dataset by the reviewer (row state "Leave out of the dataset"); the version check was told to expect exactly these missing',
};
/** The version check, told that places are left out on purpose (compare.js expectMissing). */
export const expectMissingWords = {
  present: 'A place the version check was told to expect missing (left out by the reviewer) is still in the later version, with what it said: it was not left out.',
  unknown: 'A place the version check was told to expect missing (left out by the reviewer) is not in the earlier version at all, so there was nothing of it to leave out: check that the review is of this dataset, and that the place was not renamed.',
  describedWithin: 'A source, or something else with a web address of its own, that the earlier version described only within a place left out by the reviewer is no longer described: it went with that place. If its address is one this dataset serves, it will no longer resolve.',
};
/**
 * Krisis: region review (Methodos stages 3 and 4; src/engine/krisis/regions.js): the regions a
 * table's places lie in, looked up level by level from the widest, each constrained by the match of
 * the region above; then the places within them.
 */
const quoted = (k) => (typeof k === 'string' ? `"${k}"` : JSON.stringify(k));
export const REGION_WORDS = {
  /** readWork's refusals of what version 3 adds (each completes "This work file cannot be used: …"). */
  work: {
    noRegionsBefore: (v) => `it is of version ${v}, which has no regions (regions came in version 3).`,
    noRegions: 'it has no list of regions (regions).',
    regionNoKey: 'a region has no key.',
    regionShape: (k) => `the region ${quoted(k)} is not given as a label, names and a level (a whole number from 1, the widest).`,
    regionContainer: (k) => `the region ${quoted(k)} does not say which container of the source it is (container).`,
    regionWithin: (k, w) => `the region ${quoted(k)} lies within ${quoted(w)}, which is not a region the file lists.`,
    regionLevel: (k) => `the region ${quoted(k)} is not at a narrower level than the region it lies within.`,
    regionLoop: (k) => `the region ${quoted(k)} lies, through the regions above it, within itself.`,
    regionCount: (k) => `the region ${quoted(k)} does not say how many rows name it (count).`,
    regionOutcome: (k) => `the region ${quoted(k)} has an outcome that is not empty, matched or no-match.`,
    rowState: (k) => `the region ${quoted(k)} has a state that is not filter or exclude (rowState).`,
    regionArea: (k) => `the region ${quoted(k)} has an area that is not a box with a centre and a radius in kilometres, or a reason there is none.`,
    placeWithin: (iri, w) => `the place ${iri} lies within ${quoted(w)}, which is not a region the file lists.`,
    placeLevel: (iri) => `the place ${iri} gives a level that is not that of the region it lies within.`,
    certainty: (where, list) => `${where} has a certainty that is not one of ${list.join(', ')}.`,
    constraintFrom: (where) => `the lookup of ${where} was constrained by a region the file does not list (constraint.from).`,
    constraintKinds: (where, list) => `the lookup of ${where} names a constraint that is not one of ${list.join(', ')} (constraint.kinds).`,
    constraintParams: (where) => `the lookup of ${where} does not say what its constraint sent (constraint.params).`,
    constraintRelaxed: (where, list) => `the lookup of ${where} was relaxed in a way that is not one of ${list.join(', ')} (constraint.relaxed).`,
    scope: (id, iri) => `lookup ${id} records the gazetteer's word on a filter for ${iri} without saying whether it was applied (scope.applied).`,
  },
  /** A region's state in the review (regions.js regionState). */
  states: {
    locked: 'Waiting for the region above to be settled',
    ready: 'Ready to look up',
    review: 'Looked up; to review',
    settled: 'Settled',
  },
  /** A filter the gazetteer could not apply (scope.applied false) and so answered nothing: never "no match". */
  failedClosed: 'The gazetteer could not apply the region filter (it has no outline for the region above), so it answered nothing. This is not a finding that there is no match: look it up again with the filter relaxed.',
  approximate: 'The gazetteer applied the filter approximately (by cells of its grid), so a candidate just outside it may be kept, or one just inside left out.',
  /** What a constraint is, in words (regions.js constraintFor). */
  constraint(c, label = (k) => k) {
    if (!c.kinds.length) return c.relaxed === 'unconstrained' ? 'Looked up without a constraint, before the regions above it were settled.' : c.from === null && c.relaxed === null ? 'No constraint: no region above it is matched.' : 'No constraint (all relaxed).';
    const parts = c.kinds.map((k) => (k === 'contained_in' ? `within the gazetteer's ${plural(c.params.contained_in.length, 'record')} for ${label(c.from)}`
      : k === 'area' ? `within about ${c.params.radius.toLocaleString('en-GB')} km of the middle of ${label(c.from)}`
      : `in ${c.params.countries.join(', ')} (from the match for ${label(c.from)})`));
    return `Constrained to ${parts.join(', and ')}.${c.relaxed ? ` Relaxed: ${REGION_WORDS.relax[c.relaxed]}.` : ''}${c.kinds.includes('countries') ? ` ${REGION_WORDS.countriesAnded}` : ''}`;
  },
  countriesAnded: 'A filter by country leaves out every candidate with no country recorded, the right one too.',
  /** Each step of relaxing a constraint, in order. */
  relax: {
    countries: 'the countries dropped',
    'contained-in': 'an area in place of the gazetteer\'s region',
    ancestor: 'the region above that instead',
    all: 'no constraint',
    unconstrained: 'looked up before the regions above it were settled',
  },
  relaxUnknown: (v, list) => `--relax ${v} is not one of ${list.join(', ')}.`,
  /** A step asked for that does not apply to what would be looked up (regions.js relaxAvailable): refused, never sent unconstrained. */
  relaxUnavailable: (v, target, steps) => `--relax ${v} does not apply to ${target === 'places' ? 'the places within' : `the regions of level ${target}`}`
    + `${v === 'ancestor' ? ' (not every one has a matched region further up that gives a constraint)' : ' (not every one is sent what it would drop)'}, so nothing was looked up. `
    + `The steps that apply: ${steps.join(', ')}. Only --relax all${target === 'places' ? ' or --unconstrained' : ''} looks up without a constraint.`,
  /** Why a matched region has no area to constrain by (regions.js areaOf). */
  noArea: {
    'no-geometry': 'the gazetteer gives no geometry for its match',
    'point-only': 'the gazetteer gives only a point for its match, which is no area',
    unavailable: 'the gazetteer could not give its match\'s record',
  },
  /** The plan of a region review, level by level, before anything is sent (the command line's --dry-run). */
  plan(levels, places) {
    const out = [];
    for (const l of levels) {
      const s = l.states;
      out.push(`Level ${l.level}: ${plural(l.nodes, 'region')} (${[s.settled ? `${s.settled} settled` : '', s.review ? `${s.review} to review` : '', s.ready ? `${s.ready} ready` : '', s.locked ? `${s.locked} waiting for the level above` : ''].filter(Boolean).join(', ') || 'none'}).`);
      for (const r of l.ready.slice(0, 20)) out.push(`  ${r.label}: ${r.constraint}${r.needsArea ? ' (its area is fetched first)' : ''}`);
      if (l.ready.length > 20) out.push(`  and ${plural(l.ready.length - 20, 'more region')}.`);
    }
    if (places) out.push(`Places within: ${plural(places.ready, 'place')} ready, ${plural(places.locked, 'place')} waiting for ${places.locked === 1 ? 'its' : 'their'} regions${places.unconstrained ? ' (looked up anyway, without a constraint)' : ''}.`);
    return out;
  },
  /** What a run of one level, or of the places within, did. */
  ran: (what, n, failedClosed) => `${what === 'places' ? 'Places within their regions' : `Level ${what}`}: ${plural(n, what === 'places' ? 'place' : 'region')} looked up${failedClosed ? `; for ${failedClosed.toLocaleString('en-GB')} of them the gazetteer could not apply the filter, which is not "no match"` : ''}.`,
  nothingReady: 'Nothing is ready to look up: the regions above are not yet settled, or every region and place has been looked up.',
};
/** The basis a region's match is written with when the reviewer gave none: the constraint it was looked up under. */
REGION_WORDS.basis = (c, label = (k) => k) => (c && c.kinds?.length
  ? `Chosen by the reviewer from the gazetteer's candidates, looked up ${c.kinds.map((k) => (k === 'contained_in' ? `within the match for ${label(c.from)}` : k === 'area' ? `near the match for ${label(c.from)}` : `in ${c.params.countries.join(', ')}`)).join(' and ')}`
  : "Chosen by the reviewer from the gazetteer's candidates");
REGION_WORDS.noRegionsInData = 'The dataset gives no regions for its places (no column read as "within", and no ContainedIn to a region of its own), so there is nothing to review level by level.';
REGION_WORDS.onlyUnknown = (k) => `--only ${k}: neither a region nor a place of this review.`;

/**
 * Krisis: the region review on the page (src/app.js, src/krisis/region-page.js; Methodos #28, stages 3
 * and 4): the levels, each region with its constraint and its candidates, relaxing, changing a settled
 * region, and the places within. The engine's own words for these are REGION_WORDS.
 */
export const REGION_PAGE = {
  heading: 'Regions, level by level',
  how: 'The regions your places lie in are looked up first, from the widest. Each is looked up within the match of the region above it, so settle a level before the one below: settling a region unlocks the regions and places within it.',
  /** The lookup panel's offer, once the dataset is read and gives regions. */
  offer: (regions, levels) => `Your places lie in ${plural(regions, 'region')} at ${plural(levels, 'level')}. They can be looked up first, level by level, so that each place is looked up within its own regions.`,
  start: 'Review the regions level by level',
  noRegions: REGION_WORDS.noRegionsInData,
  /** A level's name: the heading of its column, else its number. */
  level: (n) => `Level ${n}`,
  /** The navigator: "Country 1/1 settled · County 12/15 · Parish locked · Places 0/340". */
  nav: {
    label: 'The levels of the region review',
    settled: (name, s, t) => `${name} ${s.toLocaleString('en-GB')}/${t.toLocaleString('en-GB')} settled`,
    locked: (name) => `${name} locked`,
    open: (name, s, t) => `${name} ${s.toLocaleString('en-GB')}/${t.toLocaleString('en-GB')}`,
    places: (s, t) => `Places ${s.toLocaleString('en-GB')}/${t.toLocaleString('en-GB')}`,
  },
  identityLabel: 'This one means',
  identity: { closeMatch: 'much the same region (close match)', exactMatch: 'the same region (exact match)' },
  /** How certain the reviewer is of a match: PLATO's certainty levels (#Certain, #LessCertain, #Uncertain). */
  certaintyLabel: 'How certain',
  certainty: { certain: 'certain', 'less-certain': 'less certain', uncertain: 'uncertain' },
  /** Where a region lies: "in England › Suffolk". */
  chain: (names) => (names.length ? `in ${names.join(' › ')}` : 'the widest level'),
  places: (n) => plural(n, 'place'),
  states: { locked: 'locked until the region above is settled', ready: 'ready to look up', review: 'looked up; to review', settled: 'settled' },
  /** What a region is (to be) looked up within, in words. */
  constraint({ looked, kinds, name, ids, countries, radius, needsArea, noArea, relaxed, from, unconstrained }) {
    const verb = looked ? 'Looked up' : 'To be looked up';
    if (unconstrained) return `${verb} without the regions, before they were settled.`;
    const parts = [];
    if (kinds.includes('contained_in')) parts.push(`within ${name} (${ids.join(', ')})`);
    if (kinds.includes('area')) parts.push(`within the area around ${name} (about ${radius.toLocaleString('en-GB')} km across from its middle)`);
    if (needsArea) parts.push(`within the area around ${name} (its outline is fetched from WHG first)`);
    if (kinds.includes('countries')) parts.push(`in ${countries.join(', ')}`);
    const relaxedText = relaxed && relaxed !== 'unconstrained' ? ` Relaxed: ${REGION_WORDS.relax[relaxed]}.` : '';
    if (!parts.length) {
      const why = noArea ? ` (${name} has no area to look within: ${REGION_WORDS.noArea[noArea] || noArea})` : from === null && !relaxed ? ' (no region above it is matched)' : '';
      return `${verb} with no constraint${why}.${relaxedText}`;
    }
    return `${verb} ${parts.join(' and ')}.${relaxedText}`;
  },
  failedClosed: (name) => `WHG could not narrow this search to ${name}, so it returned nothing. That is not 'no match': look it up again with the constraint relaxed.`,
  approximate: (name) => `WHG narrowed this search to ${name} only approximately, by the cells of its grid: a candidate just outside may be kept, or one just inside left out.`,
  uncoded: "Places with no country codes can't pass a country filter: if WHG records no country for the right one, it is left out.",
  union: (n) => `Matched to ${plural(n, 'record')}: the regions and places within it are looked up within the union of their areas.`,
  unanswered: 'WHG did not answer for this region; this is not a finding that it has no match. Look it up again.',
  /**
   * The steps of relaxing, as buttons. 'contained-in' includes 'countries'; the 'ancestor' step is said
   * by what it sends (region-page.js ancestorText): the region further up by its ids, else its area,
   * else only its countries.
   */
  relax: { countries: 'Again without the countries', 'contained-in': 'Within the area instead', ancestor: (name) => `Within ${name} instead`, all: 'With no constraint' },
  /** The 'ancestor' step where the region further up is sent otherwise than by its ids. */
  relaxAncestor: {
    area: (name) => `Within the area around ${name} instead`,
    countries: (countries) => `In ${countries} instead`,
    mixed: 'Within the region above that, or the area around it, instead',
  },
  ancestorAny: 'the region above that',
  /** A button with what it would send. */
  cost: (text, p, fetches = 0) => `${text} (${plural(p.queries, 'query', 'queries')} in ${plural(p.requests, 'request')}${fetches ? `, and ${plural(fetches, 'record')} fetched for an area` : ''})`,
  relaxOne: 'Ask WHG again for this region:',
  relaxLevel: (name, n) => `Ask WHG again for ${n === 1 ? 'the unsettled region' : `all ${plural(n, 'unsettled region')}`} of ${name}:`,
  lookLevel: (name, n) => `Look up the ${n === 1 ? 'ready region' : plural(n, 'ready region')} of ${name}`,
  lookOne: 'Look up this region',
  noneReady: (name) => `No region of ${name} is ready to look up: each is settled, looked up, or waiting for the region above it.`,
  candidates: (n) => (n ? `${n === 1 ? 'One candidate' : `${n} candidates`} from WHG:` : 'No candidates from WHG.'),
  buttons: { match: 'This one', notThis: 'Not this', none: 'None of these', skip: 'Skip', undo: 'Undo', reopen: 'Open it again' },
  decided: { match: 'Decided: this one', 'not-this': 'Decided: not this one', distinct: 'Decided: a different place' },
  settledNone: 'Settled: none of these is this region. What lies within it is looked up within the region above it.',
  noneButMatched: 'Take back the match first: a region with a match cannot also have none.',
  /** Changing a settled region: asked on the page first. */
  confirm: (d, c, name) => `This clears ${plural(d, 'decision')} and ${plural(c, 'candidate')} below ${name}.`,
  confirmYes: 'Clear them, and change it',
  confirmNo: 'Keep it as it was',
  onlyThis: (name, others, region) => `Only ${name} is used for ${region} now, no longer ${others.join(' or ')}.`,
  cleared: (d, c, name) => `Cleared ${plural(d, 'decision')} and ${plural(c, 'candidate')} below ${name}.`,
  undo: 'Undo',
  undone: (name) => `Put back what was cleared below ${name}, and ${name} as it was.`,
  more: (n) => `Show ${plural(n, 'more region')}`,
  /** Stage 4: the places within their regions. */
  placesHeading: 'Places within their regions',
  lookPlaces: (n) => `Look up the ${n === 1 ? 'place' : plural(n, 'place')} in settled regions`,
  noPlacesReady: 'No place is ready to look up: each is looked up already, or waiting for its regions.',
  placesHow: 'Each place found is reviewed below, one at a time, as any other match.',
  locked: (n) => `${plural(n, 'place')} waiting for ${n === 1 ? 'its' : 'their'} regions:`,
  lockedReason: (name, level) => `waiting for ${name} (${level}) to be settled`,
  unconstrained: 'Look up without the regions',
  unconstrainedAll: (n) => `Look up ${n === 1 ? 'it' : `all ${plural(n, 'waiting place')}`} without the regions`,
  andMore: (n) => `and ${plural(n, 'more place')}.`,
  /** Where a place lies, on the review screen of places. */
  placeWithin: (names) => `In ${names.join(' › ')}.`,
  stop: 'Stop',
};

// Scope (Issue #33, points 2 and 8; src/engine/krisis/scope.js, the page's src/scope-page.js): what every WHG
// lookup of a workflow is confined to. `name(code)` gives a country's name (the page's Intl.DisplayNames).
const SCOPE_PARTS = { where: 'Where', what: 'What', when: 'When', sources: 'Sources' };
export const SCOPE_WORDS = {
  heading: 'Scope',
  parts: SCOPE_PARTS,
  edit: 'Edit',
  editScope: 'Edit the Scope',
  /** Whose Scope it is: the workflow's (kept with it), or this tab's, outside a workflow. */
  whose: (workflow) => (workflow
    ? 'This workflow\'s Scope: kept with the workflow, in this browser and in its downloaded record, and used by every WHG lookup it makes.'
    : 'This tab\'s Scope, for the lookups made here outside a workflow: kept for this tab only. A workflow keeps a Scope of its own.'),
  lede: 'Confine every lookup in the World Historical Gazetteer to a part of the world, kinds of place, years and sources. Sources narrow WHG\'s search itself. Where, kinds of place and years are filters: WHG first takes its best 200 or so matches by name, then leaves out every one outside them, so a narrow Scope of those can leave a place with nothing, the right answer too.',
  /** The chips in the rail and the lookup panel: [{ key, text, warn? }]. */
  chips(scope, names = {}) {
    const country = names.country || ((c) => c), source = names.source || ((s) => s);
    const w = scope.where, out = [];
    out.push({ key: 'where', text: w.mode === 'countries' ? (w.countries.length <= 3 ? w.countries.map((c) => country(c)).join(', ') : `${w.countries.length} countries`)
      : w.mode === 'place' ? `within ${w.place.label}` : w.mode === 'area' ? 'an area drawn' : 'anywhere' });
    out.push({ key: 'what', text: !scope.types.length ? 'every kind of place' : scope.types.length === 1 ? SCOPE_WORDS.typeLabel(scope.types[0]) : `${scope.types.length} kinds of place` });
    const { start, end } = scope.when;
    out.push({ key: 'when', text: start === null && end === null ? 'any time' : start !== null && end !== null ? `${displayDate(start)} to ${displayDate(end)}` : start !== null ? `from ${displayDate(start)}` : `to ${displayDate(end)}` });
    out.push({ key: 'sources', text: scope.sources.length ? (scope.sources.length <= 3 ? scope.sources.map((s) => source(s)).join(', ') : `${scope.sources.length} sources`) : 'all sources' });
    return out;
  },
  /** The tracker's one line: what is set, in few words (codes), "Scope: none" when nothing is. */
  line(scope) {
    const w = scope.where, parts = [];
    if (w.mode === 'countries') parts.push(w.countries.length <= 4 ? w.countries.join(', ') : `${w.countries.length} countries`);
    if (w.mode === 'place') parts.push(`within ${w.place.label}`);
    if (w.mode === 'area') parts.push('an area drawn');
    if (scope.types.length) parts.push(scope.types.length <= 2 ? scope.types.map((x) => x.label).join(', ') : `${scope.types.length} kinds of place`);
    const { start, end } = scope.when;
    if (start !== null || end !== null) parts.push(start !== null && end !== null ? `${displayDate(start)} to ${displayDate(end)}` : start !== null ? `from ${displayDate(start)}` : `to ${displayDate(end)}`);
    if (scope.sources.length) parts.push(scope.sources.length <= 3 ? scope.sources.join(', ') : `${scope.sources.length} sources`);
    return `Scope: ${parts.length ? parts.join(' · ') : 'none'}`;
  },
  /** The line's tooltip: each part in full, the sources by name. */
  lineTip: (scope, names = {}) => SCOPE_WORDS.chips(scope, names).map((c) => `${SCOPE_PARTS[c.key]}: ${c.text}`).join('. ') + '.',
  /** A workflow begun while this tab had a Scope of its own: offered, never taken in silently. */
  offer: (line) => `This tab has a Scope of its own (${line.replace(/^Scope: /, '')}). Use it for this workflow?`,
  offerYes: 'Use it',
  offerNo: 'No',
  undatedMark: 'Places with no dates are left out',
  /** Whose Scope the lookup panel uses (said in full in the editor, SCOPE_WORDS.whose). */
  panelWorkflow: 'the workflow\'s.',
  panelTab: 'for the lookups made here, outside a workflow.',
  /** A type with how many narrower ones it stands for (sent with it: WHG does not match a broader type's narrower ones itself). */
  typeLabel: (t) => {
    const from = t.from === 'cache' ? `, as WHG gave them${t.at ? ` on ${t.at}` : ''}, kept in this browser` : '';
    return t.narrower.length ? `${t.label} (and ${plural(t.narrower.length, 'narrower type')}${from})` : t.label;
  },
  // The editor (centre column).
  editorHeading: 'Scope of the lookups',
  close: 'Done',
  clear: 'Clear the Scope',
  where: {
    legend: 'Where',
    modes: { anywhere: 'Anywhere', countries: 'In these countries', place: 'Within a place in WHG', area: 'Within an area drawn on a map' },
    countriesFilter: 'Find a country',
    countriesNone: 'No country chosen yet: until one is, the lookups are not confined by country.',
    countriesNote: 'Sent as countries. A candidate with no country recorded in WHG is left out too.',
    placeLabel: 'The name of a region, a country or any place with an outline in WHG',
    placeFind: 'Find in WHG',
    placeNote: 'Only records with an outline are offered (a point cannot hold places), and the one chosen is sent by its WHG id, as contained_in.',
    placeNone: 'Nothing with an outline found under that name.',
    placeChosen: (p) => `Within ${p.label} (${p.id})${p.description ? `: ${p.description}` : ''}.`,
    placeSearching: 'Asking WHG…',
    placeFound: (n) => `${plural(n, 'place')} with an outline found.`,
    placeUse: 'Use this one',
    placeNeedsToken: 'Give your WHG token first (below): WHG answers only queries that carry one.',
    areaDraw: 'Draw the area',
    areaRedraw: 'Draw it again',
    areaHow: 'Click on the map to place each corner, and click the first corner again to close the area. The map is Natural Earth, from this site: nothing is asked of another site to show it.',
    areaNone: 'No area drawn yet.',
    areaChosen: (n, [w, s, e, nn]) => `An area of ${plural(n, 'corner')}, from ${w.toFixed(2)}° to ${e.toFixed(2)}° east and from ${s.toFixed(2)}° to ${nn.toFixed(2)}° north. Sent as bounds.`,
    areaLoading: 'Loading the map…',
    areaTaken: 'The area drawn is the Scope\'s Where.',
    /** A drawing refused (scope.js areaCheck, or Terra Draw's own check as it is drawn), and why. */
    areaProblem: {
      'self-intersects': 'That area crosses itself, so it is not taken: draw it again with no side crossing another.',
      'too-few': 'An area needs at least three corners: draw it again.',
      'too-many': 'That area has more than 1,000 corners: draw it again with fewer.',
      'out-of-range': 'A corner of that area is not on the map: draw it again.',
      'not-polygon': 'That drawing is not an area: draw it again.',
    },
    areaFailed: (why) => `The map could not be shown (${why}).`,
    precedence: 'Where gives way, row by row, to what a row already says. Once the regions in your table\'s region columns (a county, then a parish) are matched, each place is looked up within its own regions, not within the Scope\'s Where, and so are the regions below the widest. A place\'s own filters in the lookup panel (its countries, near its point) win too. A place looked up before its regions are settled ("without its regions") keeps the Scope\'s Where, and "With no constraint" drops it. The kinds of place, years and sources still apply to every place.',
  },
  what: {
    legend: 'What kinds of place',
    note: 'Sent as types, a filter. WHG matches a type exactly, not the narrower ones under it, so each type chosen is sent with every narrower type, and its label says how many.',
    more: 'More types…',
    fewer: 'Hide the other types',
    search: 'Search the AAT place types',
    searchGo: 'Search',
    foundCount: (n) => `${plural(n, 'type')} found.`,
    treeNote: 'The AAT\'s place types, as WHG holds them. Open a type to see the narrower ones; a heading in italics groups them, and is not a type.',
    loading: 'Asking WHG for the types…',
    notAllowed: 'The other types come from WHG, which is not allowed yet (Permissions): the list above still works.',
    failed: 'WHG\'s types could not be read just now: the list above still works.',
    expanding: (label) => `Asking WHG for the types under ${label}…`,
    expandFailed: (label) => `WHG could not say which types lie under ${label}, so it is sent alone: only places typed exactly so are found.`,
    chosen: 'Chosen:',
    remove: (label) => `Remove ${label}`,
    none: 'No kinds chosen: every kind of place.',
    noMatch: 'No type of that name.',
  },
  when: {
    legend: 'When',
    start: 'From the year',
    end: 'To the year',
    note: 'Years before the common era are counted as ISO 8601 does, with a year 0: -499 for 500 BCE, 0 for 1 BCE. Sent as start and end.',
    undated: 'Include places with no dates',
    undatedWarn: 'WHG currently leaves out places with no dates whenever years are set',
    undatedNote: 'Unticked, a place with no dates is left out whenever years are given. Sent as undated, with the years only.',
    startAfterEnd: 'The first year is after the last, so no years are sent until that is put right.',
  },
  sources: {
    legend: 'Only these sources',
    note: 'Sent as namespaces. Nothing chosen means every source.',
    whg: 'Contributed datasets',
    bundled: 'WHG\'s list of sources could not be read just now (or WHG is not allowed yet), so this is its list as it was on 12 October 2026.',
    records: (n) => `${n.toLocaleString('en-GB')} records`,
  },
  /** A long list of types in a query shown in the preview, and the list itself, folded below the queries. */
  typesElided: (n) => `[${n.toLocaleString('en-GB')} AAT ids]`,
  typesSent: (n) => `The ${n.toLocaleString('en-GB')} AAT ids sent as types`,
  /** The lookup panel's preview of what of the Scope is sent. */
  preview(s) {
    const what = { where: 'its Where', what: 'its kinds of place', when: 'its years', sources: 'its sources' };
    // WHG, 12 October 2026: the sources (namespaces) narrow the search itself, before its window of about 200
    // matches by name; Where, kinds of place and years are applied to that window after it.
    const after = s.parts.filter((p) => p !== 'sources'), named = { where: 'Its Where', what: 'its kinds of place', when: 'its years' };
    const list = after.map((p, i) => (i ? named[p] : named[p].replace(/^i/, 'I'))).join(after.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ' and $1');
    const how = [s.parts.includes('sources') ? " Its sources narrow WHG's search itself." : '',
      after.length ? ` ${list} ${after.length === 1 && after[0] === 'where' ? 'is a filter' : 'are filters'} on WHG's best 200 or so matches by name: a narrow Scope of ${after.length === 1 && after[0] === 'where' ? 'it' : 'them'} can leave a place with nothing, the right answer too.` : ''].join('');
    const said = s.parts.length ? `The Scope is sent as ${s.keys.join(', ')} (${s.parts.map((p) => what[p]).join(', ')}).${how}`
      : 'The Scope adds nothing to these queries.';
    const gave = s.whereYielded ? ` For ${plural(s.whereYielded, 'place')}, the Scope's Where gives way to where the row already says to look.` : '';
    return said + gave + (s.region ? ' A region is looked up within the Scope\'s Where alone.' : '');
  },
  /** One place a scoped lookup found nothing for: the likely cause, and never relaxed by itself. */
  emptyRow: () => 'Nothing within the Scope among WHG\'s best name matches. The Scope may leave the right place out: look it up again without Scope to see.',
  /** WHG could not apply the Scope's Where to one place (scope.applied false, nothing in it): fail-closed, never "no match". */
  notApplied: 'WHG could not apply the Scope\'s Where to this place, so it answered nothing. That is not a finding that it has no match: look it up again without Scope.',
  /** A first batch sent under the Scope's Where that came back empty, every query of it. */
  suspect: 'The lookup stopped: WHG answered nothing at all to any query of the first batch, sent within the Scope\'s Where. The Where may be wrong, or not taken. Those places are marked not answered, not "no match": look one up again without Scope to see, change the Scope, or send the same places again unchanged (resume) to accept the empty answers as genuine.',
  suspectRow: 'Not answered: the first batch, sent within the Scope\'s Where, came back empty for every place, so the lookup stopped. Look it up again without Scope to see.',
};

// ---- Krisis: Wikidata items for the places no gazetteer knows (src/engine/krisis/wikidata.js, Issue #36) -----
// The statement itself (mint-section.js CONSENT, the same words: a test holds them equal) and the distance (wikidata.js
// VERIFY_KM), repeated here so that words.js imports nothing of the engine's.
const CONSENT_WORDS = 'I hold the rights in this dataset, or have the holder\'s permission, and release these statements under CC0.';
const VERIFY_WORDS = '1 km';
/** What the panel, the command line and the Methodos step say. Plain British English; the guide quotes it. */
export const WIKIDATA_WORDS = {
  title: 'Wikidata items for the places no gazetteer knows',
  intro: 'A place the review leaves with no match (every candidate judged not it, or none found) can be given an item in Wikidata. First it is searched in Wikidata itself, by name and near its point, and any hit goes into the review like any candidate; then a QuickStatements batch is written for the places still without a match, which you run in QuickStatements with your own Wikidata account (these tools never write to Wikidata); and once the items exist, their Q-ids are checked against the batch and recorded here as identities, which Finish writes into your dataset.',
  /** The search. */
  searchHeading: '1. Search Wikidata first',
  search: (n) => `Search Wikidata for ${plural(n, 'place')} with no match`,
  searchNone: 'Every place with no match has been searched in Wikidata, or there is none: nothing to search.',
  searchPreview: (p) => `Would search ${plural(p.places, 'place')} in Wikidata: ${plural(p.names, 'name')}${p.near ? `, and items within ${p.nearKm} km of ${plural(p.near, 'point')} (this sends their coordinates)` : ''}, in ${plural(p.requests, 'request')}, one at a time.${p.withoutName ? ` ${plural(p.withoutName, 'place has', 'places have')} no name to send.` : ''}`,
  searching: ({ done, total }) => `${done.toLocaleString('en-GB')} of ${plural(total, 'place')} searched in Wikidata…`,
  searched: (c) => `Searched ${plural(c.places, 'place')} in Wikidata: ${plural(c.answered, 'place was', 'places were')} answered, ${c.notFound.toLocaleString('en-GB')} with nothing found, ${plural(c.added, 'hit')} added to the review.${c.unanswered ? ` ${plural(c.unanswered, 'place was', 'places were')} not answered: search again.` : ''}`,
  hitsToDecide: (n) => `${plural(n, 'place has', 'places have')} a Wikidata hit still to decide in the review: decide each (“Not this one” or “Different places” lets the place go to the batch; “Same place” records the item found).`,
  stopped: (st) => (st.kind === 'permission' ? LOOKUP_WORDS.stopped(st) : st.kind === 'stopped' ? 'The search was stopped. What was answered is kept.' : st.kind === 'rate' ? 'The search stopped: Wikidata refused the requests as too many. Try again later.' : `The search stopped: ${st.message || 'Wikidata could not be reached'}. The places not answered can be searched again.`),
  /** The licence gate (D3). */
  gateHeading: '2. The licence',
  gate: (g) => {
    if (!g) return 'The dataset\'s licence is not known yet: choose your dataset, and its licence is read.';
    if (g.kind === 'free') return `The dataset is in the public domain (${g.licence}), as Wikidata's data is (CC0): its statements may go there.`;
    if (g.kind === 'consent') return `The dataset is under ${g.licence}, which asks ${g.why === 'sa' ? 'share-alike' : 'credit'}; Wikidata's data is in the public domain (CC0), where nothing can be asked. Only the rights holder can release these statements under CC0: confirm below that you are, or have their permission.`;
    const why = { nc: `its licence (${g.licence}) allows no commercial use`, nd: `its licence (${g.licence}) allows no adaptations`, 'rights-statement': `it has a ${g.licence}, which grants nothing`, 'no-licence': 'it has no licence', unknown: `its licence (${g.licence}) is not one these tools know` }[g.why];
    return `No batch can be made from this dataset: ${why}, and Wikidata's data is in the public domain (CC0). Give the dataset an open licence that lets its statements be released under CC0, and try again.`;
  },
  consentLabel: CONSENT_WORDS,
  consented: (c) => `Confirmed by ${c.by.name} on ${c.at.slice(0, 10)}, for the dataset's licence ${c.licence}.`,
  consentNeeded: 'Confirm the statement above first: the batch is written only once it is made.',
  consentNoLicence: 'The dataset\'s licence has not been read yet (the dataset is not readable now, or the page is busy), so there is nothing to consent for: try again in a moment.',
  consentStale: (was, now) => `The statement was made for the dataset's licence ${was}, and its licence is now ${now}: make it again for this licence.`,
  minted: (qid) => `Given an item: ${qid}.`,
  unrecord: 'Take the Q-id out (to make another item)',
  unrecorded: (qid) => `${qid} taken out of the review: the place may be given an item again. An identity already written into the dataset is withdrawn by a changed decision when you finish.`,
  notFree: (n) => `${plural(n, 'statement was', 'statements were')} left out: taken from a cited source that is not free to copy (a licence that asks more than CC0 allows, or a rights statement).`,
  /** The items (D6, D7). */
  itemsHeading: '3. The items',
  statements: { labels: 'Labels (the name in each language)', aliases: 'Aliases (the other names)', description: 'A description', p31: 'Instance of (P31): the kind of place', p625: 'Coordinate location (P625)', p17: 'Country (P17), from the country code', p131: 'Located in (P131): the region the region review matched to a Wikidata item' },
  langLabel: 'The language of names that have none (a code such as en, la or cy):',
  descriptionLabel: 'Description',
  kindLabel: 'Kind of place',
  kindChoose: 'Choose…',
  exclude: 'Leave this place out',
  include: 'Put it back',
  noItems: 'No place qualifies for an item yet.',
  ready: (n) => `${plural(n, 'place qualifies', 'places qualify')} for an item.`,
  /** Why a place is left out, by qualifying()'s and planItems()'s reasons. */
  leftOut: {
    rowState: 'kept out of the review, or left out of the dataset', excluded: 'left out of the batch by you', matched: 'matched to a record (not minted)', minted: 'already given an item (its Q-id is recorded: to make another, take the record out below)', linked: 'linked to a gazetteer record already',
    undecided: 'with a candidate still to decide', notSearched: 'not yet searched in Wikidata', unanswered: 'searched in Wikidata without an answer (search again)',
    noPoint: 'without a point, and in no region matched to a Wikidata item', noAddress: 'with no web address to cite', outsideBase: 'with an address not under the dataset\'s base address, which it will not serve',
    noSource: 'with no attestation citing a source (Wikidata asks for a serious, public reference)', noName: 'with no name', noKind: 'with no kind of place known: choose one', noLanguage: 'with no name in a known language: give the language above', notFree: 'with no name free to copy',
  },
  leftOutLine: (left) => Object.entries(left).filter(([, v]) => v.length).map(([k, v]) => `${plural(v.length, 'place')} ${WIKIDATA_WORDS.leftOut[k]}`).join('; '),
  whgNotSearched: (n) => `${plural(n, 'of them was', 'of them were')} never looked up in the World Historical Gazetteer: look them up first, so that an item is not made for a place a gazetteer knows.`,
  warnings: { 'no-language': 'a name with no language was left out', 'language-unsupported': 'a name whose language tag Wikidata has no code for (a transliteration\'s, such as grc-Latn) was left out', 'romanised-no-language': 'a romanised form was left out: give the language above, and it goes under it', 'description-length': 'the description is not two to twelve words', 'whitespace-replaced': 'a tab or a line break in a text was written as a space', 'description-clash': 'another item of the batch has the same English label and description, which Wikidata refuses for the second: edit one description apart', 'country-unknown': 'the country code is not one the table knows', 'point-not-free': 'the point is copied from a source that is not free, so none is written', 'point-out-of-range': 'the point is not on the globe' },
  /** The batch (D8, D10). */
  batchHeading: '4. The batch',
  volume: (c) => `${plural(c.items, 'item')}, ${plural(c.statements, 'statement')}.`,
  tooMany: (n, cap) => `${plural(n, 'item')} is more than the ${cap} one batch may hold here. Leave places out, or, for a run of this size, ask for Wikidata's approval first (Wikidata:Requests for permissions/Bot) and talk to WikiProject Historical Place; then make the batch in parts.`,
  unpublished: 'This dataset is not published (status is not "published"), so the addresses the batch cites may not lead anywhere yet, and a published dataset is what makes a place a serious, public reference: publish first, or be sure that every address will be served.',
  download: 'Download the QuickStatements batch',
  written: (b) => `Batch ${b.id} written: ${b.name} (${plural(b.items, 'item')}), on ${b.at.slice(0, 10)}.`,
  howTo: [
    'Open QuickStatements (quickstatements.toolforge.org) and log in with your Wikidata account; it needs to be autoconfirmed (at least 50 edits, and four days old).',
    'Choose “New batch”, then “V1 commands”, paste the batch, and “Import V1 commands”.',
    'Check the commands shown, and “Run” them (“Run in background” for more than a few items). Keep the batch number: your new items are read back by your account, and the batch is an edit group, which can be undone whole (editgroups.toolforge.org).',
    'Then come back here and bring the Q-ids in, below.',
  ],
  /** The Q-ids back (D4). */
  idsHeading: '5. The Q-ids back',
  pasteLabel: 'Paste the Q-ids of the new items (one a line, in the batch\'s order; or the table QuickStatements shows):',
  check: 'Check the Q-ids',
  userLabel: 'Or read your new items from Wikidata, by your Wikidata user name (sent to Wikidata only):',
  readMine: 'Read my new items',
  batchChoose: 'The batch they were made from:',
  batchOption: (b) => `${b.id}: ${b.at.slice(0, 10)}, ${plural(b.items, 'item')}`,
  noBatch: 'Write a batch first: the Q-ids are checked against its rows.',
  checking: 'Checking the items in Wikidata…',
  verified: (v) => { const found = [v.label !== null && 'the label', v.distanceKm !== null && `the point (${v.distanceKm} km away)`, v.reference !== null && 'the reference to this place'].filter(Boolean); return `Verified: ${found.length > 1 ? `${found.slice(0, -1).join(', ')}, and ${found.at(-1)}` : found[0]}.`; },
  notVerified: (v) => `Not recorded: ${[v.label === false && 'the item\'s label is not one of this place\'s', v.near === false && `its point is ${v.distanceKm} km away, more than ${VERIFY_WORDS}`, v.distanceKm === null && v.near === false && 'it has no point', v.reference === false && 'it carries no reference to this place\'s address'].filter(Boolean).join('; ')}.`,
  pastedCounts: (p) => `${plural(p.pairs.length, 'id')} set against the batch's rows${p.extraQids ? `; ${plural(p.extraQids, 'id')} beyond its rows ignored` : ''}${p.rowsLeft ? `; ${plural(p.rowsLeft, 'row')} without an id` : ''}.`,
  readCounts: (r) => `${plural(r.items, 'new item')} since the batch was written; ${plural(r.matched, 'of them carries', 'of them carry')} a reference to a place of the batch${r.twice ? `; ${plural(r.twice, 'place has', 'places have')} two items, neither taken` : ''}.`,
  record: (n) => `Record ${plural(n, 'identity', 'identities')}`,
  recorded: (n) => `${plural(n, 'identity', 'identities')} recorded in the review: Finish writes ${n === 1 ? 'it' : 'them'} into the dataset. Save the review as well.`,
  nothingVerified: 'No item was verified, so nothing was recorded.',
  busy: 'Wait for the work in hand to finish.',
  needName: 'Give your name as the reviewer first: each identity records who made it.',
  noReview: 'Begin a review first: the places with no match are the review\'s.',
  noDataset: 'Choose your dataset first: the batch is made from its records.',
};

// ---- The map-image tool (src/georef/app.js): a map image placed on the world map --------------------
// The tool's own name is TOOL_NAME in src/engine/georef/author.js, and is not written here.
const georefCount = (n) => `${n} control point${n === 1 ? '' : 's'}`;
/** Control points by their numbers, in words: “point 7”, “points 7 and 21”, “points 3, 7 and 21”. */
const georefPointList = (numbers) => (numbers.length === 1 ? `point ${numbers[0]}` : `points ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`);
/** Candidates kept in view after the first ones listed, because their names match best (propose.js, shownOf). */
/** A length of time in words: seconds below a minute and a half, minutes above. */
const georefTime = (seconds) => (seconds < 90 ? plural(Math.max(1, Math.round(seconds)), 'second') : plural(Math.round(seconds / 60), 'minute'));
const georefPinned = (n) => (n > 0 ? ` and, after them, ${n === 1 ? 'one more whose name matches' : `${n} more whose names match`} as well as any` : '');
const georefNumber = (n) => Number(n).toLocaleString('en-GB');
/** A figure of a transform for reading: at most `places` decimal places, no trailing noughts, never a float's full tail (38.21851414258813). */
const georefFigure = (v, places) => { const n = Number(Number(v).toFixed(places)); return String(Object.is(n, -0) ? 0 : n); };
const georefMegapixels = (w, h) => { const mp = (w * h) / 1e6; return mp < 10 ? String(Math.round(mp * 10) / 10) : georefNumber(Math.round(mp)); };
/** A file's size in megabytes (millions of bytes), or kilobytes when it is under a tenth of one. */
const georefBytes = (b) => (b < 1e5 ? `${Math.max(1, Math.round(b / 1000))} kB` : b < 1e7 ? `${(b / 1e6).toFixed(1)} MB` : `${georefNumber(Math.round(b / 1e6))} MB`);
const georefKind = (mime) => ({ 'image/jpeg': 'a JPEG image', 'image/png': 'a PNG image', 'image/webp': 'a WebP image', 'image/tiff': 'a TIFF image', 'image/svg+xml': 'an SVG drawing', 'image/gif': 'a GIF image', 'image/vnd.djvu': 'a DjVu document' })[mime] || `a file of the kind ${mime}`;
export const GEOREF_WORDS = {
  loading: 'Loading the tool…',
  // The page's frame (src/georef/app.js, December 2026): the five steps to get started, the two tabs, the column beside them, the dialogs.
  frame: {
    steps: {
      label: 'Getting started',
      items: ['Load a map', 'World map: give your WHG token', 'Define the scope', 'Back to the map image', 'Choose Point or Linked box'],
      tips: [
        'Choose or drop a scan or photograph of a map on the Map image tab. It stays in your browser.',
        'The World Historical Gazetteer answers only with your own token. Give it on the World map tab; it is kept for this tab unless you ask to remember it.',
        'A name is looked up only within a scope: the countries, a place that contains your map, or an area you draw. Set it once for the whole map.',
        'Places are clicked on the map image first.',
        'Point: click a place, then the same place on the world map or name it. Linked box: click a place, then underline its name on the map and fix the height, and the name can be read from the box.',
      ],
      done: 'done', now: 'next',
      ready: 'Ready: map loaded, token given, scope set, mode chosen.',
      progress: (n) => `Getting started: ${n} of 5 done.`,
      show: 'Show the steps', hide: 'Hide the steps',
    },
    tabs: { label: 'What is shown', image: 'Map image', world: 'World map', both: 'Side by side' },
    column: 'Tools for this map',
    controls: 'Drawing',   // (the column's first panel: its heading is for a screen reader only)
    // The World map tab's third pane: how the image is fitted, and how solid it is drawn over the world map.
    imageFit: { heading: 'The image on the world map', fit: 'Fitted by', solid: 'How solid' },
    mode: { legend: 'Draw', point: 'Point', box: 'Linked box',
      tip: 'Point: a click on the map image marks a place. Linked box: a click marks the place, and three more draw a box round its name, linked to it: the start of a line under the name, its end, then the height.' },
    readOn: { label: 'Read a linked box as soon as it is drawn',
      tip: 'Linked box mode only. On: the moment a linked box is complete it is read, and the gazetteer is asked once for the name read, near the place you clicked. It switches itself on the first time you press a Read button, because reading is quick once the model (about 23 MB) has been fetched. Off: nothing is read until you press Read. In Point mode a click never draws a box: “Underline it” or “Upright box” in the name panel draws one when you want it.' },
    gate: 'The gazetteer tools wait for your WHG token.',
    goWorld: 'Go to the World map',
    scopeNone: 'No scope yet: a name is looked up only within one.',
    scopeLine: (line) => `Scope: ${line}`,
    nameEmpty: 'Click a place on the map image to name it here.',
    nameEmptyNoImage: 'Load a map on the Map image tab to begin.',
    points: (n) => `Control points (${n})`,
    fitBadge: (n) => `${n} ${n === 1 ? 'note' : 'notes'} on the fit`,
    fitSummary: 'About the fit',
    outputs: { save: 'Save the georeference…', tiles: 'Make the tiles…', geotiff: 'Make the GeoTIFF…', close: 'Close', running: 'running' },
    token: { given: 'WHG token: given', needed: 'WHG token: needed', replace: 'replace or forget it' },
    scope: { heading: 'Scope', none: 'Not set', define: 'Define the scope', change: 'Change the scope', anywhere: 'Anywhere',
      countries: (cs) => `Countries: ${cs.join(', ')}`, place: (label) => `Within ${label}`, area: (n) => `An area drawn (${n} points)`,
      types: (n) => (n ? `${n} ${n === 1 ? 'kind' : 'kinds'} of place` : 'Every kind of place'), shape: 'The scope’s area, as drawn' },
    help: 'Help',
    zoomFit: 'Whole image',
    // The linked box being drawn: the stage, said beside the pointer (and to a screen reader), in a few words.
    draw: {
      point: 'Click the place on the map',
      start: 'Click the start of a line under the name',
      end: 'Click the end of the underline',
      height: 'Click at the top of the letters',
      keys: 'Backspace undoes a click · Esc stops',
      short: 'Too short: click further along',
      below: 'That is not above the line: click at the top of the letters',
      undone: 'Click undone.',
      stopped: 'Drawing stopped; the place you clicked is kept.',
    },
  },
  lede: 'Mark places you can find both on a scan or photograph of a map and on the world map, and the image is turned, scaled and moved to fit them. The image is read in your browser and is sent nowhere.',
  choose: ['Drop a map image here, or ', 'choose one', '.'],
  chooseSmall: 'A PNG, JPEG, WebP or TIFF file (a TIFF with no compression or LZW compression, 8 bits a colour) of up to about 100 megapixels. A photograph is used as its pixels are stored: a camera’s note to show it turned is not followed. It is kept with your control points in this browser’s private storage, so that a reload loses nothing, until you choose “Forget this map”.',
  whgNote: 'A point can also be placed by the name of its place, looked up in the World Historical Gazetteer (“Name it”, once you have clicked the place on the image).',
  // Said after it only while the permission is still to be allowed (its "Needs permission" line follows); and, once an image is in hand, the short lead to that line.
  whgNeeds: 'That needs this permission; allowing it reloads the page, and your map and its points are kept.',
  whgLead: 'To place a point by its name (“Name it”):',
  // Another image chosen while this one has control points: asked in the page before anything is replaced (src/georef/app.js, offer).
  replace: {
    ask: (name, was, n) => `Use ${name} in place of ${was}? ${was} has ${georefCount(n)}, and ${n === 1 ? 'it' : 'they'} would be removed with it: control points are counted in one image’s own pixels, and do not fit another.`,
    note: 'Nothing has been changed yet. To keep the points for this image, save them first: “Read control points from a CSV file” reads the file back.',
    csv: 'Save the control points (CSV)',
    keep: 'Keep this map',
    go: 'Replace it',
    kept: (was) => `${was} is kept, with its control points: nothing was changed.`,
  },
  notImage: (name) => `${name} is not a PNG, JPEG, WebP or TIFF image, so it cannot be used here. Save the map as one of those and choose it again.`,
  oneImage: 'Choose one map image at a time: only the first was taken.',
  undecodable: (name) => `This browser could not read ${name} as an image. The file may be damaged, or too large for this computer’s memory: try a smaller copy.`,
  tooBig: ({ width, height, megapixels, suggest }) => `This image is ${width.toLocaleString('en-GB')} by ${height.toLocaleString('en-GB')} pixels, about ${megapixels} megapixels, and the most this tool takes is about 100. Make a smaller copy, for example ${suggest[0].toLocaleString('en-GB')} by ${suggest[1].toLocaleString('en-GB')} pixels, and choose that.`,
  reading: (name) => `Reading ${name}…`,
  read: (name) => `${name} is ready. Click a place on it, and then the same place on the world map.`,
  back: (name, n) => `${name} is back as you left it, with ${georefCount(n)}.`,
  // The map in hand is not kept in this browser as it is on the page, and why (src/georef/app.js, drawKept): said at the top of the tool, whatever pane is shown, until it is.
  unkept: {
    short: () => 'Not saved: this browser has no room for the image. Closing or reloading this page loses it and its control points.',
    failed: () => 'Not saved: this browser would not store the image. Closing or reloading this page loses it and its control points.',
    write: () => 'Your latest changes are not saved: this browser would not store them (it may be out of room). Closing or reloading this page loses them.',
    newer: ({ name }) => `${name} was changed in another tab, so changes made here are not saved. To go on with the other tab’s points, reload this page.`,
    elsewhere: ({ name, other }) => `${name} is not saved. This browser keeps one map at a time, and it holds ${other ? `${other.name ?? 'another map'}, with ${georefCount(other.points)}, from another tab or an earlier visit` : 'another tab’s map'}. Closing or reloading this page loses the control points here; “Keep this map instead” removes the other.`,
    gone: ({ name }) => `${name} is no longer saved: it was removed from this browser in another tab. Closing or reloading this page loses the control points here.`,
    lost: ({ name }) => `${name} is not saved, and its image can no longer be read here: it was removed in another tab. Save the control points, then choose the image again.`,
    off: () => '“Keep my working data between visits” is off, so closing or reloading this page loses these control points.',
    // With no control points to lose, or all of them in the CSV last saved.
    quiet: ({ name, why, points, other }) => `${why === 'write' ? `The latest changes to ${name} are` : `${name} is`} not saved in this browser.${points ? ' Its control points are in the CSV file you saved.' : ''}${why === 'elsewhere' ? ` This browser keeps one map at a time, and it holds ${other ? `${other.name ?? 'another map'}, with ${georefCount(other.points)}` : 'another tab’s map'}. “Keep this map instead” removes the other.` : why === 'lost' ? ' Its image can no longer be read here: choose it again.' : ''}`,
    unread: ({ name, points }) => `${name ?? 'A map'}, kept from your last visit, could not be opened. Its ${georefCount(points)} ${points === 1 ? 'is' : 'are'} still here: choose the same image again to go on with ${points === 1 ? 'it' : 'them'}, or save ${points === 1 ? 'it' : 'them'} as a file.`,
    unreadNone: (name) => `${name}, kept from your last visit, could not be opened. Choose the image again.`,
    csv: 'Save the control points (CSV)',
    earlier: ({ name }) => `Save the control points of ${name ?? 'the earlier map'} (CSV)`,
    deleted: 'The control points were deleted.',
    deleteElsewhere: 'Nothing was deleted: the map kept in this browser has been changed in another tab since.',
    notDeleted: 'The control points could not be deleted: another tab may be using them. Close the tool in other tabs and try again.',
    notRead: 'What this browser keeps of your map could not be read: another tab may be using it. Close the tool in other tabs, then reload this page.',
    // The button that keeps the map in hand, by why it is not; what it puts out of its place is said in the button.
    go: { short: 'Try again', failed: 'Try again', write: 'Try again', newer: 'Keep these points instead', elsewhere: 'Keep this map instead', gone: 'Keep this map', unread: 'Delete these points' },
    done: (name) => `${name} and its control points are saved in this browser.`,
    loses: (n) => `The map tool’s ${georefCount(n)}, which this browser has not saved.`,
  },
  imageLine: (a) => `${a.name}: ${a.width.toLocaleString('en-GB')} by ${a.height.toLocaleString('en-GB')} pixels${a.shown ? `, shown here at ${a.shown[0].toLocaleString('en-GB')} by ${a.shown[1].toLocaleString('en-GB')}` : ''}.`,
  // A photograph whose file says "show me turned" (EXIF orientation 2 to 8). `how` is orientationWords()'s (src/georef/image.js).
  turnedHow: { 2: 'flipped left to right', 3: 'turned upside down', 4: 'flipped top to bottom', 5: 'turned a quarter turn and flipped', 6: 'turned a quarter turn clockwise', 7: 'turned a quarter turn and flipped', 8: 'turned a quarter turn anticlockwise' },
  turned: (how) => `This file carries a camera’s note that it should be shown ${how}. It is shown here as its pixels are stored, not turned or flipped, because that is the grid a GIS program reads and the one the control points, the world file and every other output are counted in. If it looks sideways, that is why; the georeference is right for the file as it is.`,
  // A TIFF is read by the tool's own reader (src/engine/georef/tiff-read.js), away from the page, a strip at a time (src/georef/tiff.worker.js).
  // `refuse(code, detail)`: why one is not taken, in plain words; the codes are TiffRefusal's.
  tiff: {
    reading: (name, done, total) => `Reading ${name}: ${Math.min(100, Math.floor((100 * done) / Math.max(1, total)))}% of its rows…`,
    refuse: (code, d = {}) => {
      const kind = ({ 6: 'JPEG', 7: 'JPEG', 8: 'Deflate (zip)', 32946: 'Deflate (zip)', 32773: 'PackBits', 3: 'fax (CCITT)', 4: 'fax (CCITT)', 2: 'fax (CCITT)', 34712: 'JPEG 2000', 34925: 'LZMA', 50000: 'Zstandard', 34887: 'LERC', 50001: 'WebP' })[d.value];
      const save = 'Save the map as a PNG or JPEG, or as a TIFF with no compression or with LZW compression, and choose it again.';
      const words = {
        notTiff: 'This file is named as a TIFF, but its first bytes are not those of a TIFF, so it cannot be read.',
        bigTiff: 'It is a BigTIFF (the kind made for files of over 4 gigabytes), which this tool cannot read. Save it as an ordinary TIFF, or as a PNG or JPEG, and choose it again.',
        cut: 'The TIFF file is cut short or damaged: something its header points to is not in the file. Fetch or copy it again.',
        noImage: 'The TIFF holds no image, or gives its size as nothing.',
        tooBig: `This TIFF is ${georefNumber(d.width)} by ${georefNumber(d.height)} pixels, more than this tool takes (about 100 megapixels).`,
        compression: `It is compressed ${kind ? `as ${kind}` : `in a way this tool cannot read (code ${d.value})`}; it reads a TIFF with no compression or with LZW compression. ${save}`,
        planar: `Its colours are stored in separate planes, which this tool cannot read. ${save}`,
        palette: `It uses a palette of colours, which this tool cannot read. ${save}`,
        photometric: `It is not a grey or RGB picture (it may be CMYK, YCbCr, Lab or a bilevel mask), which this tool cannot read. ${save}`,
        bits: `It has ${d.bits} bit${d.bits === 1 ? '' : 's'} to a colour, and this tool reads only 8 (16-bit and 1-bit scans are not read). ${save}`,
        samples: `It has ${d.samples} colour channel${d.samples === 1 ? '' : 's'} for ${d.photometric < 2 ? 'a grey' : 'an RGB'} picture, which this tool cannot read: it reads grey, RGB, and RGB with a fourth channel for transparency. ${save}`,
        format: `Its numbers are not whole numbers from 0 to 255 (they are signed or floating-point), which this tool cannot read. ${save}`,
        predictor: `It uses a predictor (code ${d.value}) that this tool cannot read. ${save}`,
        lzwOld: `Its LZW compression is of the old kind, from before TIFF 6.0, which this tool cannot read. ${save}`,
        unitCount: `The TIFF’s own description does not add up: it has ${d.found} of the ${d.expected} ${d.what} it should have. The file is damaged. Fetch or copy it again.`,
        tileSize: 'The TIFF is made of tiles too large to be read here (a row of them must fit in 64 MB).',
        side: `This TIFF is ${georefNumber(d.width)} by ${georefNumber(d.height)} pixels, and a side of it is longer than the 32,767 pixels a browser can draw. Make a copy with no side longer than that, and choose it again.`,
        bitsCount: `The TIFF’s own description does not add up: it lists the bits of ${d.bits} colour${d.bits === 1 ? '' : 's'} for ${d.samples}. The file is damaged.`,
        memory: `This browser could not make room for the picture (${georefNumber(d.width)} by ${georefNumber(d.height)} pixels is about ${georefBytes(d.width * d.height * 4)} of memory). Close other tabs and try again, or use a smaller copy.`,
        corrupt: 'The picture data in the TIFF is damaged: it does not decode to the size the file gives. Fetch or copy it again.',
      };
      return words[code] ?? `The TIFF could not be read (${code}).`;
    },
  },
  forget: 'Forget this map',
  // Asked in the page, when the map has control points, before anything is removed (src/georef/app.js, askForget).
  forgetAsk: {
    ask: (name, n) => `Forget ${name} and its ${georefCount(n)}? Both are removed from this browser, and cannot be put back.`,
    note: 'Nothing has been removed yet. To keep the points, save them first: “Read control points from a CSV file” reads the file back.',
    csv: 'Save the control points (CSV)',
    keep: 'Keep this map',
    go: 'Forget it',
    kept: (name) => `${name} is kept, with its control points: nothing was removed.`,
  },
  // Which of the two panes is shown (src/georef/app.js, applyView): a native group of three; "Both" only where there is the width for it.
  show: {
    legend: 'Show:', both: 'Both', image: 'Map image', world: 'World map',
    toWorld: 'Mark it on the world map', toImage: 'Mark it on the map image',
    backImage: 'Back to the image', backWorld: 'Back to the world map',
    markWorld: 'Click the same place on the world map (or move the map to it and use “Mark the centre”). Escape cancels this point and goes back to the image.',
    markWorldSeed: 'The world map is centred where the fit so far puts this place, which is only a guess: click where the place really is (or move the map to it and use “Mark the centre”). Escape cancels this point and goes back to the image.',
    markImage: 'Click the same place on the map image. Escape cancels this point and goes back to the world map.',
    looking: (name) => `The world map shows where the gazetteer puts ${name}. Nothing has been chosen.`,
    returned: { image: 'The map image is shown again.', world: 'The world map is shown again.' },
    chosen: { both: 'The map image and the world map are shown side by side.', image: 'The map image is shown.', world: 'The world map is shown.' },
  },
  // The step from "no control points yet" to a background map on which a village can be found: one click, through to its permission.
  finer: {
    offer: 'Use a finer background map',
    lead: 'The world map’s background here is coarse: coasts, rivers and the larger towns.',
    asked: (name) => `${name} is chosen as the background map. It comes from another site, so it needs your permission: allow it in Permissions, which is open. The page then reloads, and your map image is kept.`,
    used: (name) => `The world map is now on ${name}.`,
  },
  backWorkflow: 'Back to your workflow',
  // In the tool's card on the page, after the tool is left with a map in hand (src/app.js, leaveGeoref).
  cardKept: (name, n) => `A map is still kept in this browser: ${name}${n ? `, with ${georefCount(n)}` : ''}. Choose this tool to go on with it.`,
  notForgotten: 'The map could not be removed from this browser, so it is still kept: another tab may be using it. Close the tool in other tabs and try again.',
  forgotten: 'The map and its control points are forgotten: nothing of them is kept in this browser.',
  imagePane: 'The map image',
  worldPane: 'The world map',
  imageHelp: 'Click to mark a place. Drag to move the image, and scroll to zoom. With the keyboard: the arrow keys move it, plus and minus zoom, and Enter marks the place under the cross at the centre.',
  worldHelp: 'Click to mark the same place. With the keyboard: the arrow keys move the map, plus and minus zoom, and the button marks its centre.',
  zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomFit: 'Whole image',
  atCentre: 'Mark the centre', atCentreImage: 'Mark the place at the centre of the image view', atCentreWorld: 'Mark the place at the centre of the world map',
  noMap: 'The world map cannot be shown in this browser window, so places cannot be clicked on it. Points can still be added by their numbers, below.',
  // The background map of the world map (src/georef/app.js; the basemaps and the choice kept are Chora's, src/chora/basemaps.js).
  basemap: {
    on: (name) => `Background map: ${name}.`,
    own: 'Its detail is Natural Earth’s, kept on this site: coasts, borders, rivers, lakes and the larger towns. Nothing is asked of any other site. It is too coarse to find a village on: for that, choose a finer background map below.',
    from: (sites) => `Its detail comes from ${sites}, which is asked for the part of the world you look at, and so learns which part that is. Your map image is never sent.`,
    detail: (zoom, village) => `Its own detail goes as far as zoom ${zoom}${village ? ', enough to tell a village from its neighbours' : ', which is not enough to tell a village from its neighbours'}; closer in than that, the same detail is drawn larger.`,
    // `c`: creditOf()'s (src/georef/basemap-choice.js): the credit and the licence of what is drawn, as read on its provider's site.
    credit: (c) => {
      const parts = [c.credit ? `Credit: ${c.credit}` : '', c.licence ? `licence ${c.licence}` : '', c.data ? `its data, ${[c.data.credit, c.data.licence].filter(Boolean).join(', ')}` : ''].filter(Boolean);
      const said = [parts.length ? `${parts.join('; ')}.` : '', c.terms ? `${c.terms[0].toUpperCase()}${c.terms.slice(1)}.` : '', c.known ? '' : 'This tool does not know the licence of a background map you pasted: see its own site.'].filter(Boolean);
      return [...said, 'The credit its provider asks is also on the map itself, in its bottom right corner.'].join(' ');
    },
    change: 'Change the background map',
    chooserNote: 'The choice is kept in this browser and is the same one Chora uses. A background map from another site is used only once you have allowed that site in Permissions; allowing it reloads the page, and your map image and its points are kept.',
    pastedNote: 'A background map of your own is added in Chora (“Background map”, where its address is pasted); it is then offered here.',
    fallback: {
      permission: (name) => `${name} is chosen but its site is not yet allowed, so the world map is on Natural Earth, from this site, and nothing has been asked of ${name}’s site. To use it, allow it on the line below; the page then reloads, and your map image and its points are kept.`,
      never: (name) => `${name} is chosen, but you have set its site to Never in Permissions, so the world map is on Natural Earth, from this site, and nothing is asked of ${name}’s site.`,
      disabled: (name, why) => `${name} is chosen, but it is ${why}. The world map is on Natural Earth, from this site.`,
      unprotected: (name) => `${name} cannot be used here: this browser did not show that it enforces the page’s protection, so the world map stays on Natural Earth, from this site, and no other site is asked.`,
      click: (name) => `${name}, a background map you pasted, was your choice last time. It is used only once you choose it again here, so the world map is on Natural Earth, from this site.`,
    },
    useRemembered: 'Use it now',
    failed: (name, site, why) => `${name} could not be loaded from ${site} (${why}), so the world map is back on Natural Earth, from this site.`,
  },
  next: {
    none: 'Click a place on the map image, then the same place on the world map (or the other way round).',
    pixel: 'Now click the same place on the world map.',
    geo: 'Now click the same place on the map image.',
    redo: (n) => `Placing point ${n} again: click it on the map image and on the world map.`,
    pixelOrName: 'Now click the same place on the world map, or find it by its name.',
    pixelSingle: 'Now mark the same place on the world map, or find it by its name.',
    geoSingle: 'Now mark the same place on the map image.',
  },
  cancelPending: 'Cancel this point',
  added: (n) => `Point ${n} added.`,
  replaced: (n) => `Point ${n} placed again.`,
  deleted: (n) => `Point ${n} deleted.`,
  putBackOne: 'Put it back',
  putBackDone: (n) => `Point ${n} is back as it was.`,
  cancelled: 'That point was cancelled: nothing was added.',
  numbers: 'Add a point by its numbers',
  numbersHelp: 'The pixel is counted from the top left corner of the image, across and then down; the position is in degrees, east and north positive.',
  pixelX: 'Pixels across', pixelY: 'Pixels down', longitude: 'Longitude', latitude: 'Latitude', add: 'Add the point',
  numbersBad: 'Give four numbers: the pixel across and down, and the longitude and latitude.',
  fit: 'How the image is fitted',
  opacity: 'How solid the image is on the world map',
  noFit: 'No fit yet.',
  fitted: ({ fit, n, rms, max, worst }) => `${fit}, from ${georefCount(n)}: the points are missed by ${rms} on average (root mean square), and by ${max} at most (point ${worst}).`,
  exact: ({ fit, n }) => `${fit}, from ${georefCount(n)}: it passes through them exactly, as it must with so few.`,
  shown: 'The image is drawn on the world map where this fit puts it.',
  notShown: 'The fit puts the image where the world map cannot draw it; check the control points.',
  table: { caption: 'The control points', point: 'Point', name: 'Name', unnamed: 'no name',
    // A point's card (src/georef/app.js): its figures in few words, and how its position was found (author.js ORIGINS).
    card: { pixel: 'Image (x, y)', geo: 'World (lon, lat)', miss: 'Missed by', loo: 'Left out, missed by' },
    origins: { clicked: 'Marked by hand on both maps', entered: 'Typed in or read from a file', named: 'The gazetteer’s position, chosen by name', proposed: 'The gazetteer’s position, found with the fit’s help' }, nameAs: (name, label) => (name && label && name.toLowerCase() !== label.toLowerCase() ? `${name} (on the map: ${label})` : name || label || ''), pixel: 'On the image (pixels across, down)', geo: 'On the world map (longitude, latitude)', miss: 'Missed by', loo: 'Left out, the others miss it by', doubt: 'the point to doubt', omitted: 'left out of the fit', none: 'none yet', dash: 'not known yet', again: 'Place again', remove: 'Delete' },
  outputs: 'Save the georeference',
  outputsNote: 'Each is made here and saved to your computer. They are text files, except the GeoTIFF, which holds the image’s own bytes unchanged (a JPEG only); the image is otherwise not written again.',
  needFit: 'These are offered once the image is fitted.',
  out: { csv: 'Control points (CSV)', record: 'Georeference record (JSON)', world: (ext) => `World file (${ext})`, prj: 'Its projection (.prj)', corners: 'Four corners (JSON)', aux: (name) => `Sidecar for GDAL (${name}.aux.xml)`, vrt: 'GDAL file with the control points (.vrt)', geotiff: 'GeoTIFF of the image as it is (.tif)' },
  outTip: {
    csv: 'The control points as a table, which this tool reads back.',
    record: 'A georeference record: the image’s name, size and fingerprint, its licence, the control points and the fit.',
    world: 'Six numbers that give the image’s corners in Web Mercator, for a GIS; keep it beside the image, under the same name. It does not say which projection its numbers are in: tell the program it is EPSG:3857 (QGIS asks; GDAL takes -a_srs EPSG:3857).',
    prj: 'Says that the world file’s numbers are in Web Mercator (EPSG:3857), for the programs that read a .prj beside an image. Not all do (GDAL does not, beside a PNG): where it is not read, give the projection yourself, EPSG:3857.',
    corners: 'The image’s four corners, as MapLibre GL takes them for an image source.',
    aux: 'A small file to keep beside the image, named as the image with .aux.xml added. GDAL, and the programs built on it, read the Web Mercator projection and the fit’s six numbers from it, which a .prj beside a JPEG or PNG does not give them. Helmert or Affine only. The image is not changed.',
    vrt: 'For any fit, the thin plate spline too. A text file that lists the control points for GDAL and names the image: keep the two in one folder. It holds no map: GDAL warps from it only when you ask it to (gdalwarp -tps for a thin plate spline), with its own spline or polynomial through the same points, which approximates the fit made here and is not the same code.',
    geotiff: 'The image’s own JPEG bytes, not resampled, inside a GeoTIFF that says where they lie (Web Mercator, EPSG:3857), with the image’s licence. The file is about the size of the image. It is turned or sheared as the fit is, so a program that cannot read a turned GeoTIFF will place it wrongly. Helmert or Affine, and a baseline JPEG only.',
  },
  // Why the files for GDAL are not all offered, said under the buttons (src/georef/app.js).
  gis: {
    checking: 'Checking whether this JPEG can go into a GeoTIFF as it is…',
    notJpeg: (what) => `The button above wraps a JPEG file’s bytes unchanged, and this is a ${what}. Its sidecar files are the .aux.xml (a straight fit) and the .vrt (any fit); for a GeoTIFF, “Make a GeoTIFF” below writes the picture out again.`,
    refused: (why) => `No GeoTIFF of the image as it is: ${why} “Make a GeoTIFF” below writes the picture out again instead.`,
    vrtNoBands: 'The .vrt is not offered for this image, because its colour bands are not known (a palette or 16-bit PNG, a CMYK JPEG, a WebP).',
    vrtFew: 'The .vrt needs at least three control points: GDAL cannot warp from fewer.',
    vrtNote: 'The .vrt only lists the control points. GDAL does the warping when asked, and for a thin plate spline it uses its own, which approximates this one. For the bent map as this tool draws it, save the web map tiles.',
  },
  saved: (name) => `${name} was made; your browser has it.`,
  fitGone: 'Nothing was written: the control points have changed and do not make a fit as they are now. See what the line under “How the image is fitted” says, and try again.',
  // The control points as a PLATO dataset, and that dataset as Linked Places Format (src/engine/georef/dataset.js). `tool` is the
  // tool's name, given by the caller: it is spelt in one place only (author.js).
  dataset: {
    save: 'Save as a PLATO dataset',
    saveTip: 'Every control point as a place in a PLATO dataset: where it is on the image, where it is in the world, its name as the map writes it, and the gazetteer record you chose for it.',
    alsoLpf: 'and as Linked Places Format',
    alsoLpfTip: 'A second file, made from the PLATO dataset: the same places as Linked Places Format, which holds less. What it leaves out is said when it is saved.',
    checking: 'Checking the dataset against PLATO’s rules…',
    refused: (why) => `The dataset was not written, because it would not be valid PLATO: ${why}`,
    noRules: (why) => `The dataset was not written, because PLATO’s rules could not be loaded to check it (${why}). Reload the page and try again.`,
    lpfDrops: (kinds) => (kinds.length ? `Linked Places Format holds less than the PLATO dataset, and its writer left this out: ${kinds.join(' ')}` : ''),
    title: (image) => `Control points of ${image}`,
    description: ({ image, n, tool }) => `The ${n === 1 ? 'one control point' : `${n} control points`} by which the image “${image}” was placed on the world map in PLATO tools (${tool}): each a place marked on the image and in the world. The image is cited by the SHA-256 of its bytes; each citation’s locator is the whole pixel the point falls in, and the notes give its exact position. The addresses are temporary until a base address is given at publishing.`,
    label: (n) => `Control point ${n}`,
    // `url`: the address of the licence's text; `commons`: the licence is the one Wikimedia Commons gave for the file, confirmed by the person (src/engine/georef/commons.js).
    licenceStated: ({ licence, attribution, url = null, commons = false }) => `Licence ${commons ? 'as Wikimedia Commons gives it for the file, confirmed by the person who placed the image' : 'as stated by the person who placed the image'}: ${licence}${url ? ` (${url})` : ''}.${attribution ? ` Credit: ${attribution}.` : ''}`,
    basis: ({ tool, source }) => `Chosen in PLATO tools (${tool}) as the place this control point marks${source ? `, from ${source === 'WHG' ? 'the World Historical Gazetteer' : source}` : ''}.`,
    origin: {
      clicked: 'Its position in the world was marked on the world map by the person placing the image (origin: clicked).',
      clickedIdentity: (id) => `Its position in the world was marked on the world map by the person placing the image (origin: clicked); the gazetteer record ${id} was chosen by name as its identity only, and the gazetteer’s own position for it was not used.`,
      entered: 'Its position in the world was given as numbers, typed in or read from a file of control points, by the person placing the image; how those numbers were first found is not recorded (origin: entered).',
      enteredIdentity: (id) => `Its position in the world was given as numbers, typed in or read from a file of control points, by the person placing the image; how those numbers were first found is not recorded (origin: entered). The gazetteer record ${id} is given as its identity.`,
      named: (id) => `Its position in the world is the gazetteer’s representative point for the record ${id || 'chosen'}, which was chosen by name (origin: named); that is where the gazetteer puts the place, which may not be where the map draws it.`,
      proposed: (id) => `Its position in the world is the gazetteer’s representative point for the record ${id || 'chosen'}, which was chosen by name from a list that the fit so far had put in order, this record moved up by that fit (origin: proposed); that is where the gazetteer puts the place, which may not be where the map draws it.`,
    },
    note: ({ n, total, image, tool, version, pixel, width, height, origin, fit }) => [
      `Control point ${n} of ${total} for placing the image “${image}” on the world map, made in PLATO tools (${tool}${version ? ` ${version}` : ''}).`,
      `Its exact position on the image is pixel ${pixel[0]}, ${pixel[1]}, measured from the top left corner of an image ${width} by ${height} pixels; the citation’s locator names the whole pixel it falls in.`,
      origin,
      'The position is given as WGS84 longitude and latitude.',
      !fit ? 'No fit had been made when this was saved: there were too few control points, or they could not be fitted.'
        : fit.leftOut ? `This point is NOT USED IN THE FIT: with it the fit ${fit.why === 'short' ? 'bent the map too sharply to be drawn truly' : 'folded the map over on itself'}, so the tool left it out, and it is most likely in the wrong place on the image or in the world. The fit is ${fit.name} through the other ${fit.points} control points, worked in Web Mercator (EPSG:3857), and places this point ${fit.miss} m from here.`
        : `The fit is ${fit.name} through ${fit.points} control points, worked in Web Mercator (EPSG:3857). This point misses the fit by ${fit.miss} m.${fit.loo === null ? ' With it left out too few points remain to fit, so it has no leave-one-out figure.' : ` Left out, the other points place it ${fit.loo} m from here.`}`,
    ].join(' '),
  },
  importCsv: 'Read control points from a CSV file',
  imported: (n, name, had) => `Read ${georefCount(n)} from ${name}${had ? `, in place of the ${had} that ${had === 1 ? 'was' : 'were'} here` : ''}.`,
  putBack: 'Put those back',
  // A file of points read when there are points in hand: asked first (src/georef/app.js, importCsv).
  importAsk: {
    ask: (name, n, had) => `Replace the ${georefCount(had)} here with the ${georefCount(n)} in ${name}?`,
    csv: 'Save the control points (CSV)', keep: 'Keep the points here', go: 'Replace',
    kept: 'The control points are as they were: nothing was read in.',
  },
  // Part of the image past the edge of the world map (src/engine/georef/warp.js, beyondWorld).
  beyond: {
    part: ({ share, sides }) => `${share < 0.01 ? 'Less than 1%' : `About ${Math.round(share * 100)}%`} of the image lies past the edge of the world map (${sides.map((s) => ({ west: 'west of 180°', east: 'east of 180°', south: 'south of 85.05°', north: 'north of 85.05°' })[s]).join(', ')}).`,
    fit: 'Web map tiles and a north-up GeoTIFF cannot hold that part.',
    cut: 'That part will not be in the file.',
    made: 'Not the whole map:',
    missing: 'That part is not in the file.',
    placed: 'The files for a GIS keep the whole image, and place that part past the edge: some programs will not show it.',
    noCorners: 'The four corners are not offered, because one lies past 180°, where there is no longitude to give.',
  },
  licence: {
    ask: 'Before the record is written: whose is the image? This is asked once for this map, and written in the record.',
    publicDomain: 'It is in the public domain',
    publicDomainValue: 'Public domain',
    or: 'Or say its licence:',
    licence: 'Licence (a name or a web address, such as CC BY 4.0)',
    attribution: 'Credit to give (who made it, or who holds it), if any',
    use: 'Use this', cancel: 'Cancel',
    need: 'Say the licence, or choose “It is in the public domain”.',
    long: 'That is too long: at most 300 characters each.',
    line: (l) => `The image’s licence: ${l.licence}${l.url ? ` (${l.url})` : ''}${l.attribution ? `, credit ${l.attribution}` : ''}.`,
    change: 'Change',
  },
  reloadLoses: 'The control point you have half placed in the map tool: you would click it again.',
  // A file made and not yet saved to disk, or being made (tiles-panel.js and geotiff-panel.js, unsaved): `what` is 'tiles' or 'geotiff'.
  fileLoses: (what, how) => `The ${what === 'tiles' ? 'web map tiles' : 'GeoTIFF'} ${how === 'making' ? 'being made in the map tool' : 'made in the map tool and not yet saved'}: you would make ${what === 'tiles' ? 'them' : 'it'} again.`,
  // A map named on Wikimedia Commons as the image (src/engine/georef/commons.js, src/georef/commons-ui.js): the source only.
  // Nothing is uploaded or written there. What Commons says of a file is shown as text, and is the user's to confirm.
  commons: {
    or: 'Or use a map that is on Wikimedia Commons',
    label: 'Its file name there, or the address of its page (File:… or https://commons.wikimedia.org/wiki/File:…)',
    find: 'Look it up',
    note: 'Looking it up asks Wikimedia Commons about that one file: its size, its licence and its author. The image itself is fetched only if you then choose to use it. Commons sees which file you ask for, and your address on the internet, as any website does; nothing of yours is sent to it, and nothing is ever written or uploaded there.',
    // Said after the note only while the permission is still to be allowed, or waits for its reload (the "Needs permission" line follows it).
    noteNeeds: 'It needs this permission; allowing it reloads the page, and the name you typed is kept.',
    asking: 'Asking Wikimedia Commons about the file…',
    typed: {
      empty: 'Type the file’s name on Wikimedia Commons, or paste the address of its page.',
      elsewhere: 'That address is not on Wikimedia Commons. Open the file’s page on commons.wikimedia.org and paste its address, or type its name beginning “File:”.',
      notFile: 'That is not a file on Wikimedia Commons: a file’s name begins “File:” (that word, whatever language the page is shown in) and ends with its kind, such as .jpg or .png. Paste the address of the file’s own page.',
      bad: 'That is not a name a file on Wikimedia Commons can have. Paste the address of the file’s page.',
    },
    problem: {
      permission: 'Nothing was asked of Wikimedia Commons: it is not allowed yet. Allow it on the line above; the page then loads again, and the name you typed is kept.',
      never: 'Nothing was asked of Wikimedia Commons: you have set it to Never in Permissions.',
      reload: 'Nothing was asked of Wikimedia Commons: it was allowed after this page loaded. Reload the page (the line above offers it); the name you typed is kept.',
      unprotected: 'Nothing was asked of Wikimedia Commons: this browser did not show that it enforces the page’s protection, so no other site is asked from this page.',
      missing: (title) => `Wikimedia Commons has no file called “${title}”. Check the spelling (capital letters after the first, and the ending such as .jpg, matter), or paste the address of the file’s page. You can try again.`,
      invalid: 'Wikimedia Commons does not take that as a file’s name. Paste the address of the file’s page and try again.',
      // `seconds`: the pause that follows (commons.js, BACK_OFF): a refusal this page is not let read looks the same as no connection.
      network: (seconds) => `Wikimedia Commons could not be reached, so nothing was fetched. Check the connection. Commons may also be turning requests away for a while, which looks the same from here, so nothing more is asked of it for ${seconds || 5} seconds; then try again.`,
      timeout: (seconds) => `Wikimedia Commons did not answer in half a minute, so the question was given up and nothing was fetched. Nothing more is asked of it for ${seconds || 5} seconds; then try again.`,
      refused: 'Wikimedia Commons refused the request (403), so nothing was fetched. Wait a little and try again.',
      gone: 'Wikimedia Commons no longer has the image at the address it gave (404), so nothing was fetched. Look the file up again.',
      rate: (seconds) => `Wikimedia Commons asked for a pause (429). Nothing more is asked of it for ${seconds} seconds; then try again.`,
      wait: (seconds) => `Wikimedia Commons asked for a pause, and ${seconds} ${seconds === 1 ? 'second' : 'seconds'} of it ${seconds === 1 ? 'is' : 'are'} left. Nothing was sent; try again then.`,
      server: (status) => `Wikimedia Commons did not answer as it should${status ? ` (${status})` : ''}, so nothing was fetched. Try again; this does not mean there is no such file.`,
      unanswered: 'Wikimedia Commons answered, but not with a description of the file that this tool can read. Try again; this does not mean there is no such file.',
      address: 'Wikimedia Commons gave an address for the image that is not on its own sites, so it was not fetched.',
      tooLarge: (most) => `What Wikimedia Commons sent is larger than the ${georefBytes(most)} this tool fetches, so it was stopped and nothing was kept.`,
      changed: 'What arrived is not the file Wikimedia Commons described (its size or its fingerprint differs), so it was not used and nothing of it was kept. The file may have been replaced a moment ago, or cut short on the way: look it up again, which asks Commons afresh.',
      cancelled: 'Cancelled: nothing was kept.',
      stopped: 'Cancelled: the question was given up, and nothing was fetched.',
    },
    // What Commons says of the file, before anything is downloaded. Each line is shown as text.
    facts: {
      heading: (title) => `On Wikimedia Commons: ${title}`,
      page: 'Its page on Wikimedia Commons',
      pageNote: '(opens Commons in a new tab: a visit you make yourself)',
      size: ({ width, height, bytes, mime }) => `${georefNumber(width)} by ${georefNumber(height)} pixels (about ${georefMegapixels(width, height)} megapixels), a file of ${georefBytes(bytes)}, ${georefKind(mime)}.`,
      notPicture: ({ bytes, mime }) => `A file of ${georefBytes(bytes)}, which Commons says is ${mime}.`,
      licence: (name, url) => `Licence, as Commons gives it: ${name}${url ? ` (${url})` : ''}.`,
      author: (who) => `Author, as Commons gives it: ${who}.`,
      noAuthor: 'Commons names no author for it.',
      credit: (what) => `Source or credit, as Commons gives it: ${what}.`,
      attribution: (what) => `The credit its licensor asks for, as Commons gives it: ${what}. This is the credit offered to you when the licence is asked.`,
      several: 'A file on Commons may be offered under more than one licence. Commons’ answer names one only, which is the one shown here: the file’s page lists them all.',
      description: (what) => `Described there as: ${what}`,
      unchecked: 'This is what the file’s page says. This tool has not checked it, and you will be asked to confirm or correct the licence and the author before a record of the georeference is written.',
    },
    licence: {
      missing: 'Commons gives no licence for this file. None is guessed: read the file’s page, and say the licence yourself when you are asked.',
      unknown: (name) => `Commons names its licence “${name}”, which is not one whose terms these tools know. They are not guessed at: read the terms on the file’s page, and say the licence yourself when you are asked.`,
      publicDomain: 'Commons says it is in the public domain: no credit is required, but naming the author and where the image came from is good practice, and is recommended. A work can be in the public domain in one country and not in another: the file’s page says where and why.',
      // A licence that forbids what this tool does, or part of it. Commons does not accept such files, so this is rare; it is said, not guessed past.
      restricted: (name, what) => `Commons names its licence “${name}”, ${{ nc: 'which allows no commercial use', nd: 'which allows nothing to be made from the image', 'nc-nd': 'which allows no commercial use and nothing to be made from the image', reserved: 'which reserves all rights' }[what] || 'which restricts its use'}. A map placed on the world, warped or cut into tiles is a derivative of the image: ${what === 'nc' ? 'it may be made, but neither it nor the image may be used commercially' : 'this licence may not allow it to be made or shared at all'}. Read the terms on the file’s page before going on, and say the licence yourself when you are asked.`,
      attribution: 'It asks for credit: wherever the image, or anything made from it, is shown, name its author and its licence, with a link to the licence’s text. The record and the dataset written here carry them.',
      // After the licence gate's own words (src/engine/chora/export/licence.js): "which is share-alike: what is made from it must be shared alike".
      shareAlike: (id) => `It is under ${id || 'a licence'} which is share-alike: what is made from the image (the image placed on a map, warped or cut into tiles by this georeference) is a derivative of it and must be shared alike, under the same terms.`,
      ask: ({ licence, url, author, attribution = null }) => `Wikimedia Commons gives this for the file: ${licence ? `licence ${licence}${url ? ` (${url})` : ''}` : 'no licence'}; ${author ? `author ${author}` : 'no author'}${attribution ? `; the credit its licensor asks for: ${attribution}` : ''}. This tool has not checked it. Read the file’s page, then confirm it here, or correct it.`,
      // Everything said above the licence form of an image from Commons (src/georef/app.js): `s` is its source's `stated` (commons.js, sourceOf). Shown as text.
      said: (s) => [GEOREF_WORDS.commons.licence.ask({ licence: s.licence, url: s.url, author: s.author, attribution: s.attribution }),
        s.flagged === 'missing' ? GEOREF_WORDS.commons.licence.missing : s.flagged === 'restricted' ? GEOREF_WORDS.commons.licence.restricted(s.licence, s.restricted) : s.flagged === 'unknown' ? GEOREF_WORDS.commons.licence.unknown(s.licence) : '',
        s.publicDomain ? GEOREF_WORDS.commons.licence.publicDomain : '', s.shareAlike ? GEOREF_WORDS.commons.licence.shareAlike(s.licence) : '', GEOREF_WORDS.commons.facts.several].filter(Boolean).join(' '),
    },
    choice: {
      original: (bytes) => `“Use this map” fetches the original file from Wikimedia Commons (${georefBytes(bytes)}), once, and keeps it in this browser’s private storage with your control points, as a file of your own is kept. Nothing is sent back.`,
      // A TIFF original: the tool reads it itself (only an uncompressed or LZW one, 8 bits a colour), so it may yet be refused once it has arrived.
      originalTiff: ({ bytes, width, height }) => `“Use this map” fetches the original TIFF file from Wikimedia Commons (${georefBytes(bytes)}), once, reads it in this browser, and keeps it in this browser’s private storage with your control points, as a file of your own is kept. This tool reads a TIFF with no compression or with LZW compression and 8 bits a colour; if this one is of another kind that is said, and the lower-resolution copy below stays. Reading it needs memory: about ${georefBytes(width * height * 4)} for its ${georefMegapixels(width, height)} megapixels, over and above the file itself. Nothing is sent back.`,
      use: 'Use this map',
      why: {
        notImage: 'It is not an image, so it cannot be used here.',
        kind: (mime) => `It is ${georefKind(mime)}, which this tool cannot read: it takes PNG, JPEG, WebP and TIFF images. It cannot be used here.`,
        // A TIFF the tool's reader refused once it had arrived (the reason is in the line above this one): only the copy is left.
        tiffRefused: 'The original is a TIFF that this tool’s reader could not take (it said why when the file was fetched), so only the lower-resolution copy can be used.',
        pixels: ({ width, height }) => `The original is about ${georefMegapixels(width, height)} megapixels, and the most this tool takes is about 100, so the full-resolution original cannot be used in this version. Nothing of it has been downloaded.`,
        bytes: ({ bytes, most }) => `The original is a file of ${georefBytes(bytes)}, and the most this tool fetches is ${georefBytes(most)}, so the full-resolution original cannot be used in this version. Nothing of it has been downloaded.`,
      },
      copy: (mime) => `Commons can send a lower-resolution copy in its place: ${georefKind(mime)} about 3,840 pixels wide, which Commons makes from the original. If you choose it, your control points are placed on the copy’s own grid of pixels, and the copy is the image that every output refers to: the world file, the record and the dataset give the copy’s size and fingerprint, not the original’s, and do not fit the full-resolution original. Its exact size is read from the copy once it has arrived.`,
      useCopy: 'Use the lower-resolution copy',
      // A TIFF no wider than the widest copy Commons makes: its copy has every pixel of it, as a JPEG (commons.js, sameSize).
      copySame: (mime) => `Commons can send a copy in its place: ${georefKind(mime)} of the original’s own size in pixels, which Commons makes from it (a JPEG keeps a little less of the detail than the TIFF). If you choose it, the copy is the image that every output refers to: the world file, the record and the dataset give the copy’s fingerprint, not the original’s. Its exact size is read from the copy once it has arrived.`,
      useCopySame: 'Use the copy Commons makes',
      noCopy: 'Commons offers no smaller copy of it that this tool can read.',
    },
    progress: (got, total) => (total ? `Fetching from Wikimedia Commons: ${georefBytes(got)} of ${georefBytes(total)}.` : `Fetching from Wikimedia Commons: ${georefBytes(got)} so far.`),
    cancel: 'Cancel',
    stop: 'Cancel the question',
    checking: 'Checking what arrived…',
    another: 'Look up another file',
    // The image in use: where it came from, said under its name for as long as it is worked on.
    // `image`: { width, height } of what was fetched. A copy of the original's own size (a small TIFF's) is not called lower-resolution.
    line: (s, image = null) => (s.copy !== 'thumbnail' ? `From Wikimedia Commons: ${s.title}, the original file.`
      : image && image.width === s.original.width && image.height === s.original.height
        ? `From Wikimedia Commons: a copy of ${s.title} that Commons made, of the original’s own size in pixels. Every output refers to this copy, not to the original file, which cannot be used in this version.`
        : `From Wikimedia Commons: a lower-resolution copy of ${s.title}, whose original is ${georefNumber(s.original.width)} by ${georefNumber(s.original.height)} pixels. Your control points are on this copy’s pixels, every output refers to the copy, and the full-resolution original cannot be used in this version.`),
    // In the PLATO dataset's source, beside the licence (src/engine/georef/dataset.js). `image`: { width, height }, the size of what was fetched.
    cited: (s, image) => (s.copy === 'thumbnail'
      ? `The image is a ${image.width === s.original.width && image.height === s.original.height ? 'copy' : 'lower-resolution copy'}, ${image.width} by ${image.height} pixels, made by Wikimedia Commons from its file “${s.title}” (${s.page}), whose original is ${s.original.width} by ${s.original.height} pixels${s.timestamp ? `, in its version of ${s.timestamp}` : ''}${s.sha1 ? ` (SHA-1 of the original ${s.sha1})` : ''}; the pixel positions are the copy’s.`
      : `The image is the file “${s.title}” on Wikimedia Commons (${s.page}), the original${s.timestamp ? `, in its version of ${s.timestamp}` : ''}${s.sha1 ? ` (SHA-1 ${s.sha1})` : ''}.`),
    reloadLoses: 'The image being fetched from Wikimedia Commons in the map tool: you would fetch it again.',
  },
  // The name route (docs/plans/georeference-a-map.md, 4.3 and 14.2): a place clicked on the image, then found by its name in the
  // World Historical Gazetteer, within a Scope. Nothing is chosen for the user, and a score is never shown.
  name: {
    open: 'Name it',
    openTip: 'Find the place by its name in the World Historical Gazetteer, in place of clicking it on the world map.',
    heading: 'Name the place you clicked',
    lede: 'Type the name as the map writes it, and its modern name if you know it. The gazetteer is asked when you pause, or press Enter. Nothing is chosen for you.',
    label: 'The name as the map writes it',
    modern: 'Its modern name (if you know it; it is searched first)',
    close: 'Close',
    scopeLine: (line) => line,   // (SCOPE_WORDS.line: "Scope: …"; what it is for is in scopeTip)
    scopeTip: 'A name is looked up only within the Scope, because a name alone finds places of that name all over the world. It is set once for the whole map: the countries, a place in the gazetteer that contains your map, or an area you draw.',
    scopeEdit: 'Change the Scope',
    scopeSet: 'Set the Scope',
    noScope: 'Nothing was sent: a name is looked up only within a Scope, because a name alone finds places of that name all over the world. Set where to look first (“Set the Scope”): the countries, a place in the gazetteer that contains your map (its county, say), or an area you draw. It is set once for the whole map.',
    noPermission: 'Nothing was sent: the World Historical Gazetteer is not allowed yet. Allow it in the line above; the page then loads again, and your map and its points are kept.',
    noToken: 'Nothing was sent: the World Historical Gazetteer answers only with your token. Give it in the field above.',
    short: 'Type at least three letters, or press Enter.',
    asking: 'Asking the World Historical Gazetteer…',
    scopeChanged: 'The Scope has changed. Press Enter in a name to ask the gazetteer within it.',
    usedShort: (n, cap) => `Requests from this tab: at least ${n.toLocaleString('en-GB')} (of ${cap.toLocaleString('en-GB')} a day).`,
    usedTip: 'Counted for this tab; one the gazetteer asked to be sent again after a pause is counted once. The daily allowance is for your token, shared with every other lookup you make with it.',
    found: (n, shown, pinned = 0) => (n === 1 ? 'One place found. Is it the one the map draws?' : `${n.toLocaleString('en-GB')} places found${shown < n ? `, the first ${shown - pinned} shown${georefPinned(pinned)}` : ''}, the gazetteer’s best match by name first. The order is the gazetteer’s own and is no measure of how likely each is: choose the one the map draws, or none.`),
    none: 'The gazetteer has no place of that name within your Scope, so no point was added. About a quarter of the names on an old map find none: try the other name, a looser spelling, or click the map yourself.',
    failedClosed: 'The gazetteer could not look within the place your Scope names, so it answered with nothing, and no point was added. Change the Scope (another containing place, countries, or an area drawn), or click the map yourself.',
    more: (n) => `Show ${n} more`,
    warningShort: 'A gazetteer’s point may not be where this map draws the place.',
    warning: 'A gazetteer’s point is where the gazetteer puts the place, which may not be where this map draws it: a few hundred metres off is common. The place on the map is the pixel you clicked.',
    where: (c) => `Where the gazetteer puts it: longitude ${c[0]}, latitude ${c[1]}`,
    noWhere: 'The gazetteer gives no position for it.',
    // `codes`: the kinds the gazetteer gives only as codes, said when it gives no kind in words.
    kind: (kinds, codes = []) => `Kind of place: ${kinds.length ? kinds.join(', ') : codes.length ? `given only as ${codes.length === 1 ? 'a code' : 'codes'} (${codes.join(', ')})` : 'not said'}`,
    source: (ns, id) => `Source: ${ns || 'the gazetteer’s own records'} · ${id}`,
    foundBy: { name: 'found by the modern name', label: 'found by the name on the map', both: 'found by both names' },
    area: 'The gazetteer holds this place as an area, so its point is only a representative one, somewhere inside it. Better to keep the name and click where the map draws the place.',
    use: 'Use the gazetteer’s position',
    useLabel: (name) => `Use the gazetteer’s position for ${name}`,
    takePos: { label: 'Take the position from the record',
      tip: 'On: choosing a record makes the control point at the gazetteer’s position for it. Off: choosing a record only keeps its name, and you click the position on the world map yourself.' },
    takeName: { label: 'Take the modern name from the record',
      tip: 'On: the record’s own name becomes the point’s modern name, unless you have typed one. Off: the modern name stays as you typed it (or empty).' },
    identity: 'Keep the name, and click its position myself',
    identityLabel: (name) => `Keep the name ${name}, and click its position on the world map myself`,
    show: 'Show it on the world map',
    showLabel: (name) => `Show where the gazetteer puts ${name} on the world map`,
    scaleGate: 'This map covers so little ground that a gazetteer’s point is not close enough to place it by. A place you choose here is kept as the name’s identity only: you then click where the map draws it on the world map.',
    identityNext: (name) => `${name} is kept as this point’s identity; its position is yours to give. Find where the map draws it on the world map and click there (or move the world map to it and use “Mark the centre”). The world map has not been moved to the gazetteer’s position.`,
    added: (n, name) => `Point ${n} added at the gazetteer’s position for ${name}. If the image now sits badly, that point is the first to doubt: place it again by clicking.`,
    problem: {
      permission: 'The World Historical Gazetteer is not allowed, so nothing was sent. Allow it in Permissions.',
      quota: 'The gazetteer’s allowance of requests for today is spent for your token. It comes back at midnight (UTC); until then, click the map yourself.',
      auth: 'The gazetteer refused the token. Give it again in the field above, or forget it and give another.',
      rate: 'The gazetteer asked for a pause. Wait a moment and press Enter to ask again.',
      network: 'The gazetteer could not be reached. Check the connection and press Enter to ask again.',
      server: 'The gazetteer did not answer as it should. Press Enter to ask again; this is not “no place found”.',
      unanswered: 'The gazetteer did not answer this name. Press Enter to ask again; this is not “no place found”.',
    },
    reloadLoses: 'The places the gazetteer found for the name you typed in the map tool: you would ask again.',
    // The fit-seeded proposals (src/engine/georef/propose.js; the sentence on each candidate is its proposalWords()).
    foundRanked: (n, shown, points, pinned = 0) => `${n.toLocaleString('en-GB')} places found${shown < n ? `, the first ${shown - pinned} shown${georefPinned(pinned)}` : ''}. With ${points} control points placed, those nearer to where the fit so far puts this point are listed higher; the gazetteer’s best match by name is marked wherever it falls. The order is a suggestion and no measure of how sure each is: choose the one the map draws, or none.`,
    // The widened searches, offered when the Scope's own search found nothing (name-route.js widenOf; never run by themselves).
    widenOffer: 'You can look wider, one search at a time, by pressing a button; nothing is searched until you do. A place found by a wider search is never chosen for you, and the point made from it says in its note that it was found by a search wider than the Scope.',
    wideButton: 'Search for this name with no Scope',
    wideNoFit: 'With fewer than two control points placed there is no fit to say where this place should fall, so places found may be anywhere in the world and none can be told from the rest by distance. Check each one against the map.',
    wideFit: (points) => `The fit so far (${points} control points) puts the places found in order by distance from where this point should fall, and marks any that is much further than the fit expects.`,
    discButton: (km) => (km ? `Search within ${km} km of where the fit puts it` : 'Search near where the fit puts it'),
    discNeedsFit: 'A search near where the fit puts this place needs two control points or more.',
    wideAsked: 'Searched with no Scope: the name was looked up anywhere in the gazetteer.',
    discAsked: (km, point) => `Searched within ${km} km of ${point[0]}, ${point[1]} (longitude, latitude), where the fit so far puts this place. The Scope was not used.`,
    widenNone: 'The wider search found nothing either, so no point was added.',
    widenFailed: 'The gazetteer could not apply that search and answered with nothing, so no point was added.',
    widened: 'Found by a search wider than the Scope.',
    bestName: 'best name match',
    pinned: 'kept in view: its name matches as well as any',
    // The places near a click (src/engine/georef/nearby.js): offered from the fit's own guess, before a name is typed.
    near: {
      ask: (cap) => `Offer the places near each click? When you click the map image, the World Historical Gazetteer would be asked which places it holds round the spot where the fit so far puts your click. Each click spends one of the ${cap.toLocaleString('en-GB')} requests a day the gazetteer allows your token. Each request sends that position (never your image) to the gazetteer. Your answer is remembered in this browser, and you can change it here at any time.`,
      askShort: 'Offer the places near each click?', askWhy: 'What this sends',
      yes: 'Yes, offer them', no: 'No',
      switch: 'Offer places near each click',
      switchTip: (cap) => `In Point mode: each click on the map image then spends one of the ${cap.toLocaleString('en-GB')} requests a day the gazetteer allows your token, and sends it the position the fit predicts for the click (never your image). Remembered in this browser.`,
      // Why "Show places near here" asks nothing (read-flow.js, nearRefusal; and askNear): said in the status line and the name panel, never a silent nothing.
      cannot: {
        mode: 'In Linked box mode the gazetteer is asked once, for the name read from the box: draw the box, or choose Point to see the places near a click.',
        needs: 'Places near a click need the World Historical Gazetteer allowed and your token (World map tab).',
        no: 'Places near a click are switched off: tick “Offer places near each click” in the name panel.',
        few: 'Places near a click need two control points, so that the fit can say where the click falls.',
        busy: 'A name’s own search is under way or listed: its list stands.',
        seed: 'The fit so far cannot say where this click falls, so there is nowhere to look.',
        gone: 'There is no place clicked to look round: click the map image first.',
      },
      saidNo: 'Places near a click will not be offered, and nothing is asked when you click. To change that, tick the box under “Name it”.',
      offer: 'Show places near here',
      few: 'Places near a click are offered from two control points on.',
      two: 'With two control points, press “Show places near here”; from three they come at each click.',
      needs: 'Places near a click are offered once the World Historical Gazetteer is allowed and has your token.',
      heading: 'Places near where the fit puts your click',
      waiting: 'Looking for places near where the fit puts your click…',
      found: (n, shown, km, typed) => `${n === 1 ? 'One place' : `${n.toLocaleString('en-GB')} places`}${typed ? ' with that in its name' : ''} within ${roughKm(km)}${shown < n ? `, ${shown} shown` : ''}.`,
      // How the list is ordered, in one line (nearby.js, groupNear): `margin` how far out the fit may be (nearMarginKm), `reach` how far out the
      // list goes (cut off by the gazetteer, or capped at the widest disc asked for), `likely` whether any place listed was put first for what it is.
      // A list that does not go out as far as the margin never gives its own reach as the fit's uncertainty.
      ordered: (margin, likely, reach = Infinity) => {
        const short = margin > reach;
        const order = !likely ? 'In order of distance.'
          : short ? 'Towns, villages and places in two sources or more come first, then the rest by distance.'
            : `Towns, villages and places in two sources or more come first where they are within ${roughKm(margin)}, which is how far out the fit may be; then the rest by distance.`;
        return short ? `${order} The list reaches ${roughKm(reach)}, and the fit may be out by more than that.` : order;
      },
      // On a card of several records: what the historical gazetteers write, and whose record the card's distance, position and buttons are.
      spelt: (spellings) => `Written ${spellings.map((s) => `${s.name} (${s.source})`).join(', ')}`,
      whereOf: (source, name, c) => `From ${source}${name ? ` (“${name}”)` : ''}: longitude ${c[0]}, latitude ${c[1]}`,
      onMap: 'The places shown are marked on the world map by their numbers, in square marks with a broken edge, where the map shows that part of the world; the round marks are your control points.',
      // What stands under "About this list": the list's order, the notes of how it was asked for, and the warning in full.
      about: 'About this list',
      order: 'These are the places the gazetteer holds round where the fit so far puts your click. The order is a rule of thumb, no measure of how likely each is: a town is known for one only where Getty TGN, OpenHistoricalMap or Index Villaris says so (GeoNames calls a town, a village and many a suburb alike a populated place). A card is headed by the modern name, where a modern source has the place, or by another of its records’ names where that one is not in the Latin alphabet or no other record writes it (a gazetteer does not say what language a name is in); its distance, its position and its buttons are those of the one record it names (“From …”), and its other records are under it. None is chosen for you: choose the one the map draws, or none.',
      selfShort: 'A position taken from this list confirms the fit with itself, and is no check on it.',
      // On a card, where the words above it have said what they do; each button's full name is its label for a screen reader (name.useLabel and the others).
      use: 'Use its position', keep: 'Keep the name', show: 'Show on map',
      where: (c) => `At longitude ${c[0]}, latitude ${c[1]}`,
      // In the next-step line, where the form is below the maps: it goes to the list.
      go: (n) => (n === 1 ? 'One place near here' : `${n.toLocaleString('en-GB')} places near here`),
      goOther: 'Places near here: what was found',
      noneTypedNoScope: 'None of the places near your click has that in its name. Nothing was sent: what you type only narrows this list until a Scope is set (“Set the Scope”, below).',
      filterNoScope: 'What you type narrows this list, here in your browser, and nothing is sent. To look a name up in the gazetteer itself, set a Scope first (“Set the Scope”, below).',
      everyCapped: (km) => `Every kind of place could not be listed: within ${roughKm(km)} the gazetteer holds more of them than it sends in one answer, and what it left out may be nearer than what it sent. The list is as it was.`,
      everyProblem: 'Every kind of place could not be fetched. The list is as it was.',
      askClosed: 'The question about places near a click was closed without an answer, and nothing was sent. “Show places near here” asks it again.',
      noneTyped: 'None of the places near your click has that in its name. The gazetteer is asked for the name itself when you pause, or press Enter.',
      none: (km, margin = 0) => `The gazetteer holds no such place within ${roughKm(km)} of where the fit so far puts your click${margin > km ? ', and the fit may be out by more than that' : ''}. Type its name, or click the world map yourself.`,
      capped: (km) => `There are too many places here to list the nearest: within ${roughKm(km)} the gazetteer holds more than it sends in one answer, and what it left out may be nearer than what it sent. Type the name instead.`,
      cut: (km) => `The gazetteer holds more places here than it sends in one answer. It sends the nearest first, so this list reaches ${roughKm(km)} and no further.`,
      outside: (n, what) => `${n === 1 ? 'One place' : `${n.toLocaleString('en-GB')} places`} outside your Scope’s ${what === 'area' ? 'drawn area' : 'countries'} ${n === 1 ? 'is' : 'are'} left out.`,
      away: (km) => (km === null ? 'no position given' : km < 1 ? 'less than 1 km away' : `about ${Math.round(km).toLocaleString('en-GB')} km away`),
      sources: (names) => `${names.length === 1 ? 'Source' : 'Sources'}: ${names.join(', ')}`,
      others: (n) => (n === 1 ? 'One other record of this place' : `${n} other records of this place`),
      selfConfirm: 'These places were found by the fit itself, round where it puts your click. A gazetteer’s position chosen from this list agrees with the fit because the fit found it: it confirms the fit with itself and is no check on it. Better to keep the name and click where the map draws the place.',
      every: 'Show every kind of place',
      askSaid: 'Places near this click can be looked up: a question about that is under the next-step line. Nothing has been sent.',
      everyNote: 'Only settlements (from GeoNames) and places in historical gazetteers are listed. “Show every kind of place” asks again, with no such limit: one more request.',
      everyShown: (km) => `Every kind of place the gazetteer holds within ${roughKm(km)} is listed.`,
      problem: 'The places near your click could not be fetched. This is not “no place here”: type the name, or click the world map yourself.',
      added: (n, name) => `Point ${n} added at the gazetteer’s position for ${name}, which was found near where the fit put your click: its note says so, and it does not test the fit.`,
    },
    addedProposed: (n, name) => `Point ${n} added at the gazetteer’s position for ${name}, which the fit so far had moved up the list: it is recorded as proposed. If the image now sits badly, that point is the first to doubt: place it again by clicking.`,
  },
  // Reading a name from a box drawn round it on the map image (src/georef/read-ui.js; the model in src/georef/read.worker.js; the plan's section 15).
  boxRead: {
    lead: 'Read the name:',
    leadKept: 'Box round the name:',
    open: 'Upright box',
    hint: 'Draw a box round the name (or mark it by underlining it, which suits a name set along a slope) on the map image and the tool reads it: a guess, from a model tuned on Saxton’s lettering and on Ordnance Survey six-inch names in ordinary upright and italic letters. It read nearly nine of Saxton’s names in ten to within two letters on a county map it had not seen, and most six-inch names in a test that favours it. It does badly with names spaced out in capitals, may do worse with names of several words, and has not been tried on other maps. The image stays on your computer.',
    help: 'Move the box over the name and size it to the letters, using its corners; the arrow keys move it, and with Shift they change its size. A name on two lines: add a line, and put a box round each.',
    go: (n) => (n === 1 ? 'Read this box' : 'Read these lines'),
    add: 'Add a line', drop: 'Remove this line', cancel: 'Cancel',
    box: (i, n) => `Box ${i} of ${n} round the name, on the map image. The arrow keys move it; with Shift they change its size; Enter reads it.`,
    loading: 'Loading the reading model: about 23 MB, once; your browser keeps it for next time…',
    starting: 'Starting the reading model…',
    reading: 'Reading…',
    none: 'Nothing could be read from that. Put the box round the letters of the name alone, a little larger than they are, or type the name.',
    done: (text, filled) => (filled
      ? `Read “${text}”, and put in the name field. It is a guess: check it against the image and correct it (Enter searches again).`
      : `Read “${text}”. Your own words in the name field are left as they are.`),
    use: 'Put it in the name field',
    used: (text) => `“${text}” is in the name field. It is a guess: check it (Enter searches again).`,
    problem: {
      missing: 'The reading model is not in this copy of the site, so a name cannot be read from the image. Type the name instead.',
      wrong: 'The reading model file is not the one this tool expects, so it was not used. Type the name instead.',
      fetch: 'The reading model could not be fetched. Check the connection and press the button again, or type the name.',
      failed: (why) => `The reading model could not run in this browser${why ? ` (${why})` : ''}. Type the name instead.`,
    },
    cancelled: 'The box is put away; nothing was read.',
    // Marking a box by underlining it (as the linked boxes of Recogito were drawn): the line under the name, then the height.
    underOpen: 'Underline it',
    under: 'Mark by underlining',
    lineBox: (i, n) => `Underlined box ${i} of ${n} round the name, on the map image. Drag it to move it; its two ends and its top change its length, tilt and height; Enter reads it.`,
    marked: 'Box marked, linked to the point. Adjust it if need be, then read it (Enter); Backspace undoes the height.',
  },  // The fit that bends (a thin plate spline), and the fold-over check (src/engine/georef/warp.js, foldOver).
  spline: {
    // `left`: how many control points are left out of the fit (omit.js); `n` is then how many are used.
    fitted: ({ fit, n, left = 0 }) => `${fit}, from ${left ? `${n} of the ${georefCount(n + left)} (${left} left out, as said below)` : georefCount(n)}: it passes through every one of them, so it misses none, which says nothing of how good they are. For each point read “Left out, the others miss it by”.`,
    // The control points left out of the fit because with them it folded, or bent too sharply (src/engine/georef/omit.js). `numbers` from 1; `used`: how many are used.
    omitted: ({ numbers, why, used }) => {
      const one = numbers.length === 1, them = one ? 'it' : 'them';
      return `${one ? 'Control point' : 'Control points'} ${georefPointList(numbers).replace(/^points? /, '')} ${one ? 'is' : 'are'} left out of this fit: with ${numbers.length > 20 ? 'all of them in' : them} the fit ${why === 'short' ? 'bent the map too sharply to be drawn truly' : 'folded the map over on itself, which cannot be drawn truly'}. `
        + `Everything worked out from the fit is worked out from the other ${used}: the image on the world map, the figures in the table, the web map tiles, the GeoTIFF, the .vrt and the fit in the record. `
        + `Nothing is deleted: ${one ? 'the point is' : 'the points are'} still in the list, marked “left out of the fit” there and with a crossed-out number on both maps, and ${one ? 'is' : 'are'} saved with the others, said to be left out. `
        + (numbers.length > 20 ? 'With this many left out, some of them may well be in the right place. ' : '')
        + `Check ${them} on both maps, and the points nearest ${them}: a point left out, or one close beside it, is most likely in the wrong place on one of the two (of two points that disagree, the tool cannot tell which is wrong). Place ${them} again and ${one ? 'it is' : 'they are'} used again by ${one ? 'itself' : 'themselves'} as soon as the fit is sound with ${them}; or delete ${them}.`;
    },
    // Said in the tiles' and the GeoTIFF's panels before a file is made, and after.
    omittedFile: ({ numbers, used }) => `${numbers.length === 1 ? 'Control point' : 'Control points'} ${georefPointList(numbers).replace(/^points? /, '')} ${numbers.length === 1 ? 'is' : 'are'} left out of the fit (why is said beside the control points), so this file is made from the other ${used}, and its description says so.`,
    omittedMade: ({ numbers, used }) => `It was made from ${georefCount(used)}: ${georefPointList(numbers)} ${numbers.length === 1 ? 'was' : 'were'} left out of the fit, and the file’s description says so.`,
    // Said under the points left out: the straight fits use every point. `compare` is omit.js's (metres or null), `n` all the points, `used` those the spline uses.
    straight: ({ compare, n, used }) => {
      const { spline, helmert, affine, better } = compare, m = (v) => (v === null ? 'not known' : v >= 1000 ? `${(v / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} km` : `${Math.round(v).toLocaleString('en-GB')} m`);
      const all = `uses all ${n} points and cannot fold`;
      const figures = `On the ${georefCount(used)} the thin plate spline uses, each left out in turn, the others miss it by (root mean square): thin plate spline ${m(spline)}, Affine of all ${n} ${m(affine)}, Helmert of all ${n} ${m(helmert)}.`;
      if (better) return `Recommended: use ${better === 'helmert' ? 'Helmert' : 'Affine'} instead. It ${all}, and on these points it does better than the thin plate spline. ${figures}`;
      if (used < 6) return `Recommended: use Affine or Helmert instead. This thin plate spline has only ${georefCount(used)} to go on, too few to be trusted away from them; either of the others ${all}. ${figures}`;
      if (spline === null) return `Recommended: use Affine or Helmert instead. Either ${all}, and the points this thin plate spline uses are too few, or too nearly in a line, to say how good it is. ${figures}`;
      return `Helmert or Affine each ${all}; on these points the thin plate spline is still the closer guess, away from the places it leaves out. ${figures}`;
    },
    useFit: (name) => `Use ${name}`,
    searching: (n) => `Working out which control points to leave out of the fit: ${n} so far…`,
    // Why no point is left out of a fit that is at fault: said after the fault itself.
    gaveUp: {
      none: 'No set of control points that can be fitted was found to cure this, so none is left out.',
    },
    shown: 'The image is drawn on the world map bent as this fit bends it.',
    drawing: 'The bent image is being drawn for the world map…',
    noStraight: 'A world file, its projection file, four corners, the sidecar and the GeoTIFF of the image as it is can say only a fit that keeps straight lines straight (Helmert or Affine). This fit bends the map, so they are not offered: the .vrt gives GDAL the control points, the bent map is saved as web map tiles, below, and the control points and the record say the fit itself.',
    notDrawn: 'The bent image could not be drawn for the world map in this browser; the numbers above are still the fit’s.',
    // `near`: the numbers (from 1) of the control points nearest the folded part, the nearest first.
    fold: ({ triangles, of, places, pixel, part, near, most }) => {
      const at = `around pixel ${Math.round(pixel[0]).toLocaleString('en-GB')}, ${Math.round(pixel[1]).toLocaleString('en-GB')}`;
      const points = near?.length ? ` (the nearest control point${near.length === 1 ? ` is point ${near[0]}` : `s are points ${near.slice(0, -1).join(', ')} and ${near[near.length - 1]}`})` : '';
      const where = most ? `This fit folds the map over on itself over more than half of the image, most of all ${at}${points}` : `This fit folds the map over on itself in ${part} of the image, ${at}${points}`;
      const how = triangles ? `${triangles.toLocaleString('en-GB')} of the ${of.toLocaleString('en-GB')} small triangles the image is drawn in come out turned over`
        : `the fit turns the map over between control points there, in ${places === 1 ? 'a place' : 'places'} smaller than the triangles the image is drawn in`;
      return `${where}: ${how}. A folded map cannot be drawn truly, so web map tiles are not made from it; the control points, the record and the dataset can still be saved, and say the fit as it is, fold and all. The place is marked “!” on the image. A control point near it is most likely in the wrong place on one of the two maps: place it again or delete it, or use Helmert or Affine, which cannot fold.`;
    },
    short: ({ error, pixel, near, cells }) => `This fit bends the map too sharply to be drawn truly around pixel ${Math.round(pixel[0]).toLocaleString('en-GB')}, ${Math.round(pixel[1]).toLocaleString('en-GB')}${near?.length ? ` (near point ${near[0]})` : ''}: cut into ${cells.toLocaleString('en-GB')} pieces, the most this tool uses, the drawing would still be about ${error < 10 ? error.toFixed(1) : Math.round(error).toLocaleString('en-GB')} pixels from the fit there, and the most allowed is half a pixel. So web map tiles are not made from it. Two control points close together that disagree bend a map like this: place one of them again or delete it, or use Helmert or Affine.`,
  },
  // The web map tiles (src/georef/tiles-panel.js; the worker src/georef/tiler.worker.js; the plan's 13.3, slice 2).
  tiles: {
    heading: 'Make web map tiles',
    lede: 'The image, drawn where the fit puts it and cut into the small square pictures (tiles) a web map is made of, in one file: a PMTiles archive, in Web Mercator, see-through outside the map. A colour profile in the image is not carried over. It is made in this browser, from the image as you gave it, and nothing is sent anywhere. Tested in Chromium (Chrome, Edge) and Firefox; other browsers, Safari among them, have not been tested and may be very slow, or fail.',
    needFit: 'Offered once the image is fitted.',
    format: 'Kind of tile',
    png: 'PNG (exact: the safe choice)',
    webp: 'WebP (about a tenth of the size on a test sheet, but lossy: fine lines soften, and thin coloured lines lose their colour)',
    zoom: 'Most detailed zoom',
    zoomOption: (z, metres, own) => `Zoom ${z}: about ${metres < 10 ? metres.toFixed(1) : Math.round(metres).toLocaleString('en-GB')} m to a pixel${own ? ' (nearest the image’s own detail)' : ''}`,
    zoomNote: (max) => `No zoom above ${max} is offered for this image: beyond it the tiles would be drawn at more than twice the image’s own detail, which adds size and no detail.`,
    estimate: ({ tiles, bytes, seconds, z, exact }) => `${exact ? '' : 'About '}${tiles.toLocaleString('en-GB')} tiles, from zoom 0 to zoom ${z}; roughly ${fmtBytes(bytes)} and roughly ${georefTime(seconds)} on a desktop computer. The size is a guess from a test sheet of noisy paper: a clean drawing makes a much smaller file, and a scan of an old map in PNG can make one a third larger (one of 33 megapixels did). While it is made, about as much again is needed in this browser’s storage.`,
    over: ({ tiles, cap, exact }) => `That is ${exact ? '' : 'about '}${tiles.toLocaleString('en-GB')} tiles, and the most this tool makes in one file is ${cap.toLocaleString('en-GB')}: more than that takes too long in a browser. Choose a lower “Most detailed zoom”: each step down makes about a quarter as many.`,
    start: 'Make the tiles', cancel: 'Cancel',
    licenceFirst: 'The image’s licence is written into the file, so it is asked first.',
    progress: {
      start: 'Starting…',
      decode: 'Reading the image…',
      draw: (done, total) => `Drawing and writing the tiles: ${done.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')}.`,
      write: 'Putting the file together…',
      check: (done, total) => `Checking the file: every tile is read back, ${done.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')}.`,
    },
    slow: 'This browser is slow at this: its first tiles took many times longer than in the browsers the tool was tested in (Chromium and Firefox). It may still finish. You can cancel, and use one of those.',
    cancelled: 'Cancelled: nothing of the tiles was kept.',
    cancelledLeft: 'Cancelled. What had been written could not be removed from this browser’s storage just now; it is removed the next time this tool is opened.',
    leftover: (bytes) => `Tiles and GeoTIFF files left in this browser’s storage by an earlier visit (${fmtBytes(bytes)}) have been removed: they are not kept from one visit to the next. Make them again if you want them.`,
    gone: 'The file is no longer in this browser’s storage as it was made (this map may have been changed or forgotten in another tab), so it is not offered. Make the tiles again.',
    done: ({ name, tiles, size, minZoom, maxZoom, seconds, format }) => `${name} is made: ${tiles.toLocaleString('en-GB')} ${format === 'webp' ? 'WebP' : 'PNG'} tiles, zoom ${minZoom} to zoom ${maxZoom}, ${fmtBytes(size)}, in ${georefTime(seconds)}. Checked: every tile was read back from the file and is the tile that was drawn.`,
    download: 'Save the PMTiles file',
    own: 'The file is your own copy. It is on this computer only: in this browser’s private storage until you save it, and it goes from there when you forget this map, make the tiles again, or change the fit.',
    see: 'See the web map tiles on the world map',
    seeImage: 'Show the image itself again',
    showingTiles: 'The world map now shows the web map tiles, read from the file just written, in place of the image itself.',
    showingImage: 'The world map shows the image itself again, not the tiles.',
    stale: 'The control points or the fit have changed since those tiles were made, so they are no longer offered. Make them again.',
    staleLicence: 'The image’s licence has changed since those tiles were made, and it is written inside their file, so they are no longer offered. Make them again.',
    howTo: 'How to put the file on a web page',
    howToWords: 'Put the file on any web host that answers requests for part of a file (most do; GitHub Pages does). A page then draws it with MapLibre GL JS and the pmtiles library, which reads only the tiles in view:',
    // The file's name as it is written in an address (a space, an apostrophe or a quotation mark in it would end the text of the example early).
    howToCode: (name) => `maplibregl.addProtocol('pmtiles', new pmtiles.Protocol().tile);\nmap.addSource('old-map', { type: 'raster', url: 'pmtiles://https://YOUR-SITE/${encodeURIComponent(name).replace(/'/g, '%27')}', tileSize: 256 });\nmap.addLayer({ id: 'old-map', type: 'raster', source: 'old-map' });`,
    howToCredit: 'The licence and the credit you gave for the image are written inside the file (its metadata), with the fit, how many control points it was made from and how far it misses them.',
    problem: {
      'no-storage': 'This browser would not give the tool a file in its private storage to write the tiles to (a private window often will not), so they were not made.',
      'no-room': 'This browser has no room left for the tiles, so nothing was kept of them: free some of the storage it allows this site, or choose WebP or a lower zoom, which make a smaller file.',
      decode: 'This browser could not read the whole image to draw it; it may be too large for this computer’s memory. Nothing was written.',
      'no-webp': 'This browser cannot make WebP tiles, so nothing was written. Choose PNG.',
      room: ({ need, free }) => `The tiles were not started: they may need about ${fmtBytes(need)} of this browser’s storage while they are made (the most the tiles could take, twice over: the tiles put away, then the archive made of them; far more than the size guessed above), and it says it has about ${fmtBytes(free)} left for this site. Choose WebP or a lower “Most detailed zoom”, which make a smaller file, or free some of this site’s storage.`,
      verifyWhole: 'The file was written and then opened again and read back, and what it says of itself (its count of tiles, its bounds or its metadata) was not what was written. It has been removed and is not offered. Try again; if it happens again, this browser’s storage is at fault.',
      verify: (n) => `The file was written, opened again and read back, and ${n === 1 ? 'one tile was' : `${n.toLocaleString('en-GB')} tiles were`} not as drawn. It has been removed and is not offered: a file that is wrong in part is worse than none. Try again; if it happens again, this browser’s storage is at fault.`,
      plan: 'There are too many tiles to make at this zoom. Choose a lower “Most detailed zoom”.',
      failed: (why) => `The tiles could not be made (${why}). Nothing was kept of them.`,
      fitGone: 'The tiles were not made: the control points have changed and do not make a fit as they are now.',
      save: (why) => `The file could not be saved (${why}). It is still in this browser’s storage, as it was made: try again.`,
    },
  },

  // The GeoTIFF maker (src/georef/geotiff-panel.js): a GeoTIFF written out again from the picture's pixels, for the images that cannot be
  // wrapped as they are and for the thin plate spline. The tool's own name is spelt in author.js only.
  geotiff: {
    heading: 'Make a GeoTIFF (written again from the pixels)',
    lede: 'A GeoTIFF is the picture and where it lies on the earth, in one file that a GIS opens (QGIS, ArcGIS, GDAL). The button “GeoTIFF of the image as it is” above puts a JPEG’s own bytes inside one. This makes a GeoTIFF by writing the picture out again, in small tiles with Deflate compression (lossless), for a PNG, a WebP, a JPEG that cannot be wrapped, and for a thin plate spline. It is made in this browser, from the image as you gave it, and nothing is sent anywhere. Tested in Chromium (Chrome, Edge) and Firefox; other browsers have not been tested.',
    needFit: 'Offered once the image is fitted.',
    kind: 'Which GeoTIFF',
    flat: 'The image as it is, written again: its pixels not resampled, placed by the fit (turned or sheared as the fit is)',
    flatNote: 'Helmert or Affine only. Placed by the fit’s six numbers, so a program that cannot read a turned GeoTIFF will place it wrongly. The picture is written as its file stores it: the pixels of a PNG or JPEG are kept as stored in Chromium and Firefox, but not in a browser that applies the colour profile in the file (Safari does; this tool is not tested there), and a 16-bit PNG is cut to 8 bits. A picture with see-through parts gets a see-through band too, but the colour under pixels that are nearly see-through is NOT kept, as the browser decodes them (for a pixel less than a sixteenth opaque it can be wrong in every band): where it is that, look at the original. A colour profile in the file is not carried over.',
    flatBent: 'The image as it is cannot be written for a thin plate spline: a spline has no single transform that a GeoTIFF could hold.',
    warped: 'North up: the image drawn where the fit puts it (Web Mercator, EPSG:3857), see-through outside the map',
    warpedNote: 'Any fit, the thin plate spline too. Because a thin plate spline has no single transform for a GeoTIFF to hold, this is the way to take a bent map into a GIS. The image is drawn onto a north-up grid at one zoom, so it is resampled, and the file can be larger than the image. A colour profile in the image is not carried over.',
    zoom: 'Zoom (the size of a pixel)',
    zoomNote: 'The zoom nearest the image’s own detail is offered first; a higher one makes a larger file and adds no detail.',
    estimate: ({ kind, width, height, bytes, seconds, tiles, exact }) => kind === 'flat'
      ? `A file of ${width.toLocaleString('en-GB')} by ${height.toLocaleString('en-GB')} pixels, roughly ${fmtBytes(bytes)} and roughly ${georefTime(seconds)} on a desktop computer. The size is a guess from one scan: a clean drawing makes a much smaller file, noisy paper a larger one.`
      : `${exact ? '' : 'About '}${tiles.toLocaleString('en-GB')} tiles of 256 by 256 pixels with the map in them, roughly ${fmtBytes(bytes)} and roughly ${georefTime(seconds)} on a desktop computer (a guess from one scan; the file is the size of the sheet’s rectangle in tiles, and the corners outside the map cost almost nothing).`,
    over: ({ tiles, cap }) => `That is ${tiles.toLocaleString('en-GB')} tiles with the map in them, and the most this tool makes in one file is ${cap.toLocaleString('en-GB')}: more than that takes too long in a browser. Choose a lower zoom: each step down makes about a quarter as many.`,
    tooBig: ({ what, gib, zoom }) => `${what} could take up to ${gib} GiB in the worst case, and a GeoTIFF of the plain kind holds at most 4 GiB (its offsets are 32 bits and would wrap silently into a file other programs cannot read), so it is not made. ${zoom === null ? 'No zoom offered for this image fits; use the web map tiles instead.' : `Choose zoom ${zoom}, the highest that is certain to fit.`} The larger BigTIFF kind is not written.`,
    tooWide: ({ nx, ny, tiles, cap }) => `The map has ${tiles.toLocaleString('en-GB')} tiles with the map in them, under the ${cap.toLocaleString('en-GB')} this tool makes in one file, but the sheet lies across the map so that the rectangle of tiles round it is ${nx.toLocaleString('en-GB')} by ${ny.toLocaleString('en-GB')}, more than 16 times that, and its directory of tiles would be too large. Choose a lower zoom: each step down makes about a quarter as many.`,
    flatTooBig: ({ gib }) => `Written again, this picture could take up to ${gib} GiB in the worst case, and a GeoTIFF of the plain kind holds at most 4 GiB (its offsets are 32 bits and would wrap silently into a file other programs cannot read), so it is not made. Use the web map tiles, or the sidecar files beside the image (the .aux.xml for a straight fit, the .vrt for any), which leave the image as it is. The larger BigTIFF kind is not written.`,
    start: 'Make the GeoTIFF', cancel: 'Cancel',
    licenceFirst: 'The image’s licence is written into the file, so it is asked first.',
    progress: {
      start: 'Starting…',
      decode: 'Reading the image…',
      scan: (done, total) => `Looking for see-through parts of the picture: ${done.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')} tiles.`,
      draw: (done, total) => `Writing the tiles: ${done.toLocaleString('en-GB')} of ${total.toLocaleString('en-GB')}.`,
      check: 'Checking the file: it is opened again and every tile is read back…',
    },
    slow: 'This browser is slow at this: its first tiles took many times longer than in the browsers the tool was tested in (Chromium and Firefox). It may still finish. You can cancel, and use one of those.',
    cancelled: 'Cancelled: nothing of the GeoTIFF was kept.',
    cancelledLeft: 'Cancelled. What had been written could not be removed from this browser’s storage just now; it is removed the next time this tool is opened.',
    gone: 'The file is no longer in this browser’s storage as it was made (this map may have been changed or forgotten in another tab), so it is not offered. Make the GeoTIFF again.',
    stale: 'The control points or the fit have changed since that GeoTIFF was made, so it is no longer offered. Make it again.',
    staleLicence: 'The image’s licence has changed since that GeoTIFF was made, and it is written inside the file, so it is no longer offered. Make it again.',
    done: ({ name, width, height, samples, size, seconds }) => `${name} is made: ${width.toLocaleString('en-GB')} by ${height.toLocaleString('en-GB')} pixels, ${samples === 4 ? 'red, green, blue and see-through' : 'red, green and blue'}, ${fmtBytes(size)}, in ${georefTime(seconds)}. Checked: the file was opened again, its directory read, and every tile’s stored bytes were read back and match what was written; each tile unpacks to a whole tile.`,
    where: ({ kind, geo, z }) => kind === 'flat'
      ? `Projection EPSG:3857 (Web Mercator, metres). Placed by the fit’s six numbers (ModelTransformation): x = ${georefFigure(geo.matrix[0], 6)} px + ${georefFigure(geo.matrix[1], 6)} py + ${georefFigure(geo.matrix[3], 2)}; y = ${georefFigure(geo.matrix[4], 6)} px + ${georefFigure(geo.matrix[5], 6)} py + ${georefFigure(geo.matrix[7], 2)} (rounded here; the file holds them in full), a pixel measured from the image’s top left corner. The image is not resampled.`
      : `Projection EPSG:3857 (Web Mercator, metres), north up. The top left corner of the file is at x = ${georefFigure(geo.origin[0], 2)}, y = ${georefFigure(geo.origin[1], 2)}; each pixel is ${georefFigure(geo.pixel[0], 3)} m square (zoom ${z}; rounded here, the file holds them in full).`,
    download: 'Save the GeoTIFF',
    own: 'The file is your own copy. It is on this computer only: in this browser’s private storage until you save it, and it goes from there when you forget this map, make it again, or change the fit.',
    problem: {
      'no-storage': 'This browser would not give the tool a file in its private storage to write the GeoTIFF to (a private window often will not), so it was not made.',
      'no-room': 'This browser has no room left for the GeoTIFF, so nothing was kept of it: free some of the storage it allows this site, or choose a lower zoom.',
      decode: 'This browser could not read the whole image to write it; it may be too large for this computer’s memory. Nothing was written.',
      room: ({ need, free }) => `The GeoTIFF was not started: in the worst case it could take ${fmtBytes(need)} of this browser’s storage (a real file is usually far smaller), and it says it has about ${fmtBytes(free)} left for this site. Choose a lower zoom, or free some of this site’s storage.`,
      verify: (n) => `The file was written, opened again and read back, and ${n === 1 ? 'one thing' : `${n.toLocaleString('en-GB')} things`} in it were not as written. It has been removed and is not offered: a file that is wrong in part is worse than none. Try again; if it happens again, this browser’s storage is at fault.`,
      plan: 'There are too many tiles to make at this zoom. Choose a lower zoom.',
      failed: (why) => `The GeoTIFF could not be made (${why}). Nothing was kept of it.`,
      fitGone: 'The GeoTIFF was not made: the control points have changed and do not make a fit as they are now.',
      save: (why) => `The file could not be saved (${why}). It is still in this browser’s storage, as it was made: try again.`,
    },
  },
};
