// The columns step of a scholar-facing workflow (Map your data) in plain words, beside src/engine/plain.js, whose
// rule it keeps: nothing here changes what is read or reported. Pure, so that it is tested in Node
// (test/plain-columns.test.js); src/app.js puts it on the screen.
import { COLUMN_CHOICES, COLUMN_WORDS } from './words.js';

/** What each column can be read as, in plain words where the tools' own (COLUMN_CHOICES) are an expert's. */
export const PLAIN_CHOICES = { alternativeNames: 'Other names', within: 'Region it is in', date: 'Date', source: 'Source', note: 'Keep as it is', skip: 'Leave out' };
/** The choices most tables need, in the order offered; every other is under "More". */
export const COMMON_CHOICES = ['name', 'alternativeNames', 'latitude', 'longitude', 'within', 'type', 'date', 'source', 'id', 'note', 'skip'];
/** The choices as two groups, [heading, [[key, label]…]], of the `keys` a table can take. */
export function choiceGroups(keys) {
  const label = (k) => PLAIN_CHOICES[k] || COLUMN_CHOICES[k] || k;
  return [['Common', COMMON_CHOICES.filter((k) => keys.includes(k))], ['More', keys.filter((k) => !COMMON_CHOICES.includes(k))]]
    .filter(([, ks]) => ks.length).map(([h, ks]) => [h, ks.map((k) => [k, label(k)])]);
}

/** A reason for a guess (hermes/columns.js), in plain words: a column kept as a note comes back in the results as it was. */
export function plainReason(reason) {
  if (/^the heading is not one these tools recognise/.test(reason)) return 'kept with the place, unchanged';
  if (reason === COLUMN_WORDS.saved) return 'as you left it';
  return String(reason).replace(/, at level 1$/, '').replace(/it is kept in the notes/g, 'it is kept as it is').replace(/^kept as a note, as /, 'kept as it is, as ').replace(/are kept in the notes until then/, 'are kept as they are until then');
}

const listed = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const quoted = (xs) => listed(xs.map((x) => `“${x}”`));
export const PLAIN_COLUMNS = {
  heading: 'What is in each column?',
  intro: 'We guessed what each column of your table holds. Change any that is wrong.',
  caption: (file) => `The columns of ${file}, with a few examples of each`,
  column: 'Column', examples: 'Examples', readAs: 'Read as', why: 'Why',
  /** A table with no column of ids: the rows are numbered, at one press, and the step goes on. */
  noIds: 'Your table has no column of reference numbers, so its rows need numbers: row-1, row-2 and so on. They are made up, and follow the order of your rows. If a column does hold reference numbers, choose “Place id” for it instead.',
  number: 'Number the rows', numberAndGo: 'Number the rows and continue',
  numbered: 'The numbers follow the order of your rows, so keep the file in this order.',
  noName: 'Which column holds the names of the places? Choose “Name” for it.',
  /** The regions, offered when a column holds one and the workflow has no step for them (the answer is No unless this is pressed). */
  regions: (cols) => `Your table says which region each place is in (${quoted(cols)}). Use this to tell apart places with the same name? It adds one step: you confirm the regions first.`,
  regionsYes: 'Yes, use the regions', regionsNo: 'No, look everywhere',
  regionsOn: (cols) => `Your places will be looked for inside their regions (${quoted(cols)}). You confirm the regions first, in a step of their own.`,
  regionsOff: 'Look everywhere instead',
  regionsNotUsed: 'Your places will be looked for everywhere. Their regions are kept as your table gives them.', regionsUse: 'Use the regions',
  /** What a file for WHG would need that no column gives, said while it can still be put right. */
  whg: (missing) => `If you want to give your places to the World Historical Gazetteer later: it needs ${listed(missing)} for every place, and no column gives ${missing.length > 1 ? 'either' : 'one'} yet. You can go on without.`,
  expertSummary: 'More about reading the table',
  expertNote: 'How the table is read, groups of similar spellings, a preview, and saving these choices to use again. None of it is needed.',
};
/** What WHG needs of every place that no column of the table is read as, in words. */
export function whgMissing(mapping) {
  const has = (...fields) => Object.values(mapping || {}).some((f) => fields.includes(f));
  return [has('date', 'start', 'end') ? '' : 'a date', has('type', 'featureClass', 'aatType') ? '' : 'a kind of place'].filter(Boolean);
}
/** The columns read as regions narrower than a country: a country alone is a hint to the lookup already (hermes/columns.js, countryHint). */
export const regionColumns = (mapping, isCountry = () => false) => Object.keys(mapping || {}).filter((h) => (mapping[h] === 'within' || mapping[h] === 'split') && !isCountry(h));
/** The tools' warnings of a matching (words.js, columnWarnings) in plain words, where they have them. */
export const plainWarning = (w) => (w === COLUMN_WORDS.noName ? PLAIN_COLUMNS.noName : w.replace(/keep the (latitude|longitude) as a note/, 'choose “Keep as it is”').replace(/keep the column as a note/, 'choose “Keep as it is” for it'));
/** What the file line says of a file the workflow made, where the tools' own names its format: the user has one thing, their places. */
export const plainFile = (input) => (input?.format === 'csv' || input?.format === 'geojson' ? 'your table of places' : /^plato-json/.test(input?.format || '') ? 'your places' : null);
