// Map your data, the user's own table (audit of December 2026): the headings found under a title and the sheet
// that is the table (M7), coordinates and headings as they are written on the Continent, and never "No problems
// found" over a table that lost every location (M6), the places and columns counted (M8), dates suggested from
// their values (M24), the regions seen (M5), and the user's own columns given back first (M23). Every test that
// asserts an absence asserts a presence beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Papa from 'papaparse';
import { detect } from '../src/engine/input.js';
import { Report, LOSS_TEXT } from '../src/engine/report.js';
import * as G from '../src/engine/hermes/generic.js';
import { headingRow, tableLikeness, likeliestSheet } from '../src/engine/hermes/heading-row.js';
import { splitMatching, isMatchingEnvelope } from '../src/engine/hermes/cluster.js';
import { summary, COLUMN_WORDS } from '../src/engine/words.js';
import { PLAIN_REPORT } from '../src/engine/plain.js';
import * as P from '../src/engine/plain-columns.js';
import { go, textFile } from './engine.js';
const outText = (r) => Object.values(r.e.outs)[0].join('');

const csv = (rows, name = 'mine.csv') => textFile(rows.join('\n') + '\n', name);
function book(sheets, name = 'mine.xlsx') {
  const wb = XLSX.utils.book_new();
  for (const [n, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n);
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], name);
}
async function read(f, options = {}) {
  const input = await detect([f]), rep = new Report(), places = [];
  for await (const ev of G.genericSource(input, rep, options)) if (ev.type === 'record') places.push(ev.value);
  const report = rep.toJSON();
  return { input, places, report, of: (k) => report.items.find((i) => i.kind === k) };
}
const guess = async (f, o) => G.mappingOf(G.withReading(await detect([f]), o));
const labels = (r) => r.places.map((p) => p.label);
const point = (p) => p.attestations.flatMap((a) => a.geometries || []).map((g) => g.geojson.coordinates)[0];

