// A table's years and ids as spreadsheets and other programs write them: a start after its end is said,
// a year written 1300.0 is the year, and an id shown as 007 but stored as the number 7 is said. Every
// test that asserts an absence asserts, in the same test, a presence it could have missed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/engine/input.js';
import { Report, LOSS_TEXT } from '../src/engine/report.js';
import { genericSource } from '../src/engine/hermes/generic.js';
import { GENERIC_KINDS } from '../src/engine/hermes/columns.js';
import { textFile } from './engine.js';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { workbookBytes, numberCell } from './workbooks.js';

async function readAll(file, options = {}) {
  const input = await detect([file]);
  const rep = new Report();
  const records = [];
  for await (const ev of genericSource(input, rep, options)) if (ev.type === 'record') records.push(ev.value);
  const { items } = rep.toJSON();
  return { records, of: (k) => items.find((i) => i.kind === k) };
}
const years = (...rows) => textFile(`id,name,start,end\n${rows.map((r, i) => `p${i},P${i},${r}`).join('\n')}\n`, 'x.csv');
const spans = (r) => r.records.map((x) => x.attestations[0].timespans?.[0]);

test('a start after the end is carried as written, and said', async () => {
  const r = await readAll(years('1300,1200', '1200,1300', '-0100,-0500', '-0500,-0100', '1300-06,1300-05-01', '1300-06,1300', '1300,1300'));
  assert.deepEqual(spans(r)[0], { startEarliest: '1300', endLatest: '1200' });
  const m = r.of('generic-dates-reversed');
  assert.equal(m.count, 3);
  assert.deepEqual(m.examples, ['row 2: from 1300 to 1200', 'row 4: from -0100 to -0500', 'row 6: from 1300-06 to 1300-05-01']);
  assert.equal(GENERIC_KINDS['generic-dates-reversed'], 'warning');
  assert.ok(LOSS_TEXT['generic-dates-reversed']);
});

test('a year written with .0, as programs write a column of numbers with a gap in it, is that year', async () => {
  const r = await readAll(years('1300.0,1400.0', '-500.0,', '921.00,', '1300.5,1400'));
  assert.deepEqual(spans(r), [{ startEarliest: '1300', endLatest: '1400' }, { startEarliest: '-0500' }, { startEarliest: '0921' }, { endLatest: '1400' }]);
  assert.deepEqual(r.of('generic-date-invalid').examples, ['row 5, start: 1300.5'], 'control: a number that is no whole year is still reported');
});

/** An ODS file with the text of its cells as a spreadsheet program saves it (007): SheetJS's writer gives the number's (7). */
function odsShowing(bytes, from, to) {
  const z = unzipSync(bytes), xml = strFromU8(z['content.xml']);
  assert.ok(xml.includes(from), 'the cell to change is there');
  return zipSync({ ...z, 'content.xml': strToU8(xml.replace(from, to)) });
}
test('an id the workbook shows as 007 and stores as 7 is said, with the cell; its address is unchanged', async () => {
  const sheets = [['Places', [['id', 'name', 'height'], [numberCell(7, '000'), 'Oxford', numberCell(3, '000')], ['008', 'Bath', 1], [9, 'Wells', 1], [numberCell(1234, '#,##0'), 'Ely', 1], [numberCell(10, '0.00'), 'York', 1]]]];
  const files = { 'ids.xlsx': workbookBytes(sheets), 'ids.ods': odsShowing(workbookBytes(sheets, { type: 'ods' }), '<text:p>7</text:p>', '<text:p>007</text:p>') };
  for (const [name, bytes] of Object.entries(files)) {
    const r = await readAll(new File([bytes], name), { base: 'https://example.org/' });
    assert.deepEqual(r.records.map((x) => x['@id']), ['7', '008', '9', '1234', '10'].map((i) => `https://example.org/place/${i}`), name);
    const m = r.of('generic-id-shown-otherwise');
    assert.equal(m?.count, 1, name);
    assert.deepEqual(m.examples, ['row 2, cell A2: shown as 007, read as 7'], name);
  }
  assert.equal(GENERIC_KINDS['generic-id-shown-otherwise'], 'warning');
  assert.ok(LOSS_TEXT['generic-id-shown-otherwise']);
});
