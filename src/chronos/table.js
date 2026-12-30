// The "Table" view of Chronos: a column of dates in a CSV file or a workbook, read into the earliest and latest day of each
// (src/engine/chronos/column.js), a person choosing where the words fit several readings, and the table saved again with the days beside
// the source's own words. The file is read here, in the browser, and goes nowhere.
import { readColumn, tally, table, undecided, bounds, covering, added, likelyColumn, isoBefore1583, headingsFor } from "../engine/chronos/column.js";
import { saveBlob } from "../page/results.js";

const SHOWN = 50;          // questions, refusals and rows put on the page at a time: the file saved has every row

/** Wire the view. `tools` are the page's: { $, h, say, plural, api, status, home }. Gives { retell } for when the place of the sources is changed. */
export function setUpTable({ $, h, say, plural, api, status, home }) {
  let file = null, opened = null, result = null, choices = new Map(), turn = 0, order = [], shownQuestions = SHOWN, shownRefused = SHOWN;
  // Handed over by "Read my table" (src/page/column-dates.js): { file, sheet, headingRow, withoutRows, column }, the days to go back to it.
  // `plain`: years and ISO dates are then taken as they stand, for as long as this file is the one read.
  let handed = null, plain = false;
  const engine = () => import("../engine/chronos/file.js");        // the reader of tables: loaded with the first file

  const FROM = [["table-from-place", "place"], ["table-from-begins", "year_begins"], ["table-from-year", "year_given"]];
  const listColumns = (select, first, chosen = "") => {
    select.replaceChildren(...(first ? [h("option", { value: "" }, first)] : []), ...opened.headers.map(name => h("option", { value: name }, name || "(no heading)")));
    select.value = chosen;
  };
  const forget = () => {
    turn++; result = null; choices = new Map(); shownQuestions = shownRefused = SHOWN;
    $("table-result").hidden = true;
    for (const id of ["table-questions", "table-refused", "table-rows"]) $(id).replaceChildren();
  };
  const fail = message => { opened = null; forget(); $("table-settings").hidden = true; say("table-status", message); };

  async function open(sheet) {
    const mine = (forget(), turn);
    say("table-status", `Opening ${file.name}…`);
    let found;
    try { found = await (await engine()).openDates(file, { sheet, ...(handed ? { headingRow: handed.headingRow, withoutRows: handed.withoutRows } : {}) }); }
    catch (error) {
      if (mine !== turn) return;
      if (error?.name !== "DataError") console.error(error);
      return fail(error?.name === "DataError" ? error.message : `${file.name} could not be opened. ${error.message ?? ""}`);
    }
    if (mine !== turn) return;
    opened = found;
    $("table-sheet-field").hidden = opened.sheets.length < 2;
    $("table-sheet").replaceChildren(...opened.sheets.map(name => h("option", { value: name }, name)));
    if (opened.sheet) $("table-sheet").value = opened.sheet;
    const likely = likelyColumn(opened.headers, opened.rows.slice(0, 50), api().read);
    listColumns($("table-column"), likely === null ? "Choose the column" : "", likely ?? "");
    for (const [id] of FROM) listColumns($(id), "No column says");
    $("table-notes").replaceChildren(...opened.notes.map(note => h("li", {}, note)));
    $("table-settings").hidden = false;
    say("table-status", `${file.name}: ${plural(opened.rows.length, "row", "rows")}. ${likely === null ? "Choose the column that holds the dates." : `The dates seem to be in “${likely}”. Change the column if they are not.`}`);
  }

  async function read() {
    const column = $("table-column").value;
    if (!opened) return;
    if (!column) { say("table-status", "Choose the column that holds the dates."); $("table-column").focus(); return; }
    forget();
    const mine = turn, given = { home: home() }, from = {};
    if ($("table-begins").value) given.year_begins = $("table-begins").value;
    if ($("table-place").value) given.place = $("table-place").value;
    for (const [id, name] of FROM) if ($(id).value) from[name] = $(id).value;
    say("table-status", `Reading ${plural(opened.rows.length, "row", "rows")}…`);
    let last = performance.now();
    const breathe = async n => {
      if (performance.now() - last > 100) {
        if (opened.rows.length > 500) $("table-progress").textContent = `${n} of ${opened.rows.length} rows read`;
        await new Promise(done => setTimeout(done)); last = performance.now();
      }
      return mine === turn;
    };
    const got = await readColumn(opened.rows, { column, read: api().read, given, from, places: api().places(), yearStyles: api().yearStyles(), breathe, pause: 20, ...(plain ? { plain: (await engine()).plainDate } : {}) });
    if (mine !== turn) return;
    $("table-progress").textContent = "";
    if (!got) return;
    result = got;
    // The questions that stand for most rows first: each answer then settles the most.
    order = [...result.questions.values()].filter(q => undecided(q, choices)).sort((a, b) => b.rows - a.rows);
    $("table-result").hidden = false;
    showQuestions(); showRefused(); showRows(); tell();
  }

  const spanText = ({ earliest, latest }) => (earliest === latest ? earliest : `${earliest} to ${latest}`).replaceAll("-", "\u2011");   // shown only: a date is not broken at its hyphens
  function tell() {
    const n = tally(result, choices), early = isoBefore1583(result.questions);
    say("table-status", [`${n.read} of ${plural(n.rows, "row", "rows")} read.`,
      n.toChoose && ` ${plural(n.toChoose, "row waits", "rows wait")} for you to choose a reading.`,
      n.refused && ` ${plural(n.refused, "row", "rows")} could not be read.`, n.empty && ` ${plural(n.empty, "row has", "rows have")} no date.`].filter(Boolean).join(""));
    $("table-left").textContent = n.toChoose || n.refused ? (handed ? "Rows not settled go back with no days. They keep the words of your source." : `Rows not settled are saved with no days, and with the reason.`) : "Every date is settled.";
    $("table-early").hidden = !early;
    $("table-early").textContent = early ? `${plural(early, "date is", "dates are")} written in figures, as 1338-08-23 is, and before 1583. ${early === 1 ? "It is" : "They are"} read as days of the calendar your source used, not as ISO dates. If your table already holds ISO dates, do not read them again here.` : "";
  }

  function choose(q, value) {
    if (value === null) choices.delete(q.key); else choices.set(q.key, value);
    tell(); showRows();
  }
  function question(q, i) {
    const name = `chronos-reading-of-${i}`;
    const option = (value, ...words) => h("label", {}, h("input", { type: "radio", name, checked: (choices.get(q.key) ?? null) === value, onchange: () => choose(q, value) }), h("span", {}, ...words));
    return h("li", {}, h("fieldset", {},
      h("legend", {}, h("q", {}, q.text), h("small", {}, ` in ${plural(q.rows, "row", "rows")}`)),
      q.readings.map((r, n) => option(n, r.written, h("small", {}, ` ${spanText(bounds(r))}${r.status === "verified" ? "" : `. ${status[r.status]?.[0] ?? r.status}`}`))),
      option("all", "Any of these", h("small", {}, ` ${spanText(covering(q.readings))}`)),
      option(null, "Not settled", h("small", {}, " no days are saved"))));
  }
  // Those added are put after those shown, so that what was chosen, and the focus, stay where they are.
  function more(list, button, items, make, shown) {
    const from = list.children.length;
    list.append(...items.slice(from, shown).map((x, i) => make(x, from + i)));
    button.hidden = items.length <= shown;
    button.textContent = `Show ${Math.min(SHOWN, items.length - shown)} more of ${items.length}`;
    return from;
  }
  function showQuestions() {
    $("table-questions-part").hidden = !order.length;
    return more($("table-questions"), $("table-more-questions"), order, question, shownQuestions);
  }
  let refused = [];
  function showRefused() {
    const by = new Map();
    for (const item of result.items) {
      const why = item.text && !item.kept && (item.problem ?? result.questions.get(item.key).refusal);
      if (!why) continue;
      const key = JSON.stringify([item.text, why]), had = by.get(key);
      if (had) had.rows++; else by.set(key, { text: item.text, why, rows: 1 });
    }
    refused = [...by.values()];
    $("table-refused-part").hidden = !refused.length;
    return more($("table-refused"), $("table-more-refused"), refused, x => h("li", {}, h("p", { class: "chronos-asked" }, h("q", {}, x.text), x.rows > 1 && ` in ${x.rows} rows`), h("p", {}, x.why)), shownRefused);
  }
  function showRows() {
    $("table-rows").replaceChildren(...result.items.slice(0, 20).map((item, i) => {
      const a = added(item, result.questions, choices, "");
      return h("tr", {}, h("th", { scope: "row" }, String(i + 1)), h("td", {}, item.text), h("td", {}, a.earliest), h("td", {}, a.latest), h("td", {}, a.date_in_full || a.date_status));
    }));
    $("table-rows-title").textContent = result.items.length > 20 ? "The first 20 rows" : "The rows";
  }

  async function save() {
    const { asCsv, savedName } = await engine();
    const text = asCsv(table(opened.headers, opened.rows, result, choices, api().version()));
    saveBlob(new Blob([text], { type: "text/csv;charset=utf-8" }), savedName(file.name));
    say("table-status", `${savedName(file.name)} is saved, with ${plural(opened.rows.length, "row", "rows")}.`);
  }

  const release = () => show(null);
  $("table-file").addEventListener("change", e => { if (e.target.files[0]) { plain = false; show(null); file = e.target.files[0]; open(); } });
  // While a table is handed over, its sheet and its column are the ones that were matched there, and are not changed here.
  function show(h) {
    handed = h;
    $("table-handed").hidden = $("table-use").hidden = !h;
    $("table-handed").textContent = h ? `From “Read my table”: ${h.file.name}, column “${h.column}”. Years and ISO dates are taken as they stand.` : "";
    $("table-pick").hidden = !!h;
    $("table-column").disabled = $("table-sheet").disabled = !!h;
    $("table-save").classList.toggle("chronos-main", !h); $("table-save").classList.toggle("chronos-second", !!h);
  }
  $("table-sheet").addEventListener("change", e => open(e.target.value));
  $("table-form").addEventListener("submit", e => { e.preventDefault(); read(); });
  $("table-save").addEventListener("click", save);
  const next = (show, list, add) => () => { add(); const from = show(); $(list).children[from]?.querySelector("input")?.focus(); };
  $("table-more-questions").addEventListener("click", next(showQuestions, "table-questions", () => { shownQuestions += SHOWN; }));
  $("table-more-refused").addEventListener("click", next(showRefused, "table-refused", () => { shownRefused += SHOWN; }));
  // What is saved must match the settings shown: a change puts the reading away.
  const stale = () => { if (result || $("table-progress").textContent) { forget(); $("table-progress").textContent = ""; say("table-status", "The settings have changed. Read the column again."); } };
  for (const id of ["table-column", "table-begins", "table-place", ...FROM.map(([x]) => x)]) $(id).addEventListener("change", stale);
  return {
    stale,
    /** A table handed over, and read: how it stands (tally). One handed over before, and not changed since, is as it was left, with the choices made. */
    async take(h) {
      const again = plain && file === h.file && result && $("table-column").value === h.column;
      show(h);
      if (!again) {
        plain = true; file = h.file;
        await open(h.sheet);
        if (!opened) { const why = $("table-status").textContent; release(); throw new Error(why); }
        $("table-column").value = h.column;
        await read();
      } else tell();
      if (!result) throw new Error("the table was not read");
      return tally(result, choices);
    },
    /** The table with its days, as they now stand: { text, name, added (the new columns' headings), n (tally), home (the place's name) }. */
    async finish() {
      const { asCsv, savedName } = await engine();
      return { text: asCsv(table(opened.headers, opened.rows, result, choices, api().version())), name: savedName(file.name), added: headingsFor(opened.headers), n: tally(result, choices), home: api().places().find(p => p.id === home())?.name ?? home() };
    },
    release,
    handed: () => !!handed,
  };
}
