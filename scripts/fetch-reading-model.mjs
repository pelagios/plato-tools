// Puts the label-reading model (src/georef/read.worker.js, "Read the name from a box" in the map-image tool) at
// public/reading/inference.onnx, from the asset of the release map-reading-v2, checked against the sha256 committed
// beside it (public/reading/inference.onnx.sha256). It is 8 MB and not committed (DEVELOPERS.md).
//   - Already there with the right sha256: nothing is fetched.
//   - Fetched and different: the build fails. A file that is not the one committed is never put in the site.
//   - Not fetchable (offline, or the release has no such asset): in CI the build fails; elsewhere it carries on,
//     and the page says in plain words that the reading model is not in this copy of the site.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const file = `${here}/../public/reading/inference.onnx`, shaFile = `${file}.sha256`;
const want = readFileSync(shaFile, 'utf8').split(/\s+/)[0];
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
// The release is the project's own, whichever repository (a fork's included) is building.
const url = 'https://github.com/pelagios/plato-tools/releases/download/map-reading-v2/inference.onnx';

if (existsSync(file) && sha(readFileSync(file)) === want) { console.log('The label-reading model is in place.'); process.exit(0); }
const stop = (why) => {
  rmSync(file, { force: true });   // one that is there is not the committed one (it was checked above): it is not left to be put in the site
  if (process.env.CI) { console.error(`::error::${why}`); process.exit(1); }
  console.warn(`The label-reading model was not put in the site: ${why} The tool says so, and the rest is as it was.`);
  process.exit(0);
};
let res;
try { res = await fetch(url, { redirect: 'follow' }); } catch (e) { stop(`${url} could not be fetched (${e.cause?.code || e.message}).`); }
if (!res.ok) stop(`${url} answered HTTP ${res.status}.`);
const bytes = new Uint8Array(await res.arrayBuffer()), got = sha(bytes);
if (got !== want) { console.error(`::error::The model from ${url} has sha256 ${got}, not the ${want} committed in ${shaFile}.`); process.exit(1); }
mkdirSync(dirname(file), { recursive: true });
writeFileSync(`${file}.part`, bytes); renameSync(`${file}.part`, file);
console.log(`The label-reading model is in the site: public/reading/inference.onnx, ${bytes.length} bytes, sha256 ${got}.`);
