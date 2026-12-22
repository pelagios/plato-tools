// How a workflow in plain words is followed (src/engine/plain-flow.js): what runs by itself, the headings, what each step
// shows, what is asked before work is lost, and the end. The recipe itself is read, so that a step renamed there is caught here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOW, STAGES, stagesOf, runsItself, backTo, shows, regionOffer, reviewTally, someOf, stemOf, downloadName, flatTally, brief, endCard, anyAnswer, faultyRows } from '../src/engine/plain-flow.js';
import { LOOKUP_WORDS } from '../src/engine/words.js';
import { BOM, NO_MATCH, FlatTable } from '../src/formats/flat.js';
import { OPERATIONS } from '../src/engine/methodos/operations.js';
import recipe from '../src/engine/methodos/recipes/map-your-data.js';

const EXPERT = /attestation|candidate|promotedFrom|@id|\bIRI|SHA-256|--[a-z]|quer(y|ies)|\bConvert\b|\bFinish\b|dataset \(PLATO/;

test('a step runs by itself only where nobody has anything to decide, and each of them is a step of the recipe', () => {
  const auto = recipe.steps.filter((s) => runsItself(recipe.key, s.id));
  assert.deepEqual(auto.map((s) => s.id), ['check', 'dataset', 'apply', 'relate', 'again', 'compare']);
  // None of them is a step that waits for somebody, and none is the last, whose format is chosen.
  assert.ok(auto.every((s) => OPERATIONS[s.op].kind === 'automatic' && s.options?.target !== '$target'));
  assert.equal(runsItself('publish-a-dataset', 'check'), false, 'no other recipe has any');
  assert.equal(backTo(recipe.key, ['columns', 'check', 'dataset']), 'columns');
  assert.equal(backTo(recipe.key, ['columns', 'check', 'dataset', 'lookup', 'review', 'apply']), 'review');
  assert.equal(backTo(recipe.key, []), null);
});

test('the steps are listed under four headings, a fifth only when the result is published', () => {
  const runs = (a) => recipe.steps.filter((s) => !s.when || (s.when.startsWith('!') ? !a[s.when.slice(1)] : a[s.when]));
  const under = (a) => { const steps = runs(a), at = stagesOf(steps.map((s) => s.op)); return STAGES.map((_, i) => steps.filter((s, k) => at[k] === i).map((s) => s.id)); };
  assert.deepEqual(under({}), [['columns', 'check', 'dataset'], ['lookup', 'review', 'apply'], ['locate', 'again', 'compare', 'see'], ['out'], []]);
  assert.deepEqual(under({ 'has-regions': true, 'will-draw': true, 'will-mint': true, 'will-publish': true }),
    [['columns', 'check', 'dataset'], ['regions', 'lookup', 'review', 'wikidata', 'relate'], ['locate', 'place', 'again', 'compare', 'see'], ['out'], ['mint', 'report', 'site', 'w3id']]);
});

test('each step shows its own parts, and the column table is at the columns alone', () => {
  assert.ok(shows('read.columns').includes('columns'));
  for (const s of recipe.steps.filter((x) => x.op !== 'read.columns')) assert.ok(!shows(s.op).includes('columns'), s.id);
  assert.ok(!shows('lookup.levels').includes('lookup'), 'the regions step does not show the lookup');
  assert.deepEqual(shows('review'), []);
});

test('the regions are offered in the order they are found, by the names the table gives them', () => {
  assert.equal(regionOffer(6, ['county', 'parish']), 'Your places lie in 6 regions at 2 levels (county, then parish). Find the counties first, then the parishes inside them, then your places inside their parishes.');
  assert.equal(regionOffer(1, ['County']), 'Your table names 1 region. Find it first, then your places inside it.');
  assert.equal(regionOffer(4, ['Level 1', 'Level 2']), 'Your places lie in 4 regions at 2 levels. Find the widest first, then those inside them, then your places inside theirs.');
});

const work = () => ({ others: null, places: { a: { label: 'Alton' }, b: { label: 'Bere' }, c: { label: 'Cale' }, d: {} }, regions: {},
  lookups: [{ queries: { a: {}, b: {}, c: {}, d: {} } }],
  candidates: [{ candidate_source: 'a', decision: { kind: 'match' } }, { candidate_source: 'a' }, { candidate_source: 'b' }, { candidate_source: 'c', decision: { kind: 'not-this' } }] });
test('a review is counted: suggestions, places still open, matches, and whether saving would write anything', () => {
  assert.deepEqual(reviewTally(work()), { total: 4, none: ['d'], open: 1, matched: 1, unmatched: ['Bere', 'Cale', 'd'], decided: 2, toSave: true });
  const none = { ...work(), candidates: [] };
  assert.deepEqual(reviewTally(none), { total: 4, none: ['Alton', 'Bere', 'Cale', 'd'], open: 0, matched: 0, unmatched: ['Alton', 'Bere', 'Cale', 'd'], decided: 0, toSave: false });
  // Setting a suggestion aside writes nothing; an earlier answer to take back, a region settled and a new item each do.
  const aside = { ...work(), candidates: [{ candidate_source: 'c', decision: { kind: 'not-this' } }] };
  assert.equal(reviewTally(aside).toSave, false);
  assert.equal(reviewTally({ ...aside, finished: [{ sha256: 'x' }] }).toSave, true);
  assert.equal(reviewTally({ ...aside, regions: { r: { outcome: 'no-match' } } }).toSave, true);
  assert.equal(reviewTally({ ...aside, mint: { qids: { a: 'Q1' } } }).toSave, true);
});

test('what is asked before anything is lost says what would be', () => {
  assert.equal(FLOW.discard({ decided: 7, made: 3 }).text, 'Your spreadsheet is untouched. The 7 decisions you made, and the files made so far, will be deleted from this browser.');
  assert.equal(FLOW.discard({ decided: 1, made: 0 }).text, 'Your spreadsheet is untouched. The decision you made will be deleted from this browser.');
  assert.equal(FLOW.otherTable({ name: 'my places.csv', first: 'my places.csv', same: true, decided: 0 }).head, 'my places.csv has changed since you began.');
  assert.match(FLOW.otherTable({ name: 'b.csv', first: 'a.csv', same: false, decided: 2 }).text, /match decisions so far are not\.$/);
  assert.doesNotMatch(FLOW.otherTable({ name: 'b.csv', first: 'a.csv', same: false, decided: 0 }).text, /decisions/);
  assert.equal(FLOW.stillOpen(3).head, '3 places still have suggestions you have not decided on.');
  assert.equal(FLOW.stillOpen(1).head, '1 place still has suggestions you have not decided on.');
  assert.equal(someOf(['a', 'b', 'c'], 2), 'a, b and 1 more');
});

test('a lookup that failed never says no matches were found, and says what to do', () => {
  const none = { places: 12, answered: 0 }, some = { places: 2000, answered: 600 };
  for (const kind of ['auth', 'network', 'server', 'rate', 'quota', 'fault', 'unavailable', 'permission']) {
    const f = LOOKUP_WORDS.failure({ kind, message: 'raw words' }, none);
    assert.doesNotMatch(`${f.head} ${f.rest}`, /possible match|No candidates|raw words/, kind);
    assert.equal(f.details, 'raw words');
  }
  assert.equal(LOOKUP_WORDS.failure({ kind: 'auth' }, none).head, 'WHG did not accept your token.');
  assert.equal(LOOKUP_WORDS.failure({ kind: 'network' }, none).head, 'WHG could not be reached.');
  assert.equal(LOOKUP_WORDS.failure({ kind: 'server' }, none).head, 'WHG is not answering properly at the moment.');
  // The button that sends them again is named as it is on the page (N20).
  assert.match(LOOKUP_WORDS.failure({ kind: 'auth' }, none, 'WHG', 'Look up 8 places in WHG').rest, /paste it again, and press “Look up 8 places in WHG”\./);
  assert.doesNotMatch(LOOKUP_WORDS.failure({ kind: 'auth' }, none).rest, /press Send/);
  const part = LOOKUP_WORDS.failure({ kind: 'server' }, some);
  assert.equal(part.head, 'WHG stopped answering after 600 of your 2,000 places.');
  assert.match(part.rest, /^Those 600 are kept\./);
  assert.equal(LOOKUP_WORDS.others(1400), 'Look up the other 1,400');
  const skipped = { noIri: 0, linked: 0, denied: 0, decided: 0, duplicate: 0 };
  assert.equal(LOOKUP_WORDS.summary({ ...none, queries: 12, notFound: 0, added: 0, skipped }, 'WHG').problems, 'None of your places were looked up.');
  assert.equal(LOOKUP_WORDS.summary({ places: 12, answered: 12, queries: 12, notFound: 12, added: 0, skipped }, 'WHG').problems, 'No possible matches found.');
});

test('files are named for the user’s own, and for what each is', () => {
  assert.equal(stemOf('my places.xlsx'), 'my places');
  assert.equal(downloadName('my places.csv', 'my places.krisis-dataset.located.flat.csv', 'table-flat'), 'my places, matched.csv');
  assert.equal(downloadName('my places.csv', 'my places.krisis-dataset.located.json', 'plato-json'), 'my places, full.json');
  assert.equal(downloadName('my places.csv', 'x.lpf2.geojson', 'lpf2'), 'my places, for WHG.geojson');
  assert.equal(downloadName('my places.csv', 'x.flat.csv.gz', 'table-flat'), 'my places, matched.csv.gz');
  assert.equal(downloadName('my places.csv', 'x.nt', 'ntriples'), 'my places, full.nt');
  assert.equal(downloadName('my places.csv', 'x.zip', 'tables'), 'my places, spreadsheet tables.zip');
});

test('the spreadsheet is counted from its own text, quoted cells, regions and all', () => {
  const text = `${BOM}place_id,label,match_status,lat,lon,geometry_wkt,is_region\r\n1,"Newton, Cheshire",${NO_MATCH},,,,\r\n2,"The ""Old"" Hall",same place (exact match),53.1,-2.4,,\r\n3,Bere,${NO_MATCH},,,"POINT (1 2)",\r\n4,Cheshire,${NO_MATCH},,,,yes\r\n`;
  assert.deepEqual(flatTally(text), { total: 3, matched: 1, located: 2, unmatched: ['Newton, Cheshire', 'Bere'] });
  // In the user's own columns, written by the engine: theirs first, the result after, one of theirs headed as one of the result's.
  const own = { headings: ['id', 'Dorf', 'latitude'], name: 'Dorf', mapping: { id: 'id', Dorf: 'name', latitude: 'note' }, loose: [], rows: new Map([['1', ['1', 'Newton', 'north']], ['2', ['2', 'Bere', 'south']]]) };
  const t = new FlatTable({ own }), attestation = (x) => [{ names: [{ toponym: x.name }], ...x.with }];
  t.record({ value: { '@id': 'https://example.org/1', entityIdentifier: '1', label: 'Newton', attestations: attestation({ name: 'Newton', with: {} }) } });
  t.record({ value: { '@id': 'https://example.org/2', entityIdentifier: '2', label: 'Bere', attestations: attestation({ name: 'Bere', with: { identities: [{ identityType: 'exactMatch', object: 'https://whgazetteer.org/places/2' }], geometries: [{ geojson: { type: 'Point', coordinates: [-2, 50] } }] } }) } });
  const made = t.csv().text;
  assert.match(made, /^\ufeffid,Dorf,latitude,matched to,match link,gazetteer,latitude \(from PLATO tools\)/);
  assert.deepEqual(flatTally(made, 'Dorf'), { total: 2, matched: 1, located: 1, unmatched: ['Newton'] });
});

test('the end says what there is, what it holds, and what may be done next', () => {
  const c = endCard({ file: 'my places, matched.csv', target: 'table-flat', counts: { total: 12, matched: 8, located: 6, unmatched: ['Malpas', 'Newton', 'Trafford', 'Over Hulton'] } });
  assert.equal(c.head, 'Your spreadsheet is ready: my places, matched.csv');
  assert.equal(c.counted, '12 places: 8 matched, 6 with a location.');
  assert.equal(c.missed, 'No match: Malpas, Newton, Trafford, Over Hulton.');
  assert.equal(c.back, 'Go back to the 4 without a match');
  // As kept with the step: the first few names, and how many there are.
  const kept = brief({ total: 20, matched: 11, located: 3, unmatched: [...'abcdefghi'] });
  assert.deepEqual(kept, { total: 20, matched: 11, located: 3, missing: 9, unmatched: [...'abcdef'] });
  assert.equal(endCard({ file: 'x', target: 'table-flat', counts: kept }).missed, 'No match: a, b, c, d, e, f and 3 more.');
  assert.equal(endCard({ file: 'x', target: 'lpf2', counts: { total: 1, matched: 1, unmatched: [] } }).back, '');
});

test('nothing it says is in an expert’s words', () => {
  const say = (v) => (typeof v === 'function' ? [] : typeof v === 'string' ? [v] : Object.values(v).flatMap(say));
  const said = [...say(FLOW), FLOW.checked(12), FLOW.stays, FLOW.lost('Your places have no location.'), ...say(FLOW.otherTable({ name: 'a', first: 'b', decided: 1 })), ...say(FLOW.discard({ decided: 2, made: 1 })), ...say(endCard({ file: 'x', target: 'table-flat', counts: null }))];
  assert.ok(said.length > 25);
  for (const w of said) assert.doesNotMatch(w, EXPERT);
  assert.match('Press Convert below', EXPERT);   // the control: the words this stands in for are caught
});

test('places of one name with no match are told apart, by the region where that does it, else by the row', () => {
  const head = 'Place,County,matched to,match link,latitude,longitude\n';
  const text = `${head}Newton,Cheshire,,,,\nNewton,Lancashire,,,,\nEboracum,Yorkshire,,,,\nEboracum,Yorkshire,,,,\nBere,Dorset,,,,\n`;
  assert.deepEqual(flatTally(text, 'Place', ['County']).unmatched, ['Newton (Cheshire)', 'Newton (Lancashire)', 'Eboracum (row 4 of this file)', 'Eboracum (row 5 of this file)', 'Bere']);   // (the rows as a spreadsheet numbers them, the headings the first)
  assert.deepEqual(flatTally(text, 'Place').unmatched.slice(0, 2), ['Newton (row 2 of this file)', 'Newton (row 3 of this file)']);
  // One matched and one not: the one left is still told from its namesake.
  assert.deepEqual(flatTally(`${head}Newton,Cheshire,Newton,https://example.org/1,,\nNewton,Lancashire,,,,\n`, 'Place', ['County']).unmatched, ['Newton (Lancashire)']);
  // From the review, by its working ids and the region its card shows.
  const work = { others: null, candidates: [], places: { 'https://temporary.invalid/x/row-2': { label: 'Eboracum', given: [['within', 'Yorkshire']] }, 'https://temporary.invalid/x/row-3': { label: 'Eboracum', given: [['within', 'Yorkshire']] },
    'https://temporary.invalid/x/row-4': { label: 'Bere' } } };
  assert.deepEqual(reviewTally(work).unmatched, ['Eboracum (row 2)', 'Eboracum (row 3)', 'Bere']);
});

test('a review has answers once a place has a suggestion, or was looked up and had none; its regions alone are none', () => {
  const places = { a: { label: 'A' } };
  assert.equal(anyAnswer({ places, candidates: [], lookups: [], regions: { r: {} } }), false);
  assert.equal(anyAnswer({ places, regions: { r: {} }, candidates: [{ candidate_source: 'r' }], lookups: [{ queries: { r: { state: 'answered' } } }] }), false);
  assert.equal(anyAnswer({ places, candidates: [{ candidate_source: 'a' }] }), true);
  assert.equal(anyAnswer({ places, candidates: [], lookups: [{ queries: { a: { state: 'answered' } } }] }), true);
  assert.equal(anyAnswer({ places, candidates: [], lookups: [{ queries: { a: { state: 'stopped' } } }] }), false);
});

test('a location that could not be read is said with its row, and the way on by the name of the button', () => {
  const items = [{ kind: 'generic-row-number-ids', examples: ['m.csv'] }, { kind: 'generic-coordinate-not-number', count: 3, examples: ['row 6: abc, def', 'row 9: x, y'] }, { kind: 'generic-coordinate-range', count: 1, examples: ['row 12: latitude 99, longitude 4'] }];
  assert.equal(faultyRows({ items }), 'Row 6 of your file has “abc, def”, row 9 “x, y”, and 2 more rows.');
  assert.equal(faultyRows({ items: items.slice(0, 1) }), '');
  assert.equal(faultyRows({ items: [{ kind: 'generic-coordinate-missing', count: 1, examples: ['row 2: latitude 4 with no longitude'] }] }), 'Row 2 of your file has “latitude 4 with no longitude”.');
  const said = FLOW.lost('1 of the 4 locations your table gives could not be read.', faultyRows({ items }), 'Prepare your places');
  assert.match(said, /press “Change the columns”/); assert.match(said, /press “Prepare your places” to go on without/); assert.doesNotMatch(said, /as it is/);
});

test('going back to the columns says what would be lost', () => {
  assert.match(FLOW.goBack({ decided: 3 }).text, /the 3 decisions you made/);
  assert.match(FLOW.goBack({ decided: 1 }).text, /the decision you made/);
  assert.match(FLOW.goBack({ decided: null }).text, /any decisions you made/);
  assert.doesNotMatch(FLOW.goBack({ decided: 0 }).text, /decision/);
});
