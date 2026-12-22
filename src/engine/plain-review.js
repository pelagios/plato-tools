// The match review's words in a scholar-facing workflow (Map your data), laid over the tools' own (words.js) as
// plain-panels.js lays the other panels': a word not listed here is the tools' own. One vocabulary: a suggestion is
// what WHG offers, a match is one accepted, a decision is the verdict either way. What a decision records is not
// said here and is not changed here: the basis of a bulk accept (guardWords.basis) is the engine's own words.
import { review, guardWords, rowWords, lookupPage, REVIEW_KEPT } from './words.js';
import { wordsOf } from './plain-panels.js';
import { someOf } from './plain-flow.js';

const n = (k) => k.toLocaleString('en-GB');
const many = (k, one, more = `${one}s`) => `${n(k)} ${k === 1 ? one : more}`;
/** The tools' own sentence, with their "candidate" said as the "suggestion" it is. */
const suggested = (s) => s.replace(/\bcandidate(s?)\b/g, 'suggestion$1').replace(/\bCandidate(s?)\b/g, 'Suggestion$1');

/** The button that puts the review in a file, in the fold at the review's end. */
export const COPY_REVIEW = 'Download a copy of this review';
const copied = (s) => s.replace(/Save the review/g, COPY_REVIEW).replace(/save the review/g, 'download a copy of this review');

export const PLAIN_REVIEW = {
  /** Where the review stands, honestly: a place with nothing suggested is neither decided nor waiting. `t` is app.js tally(). */
  progress: (t, at) => `${at ? `Place ${n(at)} of ${n(t.total)}. ` : ''}${[`${n(t.decided)} decided`, `${n(t.open)} to decide`,
    t.none ? `${n(t.none)} with no suggestion` : '', t.already ? `${n(t.already)} matched already in your data` : '', t.unasked ? `${n(t.unasked)} not looked up yet` : ''].filter(Boolean).join(', ')}.`,
  candidates: (k) => (k ? (k === 1 ? 'One suggestion:' : `${n(k)} suggestions:`) : 'No suggestions.'),
  basisLabel: 'Why are these different places? Say what shows it: your reason is saved with the decision.',
  none: 'Nothing was suggested, so there is nothing to decide.',
  allDone: 'You have decided on every place that has a suggestion. To look again, choose “all places” in the “Show” list.',
  nameNeeded: 'Give your name first: each decision is saved as yours.',
  decision: (d) => (!d ? '' : d.kind === 'match' ? review.decision(d).replace(/^Decided:/, 'You decided:').replace(/ \([^)]*\)$/, '')
    : d.kind === 'not-this' ? 'You decided: not this one' : `You decided: different places, because ${d.basis}`),
  kindConflict: (a, b) => suggested(review.kindConflict(a, b)),
};
export const REVIEW_SAID = wordsOf(review, PLAIN_REVIEW);

const NOT_CLEAR = {
  'not-top': "not WHG's top answer", 'head-word': 'found by only a part of the name', weak: 'neither the same name nor a score of 90 or more',
  withheld: 'the name is too unlike', tie: 'as good as another suggestion', 'not-recorded': 'looked up some time ago: look it up again to judge it',
  namesakes: 'there is another place of this name', 'other-name': 'another suggestion has one of the other names in your table',
};
export const PLAIN_GUARD = {
  passes: (g) => (g.exact ? 'Clear match: same name, top answer' : 'Clear match: top answer, high score'),
  fails: (why) => `Not a clear match: ${NOT_CLEAR[why] || why}`,
  orderLabel: 'Order of the places',
  orders: { guards: 'Clear matches first', file: 'As in your table' },
  undo: 'Undo all of them',
  accept: (k) => (k === 1 ? 'Accept the clear match' : `Accept the ${n(k)} clear matches`),
  /** Under that button: what is accepted by it. */
  clear: "A clear match is WHG's top answer, with the same name or a score of 90 or more, and no second place of that name.",
  typeLabel: 'Record the clear matches accepted together as',
  none: 'There is no clear match still to decide.',
  accepted: (k) => `${many(k, 'match', 'matches')} accepted as yours, listed below.`,
  leftOut: (...a) => suggested(guardWords.leftOut(...a)).replace('more than one passing', 'more than one clear match').replace(/, and (is|are) left to (you)/g, ', and $1 left to $2'),
  namesakes: (k, region) => `${n(k)} places of this name ${region ? `in ${region}` : 'where it was looked for'}: which one is yours to decide.`,
  ties: (t) => suggested(guardWords.ties(t)),
};
/** How the button that accepts the clear matches saves them, by the kind chosen for them (index.html, bulk-type): said under it. */
export const savedAs = (type, k) => {
  const as = { closeMatch: 'much the same place', exactMatch: 'the same place', related: 'a related place' }[type] || type;
  return `${k === 1 ? 'It is' : 'They are'} saved as “${as}”${type === 'closeMatch' ? `, until you confirm ${k === 1 ? 'it' : 'them one by one'} with “Same place”` : ''}.`;
};
export const GUARD_SAID = wordsOf(guardWords, PLAIN_GUARD);

