// The check of repeated addresses at full scale, against an answer known in advance. From an export in PLATO
// JSON Lines (DEEP's), write a copy in which one attestation in a hundred has the address of the one before it and
// one place in a hundred that of the place before it, counting each; then run `plato-tools check` on both, and
// require exactly those counts more in the copy than in the export; and record the time and the memory of each.
//   node e2e/check_scale.mjs EXPORT.jsonl.gz [--work-dir DIR] [--cli OTHER/bin/plato-tools.mjs]
// --cli: also time another checkout's check of the export, to compare with. Run it through ~/.config/plato-tools/heavy.sh.
import { createReadStream, createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const [input, ...rest] = process.argv.slice(2);
if (!input) { console.error('usage: node e2e/check_scale.mjs EXPORT.jsonl.gz [--work-dir DIR] [--cli CLI]'); process.exit(2); }
const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : null; };
const work = mkdtempSync(join(opt('--work-dir') || tmpdir(), 'plato-check-scale-'));
const CLI = fileURLToPath(new URL('../bin/plato-tools.mjs', import.meta.url));

const want = { places: 0, attestations: 0, 'duplicate-place-id': 0, 'duplicate-attestation-id': 0 };
const check = (cli, file) => {
  const t = Date.now();
  const r = spawnSync('/usr/bin/time', ['-f', 'MAXRSS_KB=%M', process.execPath, cli, 'check', '--json', '--work-dir', work, file], { encoding: 'utf8', maxBuffer: 1 << 28 });
  let j; try { j = JSON.parse(r.stdout.trim().split('\n')[0]); } catch { throw new Error(`the check gave no report (exit ${r.status}): ${r.stdout.slice(0, 300)}${r.stderr.slice(0, 600)}`); }
  const n = (kind) => (j.items || []).filter((i) => i.kind === kind).reduce((s, i) => s + i.count, 0);
  const out = { seconds: Math.round((Date.now() - t) / 1000), 'peak RSS MB': Math.round(Number(/MAXRSS_KB=(\d+)/.exec(r.stderr)[1]) / 1024), counts: j.counts, 'duplicate-place-id': n('duplicate-place-id'), 'duplicate-attestation-id': n('duplicate-attestation-id'), items: (j.items || []).map((i) => `${i.severity} ${i.kind} ${i.count}: ${i.examples?.[0] ?? ''}`) };
  console.log(cli, file, JSON.stringify(out, null, 1));
  return out;
};
try {
  if (opt('--cli')) check(opt('--cli'), input);
  const own = check(CLI, input);
  const file = join(work, 'planted.jsonl.gz'), gz = createGzip({ level: 1 }), out = gz.pipe(createWriteStream(file));
  let head = true, place = null, att = null;
  for await (const line of createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    const v = JSON.parse(line);
    if (head) head = false;
    else if (Array.isArray(v.attestations)) {
      const id = v['@id'];
      if (++want.places % 100 === 0) { v['@id'] = place; want['duplicate-place-id']++; }
      place = id;
      for (const a of v.attestations) {
        if (!a['@id']) continue;
        const was = a['@id'];
        if (++want.attestations % 100 === 0) { a['@id'] = att; want['duplicate-attestation-id']++; }
        att = was;
      }
    }
    if (!gz.write(JSON.stringify(v) + '\n')) await once(gz, 'drain');
  }
  gz.end(); await once(out, 'finish');
  console.log('planted', want);
  const planted = check(CLI, file);
  const bad = ['duplicate-place-id', 'duplicate-attestation-id'].filter((k) => !want[k] || planted[k] - own[k] !== want[k]);
  console.log(bad.length ? `FAIL: ${bad.join(', ')}` : 'PASS: exactly the repeats planted were found');
  process.exitCode = bad.length ? 1 : 0;
} finally { rmSync(work, { recursive: true, force: true }); }
