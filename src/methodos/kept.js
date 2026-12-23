// Methodos on the page: what this browser keeps of the workflow's files: the user's own, kept with the workflow and handed
// back to the page when it is let go, what is said of them all, and "Keep my working data" changed (page.js puts the parts
// together; the keeping itself is src/methodos/outputs.js).
import { atBoundary } from '../engine/methodos/record.js';
import { startFiles, keptWords, notKept } from './seams.js';
import { FLOW } from '../engine/plain-flow.js';

/** The files kept in this browser, and the words and the button beside them. */
export function mountKept(ctx) {
  const { tracker, store, page, whg, outs, chain, say, recipeOf, fileKey, atStep, keep, keptEl, clearB, sameRefs } = ctx;

  /**
   * The user's own file(s) the workflow began with, chosen now: kept in this browser for the workflow's
   * lifetime (outputs.js keepOwn; Stephen, 12 October 2026), where working data is kept, so that the main
   * page chooses them again by itself after a reload, in any browser.
   */
  async function keepOwn(files) {
    // The files chosen as one of the workflow's own (the table it began with; the other dataset, chosen at the match).
    const start = ctx.wf ? Object.values(ctx.wf.files).find((refs) => sameRefs(refs, ctx.chosenRefs)) || [] : [];
    if (!start.length) return;
    // What could not be kept (no room, or the browser would not) is said in the tracker, by name.
    const missed = [];
    for (const r of start) {
      const i = ctx.chosenRefs.findIndex((x) => x.sha256 === r.sha256);
      if (i < 0) continue;
      const how = await outs.keepOwn(r, files[i]);
      if (how === 'short' || how === 'failed') missed.push({ name: r.name, sha256: r.sha256, why: how });
    }
    ctx.ownMissed = notKept(ctx.ownMissed, start, missed);   // a note for each file, the others' kept
    showKept();
  }

  /**
   * A workflow let go (Leave, or another followed): the user's own file it holds goes on being kept, as
   * the main page keeps the file chosen outside a workflow (page.letGo, src/lib/kept-file.js), once,
   * before the workflow's copy is let go: one copy at a time, never two.
   */
  async function handOver(state) {
    // The file(s) the workflow began with, step 1's: not those chosen at a step (a match's other dataset), which would be taken for one choice with them.
    const held = (state?.files?.[fileKey(recipeOf(state) || { files: {} })] || []).map((r) => outs.held(r));
    if (held.length && held.every(Boolean)) { try { await page.letGo?.(held); } catch { /* not kept: the user chooses it again */ } }
  }

  /** What of the workflow's files this browser keeps (the user's own and the steps'), said beside a way to clear it; or that nothing is kept. */
  let keptAsked = 0;
  function showKept() {
    const n = ++keptAsked;
    outs.kept().then(({ files }) => {
      if (n !== keptAsked) return;
      const keeping = outs.keeping ? outs.keeping() : true;
      const mine = new Set(startFiles(ctx.wf || ctx.changed?.record).map((r) => r.sha256)), own = files.filter((f) => mine.has(f.sha256)).length;
      const plain = ctx.centred && keeping && files.length && !(ctx.wf ? ctx.ownMissed : []).length;
      // (In plain words: what the person wants to know, that the page can be closed; and, at the end, what is still here.)
      const words = plain ? (ctx.wf && !atStep() ? `${FLOW.stillKept(own, files.length - own, files.reduce((k, f) => k + (f.size || 0), 0))} ` : `${FLOW.stays} `) : keptWords({ files, own: startFiles(ctx.wf || ctx.changed?.record), keeping, workflow: !!(ctx.wf || ctx.changed || ctx.pending), missed: ctx.wf ? ctx.ownMissed : [] });
      keptEl.hidden = !words || tracker.hidden || !!ctx.viewing;
      keptEl.firstChild.textContent = words;
      clearB.hidden = !keeping || ctx.centred;   // (cleared from Permissions, or with "Stop and discard…")
      tracker.dataset.keptOwn = String(keeping && files.some((f) => startFiles(ctx.wf || ctx.changed?.record).some((r) => r.sha256 === f.sha256)));
    }).catch(() => { keptEl.hidden = true; });
  }
  clearB.addEventListener('click', () => chain(async () => {
    await outs.clear(); await page.forgetKept?.(); showKept();   // the file kept from the main page (src/lib/kept-file.js) goes too
    say('Your file and the files the steps made are cleared from this browser: a step that takes one now asks for it to be chosen.');
    ctx.render(false);
  }));

  /** "Keep working data" changed in the Permissions panel: the record moves at once (turned off, nothing is left in IndexedDB). */
  function keepChanged(on) {
    chain(async () => {
      if (ctx.wf && atBoundary(ctx.wf)) await keep();
      else if (!on) await store.forgetKept();
      if (ctx.pending) await store.savePending(ctx.pending);
      // The link to WHG, held here, is kept again where the record now is (turned off, for the tab).
      const linked = ctx.wf || ctx.changed?.record;
      if (whg && linked && ctx.whgLinkFor === linked.id && ctx.whgLink) await whg.setLink(linked.id, ctx.whgLink);
      // Turned on: the user's own file, held for the tab, is kept from now as the steps' files are.
      if (on && ctx.wf) {
        const missed = [];
        for (const r of startFiles(ctx.wf)) { const f = outs.held(r); if (f) { const how = await outs.keepOwn(r, f); if (how === 'short' || how === 'failed') missed.push({ name: r.name, sha256: r.sha256, why: how }); } }
        ctx.ownMissed = missed;
      }
      if (!on) {
        await outs.forget();   // the workflow's files: for the tab only from now, and cleared from the browser at once
        // A kept file already chosen in step 1 is chosen again from the tab's copy, as the stored one is gone.
        const now = page.files(), refs = ctx.chosenRefs || [];
        if (now.length && refs.length === now.length && refs.every((x) => outs.held(x) && outs.held(x) !== now[refs.indexOf(x)])) page.choose(refs.map((x) => outs.held(x)));
      }
      showKept();
      ctx.render(false);
    });
  }

  Object.assign(ctx, { keepOwn, handOver, showKept, keepChanged });
}
