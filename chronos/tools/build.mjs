// What the page needs from the tables, and the mark of the version.
//
//   node chronos/tools/build.mjs           write js/version.mjs
//   node chronos/tools/build.mjs --check   fail if it is out of date
//
// tables.json is made here too (tablesJson), by scripts/vite-chronos.mjs as the site is built or served. It is
// never written into the repository: data/*.csv is the one copy.
import crypto from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { readTables } from "./read-tables.mjs";

const JS = new URL("../js/", import.meta.url), MARK = new URL("version.mjs", JS);

/** Each table as its columns and then its rows, one to a line. */
export function tablesJson(tables = readTables()) {
  return "{" + Object.entries(tables).map(([name, { columns, rows }]) =>
    `"${name}": {"columns": [${columns.map(c => JSON.stringify(c)).join(", ")}], "rows": [\n${rows.map(r => JSON.stringify(r)).join(",\n")}]}`).join(",\n") + "}\n";
}

/** A mark that changes whenever the tables or the code that reads them change. */
export function versionModule() {
  const digest = crypto.createHash("sha256").update(tablesJson());
  for (const name of fs.readdirSync(JS).filter(f => f.endsWith(".mjs") && f !== "version.mjs").sort()) digest.update(name).update(fs.readFileSync(new URL(name, JS)));
  return `// Made by tools/build.mjs from the tables and the code that reads them.\nexport const VERSION = "${digest.digest("hex").slice(0, 10)}";\n`;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const now = versionModule();
  if (!process.argv.includes("--check")) fs.writeFileSync(MARK, now);
  else if (fs.readFileSync(MARK, "utf8") !== now) { console.error("chronos/js/version.mjs is out of date: run node chronos/tools/build.mjs"); process.exit(1); }
}
