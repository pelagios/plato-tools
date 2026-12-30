// Chronos over a table: one column of dates, as the source writes them, read into the earliest and latest day of each.
// The table comes back as it was, with columns added after its own. Used by the page (src/chronos/table.js) and by the
// command line (plato-tools dates).
//
// Nothing is settled that the words do not settle. A date with several readings is left without days until a person
// chooses one of them, or says that all of them are to be covered; a date that cannot be read keeps the reason. What the
// words are read with (the place, the first day of the year…) can be said for the whole table, or taken from a column for
// each row; a value there that is not understood stops that row, and is never passed over.
//
// The days are written as PLATO and Linked Places Format have them, in ISO 8601: the Gregorian calendar carried back, and
// a year 0 for 1 BC. A whole year or month of the source's calendar is written as that year or month (1212, 1215-06), not
// as days that would begin a week into it.

/** What a column's words can be read with (chronos.mjs, read), and which of them a column of the table can give. */
export const OPTIONS = ['place', 'home', 'year_begins', 'year_given', 'fair', 'law_term'];

/** The columns added, in order. `earliest` and `latest` are names that Hermes takes as they are (hermes/columns.js). */
export const ADDED = ['earliest', 'latest', 'date_as_written', 'date_in_full', 'date_calendar', 'date_status', 'date_readings', 'date_explanation', 'date_assumptions', 'date_problem', 'chronos_version'];

const YMD = /^(-?\d{4,})-(\d{2})-(\d{2})$/;
const LAST = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (calendar, y) => (calendar === 'gregorian' ? y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) : y % 4 === 0);
const lastDay = (calendar, y, m) => (m === 2 ? (leap(calendar, y) ? 29 : 28) : LAST[m - 1]);

/**
 * A reading's bounds in ISO 8601: { earliest, latest }. Where it runs from 1 January to 31 December of its own calendar the
 * years stand for it, and where it runs from the first of a month to the last of one, the months; else its Gregorian days.
 */
export function bounds(r) {
  const a = YMD.exec(r.date_from), b = YMD.exec(r.date_to), end = r.calendar_to ?? r.calendar;
  if (a && b && a[3] === '01' && r.calendar !== 'swedish' && end !== 'swedish') {
    if (a[2] === '01' && b[2] === '12' && b[3] === '31') return { earliest: a[1], latest: b[1] };
    if (Number(b[3]) === lastDay(end, Number(b[1]), Number(b[2]))) return { earliest: `${a[1]}-${a[2]}`, latest: `${b[1]}-${b[2]}` };
  }
  return { earliest: r.iso_from, latest: r.iso_to };
}

/** All of several readings covered: from the first day any allows to the last. */
export function covering(readings) {
  const first = readings.reduce((x, r) => (r.jdn_from < x.jdn_from ? r : x)), last = readings.reduce((x, r) => (r.jdn_to > x.jdn_to ? r : x));
  return { earliest: bounds(first).earliest, latest: bounds(last).latest };
}

const YES = new Set(['yes', 'y', 'true', '1']), NO = new Set(['no', 'n', 'false', '0', '']);
/** A way of beginning the year by its name, with or without the "on" that the page leaves out. */
const begun = (s) => fold(s).replace(/^on (the )?/, '');
const fold = (s) => s.normalize('NFKC').trim().toLowerCase();

