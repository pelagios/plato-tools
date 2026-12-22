// A graph as N-Quads or N-Triples with each source's copies of one thing counted once. jsonld.js gives a
// source's timespan a new blank node wherever JSON describes the source; these tools write it once
// (DEVELOPERS.md, A source is described once). The two are the same information, and this makes them the same text:
// of the blank nodes one named node has by one predicate that say exactly the same, all to the end of
// them, the first is kept. Nothing else is touched, so a graph missing one of two that differ still differs.
export function oneEach(nq) {
  const lines = [...new Set(nq.split('\n').filter(Boolean))];
  const by = new Map(), uses = new Map();
  const parsed = lines.map((l) => { const [, s, p, o] = /^(\S+) (\S+) (.*?) \.$/.exec(l); return { l, s, p, o }; });
  for (const t of parsed) {
    (by.get(t.s) || by.set(t.s, []).get(t.s)).push(t);
    if (t.o.startsWith('_:')) uses.set(t.o, (uses.get(t.o) || 0) + 1);
  }
  const says = (o, depth = 0) => (!o.startsWith('_:') || depth > 50 ? o : `[${(by.get(o) || []).map((t) => `${t.p} ${says(t.o, depth + 1)}`).sort().join(' ; ')}]`);
  const drop = new Set(), seen = new Set();
  const take = (o) => { for (const t of by.get(o) || []) { drop.add(t.l); if (t.o.startsWith('_:')) take(t.o); } };
  for (const t of parsed) {
    if (!t.p.endsWith('#source_timespan>') || !t.s.startsWith('<') || !t.o.startsWith('_:') || uses.get(t.o) !== 1) continue;
    const k = `${t.s} ${t.p} ${says(t.o)}`;
    if (seen.has(k)) { drop.add(t.l); take(t.o); } else seen.add(k);
  }
  return lines.filter((l) => !drop.has(l)).join('\n') + '\n';
}
