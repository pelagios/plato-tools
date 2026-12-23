// Methodos on the page: what the page knows of each operation (src/engine/methodos/operations.js): its run and that run's
// main input, the tool and the button that do it, and the words of the steps done on the map or in the map-image tool.
// Tables and small functions with no state (page.js puts the parts together).
import { WHG_OPS } from './whg-ask.js';
import { PLAIN_MAP } from '../engine/plain.js';

// The input of each automatic operation that the page's run takes from the files chosen in step 1: a
// run is the step's only if those files are the ones the step takes (by size and SHA-256).
export const MAIN = { check: 'files', 'check.cube': 'dataset', convert: 'files', compare: 'later', revise: 'later', 'publish.report': 'dataset', 'publish.mint': 'dataset', 'publish.site': 'dataset',
  'publish.w3id': 'dataset', match: 'subjects', lookup: 'subjects', 'lookup.levels': 'subjects', apply: 'subjects', 'relate.containment': 'subjects' };
// The page's run that does a step whose operation is not a run of its own: recording the decisions with
// the region each place is in is Krisis's Finish (its 'apply' run), on a review whose candidates are exported.
const RUN_OF = { 'relate.containment': 'apply' };
export const runOf = (op) => RUN_OF[op] || op;
// The steps done in Chora, on the map (#chora): drawing on a dataset that went to it, tracing a map into a new one, or
// making a map of the dataset's places to share ("Make a map", #37).
const CHORA_STEPS = new Set(['place', 'trace', 'map.export']);
// The step at which the places are seen on the map before they are written out: it opens the map as those do, in its own
// words, and is done by saying so (the dataset handed on as it is), or by a dataset saved on the map from it (placed).
export const VIEW = 'map.view';
export const onMap = (op) => CHORA_STEPS.has(op) || op === VIEW;
// (In a workflow in plain words, a recipe's `plain`, the map is named as the map: src/engine/plain.js, PLAIN_MAP.)
export const mapWords = (op, plain = false) => (op === VIEW ? 'See your places on the map' : plain ? PLAIN_MAP.open : 'Open Chora');
// The steps done in the map-image tool (#georef; src/georef/app.js): the image placed there, and its files saved from there.
// The tool's name is kept in one place (src/engine/georef/author.js) and written into the page as it is built: it is read from
// the page here, never spelt.
export const GEOREF_STEPS = new Set(['georeference', 'georeference.save']);
const georefName = () => document.querySelector('#georef-h [data-georef-name]')?.textContent.trim() || 'the map image tool';
export const georefOpen = () => `Open “${georefName()}”`;

/** What to put right, from a run's report with errors or a run that did not finish (as adapters.js's problemOf, without the engine). */
export function problemOf(r) {
  const errors = r?.report?.errors || 0;
  if (!errors && !r?.incomplete) return null;
  const items = (r.report?.items || []).filter((i) => i.severity === 'error');
  return { words: items.slice(0, 3).map((i) => i.message).join(' ') || 'The data could not be read to the end, so nothing was written.', errors };
}

// The button that runs each automatic step, in its own words on the page (index.html): what the tracker says to press.
export const PRESS = { check: 'Check', 'check.cube': 'Check the Data Cube', convert: 'Convert', compare: 'Compare with the earlier version…', revise: 'Revise against the earlier version…',
  match: 'Match with another dataset…', apply: 'Finish', 'relate.containment': 'Finish', 'publish.report': 'Prepare', 'publish.mint': 'Prepare', 'publish.site': 'Prepare', 'publish.w3id': 'Prepare' };
// The steps that record a review's decisions: the review they take is offered again ("Open the review") when it is not open (robust R-08).
export const RECORDS = new Set(['apply', 'relate.containment']);

// Agora's parts, each in the words of its entry in the page's list beside "Prepare" (index.html, #part): what began()
// says when a run prepared another part than the step's. The browser checks read the two together.
export const PARTS = { 'publish.report': 'Report on its description, and write the deposit metadata', 'publish.mint': 'Give every attestation a permanent address',
  'publish.site': 'Make a website for GitHub Pages', 'publish.w3id': 'Write the w3id redirect rules' };
// Each operation's tool on this page: the key of #tool=<key> (src/app.js, TOOLS), or null where the
// step is done elsewhere (Hermes's columns, at the drop zone; Chora, on the map, at #chora).
export const PAGE_TOOL = {
  check: 'check', 'check.cube': 'figures', convert: 'convert', compare: 'versions', revise: 'versions', match: 'match', lookup: 'match', 'lookup.levels': 'match', review: 'match', apply: 'match', 'wikidata.items': 'match',
  'relate.containment': 'match', 'publish.report': 'publish', 'publish.mint': 'publish', 'publish.site': 'publish', 'publish.w3id': 'publish',
};
// The tools that the interview names when no workflow fits: their names, and where each is chosen.
export const TOOL_LINKS = {
  read: ['Hermes', '#files', 'bring your file into PLATO'], check: ['Elenchos', '#tool=check', 'check it'], convert: ['Metaphrasis', '#tool=convert', 'convert it'],
  figures: ['Arithmos', '#tool=figures', 'figures as RDF Data Cube'], versions: ['Mneme', '#tool=versions', 'compare two versions'],
  publish: ['Agora', '#tool=publish', 'prepare it for publishing'], match: ['Krisis', '#tool=match', 'match it with another dataset, or a gazetteer'],
  chora: ['Chora', '#chora', 'see it on the map, and draw places'],
  get georef() { return [georefName(), '#georef', 'place a map image on the world map']; },
};
// The steps that ask the World Historical Gazetteer, which answers only queries that carry an account's token; its site; and
// the example files the page offers in step 1 (index.html, #try-files: the browser checks read the two addresses together).
export const WHG_STEPS = WHG_OPS;   // the steps that ask the World Historical Gazetteer (whg-ask.js)
export const WHG_SITE = 'https://whgazetteer.org/';
export const EXAMPLES = './try/plato-tools-try-files.zip';

// The steps that are followed: a step not yet available is shown, and skipped.
export const runs = (p) => p.steps.filter((s) => s.available === true);
