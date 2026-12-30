// plato-tools dates: Chronos on the command line (src/engine/chronos/, chronos/js/). A column of dates in a table, read into days
// beside the source's own words; one date; or lines of JSON, for a program to ask many. Nothing is sent anywhere.
import { parseArgs } from 'node:util';
import { basename, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { openFiles, writeWhole, isSystemError } from './host.js';

export const DATES_HELP = `  plato-tools dates --column NAME [--out DIR] [--several leave|all] [--place ID] [--home ID]
                    [--year-begins ID] [--place-column NAME] [--year-begins-column NAME]
                    [--year-given-column NAME] [--sheet NAME] [--heading-row N] [--keep-plain]
                    [--overwrite] TABLE
                                            read a column of dates written as historical sources
                                            write them (Chronos): NAME-dates.csv is the table
                                            with the earliest and latest day of each added, in
                                            ISO 8601, beside the source's words. A date that fits
                                            several readings is left for you to settle, or, with
                                            --several all, covered from the first to the last.
                                            Exit 1 if any row is left without a day. With
                                            --keep-plain, years (1212, 1212-1259) and ISO dates
                                            are taken as they stand, as "Read my table" does on
                                            the page: "convert NAME-dates.csv" then gives what
                                            the page gives where nothing was chosen by hand.
  plato-tools dates --read WORDS [--place ID] [--home ID] [--year-begins ID] [--json]
                                            read one date
  plato-tools dates --json-lines            read a question on each line of standard input,
                                            {"text": …, "options": {…}}, and write its answer
  plato-tools dates --list places|years     the names that --place, --home and --year-begins take
`;
const OPTIONS = {
  column: { type: 'string' }, out: { type: 'string', default: '.' }, overwrite: { type: 'boolean', default: false }, several: { type: 'string', default: 'leave' },
  place: { type: 'string' }, home: { type: 'string' }, 'year-begins': { type: 'string' },
  'place-column': { type: 'string' }, 'year-begins-column': { type: 'string' }, 'year-given-column': { type: 'string' },
  'keep-plain': { type: 'boolean', default: false }, sheet: { type: 'string' }, 'heading-row': { type: 'string' }, read: { type: 'string' }, json: { type: 'boolean', default: false }, 'json-lines': { type: 'boolean', default: false }, list: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false },
};

export async function datesCommand(argv, usage) {
  let parsed;
  try { parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }); } catch (e) { return usage(e.message); }
  const { values: o, positionals: files } = parsed;
  if (o.help) { process.stdout.write(`Usage:\n${DATES_HELP}`); return 0; }
  const chronos = await import('../../chronos/js/chronos.mjs');
  await chronos.load();
  const places = chronos.places(), yearStyles = chronos.yearStyles();
  if (o.list !== undefined) {
    const list = { places, years: yearStyles }[o.list];
    if (!list) return usage('--list takes places or years.');
    process.stdout.write(list.map((x) => `${x.id}\t${x.name}\n`).join(''));
    return 0;
  }
  const given = {};
  for (const [flag, name, list] of [['place', 'place', places], ['home', 'home', places], ['year-begins', 'year_begins', yearStyles]]) {
    if (o[flag] === undefined) continue;
    if (!list.some((x) => x.id === o[flag])) return usage(`--${flag} ${o[flag]} is not one that Chronos knows; "plato-tools dates --list ${name === 'year_begins' ? 'years' : 'places'}" gives them.`);
    given[name] = o[flag];
  }
  if ([o.read !== undefined, o['json-lines'], files.length > 0].filter(Boolean).length !== 1) return usage('dates takes one table with --column, or --read, or --json-lines.');
  if (o['json-lines']) return jsonLines(chronos, given, usage);
  if (o.read !== undefined) return readOne(chronos, o, given);
  if (files.length !== 1) return usage(`dates takes one table; ${files.length} were given.`);
  if (o.column === undefined) return usage('dates needs --column, the column that holds the dates.');
  if (!['leave', 'all'].includes(o.several)) return usage('--several takes leave or all.');
  if (o['heading-row'] !== undefined && !/^[1-9]\d{0,5}$/.test(o['heading-row'])) return usage(`--heading-row ${o['heading-row']} is not the number of a row; the first is 1.`);

  const { readColumn, table, tally } = await import('../engine/chronos/column.js');
  const { openDates, asCsv, savedName, plainDate } = await import('../engine/chronos/file.js');
  let opened;
  try { opened = await openDates((await openFiles([files[0]]))[0], { sheet: o.sheet, headingRow: o['heading-row'] && Number(o['heading-row']) }); }
  catch (e) { if (e?.name !== 'DataError' && !isSystemError(e)) throw e; return usage(`${files[0]}: ${e.message}`); }
  const { headers, rows, notes } = opened, from = {};
  for (const [name, h] of [['place', o['place-column']], ['year_begins', o['year-begins-column']], ['year_given', o['year-given-column']]]) if (h !== undefined) from[name] = h;
  for (const h of [o.column, ...Object.values(from)]) if (!headers.includes(h)) return usage(`there is no column "${h}"; the columns are ${headers.map((x) => `"${x}"`).join(', ')}.`);
  const out = join(o.out, savedName(basename(files[0])));
  if (existsSync(out) && !o.overwrite) return usage(`${out} is already there; give --overwrite to replace it.`);
  if (resolve(out) === resolve(files[0])) return usage(`${out} is the table itself.`);
  const result = await readColumn(rows, { column: o.column, read: chronos.read, given, from, places, yearStyles, ...(o['keep-plain'] ? { plain: plainDate } : {}) });
  const choices = new Map(o.several === 'all' ? [...result.questions.values()].filter((q) => q.readings.length > 1).map((q) => [q.key, 'all']) : []);
  const n = tally(result, choices);
  await writeWhole(out, asCsv(table(headers, rows, result, choices, chronos.version())), { overwrite: o.overwrite });
  for (const note of notes) process.stderr.write(`plato-tools: ${note}\n`);
  process.stderr.write(`plato-tools: ${n.rows} rows: ${n.read} read, ${n.toChoose} to be chosen, ${n.refused} not read, ${n.empty} empty. Written to ${out}\n`);
  return n.toChoose || n.refused ? 1 : 0;
}

async function readOne(chronos, o, given) {
  const { bounds } = await import('../engine/chronos/column.js');
  const answer = chronos.read(o.read, given);
  if (o.json) process.stdout.write(JSON.stringify(answer, null, 2) + '\n');
  else if (answer.refusal || !answer.readings.length) process.stdout.write(`Not read: ${answer.refusal ?? 'no meaning was found for these words.'}\n`);
  else for (const r of answer.readings) { const b = bounds(r); process.stdout.write(`${b.earliest === b.latest ? b.earliest : `${b.earliest} to ${b.latest}`}\t${r.written}\t${r.status}\n`); }
  return answer.readings.length ? 0 : 1;
}

async function jsonLines(chronos, given, usage) {
  let at = 0;
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    at++;
    if (!line.trim()) continue;
    let q;
    try { q = JSON.parse(line); } catch (e) { return usage(`line ${at} is not JSON: ${e.message}`); }
    if (typeof q?.text !== 'string') return usage(`line ${at} has no "text".`);
    // As a caller's own error is told: in the answer, so that one bad question does not lose the rest.
    let answer;
    try { answer = chronos.read(q.text, { ...given, ...q.options }); } catch (e) { answer = { error: e.message }; }
    if (!process.stdout.write(JSON.stringify(answer) + '\n')) await new Promise((r) => process.stdout.once('drain', r));
  }
  return 0;
}