export const PLAIN_ROW = {
  noteLabel: 'A note to yourself (not included in your results)',
  noteSave: 'Save the note',
  stateLabel: 'This place:',
  states: { reconcile: 'Find a match', filter: 'Keep it, without a match', exclude: 'Leave it out of my results' },
};
export const ROW_SAID = wordsOf(rowWords, PLAIN_ROW);

export const PLAIN_LOOKUP = {
  refCheck: (r) => suggested(lookupPage.refCheck(r)),
  candidates: PLAIN_REVIEW.candidates,
  kindConflict: (a, b) => suggested(lookupPage.kindConflict(a, b)),
  findLabel: (lang) => suggested(lookupPage.findLabel(lang)).replace("the dataset's language", 'the language you gave for your names'),
  find: (service) => `Look for it in ${service} under another name…`,
  findSend: 'Search',
  tryNames: (k) => `Search again with its other names (${many(k, 'search', 'searches')})`,
  /** Nothing found for this place: a finding, said as one; what else a lookup said is the tools' own. */
  state: (service, q) => (q.state === 'answered' && !q.found && !q.scoped?.length ? `${service} found nothing for this place.` : suggested(lookupPage.state(service, q))),
};
export const LOOKUP_SAID = wordsOf(lookupPage, PLAIN_LOOKUP);

const putBack = ({ at, reviewed }, where) => `Your review is open again as you left it on ${new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, with ${many(reviewed, 'place')} decided. ${PLAIN_KEPT.kept(where)}`;
export const PLAIN_KEPT = {
  kept: (where) => (where === 'tab' ? 'Your decisions are kept for this tab only, as you go (your working data is not kept between visits). They are sent nowhere.' : 'Your decisions are kept in this browser as you go. They are sent nowhere.'),
  ...Object.fromEntries(['offered', 'tooBig'].map((k) => [k, (...a) => copied(REVIEW_KEPT[k](...a))])),
  /** After a reload, or a visit another day: the review opened again by itself. */
  reopened: (said, where) => putBack(said, where), restored: (said, where) => putBack(said, where),
  notKept: copied(REVIEW_KEPT.notKept),
};
export const KEPT_SAID = wordsOf(REVIEW_KEPT, PLAIN_KEPT);