/** What a row is read with: { options } or { problem }. `given` holds for the table; `from` names the column that gives an option row by row, an empty cell there leaving the table's. */
export function rowOptions(row, { given = {}, from = {}, places = [], yearStyles = [] }) {
  const options = { ...given };
  for (const name of OPTIONS) {
    if (from[name] === undefined) continue;
    const text = String(row[from[name]] ?? '').trim(), said = `“${text}”, in the column “${from[name]}”,`;
    if (!text) continue;
    if (name === 'place' || name === 'home') {
      const found = places.find((p) => fold(p.id) === fold(text) || fold(p.name) === fold(text));
      if (!found) return { problem: `${said} is not a place that Chronos knows.` };
      options[name] = found.id;
    } else if (name === 'year_begins') {
      const found = yearStyles.find((s) => fold(s.id) === fold(text) || begun(s.name) === begun(text));
      if (!found) return { problem: `${said} is not a way of beginning the year that Chronos knows.` };
      options[name] = found.id;
    } else if (name === 'year_given') {
      if (!/^\d{1,4}$/.test(text) || Number(text) < 1) return { problem: `${said} is not a year in figures.` };
      options[name] = Number(text);
    } else if (YES.has(fold(text))) options[name] = true;
    else if (NO.has(fold(text))) options[name] = false;
    else return { problem: `${said} is neither yes nor no.` };
  }
  return { options };
}

/** The questions a table asks: each wording once for each way it is read, so that a choice made is made for every row that asks the same. */
export const questionKey = (text, options) => JSON.stringify([text, ...OPTIONS.map((o) => options[o] ?? null)]);

/**
 * Read a column. `rows` are objects by heading. `read` is Chronos's. Gives { items, questions }: an item for each row,
 * { text, key } or { text: '' } for an empty cell or { text, problem }; and the questions by key, { key, text, options, readings,
 * refusal, rows (how many) }. `plain`, where given, is asked first: { startEarliest, endLatest } of a date that a computer reads as
 * it stands (a year, two years, an ISO date: hermes/columns.js, yearsOf), whose item is then { text, kept } and which Chronos is not asked. Every `pause` rows it awaits `breathe`, and stops when that gives false.
 */
export async function readColumn(rows, { column, read, given, from, places, yearStyles, plain, breathe, pause = 100 }) {
  const items = [], questions = new Map();
  for await (const row of rows) {
    const text = String(row[column] ?? '').trim().replace(/\s+/g, ' ');
    const kept = text && plain?.(text);
    if (!text) items.push({ text: '' });
    else if (kept?.startEarliest !== undefined) items.push({ text, kept: { earliest: kept.startEarliest, latest: kept.endLatest } });
    else {
      const { options, problem } = rowOptions(row, { given, from, places, yearStyles });
      if (problem) items.push({ text, problem });
      else {
        const key = questionKey(text, options);
        let q = questions.get(key);
        if (!q) {
          const { readings, refusal } = read(text, options);
          q = { key, text, options, readings, refusal: refusal ?? (readings.length ? null : 'No meaning was found for these words.'), rows: 0 };
          questions.set(key, q);
        }
        q.rows++; items.push({ text, key });
      }
    }
    if (breathe && items.length % pause === 0 && (await breathe(items.length)) === false) return null;
  }
  return { items, questions };
}

/** Whether a question waits for a person: more than one reading, and none chosen. `choices` is a Map of a question's key to a reading's index, or 'all'. */
export const undecided = (q, choices) => !q.refusal && q.readings.length > 1 && !choices.has(q.key);

/** How the table stands: { rows, empty, read, toChoose, refused }, in rows; and the questions still to choose. */
export function tally({ items, questions }, choices = new Map()) {
  const n = { rows: items.length, empty: 0, read: 0, toChoose: 0, refused: 0, questions: 0 };
  for (const it of items) {
    if (!it.text) n.empty++;
    else if (it.kept) n.read++;
    else if (it.problem || questions.get(it.key).refusal) n.refused++;
    else if (undecided(questions.get(it.key), choices)) n.toChoose++;
    else n.read++;
  }
  for (const q of questions.values()) if (undecided(q, choices)) n.questions++;
  return n;
}

const CALENDARS = { julian: 'Julian', gregorian: 'Gregorian', swedish: 'Swedish' };
const calendarOf = (r) => { const a = CALENDARS[r.calendar] ?? r.calendar, b = CALENDARS[r.calendar_to] ?? r.calendar_to; return !b || a === b ? a : `${a}, then ${b}`; };
const WORST = ['verified', 'approximate', 'disputed', 'unverified'];
const uniq = (xs) => [...new Set(xs)];

