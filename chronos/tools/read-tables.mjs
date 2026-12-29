// The tables of data/, read from the CSV files themselves (Node only).
import fs from "node:fs";
import { parseTable } from "../js/csv.mjs";

const DATA = new URL("../data/", import.meta.url);

export function readTables() {
  const names = fs.readdirSync(DATA).filter(f => f.endsWith(".csv")).sort();
  return Object.fromEntries(names.map(f => [f.slice(0, -4), parseTable(fs.readFileSync(new URL(f, DATA), "utf8"), f)]));
}
