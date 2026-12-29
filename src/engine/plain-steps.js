// The words of single steps of a scholar-facing workflow (Map your data): its opening and its plan, the lookup and what
// it sends, narrowing it (the tools' "Scope"), the matched places' locations, and the map looked at before the download.
// Beside plain.js (names), plain-flow.js (what happens) and plain-review.js (the review). Pure: tested in Node
// (test/plain-steps.test.js); src/app.js, src/methodos/page.js, src/scope-page.js and src/chora/app.js show them.
// One vocabulary: a suggestion is what WHG offers, a match is one accepted, your places are the data throughout.
import { SCOPE_WORDS } from './words.js';
import { wordsOf } from './plain-panels.js';
import { someOf } from './plain-flow.js';

const n = (k) => k.toLocaleString('en-GB');
const places = (k) => `${n(k)} ${k === 1 ? 'place' : 'places'}`;
/** "a", "a and b", "a, b and c". */
const and = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

// ---- The opening, and the plan -----------------------------------------------------------------------------
/** What the workflow does with a table, in a few words: above the plan (the opening's card, index.html, says the same). */
export const MODEL = 'Each name is looked up in the World Historical Gazetteer (WHG), a free index of historical places. You choose which suggestion, if any, is your place, and you get your table back with a link for each match, and a map location where WHG has one. Your file stays on your computer: the names are sent to WHG only when you say so.';
/** A table chosen outside a workflow: what it can be used for, before every tool's own actions. `count`, its places, or null where they are not counted. */
export const mapOffer = (count) => ({ head: `This looks like a list of ${count ? places(count) : 'places'}.`, text: 'Look each one up in a gazetteer, choose the right match, and download your table with links and map locations.', button: count === 1 ? 'Find it and put it on a map' : 'Find them and put them on a map' });
/** The centre's title before a table is chosen. */
export const chooseTable = (title) => `${title}: choose your table`;
/** A recipe's questions as the interview asks them for a scholar (the recipe's own words are in its digest, and stay). */
export const PLAIN_ASKS = {
  'will-mint': 'Do you also want to add places that no gazetteer has to Wikidata? (Advanced: it needs a Wikidata account. You can leave this as No.)',
};
/** The address the places will be published under: asked only behind its own fold. */
export const PLAIN_BASE = {
  fold: 'I already have a web address for these places',
  question: 'The web address your places will be published under (for example https://example.org/places/)',
  help: 'You can leave this empty: you are asked again only if you publish.',
};
// The steps an answer of No leaves out, by the answer (never the other form of a step that is in the plan: `relate` is `apply` with regions).
const LEFT_BY = [['looking up within regions', ['regions']], ['drawing places by hand', ['place']], ['Wikidata', ['wikidata']], ['publishing', ['mint', 'report', 'site', 'w3id']]];
/** What the plan leaves out, from the ids of its steps left out: one sentence, or ''. */
export function notIncluded(left) {
  const out = LEFT_BY.filter(([, ids]) => ids.some((id) => left.includes(id))).map(([words]) => words);
  return out.length ? `Not included, because you answered No: ${out.join('; ')}. Change an answer above to add any of them.` : '';
}

// ---- The columns -------------------------------------------------------------------------------------------
/** The button that ends a step that is the scholar's own, by its operation; `looked`, whether the map is open. */
export const doneWords = (op, looked = false, pasted = false) => (op === 'read.columns' ? (pasted ? 'Go on' : 'The columns are right') : op === 'map.view' ? (looked ? 'Looks right: go on to download' : 'Go on to download') : op === 'lookup.levels' ? 'Go on to your places' : 'This step is done');

// ---- The lookup -------------------------------------------------------------------------------------------
const PACE = 600;   // the searches a minute WHG takes from one account (gazetteer/whg.js, A3), which a lookup of any length is paced to
/**
 * What a lookup sends and to whom, whole and once, beside its button: { sent, cost, wait, notes, details }. `p`, the plan's
 * preview (krisis/lookup.js planQueries); `keys`, every property its searches carry; `whg` false for another service, by `name`;
 * `within`, whether each place is looked for inside the region it was found to be in.
 */