// ---- M7: the headings and the sheet --------------------------------------------------------------
test('M7: headings under a title are found where one is known, only offered where none is, and row 1 stays them otherwise', () => {
  const R = (...rows) => headingRow(rows);
  assert.deepEqual(R(['My survey', ''], ['', ''], ['Place', 'Folio'], ['Bath', '3']), { at: 2, seems: undefined, above: ['My survey'] });
  assert.deepEqual(R(['My survey', ''], ['Dorf', 'Blatt'], ['Bath', '3']), { at: 0, seems: 1, above: [] });
  assert.equal(R(['Place', 'Folio'], ['Bath', '3']).at, 0);
  assert.equal(R(['Place', ''], ['name', 'county'], ['Bath', 'Som']).at, 0, 'a known heading alone is the headings');
  assert.equal(R(['Bath'], ['Wells']).seems, undefined, 'a list of names has no other row');
  assert.equal(R(['Survey', ''], ['Place', '12'], ['Bath', '3']).at, 0, 'a number is no heading');
  assert.equal(R(['Survey', ''], ['Place', 'Folio']).at, 0, 'with no row under them they are no headings');
  assert.equal(R(['', '']).at, -1);
});
test('M7: a table under a title is read whole, in a CSV and a workbook, and the report says where its headings are', async () => {
  const rows = [['Places in the Coucher Book', '', ''], ['', '', ''], ['Place', 'County', 'Folio'], ['Whalley', 'Lancashire', '1'], ['Clitheroe', 'Lancashire', '2']];
  for (const f of [csv(rows.map((r) => r.join(','))), book([['Sheet1', rows]])]) {
    const r = await read(f);
    assert.deepEqual(labels(r), ['Whalley', 'Clitheroe'], f.name);
    assert.match(r.of('generic-heading-row').examples[0], /row 3; above them, "Places in the Coucher Book"/);
    assert.deepEqual((await guess(f)).mapping.Place, 'name');
    // The user says row 1: the title is the heading again.
    assert.ok((await guess(f, { headingRow: 1 })).headers.includes('Places in the Coucher Book'));
  }
});
test('M7: a doubtful heading row is offered, not taken; asked for, it is used; a row not there is refused in words', async () => {
  const f = csv(['Survey of 1850,', 'Dorf,Blatt', 'Whalley,1']);
  const t = await G.columnsOf(await detect([f]));
  assert.deepEqual(t.heading, { row: 1, other: 2 });
  assert.ok((await read(f)).of('generic-heading-row-doubt'));
  const again = G.withReading(await detect([f]), { headingRow: 2 });
  assert.deepEqual((await G.columnsOf(again)).headers, ['Dorf', 'Blatt']);
  await assert.rejects(async () => G.columnsOf(G.withReading(await detect([f]), { headingRow: 9 })), /row 9 of mine\.csv: the table does not reach it/);
});
test('M7: of a workbook, the sheet that is a table of places is read, not the notes before it; hidden sheets and ties keep the first', async () => {
  const notes = ['Read me', [['These places were collected in 2019.'], ['Contact the author.']]], table = ['Places', [['Place', 'County'], ['Bath', 'Somerset']]];
  assert.equal((await detect([book([notes, table])])).sheet, 'Places');
  assert.equal((await detect([book([table, notes])])).sheet, 'Places');
  assert.equal((await detect([book([['A', table[1]], ['B', table[1]]])])).sheet, 'A');
  assert.equal(likeliestSheet([{ name: 'h', hidden: true, rows: table[1] }, { name: 'n', rows: notes[1] }]).name, 'n');
  assert.equal(tableLikeness([['x', 'y'], ['1', '2']]), 1);
  assert.equal(tableLikeness(notes[1]), 0);
  assert.equal(tableLikeness([['wikidata_url', 'note'], ['https://www.wikidata.org/entity/Q22889', 'x']]), 3, 'an address names a place');
  assert.equal(tableLikeness([['image_url', 'note'], ['https://example.org/a.jpg', 'x']]), 1, 'an address of something else does not');
});
test('M7: a row in the report has the number the spreadsheet gives it, with blank rows between', async () => {
  const r = await read(csv(['id,name', 'a,Bath', '', 'a2,', 'b,Wells']));
  assert.match(JSON.stringify(r.report.items), /row 4/);
  assert.deepEqual(labels(r).slice(0, 1), ['Bath']);
});
test('M7: the command line takes --heading-row, and refuses what is no row', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plato-tools-heading-'));
  try {
    writeFileSync(join(dir, 'mine.csv'), 'Survey,\nDorf,Blatt\nWhalley,1\n');
    const cli = (...a) => spawnSync(process.execPath, ['bin/plato-tools.mjs', 'preview', ...a, '--json', join(dir, 'mine.csv')], { encoding: 'utf8' });
    assert.match(cli('--heading-row', '2').stdout, /first 1 of 1 record;/);
    assert.match(cli().stdout, /first 2 of 2 records;/, 'read from the first row, the headings are a place');
    const bad = cli('--heading-row', '0');
    assert.equal(bad.status, 2); assert.match(bad.stderr, /not the number of a row/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- M6: as it is written on the Continent -------------------------------------------------------
test('M6: German, French and Spanish headings are read, with their decimal commas, and the report says so', async () => {
  for (const [heads, name] of [['Ortsname;Breite;Länge', 'de'], ['Toponyme;Latitude;Longitude', 'fr'], ['Topónimo;Latitud;Longitud', 'es']]) {
    const r = await read(csv([heads, 'Bath;51,3811;-2,3590', 'Wells;51,2090;-2,6470'], `${name}.csv`));
    assert.deepEqual(labels(r), ['Bath', 'Wells'], name);
    assert.deepEqual(point(r.places[0]), [-2.359, 51.3811], name);
    assert.equal(r.of('generic-decimal-comma').severity, 'note');
    assert.equal(summary(r.report, 'check').warn, undefined);
  }
});
test('M6: breadth and length are no coordinates without their pair, and metres of a grid are no degrees', async () => {
  const wide = await guess(csv(['Ort;Breite', 'Bath;12', 'Wells;14']));
  assert.equal(wide.mapping.Breite, 'note');
  const pair = await guess(csv(['Ort;Breite;Länge', 'Bath;51,3;-2,3']));
  assert.equal(pair.mapping.Breite, 'latitude');
  const grid = await guess(csv(['name,latitude,longitude', 'Bath,164500,375000', 'Wells,145000,354000']));
  assert.equal(grid.mapping.latitude, 'note');
});
test('M6: a table that lost every location never says "No problems found"; one that lost some says how many; one that lost none says it', async () => {
  const columns = { name: 'name', lat: 'latitude', lon: 'longitude' };
  const all = summary((await read(csv(['name,lat,lon', 'Bath,north,west', 'Wells,north,west']), { columns })).report, 'check');
  assert.equal(all.warn, true);
  assert.match(all.problems, /^Your 2 places were read, but none of their coordinates could be: .*is not a number of degrees this tool can read\.$/);
  const some = summary((await read(csv(['name,lat,lon', 'Bath,51.3,-2.3', 'Wells,north,west']), { columns })).report, 'check');
  assert.match(some.problems, /^1 of the 2 locations your table gives could not be read\.$/); assert.equal(some.warn, true);
  const none = summary((await read(csv(['name,lat,lon', 'Bath,51.3,-2.3', 'Wells,,']), { columns })).report, 'check');
  assert.equal(none.problems, 'No problems found.'); assert.equal(none.warn, undefined);
});

// ---- M8, M24 -------------------------------------------------------------------------------------
test('M8: the rows and columns are counted, with the empty rows between them and not those at the end', async () => {
  const rows = [['name', 'county'], ['Bath', 'Somerset'], ['', ''], ['Wells', ''], ['', ''], ['', '']];
  for (const f of [csv(rows.map((r) => r.join(','))), book([['S', rows]])]) {
    const c = await G.tableCounts(await detect([f]));
    assert.deepEqual([c.rows, c.empty, c.filled.name, c.filled.county], [2, 1, 2, 1], f.name);
  }
  assert.equal(COLUMN_WORDS.counted({ places: 12, rows: 12, columns: 5, empty: 1, unnamed: 0 }), '12 places, 5 columns (1 empty row skipped)');
  assert.equal(COLUMN_WORDS.counted({ places: 1, rows: 3, columns: 1, empty: 0, unnamed: 2 }), '1 place, 1 column (2 rows with no name skipped)');
  assert.equal(COLUMN_WORDS.counted({ rows: 3, columns: 2, empty: 0, unnamed: 0 }), '3 rows, 2 columns');
});
test('N14: a last row that looks like a total is found by its number in the file, left out only when that is asked for, and then said', async () => {
  const rows = [['Leland', '', ''], ['', '', ''], ['No.', 'Place', 'County'], ['1', 'Newport', 'Salop'], ['2', 'Whitby', 'Yorks'], ['Total', '2 places', '']], plain = rows.map((r) => r.join(','));
  for (const f of [csv(plain), book([['S', rows]])]) {
    const input = await detect([f]), c = await G.tableCounts(input);
    assert.deepEqual(c.total, { row: 6, cells: ['Total', '2 places'] }, f.name); assert.deepEqual(c.numbered, [], 'its number is none');
    assert.deepEqual((await read(f)).places.length, 3, 'read unless it is left out');
    const total = c.total, kept = await read(f, { withoutRows: [total] });
    assert.deepEqual(labels(kept), ['Newport', 'Whitby']); assert.match(kept.of('generic-row-left-out').examples[0], /: row 6$/);
    const after = await G.tableCounts(G.withReading(input, { withoutRows: [total] }));
    assert.deepEqual(after.without, [total]); assert.equal(after.rows, 2); assert.equal(after.total, undefined); assert.deepEqual(after.numbered, ['No.']);
  }
  // No total: a place of that name in a full row, and a last row like the rest.
  for (const last of ['3,Total,Wyoming', '3,Totnes,Devon', '3,Totalán,']) assert.equal((await G.tableCounts(await detect([csv([...plain.slice(2, 5), last])]))).total, undefined, last);
  const given = splitMatching({ columns: { Place: 'name' }, reading: { withoutRows: [{ row: 6, cells: ['Total', '2 places'] }] } });
  assert.deepEqual(given.reading, { withoutRows: [{ row: 6, cells: ['Total', '2 places'] }] });
});
test('L2: a row left out is left out while it holds what it did: with a row put in above it, the place now at that number is read, and it is said', async () => {
  const total = { row: 4, cells: ['Total', '2 places'] }, was = ['No.,Place,County', '1,Newport,Salop', '2,Whitby,Yorks', 'Total,2 places,'];
  assert.deepEqual(labels(await read(csv(was), { withoutRows: [total] })), ['Newport', 'Whitby']);
  const now = csv([...was.slice(0, 3), '3,Bath,Somerset', 'Total,3 places,']), r = await read(now, { withoutRows: [total] });
  assert.ok(labels(r).includes('Bath'), 'the place is not lost'); assert.equal(r.of('generic-row-left-out'), undefined);
  assert.match(r.of('generic-row-not-left-out').examples[0], /: row 4 no longer holds "Total", "2 places"$/);
  const c = await G.tableCounts(G.withReading(await detect([now]), { withoutRows: [total] }));
  assert.deepEqual([c.without, c.total], [[], { row: 5, cells: ['Total', '3 places'] }], 'and the total is asked about again');
  // A number alone says nothing of what the row held: nothing is left out for it.
  assert.equal((await read(csv(was), { withoutRows: [4] })).places.length, 3);
  // The table shorter than it was.
  assert.equal((await read(csv(was.slice(0, 3)), { withoutRows: [total] })).of('generic-row-not-left-out').count, 1);
});
test('N12: a column of whole numbers, each once and headed as a number, may be the table’s own reference numbers; years, repeats and columns already read as something are not', () => {
  const m = { 'No.': 'note', Place: 'name', Year: 'note', Population: 'note' };
  assert.equal(P.ownNumbers(m, ['No.', 'Year', 'Population']), 'No.');
  assert.equal(P.ownNumbers(m, ['Year', 'Population']), null); assert.equal(P.ownNumbers({ ...m, 'No.': 'date' }, ['No.']), null);
  for (const h of ['Ref', 'Nr', 'number', 'Cat. no', '#', 'N°', 'Item']) assert.equal(P.ownNumbers({ [h]: 'note' }, [h]), h, h);
  for (const h of ['Notes', 'Norfolk', 'Refuge', 'Code postal']) assert.equal(P.ownNumbers({ [h]: 'note' }, [h]), null, h);
  assert.equal(P.PLAIN_COLUMNS.ownNumbers('No.'), 'Is “No.” your own reference number for each place?');
});
test('N17: a column headed as modern or other names is offered as such, unread until it is; one of notes or numbers is not', async () => {
  const g = await guess(csv(['Place,Modern name?,Name note,Old name count', 'Barnard Castelle,Barnard Castle,x,3', 'Mulgreve,,y,4']));
  assert.equal(g.mapping['Modern name?'], 'note'); assert.deepEqual(g.renamed, ['Modern name?']);
});
test('M24: a column of years is suggested as the date, one of counts is not, and none once there is a date', async () => {
  const g = await guess(csv(['name,first seen,people', 'Bath,1086,1200', 'Wells,1290,1500']));
  assert.ok(Object.hasOwn(g.dated, 'first seen')); assert.ok(!Object.hasOwn(g.dated, 'people'));
  const d = await guess(csv(['name,date,first seen', 'Bath,1086,1086']));
  assert.equal(d.mapping.date, 'date'); assert.deepEqual(Object.keys(d.dated), []);
  const r = await read(csv(['name,first seen', 'Bath,1086', 'Wells,c. 1290']), { columns: { name: 'name', 'first seen': 'date' } });
  assert.deepEqual(r.places[0].attestations[0].timespans, [{ startEarliest: '1086', endLatest: '1086', sourceLabel: '1086' }]);
  assert.deepEqual(r.places[1].attestations[0].timespans, [{ sourceLabel: 'c. 1290' }], 'words stay words');
});
test('M24: what WHG would still need is named only while no column gives it', () => {
  assert.deepEqual(P.whgMissing({ a: 'name' }), ['a date', 'a kind of place']);
  assert.deepEqual(P.whgMissing({ a: 'start', b: 'type' }), []);
  assert.match(P.PLAIN_COLUMNS.whg(['a date']), /needs a date for every place, and no column gives one/);
});

// ---- M5, M25 -------------------------------------------------------------------------------------
test('M5: a county is a region to offer; a country alone is not', () => {
  const country = (h) => h === 'country';
  assert.deepEqual(P.regionColumns({ place: 'name', county: 'within', country: 'within' }, country), ['county']);
  assert.deepEqual(P.regionColumns({ place: 'name', country: 'within' }, country), []);
});
test('M5: the regions kept and not used are said so in plain words, with where to change it', () => {
  assert.match(PLAIN_REPORT['generic-within-no-base'], /go back to your columns and say yes/);
  assert.doesNotMatch(PLAIN_REPORT['generic-within-no-base'], /--base|web address/);
});
test('M25: the choices are the common few first, every key once, and the reasons are in plain words', () => {
  const keys = ['name', 'note', 'skip', 'latitude', 'gridref', 'license'], g = P.choiceGroups(keys);
  assert.deepEqual(g.map(([h]) => h), ['Common', 'More']);
  assert.deepEqual(g.flatMap(([, ks]) => ks.map(([k]) => k)).sort(), [...keys].sort());
  assert.equal(new Map(g[0][1]).get('note'), 'Keep as it is');
  assert.equal(P.plainReason('the heading is not one these tools recognise; kept as a note'), 'kept with the place, unchanged');
});
test('a matching kept with how its table is read gives back both; one that is only a mapping stays one', () => {
  const kept = { columns: { Dorf: 'name' }, reading: { headingRow: 2 } };
  assert.ok(isMatchingEnvelope(kept)); assert.deepEqual(splitMatching(kept), { columns: { Dorf: 'name' }, clusters: undefined, reading: { headingRow: 2 } });
  assert.deepEqual(splitMatching({ columns: 'name', reading: 'note' }).columns, { columns: 'name', reading: 'note' });
});
test('the new kinds of the report have their words', () => {
  for (const k of ['generic-decimal-comma', 'generic-no-location-read', 'generic-heading-row', 'generic-heading-row-doubt', 'flat-own-columns']) assert.ok(LOSS_TEXT[k], k);
});

// ---- M23 -----------------------------------------------------------------------------------------
const table = (t) => Papa.parse(t.replace(/^\uFEFF/, ''), { skipEmptyLines: true }).data;
test('M23: the spreadsheet gives the user\'s own columns first, their headings and cells as they were, in their order, then what was added', async () => {
  const f = csv(['Ref,Folio,Site name,notes,latitude', 'z9,12r,Wells,"dry, mostly",x', 'a1,3v,Bath,,y']);
  const columns = { Ref: 'id', Folio: 'note', 'Site name': 'name', notes: 'note', latitude: 'note' };
  const base = 'https://example.org/p/', made = await go([f], 'convert', 'plato-json', { columns, base });
  const doc = textFile(outText(made), 'places.json');
  const own = await go([doc], 'convert', 'table-flat', { ownTable: { files: [f], columns } });
  const [head, ...rows] = table(outText(own));
  assert.deepEqual(head.slice(0, 7), ['Ref', 'Folio', 'Site name', 'notes', 'latitude', 'matched to', 'match link']);
  assert.ok(head.includes('latitude (from PLATO tools)'), 'the added latitude is told apart from the user\'s');
  assert.equal(new Set(head).size, head.length);
  assert.deepEqual(rows.map((r) => r.slice(0, 5)), [['z9', '12r', 'Wells', 'dry, mostly', 'x'], ['a1', '3v', 'Bath', '', 'y']]);
  assert.ok(own.report.items.some((i) => i.kind === 'flat-own-columns'));
  // Without the table, or with one whose rows these places are not, the columns are the tools' own.
  const plain = table(outText(await go([doc], 'convert', 'table-flat')));
  const other = table(outText(await go([doc], 'convert', 'table-flat', { ownTable: { files: [csv(['Ref,Site name', 'q,York'])], columns: { Ref: 'id', 'Site name': 'name' } } })));
  assert.equal(plain[0][0], 'place_id'); assert.deepEqual(other[0], plain[0]);
});
test('M23: rows numbered by the tools are joined by their numbers, and no made-up number is put among the user\'s columns', async () => {
  const f = csv(['Site name', 'Wells', 'Bath']), g = await G.mappingOf(await detect([f]));
  const columns = { ...g.mapping, '(row number)': 'id' };
  assert.ok(Object.values(columns).includes('id'));
  const own = await G.ownTable({ files: [f], columns });
  assert.deepEqual(own.headings, ['Site name']); assert.deepEqual([...own.rows], [['row-1', ['Wells']], ['row-2', ['Bath']]]);
  assert.equal(await G.ownTable({ files: [f], columns: g.mapping }), null, 'no ids: nothing joins them');
});

// ---- After review (22 December 2026) ---------------------------------------------------------------
test('H1: a row of data under a lone first cell is never taken for the headings, whatever words it has', async () => {
  // A list of names, then rows with a kind: "town" is a heading elsewhere, and here a value.
  for (const rows of [['My places,', 'Whalley,town', 'Clitheroe,town', 'Bath,city'], ['Orte,', 'Whalley,Stadt', 'Bath,Dorf'], ['Survey,,', 'Alpha,x,to', 'Beta,q,from']]) {
    const r = headingRow(rows.map((x) => x.split(',')));
    assert.equal(r.at, 0, rows[1]);
    assert.deepEqual(r.above, []);
  }
  const lost = await read(csv(['My places,', 'Whalley,town', 'Clitheroe,village', 'Bath,city']));
  assert.ok(labels(lost).includes('Whalley'), 'the first place is kept');
  // Two known words with rows of the same kind under them are asked about; an unmistakable heading is taken.
  assert.deepEqual(headingRow([['Survey', ''], ['Place', 'County'], ['Bath', 'Somerset']]), { at: 0, seems: 1, above: [] });
  assert.equal(headingRow([['Survey', ''], ['Place name', 'County'], ['Bath', 'Somerset']]).at, 1);
  assert.equal(headingRow([['Survey', '', ''], ['Place', 'County', 'Folio'], ['Bath', 'Somerset', '3']]).at, 1);
  // A word that comes again under itself is a value.
  assert.deepEqual(headingRow([['Survey', ''], ['Bath', 'town'], ['Wells', 'town']]), { at: 0, seems: undefined, above: [] });
});
const flatOf = async (doc, ownTable) => table(outText(await go([doc], 'convert', 'table-flat', { ownTable })));
const datasetOf = async (f, options) => textFile(outText(await go([f], 'convert', 'plato-json', { base: 'https://example.org/p/', ...options })), 'places.json');
test('H2: a table read otherwise than the dataset was never gives a place another row\'s cells', async () => {
  const f = csv(['name,folio', 'Bath,1', 'Wells,2']), columns = { name: 'name', folio: 'note', '(row number)': 'id' };
  const doc = await datasetOf(f, { columns });
  assert.equal((await flatOf(doc, { files: [f], columns }))[0][0], 'name', 'the control: the same reading joins');
  // The rows in another order (or a heading row found that was not before): row-1 is another place.
  const moved = csv(['name,folio', 'Wells,2', 'Bath,1']);
  assert.equal((await flatOf(doc, { files: [moved], columns }))[0][0], 'place_id');
  // A matching that does not name the table's columns, or names one it has not, joins nothing.
  assert.equal(await G.ownTable({ files: [f], columns: { name: 'name', '(row number)': 'id' } }), null);
  assert.equal(await G.ownTable({ files: [f], columns: { ...columns, Title: 'note' } }), null);
  assert.equal(await G.ownTable({ files: [f], columns: undefined }), null);
  // A sheet that starts at another row, as a project from before this version has it: the title was the heading.
  const titled = csv(['My survey,', 'name,folio', 'Bath,1', 'Wells,2']);
  assert.equal(await G.ownTable({ files: [titled], columns: { 'My survey': 'name', 'column 2': 'note', '(row number)': 'id' } }), null);
});
test('H3: a place whose row has no id keeps its own cells', async () => {
  const f = csv(['ref,name,folio,kind,lat,lon', 'a,Bath,1,city,51.3,-2.3', ',Wells,2,see,51.2,-2.6']);
  const columns = { ref: 'id', name: 'name', folio: 'note', kind: 'type', lat: 'latitude', lon: 'longitude' };
  const [head, ...rows] = await flatOf(await datasetOf(f, { columns }), { files: [f], columns });
  assert.deepEqual(head.slice(0, 6), ['ref', 'name', 'folio', 'kind', 'lat', 'lon']);
  assert.deepEqual(rows.map((r) => r.slice(0, 6)), [['a', 'Bath', '1', 'city', '51.3', '-2.3'], ['', 'Wells', '2', 'see', '51.2', '-2.6']]);
});
test('M1: three digits after a comma may be thousands: metres never become degrees, and x and y are never guessed with a comma', async () => {
  const metres = await guess(csv(['name;latitude;longitude', 'Bath;147,300;375,000', 'Wells;1,500;2,400']));
  assert.equal(metres.mapping.latitude, 'note'); assert.equal(metres.mapping.longitude, 'note');
  assert.match(metres.reasons.latitude, /thousands/);
  // 147.3 is no latitude, so its comma is no decimal one.
  assert.match((await guess(csv(['name;latitude;longitude', 'Bath;147,300;375,000']))).reasons.latitude, /too large to be degrees/);
  // Another value shows what the comma is: then those of three digits are read with it.
  const r = await read(csv(['name;latitude;longitude', 'Bath;51,381;-2,359', 'Wells;51,2;-2,64']));
  assert.deepEqual(r.places.map(point), [[-2.359, 51.381], [-2.64, 51.2]]);
  assert.deepEqual({ ...(await guess(csv(['name;x;y', 'Bath;-2,3590;51,3811']))).mapping }, { name: 'name', x: 'note', y: 'note' });
  // Among numbers with a point, 1,500 is a thousand and a half, never 1.5.
  const mixed = await read(csv(['name;lat;lon', 'Bath;51.3;-2.3', 'Wells;1,500;-2.6']));
  assert.equal(point(mixed.places[1]), undefined); assert.ok(mixed.of('generic-coordinate-not-number'));
  // The user's own word for the column is taken, and warned of.
  const said = await read(csv(['name;a;b', 'Bath;51,381;-2,359']), { columns: { name: 'name', a: 'latitude', b: 'longitude' } });
  assert.deepEqual(point(said.places[0]), [-2.359, 51.381]); assert.equal(said.of('generic-comma-three-digits').severity, 'warning');
});
test('M2: a latitude and longitude kept as notes are warned of, by name, and the summary does not say "No problems found"', async () => {
  const f = csv(['name,latitude,longitude', 'Bath,164500,375000', 'Wells,145000,354000']), r = await read(f);
  assert.equal(r.of('generic-coordinates-kept').severity, 'warning');
  assert.match(r.of('generic-coordinates-kept').examples.join(), /latitude.*164500/);
  const s = summary(r.report, 'check');
  assert.equal(s.warn, true); assert.doesNotMatch(s.problems, /No problems found/);
  assert.deepEqual(Object.keys((await guess(f)).demoted), ['latitude', 'longitude']);
  const dir = mkdtempSync(join(tmpdir(), 'plato-tools-kept-'));
  try {
    writeFileSync(join(dir, 'm.csv'), 'name,latitude,longitude\nBath,164500,375000\n');
    const out = spawnSync(process.execPath, ['bin/plato-tools.mjs', 'check', join(dir, 'm.csv')], { encoding: 'utf8' }).stdout;
    assert.match(out, /look like coordinates/); assert.doesNotMatch(out, /No problems found/, 'the command line says it too');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  // The page gives every mapping back: the same is said.
  assert.ok((await read(f, { columns: { name: 'name', latitude: 'note', longitude: 'note' } })).of('generic-coordinates-kept'));
  // Not where they were read, nor of a width.
  assert.equal((await read(csv(['name,latitude,longitude', 'Bath,51.3,-2.3']))).of('generic-coordinates-kept'), undefined);
  assert.equal((await read(csv(['Ort;Breite', 'Bath;12']))).of('generic-coordinates-kept'), undefined);
});
test('L2: a heading, and a cell that begins with a sign and is no number, are not run as formulas', async () => {
  const f = csv(['ref,name,=cmd()', 'a,Bath,-2+3', 'b,Wells,-2.5']), columns = { ref: 'id', name: 'name', '=cmd()': 'note' };
  const [head, ...rows] = await flatOf(await datasetOf(f, { columns }), { files: [f], columns });
  assert.equal(head[2], "'=cmd()"); assert.deepEqual(rows.map((r) => r[2]), ["'-2+3", '-2.5']);
});
test('L1: numbers that run on by one, or under "No", are not offered as dates', async () => {
  const g = await guess(csv(['name,lot,No,seen', 'a,1500,1604,1212', 'b,1501,1610,1259', 'c,1502,1622,1301']));
  assert.deepEqual(Object.keys(g.dated), ['seen']);
});
test('L3: a column whose heading cannot be read back from the notes is written once', async () => {
  const f = csv(['ref,name,"=HYPERLINK(""x"")"', 'a,Bath,see it', 'b,Wells,and this']), columns = { ref: 'id', name: 'name', '=HYPERLINK("x")': 'note' };
  const [head, ...rows] = await flatOf(await datasetOf(f, { columns }), { files: [f], columns });
  assert.equal(rows[0].filter((c) => c.includes('see it')).length, 1); assert.equal(rows[0][2], 'see it');
  assert.ok(!head.includes('notes'), 'nothing else is in the notes');
});
test('L5: a matching saved with its sheet and heading row is read with both by the command line, and with neither where it is for another kind of file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plato-tools-reading-'));
  try {
    const wb = XLSX.utils.book_new();
    for (const [n, rows] of [['A', [['Place', 'County'], ['Bath', 'Somerset']]], ['B', [['Survey', ''], ['Dorf', 'Blatt'], ['Whalley', '1'], ['Mitton', '2']]]]) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n);
    writeFileSync(join(dir, 'mine.xlsx'), XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
    writeFileSync(join(dir, 'mine.csv'), 'Dorf,Blatt\nWhalley,1\n');
    const cli = (reading, f) => { writeFileSync(join(dir, 'c.json'), JSON.stringify({ columns: { Dorf: 'name', Blatt: 'note' }, reading })); return spawnSync(process.execPath, ['bin/plato-tools.mjs', 'preview', '--json', '--columns', join(dir, 'c.json'), join(dir, f)], { encoding: 'utf8' }); };
    const both = cli({ sheet: 'B', headingRow: 2 }, 'mine.xlsx');
    assert.match(both.stdout, /first 2 of 2 records;/, both.stderr); assert.match(both.stdout, /Whalley/); assert.doesNotMatch(both.stdout, /generic-mapping-missing-column/);
    assert.match(cli({ sheet: 'B' }, 'mine.csv').stdout, /first 1 of 1 record;/, 'a sheet says nothing of a CSV');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a cell the flat table guards against being run as a formula is read back as it was, in a heading and a row, and no other apostrophe is touched', async () => {
  const columns = { ref: 'id', name: 'name', seen: 'date', '=sum': 'note' };
  const f = csv(['ref,name,seen,=sum', "a,'s-Hertogenbosch,-0044-03-15,-2+3", "b,Bath,1200,'tis"]);
  const written = outText(await go([await datasetOf(f, { columns })], 'convert', 'table-flat', { ownTable: { files: [f], columns } }));
  assert.match(written, /'-0044-03-15/); assert.match(written, /'-2\+3/); assert.match(written, /'=sum/);
  const again = await G.columnsOf(await detect([textFile(written, 'again.csv')]));
  assert.deepEqual(again.headers.slice(0, 4), ['ref', 'name', 'seen', '=sum']);
  assert.deepEqual(again.sample.map((r) => [r.name, r.seen, r['=sum']]), [["'s-Hertogenbosch", '-0044-03-15', '-2+3'], ['Bath', '1200', "'tis"]]);
  const r = await read(textFile(written, 'again.csv'), { columns: { ...Object.fromEntries(again.headers.map((h) => [h, 'skip'])), ...columns } });
  assert.deepEqual(r.places[0].attestations[0].timespans, (await read(f, { columns })).places[0].attestations[0].timespans);
});