/** What is written for one row, by the names of ADDED. */
export function added(item, questions, choices, version) {
  const out = Object.fromEntries(ADDED.map((k) => [k, '']));
  if (!item.text) return out;
  out.date_as_written = item.text; out.chronos_version = version;
  if (item.kept) return { ...out, ...item.kept, date_status: 'as it stands', date_explanation: 'A year or ISO date, taken as it stands.' };
  const q = item.key && questions.get(item.key), refusal = item.problem ?? q.refusal;
  if (refusal) return { ...out, date_status: 'not read', date_readings: '0', date_problem: refusal };
  out.date_readings = String(q.readings.length);
  if (undecided(q, choices)) return { ...out, date_status: 'to be chosen', date_problem: `These words fit ${q.readings.length} readings, and none has been chosen: ${q.readings.map((r) => r.written).join('; ')}.` };
  const choice = q.readings.length === 1 ? 0 : choices.get(q.key);
  if (choice === 'all') {
    return { ...out, ...covering(q.readings), date_in_full: q.readings.map((r) => r.written).join('; or '), date_calendar: uniq(q.readings.map(calendarOf)).join('; '),
      date_status: q.readings.map((r) => r.status).reduce((a, b) => (WORST.indexOf(b) > WORST.indexOf(a) ? b : a)), date_explanation: 'From the first day of any reading to the last, as chosen by the person who read the table.', date_assumptions: '' };
  }
  const r = q.readings[choice];
  if (!r) throw new Error(`there is no reading ${choice} of “${q.text}”`);
  const chosen = q.readings.length > 1 ? [`Reading ${choice + 1} of ${q.readings.length}, chosen by the person who read the table.`] : [];
  return { ...out, ...bounds(r), date_in_full: r.written, date_calendar: calendarOf(r), date_status: r.status, date_explanation: [...chosen, r.explanation].filter(Boolean).join(' '), date_assumptions: (r.assumptions ?? []).join(' | ') };
}

/** The added columns' headings for a table with `headers` of its own: a name that it has already is given a number, never written over. */
export function headingsFor(headers) {
  const taken = new Set(headers.map(fold));
  return ADDED.map((name) => { let n = name, i = 2; while (taken.has(fold(n))) n = `${name}_${i++}`; taken.add(fold(n)); return n; });
}

/** The table with its columns added: { fields, data }, for a CSV writer. `rows` as readColumn had them, in the same order. */
export function table(headers, rows, result, choices, version) {
  if (rows.length !== result.items.length) throw new Error(`${rows.length} rows, and ${result.items.length} read`);
  return { fields: [...headers, ...headingsFor(headers)], data: rows.map((row, i) => { const a = added(result.items[i], result.questions, choices, version); return [...headers.map((h) => row[h] ?? ''), ...ADDED.map((k) => a[k])]; }) };
}

/** The column most like one of dates: by its heading, else the one whose first values Chronos reads most of (at least half); or null. */
export function likelyColumn(headers, sample, read) {
  const named = headers.find((h) => /^(date|dates|dating|datum|date[ _]?(as[ _]?written|in[ _]?source|text)|when)$/i.test(h.trim()));
  if (named !== undefined) return named;
  let best = null, most = 0.5;
  for (const h of headers) {
    const values = sample.map((r) => String(r[h] ?? '').trim()).filter(Boolean).slice(0, 12);
    if (values.length < 1) continue;
    const share = values.filter((v) => /\D/.test(v) && read(v, {}).readings.length).length / values.length;
    if (share >= most && (share > most || best === null)) { best = h; most = share; }
  }
  return best;
}

/** How many of the wordings are dates in ISO's form before 1583, which are read as days of the source's calendar, not of ISO's: worth a word to whoever reads the table. */
export const isoBefore1583 = (questions) => [...questions.values()].filter((q) => { const m = /^(-?\d{4})-\d{2}-\d{2}$/.exec(q.text); return m && Number(m[1]) < 1583; }).reduce((n, q) => n + q.rows, 0);