export function lookupSends(p, { keys = [], whg = true, name = 'WHG', perDay = null, within = false } = {}) {
  const has = (k) => keys.includes(k), scoped = p.scope?.parts || [], where = scoped.includes('where');
  const one = p.places === 1;
  const also = [
    p.allNames || p.variants ? (one ? 'other forms of its name' : 'other forms of their names') : '',
    has('lang') ? 'the language of the names' : '',
    (p.filters.includes('countries') && p.withoutCountries < p.places) || (has('countries') && !where) ? (one ? 'its country' : 'their countries') : '',
    p.sendsCoordinates ? (one ? 'its coordinates' : 'their coordinates') : '',
    within || ((has('contained_in') || has('bounds')) && !where) ? (one ? 'the region it is in' : 'the regions they are in') : '',
    scoped.length ? 'how you narrowed the search' : '',
  ].filter(Boolean);
  const names = one ? 'the name of your 1 place' : `the names of your ${places(p.places)}`;
  const sent = `${whg ? 'WHG' : name} will be sent ${also.length ? `${and([names, ...also])}.` : `${names}.`} Nothing else from your table is sent.${whg ? ' WHG also sees your token and your internet address.' : ` ${name} also sees your internet address.`}`;
  const share = perDay ? (100 * p.requests) / perDay : null;
  const cost = share === null ? '' : share < 1 ? 'This uses under 1% of what WHG allows you in a day.' : `This uses about ${n(Math.round(share))}% of what WHG allows you in a day${share > 100 ? ', so it will take more than one day: what is found is kept' : ''}.`;
  const minutes = Math.max(1, Math.round(p.queries / PACE));
  const wait = p.queries > 200 ? `It takes ${p.queries < PACE ? 'up to a minute' : `about ${n(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}`}. Keep this page open.` : '';
  const notes = p.withoutName ? [`${places(p.withoutName)} ${p.withoutName === 1 ? 'has' : 'have'} no name, and cannot be looked up.`] : [];
  const filters = p.filters.map((f) => (f === 'countries' ? (one ? 'its own country' : 'its own countries') : `about ${n(p.nearKm)} km of its point`));
  const details = [within ? 'Each place is looked for only inside its region, where you matched one. A suggestion outside is left out, even the right one.' : filters.length ? `Each place is looked for only within ${and(filters)}. A suggestion outside is left out, even the right one.` : 'Nothing is left out by country or distance.',
    p.areaOnly ? 'Only records with an outline are asked for.' : '',
    p.countryHints ? `${places(p.countryHints)} ${p.countryHints === 1 ? 'has' : 'have'} a country in your table. It is not sent, and leaves nothing out: suggestions in that country are listed first.` : '',
    p.withoutCountries ? `${places(p.withoutCountries)} ${p.withoutCountries === 1 ? 'has' : 'have'} no country, and ${p.withoutCountries === 1 ? 'is' : 'are'} looked for everywhere.` : '',
    p.withoutPoint ? `${places(p.withoutPoint)} ${p.withoutPoint === 1 ? 'has' : 'have'} no coordinates, and ${p.withoutPoint === 1 ? 'is' : 'are'} looked for at any distance.` : '',
    p.lang ? `Names with no language of their own are sent as ${p.lang}, the language you gave.` : '',
    whg && p.withoutLanguage ? `${n(p.withoutLanguage)} ${p.withoutLanguage === 1 ? 'name is' : 'names are'} sent without a language.` : '',
    `${n(p.queries)} ${p.queries === 1 ? 'search' : 'searches'}, in ${n(p.requests)} ${p.requests === 1 ? 'request' : 'requests'}${perDay ? ` of the ${n(perDay)} a day WHG allows` : ''}.`].filter(Boolean);
  return { sent, cost, wait, notes, details };
}
/** The lookup's button: what the person wants done, not the count of what is sent. */
export const lookUpButton = (k, service) => `Look up ${places(k)} in ${service}`;
/** Which places, where the list is offered (after a first lookup). */
export const PLAIN_WHICH = {
  unmatched: 'places with no suggestion yet', all: 'all your places', pending: 'places not yet looked up, or not answered',
  unlinked: 'places not yet matched in WHG', nolink: 'places with no link to any gazetteer',
};
/** Parts of the page said in plain words, by their keys (index.html, data-plain-words): the lookup's fold, and the list of formats. */
export const PLAIN_PANEL = {
  'lookup-iri': "How to make a suggestion's web address from its id (if its ids are not addresses)",
  'lookup-names': "Also look up each place's other names, each as a search of its own",
  'lookup-variants': 'Also look up other forms of each name (turned round, alternatives, without brackets, its last word alone), at most 10 searches a place. A suggestion found only by the last word is never called a clear match.',
  'lookup-countries': "Only suggestions in the place's own countries. Everything outside is left out, even the right answer if the countries are wrong.",
  'lookup-near': "Only suggestions near the place. Everything further away is left out, even the right answer. This sends the place's coordinates.",
  'lookup-disagree': "Point out a place whose own gazetteer link is further than this many kilometres from WHG's best suggestion (it is then left for you to decide)",
  target: 'Format',
};
/** The WHG token's help, by its parts: where to get one (a link), then how to give it. */
export const tokenKept = 'Press Enter to use it until you close this tab, or “Remember my token” to keep it in this browser.';

// ---- Narrowing the lookup (the tools' "Scope") -----------------------------------------------------------
const bare = (line) => line.replace(/^Scope: /, '');
export const PLAIN_SCOPE = {
  heading: 'Narrow the search', edit: 'Change', editScope: 'Narrow the search',
  /** The rail's line: what the search is narrowed to, or that it is not. */
  line: (s) => { const l = bare(SCOPE_WORDS.line(s)); return l === 'none' ? 'Search not narrowed' : `Search narrowed to: ${l}`; },
  offer: (line) => `You narrowed the search in this tab before (${line.replace(/^Search narrowed to: /, '')}). Use that for this list?`,
  whose: () => 'Kept with this list, and used every time its places are looked up.',
  lede: 'Look only in part of the world, for some kinds of place, in some years, or in some sources. Be careful not to be too narrow: anything outside is left out, even the right answer.',
  editorHeading: 'Narrow the search', clear: 'Clear: search everywhere',
  where: {
    countriesNone: 'No country chosen yet: until you choose one, places are looked for everywhere.',
    countriesNote: 'A place for which WHG records no country is left out too.',
    placeNote: 'Only places with an outline are offered: nothing can be looked for inside a point.',
    areaTaken: 'Your places are now looked for in the area you drew.',
    precedence: 'If your table gives regions (a county, then a parish) and you have matched them, each place is looked for inside its own regions instead.',
  },
  what: { note: 'Each kind you choose takes in the narrower kinds under it; its label says how many.' },
  when: { note: 'Give years before the common era with a minus, and one less than the year: -499 is 500 BCE, and 0 is 1 BCE.' },
  sources: { note: 'Choose none to search every source.' },
};
export const SCOPE_SAID = wordsOf(SCOPE_WORDS, PLAIN_SCOPE);
/** In the lookup's panel: the question, while nothing is narrowed ({ ask, button, by }), or what it is narrowed to. */
export const NARROW = { ask: 'Know roughly where or when?', button: 'Narrow the search', by: 'by country, area, kind of place or date.', to: 'Looking only for:', change: 'Change' };

// ---- The matched places' locations ------------------------------------------------------------------------
const WHY = {
  'no-location': 'WHG has no location for it', 'unknown-licence': 'WHG does not say whether its location may be reused', 'not-redistributable': 'its source does not allow copying',
  'several-matches': 'you matched it to more than one record, each with a location', 'several-locations': 'WHG gives more than one location for it',
  'bad-location': 'its location in WHG cannot be used', related: 'you matched it as related, not as the same place', 'not-in-dataset': 'its match is not among the ones saved',
  'no-record': 'its match has no web address in WHG', 'not-recorded': 'its match is not among the ones saved',
};
const NAMED = 4;   // how many places a sentence names before "and 3 more"
/**
 * What taking the locations would do, with the places left out named and why, from the plan's places ({ label, status }:
 * chora/locate.js plan): "4 of your 6 matched places can take their location from WHG, one point for each. Not included: …"
 */
export function locatePlain(list) {
  const of = (st) => list.filter((x) => x.status === st).map((x) => x.label), use = of('use').length, kept = of('located'), all = list.length;
  if (!all) return 'You accepted no match, so there is no location to add.';
  if (kept.length === all) return all === 1 ? 'Your matched place already has a location in your table, which is kept.' : `Your ${n(all)} matched places already have a location in your table, which is kept.`;
  const head = use === all ? (all === 1 ? 'Your matched place can take its location from WHG, as one point.' : `All ${n(all)} of your matched places can take their location from WHG, one point for each.`)
    : use ? `${n(use)} of your ${n(all)} matched places can take ${use === 1 ? 'its location from WHG, as one point' : 'their location from WHG, one point for each'}.`
      : all === 1 ? 'Your matched place cannot take a location from WHG.' : `None of your ${n(all)} matched places can take a location from WHG.`;
  const out = Object.keys(WHY).map((st) => [of(st), WHY[st]]).filter(([names]) => names.length).map(([names, why]) => `${someOf(names, NAMED)} (${names.length === 1 ? why : why.replace(/\bits\b/g, 'their').replace(/\bit\b/g, 'them')})`);
  return [head, kept.length ? `${someOf(kept, NAMED)} already ${kept.length === 1 ? 'has' : 'have'} a location in your table, which is kept.` : '', out.length ? `Not included: ${out.join('; ')}.` : ''].filter(Boolean).join(' ');
}
export const LOCATE_PLAIN = {
  go: (k) => (k === 1 ? 'Add the location' : `Add the ${n(k)} locations`),
  /** The box: the places it would add, by name. */
  unknown: (names) => `Include ${someOf(names, NAMED)} anyway. A note saying so, with your name, is written into your data.`,
  who: (name) => (name ? `Added in the name of ${name}.` : 'Give your name first (“Your name”, under the review).'),
};

// ---- The map, before the download -------------------------------------------------------------------------
/** Above the list of places: how many are on the map, and which are not (`names`, the first of them). */
export function onTheMap({ total, located, names = [] }) {
  const missing = total - located;
  if (!missing) return total === 1 ? 'Your place is on the map.' : `All ${places(total)} are on the map.`;
  return `${located ? `${n(located)} on the map. ` : 'None of your places is on the map yet. '}${n(missing)} without a location: ${someOf(names, 6, missing)}.`;
}
export const MAP_MORE = 'More to do on the map: historical maps, tracing, a map image to share';
/** What the step says, over the map or before it is opened. `k`, how many places have a location, or null where that is not known. */
export const lookAtMap = (k) => (k === 0 ? 'None of your places has a location yet, so there is nothing to see. You can go on, or put them on the map by hand and save there.'
  : 'Are they where you expect them? Choose a place in the list to see it closer, or to put it on the map by hand (then save there).');
