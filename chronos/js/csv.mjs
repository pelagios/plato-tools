// Read a CSV file as Python's csv module reads the tables in data/: a quoted value may hold commas, line breaks and
// doubled quotes. Every value is text. Used where the tables are read from data/ itself (Node); the page reads tables.json.
export function parseCsv(text) {
  const rows = [];
  let row = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') { value += c; i++; }
      else quoted = false;
    } else if (c === '"' && value === "") quoted = true;
    else if (c === ",") { row.push(value); value = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(value); value = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else value += c;
  }
  if (quoted) throw new Error("a quoted value is not closed");
  if (value !== "" || row.length) { row.push(value); rows.push(row); }
  return rows;
}

/** A table as { columns, rows }, each row a list of values. A row with too many or too few values is an error. */
export function parseTable(text, name = "table") {
  const [columns, ...rows] = parseCsv(text);
  rows.forEach((r, i) => { if (r.length !== columns.length) throw new Error(`${name}: row ${i + 2} has ${r.length} values, not ${columns.length}`); });
  return { columns, rows };
}