/** What the plain review says of its own, with nothing in the tools' own to lay it over. */
export const CARD = {
  row: (k) => `row ${k} of your table (not counting the headings)`,
  /** The same by the row's own number in the file, titles, headings and empty rows counted, as a spreadsheet shows it. */
  sheetRow: (k) => `row ${k} of the sheet`,
  id: (id) => `id: ${id}`,
  /** The facts of a place's own row with no heading of their own (krisis/evidence.js GIVEN_KEYS). */
  given: { row: 'Row', within: 'In', date: 'Date', source: 'Source', description: 'Description', note: 'Note' },
  apart: (km) => `${km < 10 ? km.toFixed(1) : n(Math.round(km))} km from your point`,
  elsewhere: (k) => `not in ${k.name}, the country your table gives`,
  details: 'Details',
  placeDetails: 'More about this place',
  same: 'Same place', not: 'Not this one', distinct: 'Different places…', undo: 'Undo',
  /** Which way, and how far, from an earlier suggestion that reads the same (krisis/map-fit.js namedApart). */
  /** Where it is, said of a suggestion that WHG gives no location; and of one whose number on the map is under another's. */
  nowhere: 'no location in WHG, so not on the map', sameSpot: (k) => `same spot as number ${k}`,
  from: (f) => (f.km < 1 ? `within 1 km of number ${f.of}` : `${n(Math.round(f.km))} km ${f.way} of number ${f.of}`),
  /** Under the review's heading: whose the suggestions are, the name given in full once. */
  whg: 'The suggestions are from the World Historical Gazetteer (WHG).',
  noneOf: 'None of these', later: 'Decide later',
  clear: 'Clear match',
  /** Above the next place, once a decision has moved on: what was decided, with Undo. */
  last: (place, what) => `${place}: ${what}.`,
  /** `k`, its number where there were several; `where`, what tells it from its namesakes. */
  lastSame: (name, k, where) => `matched to ${k ? `number ${k}, ` : ''}${name}${where ? ` (${where})` : ''}`, lastNone: 'none of the suggestions',
  /** Places with no suggestion, above a review where others have some. */
  someNone: 'WHG found nothing for', stillNone: 'Still nothing for',
  /** After those were searched for again: what that came to (`found`, the names it found suggestions for, of `k` asked). */
  foundAgain: (found, k) => (found.length ? `Found suggestions for ${n(found.length)} of ${n(k)}: ${someOf(found.map((x) => `“${x}”`), 6)}.` : `Searched again with other forms of ${k === 1 ? 'the name: nothing more was found.' : 'the names: nothing more was found.'}`),
  andMore: (k) => `and ${n(k)} more`,
  tryNone: (k) => `Search again for ${k === 1 ? 'it' : `these ${n(k)}`} with other forms of the ${k === 1 ? 'name' : 'names'}, and the other names in your table`,
  /** Under a place's own row, once it was searched for by its names alone. */
  everywhere: (names, scoped) => `Looked up ${scoped ? 'as you narrowed the search' : 'everywhere'}, as ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}.`,
  /** The place's own other name another suggestion bears, `k` its number. */
  otherNamed: (k, name) => `Number ${k} is called “${name}”, one of the other names your table gives this place: which one is yours to decide.`,
  /** `own`: the place's name alone, where `place` tells it from another of that name. */
  acceptedAs: (place, name, own = place) => (own === name ? place : `${place} as ${name}`), apart: (name, row) => `${name}, ${row}`, undoOne: (place) => `Undo ${place}`,
  moreAccepted: (k) => `${n(k)} more`,
  lastOpen: 'Last one. Decide, or go on without it.',
  zero: (total) => `The World Historical Gazetteer (WHG) found no match for ${total === 1 ? 'your 1 place' : `any of your ${n(total)} places`}.`,
  zeroWhy: (scoped) => `This often means the names are historical spellings${scoped ? ', or you narrowed the search too far' : ''}. You can:`,
  again: (k) => `Search again with other forms of the names (${many(k, 'search', 'searches')})`,
  scope: 'Change how the search is narrowed',
  without: 'Go on without matches',
  oneByOne: 'Look at the places one by one',
  goOn: 'Go on',
  save: (k) => (k === 1 ? 'Save my match and go on' : `Save my ${n(k)} matches and go on`),
  saveDecisions: 'Save my decisions and go on',
  still: 'A place you have not decided on is left without a match.',
  map: { show: 'Show the suggestions on a map', hide: 'Hide the map', loading: 'Drawing the map…', yours: 'Your place',
    label: 'Map of the numbered suggestions', key: (own, far = []) => `Each number is a suggestion below.${own ? ' The dot with no number is your own place.' : ''}${far.length ? ` ${far.length === 1 ? `Number ${far[0]} is` : `Numbers ${far.slice(0, -1).join(', ')} and ${far.at(-1)} are`} far from here: zoom out to see ${far.length === 1 ? 'it' : 'them'}.` : ''}`,
    failed: (why) => `The map cannot be shown: ${why}. You can still decide from the list below.`, noWebgl: 'it needs WebGL, which this browser or window has turned off' },
  how: 'How matches are recorded, the order of the places, and the keys',
};

/** The name of a fact of the place's own row: the field's, or the reader's own heading, whatever it is ("constructor" too). */
export const givenLabel = (k) => (Object.hasOwn(CARD.given, k) ? CARD.given[k] : k);
