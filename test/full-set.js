// The heaviest unit tests, each run on a small sample at every push and in `npm test`, and in full every night and in a
// run of Gates started by hand (gates.yml), or here with PLATO_FULL_TESTS=1.
//
// What keeps the full set from never being run without anyone knowing:
// - each test below says what it ran, and in a run of the full set `node test/full-set.js --ran LOG` fails unless every
//   one of them said that it ran in full;
// - a push is given the full set itself when the last run of it on main failed or is over a week old, or that cannot be read (scripts/ci.mjs);
// - test/ci.test.js holds the list, the tests and the workflow together.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Every test that has a sample, by the name it gives to amount(). */
export const FULL_SET = ['same-id-engine', 'null-sweeps'];

const asked = process.env.PLATO_FULL_TESTS ?? '';
if (!['', '0', '1'].includes(asked)) throw new Error(`PLATO_FULL_TESTS is 1 for the full set, or 0 or nothing for the samples, not ${JSON.stringify(asked)}`);
export const FULL = asked === '1';

const line = (name, full) => `full set: ${name}: ${full ? 'in full' : 'a sample'}`;

/** The sample or the whole, as this run is; `t`, the test's own context, says which in the log. */
export function amount(t, name, sample, whole) {
  if (!FULL_SET.includes(name)) throw new Error(`${name} is not in FULL_SET (test/full-set.js)`);
  t.diagnostic(line(name, FULL));
  return FULL ? whole : sample;
}

/** What is wrong with the log of a run that was to be of the full set: each test that did not say it ran in full. */
export const notInFull = (log) => FULL_SET.filter((name) => !log.includes(line(name, true)) || log.includes(line(name, false)));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== '--ran' || !process.argv[3]) { console.error('node test/full-set.js --ran LOG'); process.exit(2); }
  const left = notInFull(readFileSync(process.argv[3], 'utf8'));
  console.log(left.length ? `NOT RUN IN FULL: ${left.join(', ')}` : `The full set was run: ${FULL_SET.join(', ')}`);
  process.exit(left.length ? 1 : 0);
}
