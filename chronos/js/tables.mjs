// The shared tables. data/*.csv is the one place where they are edited: Node reads it as it stands, and the page
// reads tables.json, which tools/build.mjs makes from it at every build and which is never committed.
let tables = {};

// Each table is sent as a list of columns and lists of values, which is shorter.
export function setTables(loaded) {
  tables = Object.fromEntries(Object.entries(loaded).map(([name, { columns, rows }]) =>
    [name, rows.map(row => Object.fromEntries(columns.map((column, i) => [column, row[i]])))]));
}

export function table(name) {
  if (!(name in tables)) throw new Error(`table not loaded: ${name}`);
  return tables[name];
}

/** From beside this module, or from `where`, the address of a tables.json; in Node, from data/. */
export async function loadTables(where) {
  if (!where && import.meta.url.startsWith("file:")) {
    const { readTables } = await import(/* @vite-ignore */ new URL("../tools/read-tables.mjs", import.meta.url).href);
    return setTables(readTables());
  }
  const address = where ?? import.meta.url.replace(/[^/]*$/, "tables.json");
  const answer = await fetch(address);
  if (!answer.ok) throw new Error(`the tables could not be fetched: ${address} (HTTP ${answer.status})`);
  setTables(await answer.json());
}
