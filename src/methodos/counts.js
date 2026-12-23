// Methodos on the page: how many decisions, and how many locations, a dataset this browser holds has in it, each counted
// once by reading it as a stream (page.js puts the parts together).

/**
 * How many attestations of a PLATO JSON file say which places are the same (each has "identities"), read as a stream; or,
 * with `key` "geometries", how many give a location.
 */
export async function identitiesIn(file, key = 'identities') {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  const re = new RegExp(`"${key}"\\s*:`, 'g');
  let n = 0, tail = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = tail + value;
    n += (text.match(re) || []).length;
    // A key cut by the end of a chunk is counted with the next: what is kept back is too short to hold a whole one.
    tail = text.slice(-12);
  }
  return n;
}

/** The counts of the files held, each kept by the file's SHA-256; the tracker is drawn again when one is known. */
export function mountCounts(ctx) {
  const { heldFor } = ctx;

  const reviewCounts = new Map();   // a review's SHA-256 to the number of its decisions that say so
  /** Whether the `count` decisions a dataset records are those of this workflow's own review (its places' and its regions'), and not decisions that came with it. */
  function madeHere(count) {
    const by = ctx.wf?.steps.find((x) => x.op === 'review' && x.state === 'done'), ref = by?.outputs?.work?.[0], f = ref && heldFor(ref);
    if (!f) return false;
    if (!reviewCounts.has(ref.sha256)) {
      reviewCounts.set(ref.sha256, null);
      f.text().then((t) => { reviewCounts.set(ref.sha256, (JSON.parse(t).candidates || []).filter((c) => ['match', 'distinct'].includes(c.decision?.kind)).length); ctx.render(false); }).catch(() => {});
    }
    return reviewCounts.get(ref.sha256) === count;
  }
  const identityCounts = new Map();   // a dataset's SHA-256 to the number of its attestations that say which places are the same; null while it is counted
  /** That number for the files `refs` (a step's dataset, held), or null while it is not known: counted once, and the tracker drawn again. */
  function identitiesOf(refs, key = 'identities', counts = identityCounts) {
    let n = 0;
    for (const r of refs) {
      if (!counts.has(r.sha256)) {
        const f = heldFor(r);
        if (!f) return null;
        counts.set(r.sha256, null);
        identitiesIn(f, key).then((k) => { counts.set(r.sha256, k); ctx.render(false); }, () => counts.set(r.sha256, 0));
      }
      const k = counts.get(r.sha256);
      if (k === null) return null;
      n += k;
    }
    return n;
  }
  const locationCounts = new Map();   // a dataset's SHA-256 to the number of its attestations that give a location
  /** How many locations the files `refs` hold (the dataset seen on the map), or null while it is not known. */
  const locationsOf = (refs) => identitiesOf(refs, 'geometries', locationCounts);

  Object.assign(ctx, { madeHere, identitiesOf, locationsOf });
}
