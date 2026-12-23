// Methodos on the page: a run of a tool on the page, begun and ended, counted as the current step's only if it is the
// step's operation on the step's files; its outputs kept for the steps after it (page.js puts the parts together).
import { OPERATIONS } from '../engine/methodos/operations.js';
import * as runner from '../engine/methodos/runner.js';
import { refsOf, refsDiffer } from '../engine/methodos/handoffs.js';
import { summary } from '../engine/words.js';
import { notKept } from './seams.js';
import { relateProblem, unexported } from '../engine/methodos/containment.js';
import { lower } from './layout.js';
import { plainPart, onlyDecisions, decisionsSummary, ownPlaces } from '../engine/plain.js';
import { FLOW, runsItself, faultyRows } from '../engine/plain-flow.js';
import { runOf, problemOf, RECORDS, PARTS } from './steps.js';

/** The runs the host tells of: began() and ended(), and the files they made as references held. */
export function mountRuns(ctx) {
  const { page, outs, heldFor, chain, say, recipeOf, plainWf, atStep, mainInput, keep, names, fromWhere, notTheFiles, sameRefs,
    lateOf } = ctx;

  // A run on the page is the current step's only if it is the step's operation, on the step's file.
  function began(run) {
    chain(async () => {
      // A run under way that is the step's stays the step's: another run beginning meanwhile (a lookup
      // sent while a finishing runs) is not, and must not make the first one's end go unheard.
      if (ctx.active || !ctx.wf || ctx.changed) return;
      const s = atStep();
      // Agora's "Prepare" run on another part than the step's (its list, beside the button, left where it was): said, in
      // the list's own words, as a run on other files is; never dropped without a word.
      if (s && PARTS[s.op] && PARTS[run.op] && s.op !== run.op) {
        // (In plain words the step's own message, which follows this one, says which entry to choose: it is not said twice.)
        if (plainWf()) say(`This run is not counted as the step “${s.title}”: it prepared another part, “${plainPart(run.op)}”.`, true);
        else say(`This run is not counted as the step “${s.title}”: it prepared another part, “${PARTS[run.op]}”. Choose “${PARTS[s.op]}” in the list beside “Prepare”, and press Prepare again.`, true);
        ctx.render(false); return;
      }
      if (!s || runOf(s.op) !== run.op || OPERATIONS[s.op].kind !== 'automatic') return;
      let w = ['stopped', 'failed', 'cancelled'].includes(s.state) ? runner.invalidate(ctx.wf, s.id) : ctx.wf;
      // The files chosen at this step (the other dataset of a match, chosen in Krisis's "Match with another
      // dataset…"): recorded with the workflow the first time, and from then on a run on others is not the step's,
      // as a run on another table is not (by size and SHA-256). Kept in this browser once the run is the step's.
      const late = [];
      for (const [slot, key] of lateOf(w, s)) {
        const given = [...(run[slot] || [])], words = lower(recipeOf(w).files[key].words);
        if (!given.length) { say(`This run is not counted as the step “${s.title}”: it was not given ${words}.`, true); ctx.render(false); return; }
        const refs = await refsOf(given, 'files');
        const was = w.files[key];
        if (was && !sameRefs(was, refs)) {
          say(`This run is not counted as the step “${s.title}”: ${names(refs)} is not ${names(was)}, ${words} this workflow recorded (the size or SHA-256 differs). ${s.op === 'match' ? `Match with ${names(was)} as it was` : s.op === 'revise' ? `Revise against ${names(was)} as it was` : `Choose ${names(was)} in step 1, as it was, and run it again`}${runner.forgettable(w, key) ? `, or forget it (“Forget ${names(was)}”, below the steps) to ${s.op === 'revise' ? 'revise against' : 'match with'} another` : ''}.`, true); ctx.render(false); return;
        }
        w = runner.supply(w, recipeOf(w), key, refs);
        late.push(...refs.map((r, i) => [r, given[i]]));
      }
      const main = mainInput(w, s);
      const differ = main ? await refsDiffer(main, [...(run.files || [])]) : [];
      if (differ.length) { say(notTheFiles(s, main, differ), true); ctx.render(false); return; }
      // A comparison is the step's only against the file the step takes as the earlier one (simple S5): the one an
      // earlier step made, which the tracker offers by name ("Compare with …"), or the same file chosen from disk.
      if (s.op === 'compare') {
        let earlier = null;
        try { earlier = runner.inputsOf(w, s.id).earlier || null; } catch { earlier = null; }
        const given = [...(run.earlier || [])];
        if (earlier && (await refsDiffer(earlier, given)).length) {
          say(`This run is not counted as the step “${s.title}”: it compared with ${given.map((f) => f.name).join(', ') || 'no file'}, which is not ${names(earlier)}${fromWhere(w, s, earlier)}, the file this step compares with (the size or SHA-256 differs). ${earlier.every((r) => !!heldFor(r)) ? `Press “Compare with ${names(earlier)}”.` : `Compare with ${names(earlier)}, as it was.`}`, true); ctx.render(false); return;
        }
      }
      // A Finish counts as recording the decisions only if it makes what the workflow keeps them in, and, when the
      // workflow publishes, on a review whose suggestions are exported (each answer then names its candidate).
      // A workflow that does not ask keeps them in the dataset, as its own engine does (adapters.js, apply): the steps that
      // follow (the matches' locations, the map, the check) read the places, which a file of the decisions alone has none of.
      if (runOf(s.op) === 'apply') {
        const want = s.options?.intoDataset === false ? 'attestations' : 'dataset';
        if (run.output && run.output !== want) {
          if (plainWf() && want === 'dataset') say(onlyDecisions(s.title), true);
          else if (plainWf()) say(`This is not counted as the step “${s.title}”: this workflow keeps your decisions in a file of their own, so choose “Only my decisions, as a file of their own” under “Save your decisions”, and save again.`, true);
          else say(`This run is not counted as the step “${s.title}”: this workflow ${want === 'dataset' ? 'adds the decisions to your dataset' : 'keeps the decisions in a file of their own'}, so choose “${want === 'dataset' ? 'Your dataset with the new attestations added' : 'A PLATO file of only the new attestations'}” under Finish, and finish again.`, true);
          ctx.render(false); return;
        }
        if (s.options?.exportCandidates === true) {
          const r = page.review();
          let why;
          try { why = r ? unexported(JSON.parse(r.text), { plain: plainWf() }) : 'There is no review open.'; } catch { why = 'The review open cannot be read.'; }
          if (why) { say(`This run is not counted as the step “${s.title}”: ${why}`, true); ctx.render(false); return; }
        }
      }
      // Finish counts as recording the regions only on a review that can be recorded so (PLATO #23, option B).
      if (s.op === 'relate.containment') {
        const r = page.review();
        let why;
        try { why = r ? relateProblem(JSON.parse(r.text), { plain: plainWf() }) : 'There is no review open.'; } catch { why = 'The review open cannot be read.'; }
        if (why) { say(`This run is not counted as the step “${s.title}”: ${why}`, true); ctx.render(false); return; }
      }
      w = w.status === 'waiting' && w.current === s.id ? runner.resume(w, s.id) : runner.next(w);
      if (w.current !== s.id) return;
      ctx.wf = w; ctx.active = { id: s.id, op: run.op };
      // Each kept, or said not to be, by name, beside the table's note (keepOwn).
      for (const [r, f] of late) {
        outs.hold(r, f);
        const how = await outs.keepOwn(r, f);
        ctx.ownMissed = notKept(ctx.ownMissed, [r], how === 'short' || how === 'failed' ? [{ name: r.name, sha256: r.sha256, why: how }] : []);
      }
      say(null); ctx.render(false);
    });
  }
  /** The run under way has ended: its outputs and report are the step's result; or it waits, found a problem, failed, or was stopped. */
  function ended(run) {
    chain(async () => {
      // Every step done: the result written in another format too, and put on the computer in the same press.
      if (!ctx.active && plainWf() && !atStep() && run.op === 'convert' && run.outputs?.length) { await ctx.deliverMore(run); return; }
      if (!ctx.active || ctx.active.op !== run.op || !ctx.wf || ctx.wf.current !== ctx.active.id) return;
      const { id } = ctx.active; ctx.active = null;
      let clean = false, words = null, lost = null;
      const s = ctx.wf.steps.find((x) => x.id === id);
      const partial = run.partial ? { [Object.keys(OPERATIONS[s.op].gives)[0]]: await refsHeld([run.partial], Object.values(OPERATIONS[s.op].gives)[0]) } : undefined;
      if (run.cancelled) ctx.wf = runner.cancel(ctx.wf, id, partial);
      else if (run.waiting) ctx.wf = runner.waiting(ctx.wf, id, run.waiting);
      else if (run.error) ctx.wf = runner.fail(ctx.wf, id, run.error, partial);
      else {
        const problem = problemOf(run);
        // A step whose problems do not stop the workflow (the check of a match's other dataset): done, with a report; one that could not read its file stops.
        if (problem && s.options?.problems === 'report' && !run.incomplete) {
          try { ctx.wf = runner.complete(ctx.wf, id, await outputsOf(s.op, run), { findings: problem }); } catch (e) { ctx.wf = runner.fail(ctx.wf, id, e); }
        } else if (problem) ctx.wf = runner.stop(ctx.wf, id, problem);
        else {
          try {
            const outputs = await outputsOf(s.op, run, s);
            // Decisions that write nothing (none made, or suggestions only set aside): the dataset goes on as it was, and the workflow with it.
            if (runOf(s.op) === 'apply' && outputs.dataset?.length && !run.outputs?.length) words = FLOW.nothingToSave;
            // The last step of a workflow in plain words: the file is made, and the step is done when it has been downloaded.
            if (plainWf() && ctx.writesResult(s)) { ctx.made = await ctx.madeFile(id, outputs, run.target, run.report); ctx.wf = runner.waiting(ctx.wf, id, 'the file to be downloaded.'); }
            else { ctx.wf = runner.complete(ctx.wf, id, outputs, plainWf() && runsItself(ctx.wf.recipe.key, id) ? { result: { said: words || saidOf(s.op, run.report) } } : {}); clean = true; if (s.op === 'lookup') delete ctx.wf.earlier; }
            // Locations the table gives that could not be read: the check is done, and the workflow waits, so that the columns can be put right before anything is made of them.
            if (plainWf() && s.op === 'check') { const sum = summary(run.report, 'check'); if (sum.warn) { lost = [sum.problems, run.report.counts['locations lost'] < run.report.counts['locations given'] ? faultyRows(run.report) : '']; clean = false; } }
          } catch (e) { ctx.wf = runner.fail(ctx.wf, id, e); }
        }
      }
      say(lost ? FLOW.lost(...lost, atStep()?.title) : words, !!lost);
      if (clean) ctx.arrive();
      await keep(); ctx.render(false);
      if (ctx.made?.id === id) await ctx.deliver(); else await ctx.carryOn();
    });
  }

  /** A step that ran by itself, in one line for its row: what was checked, and whether there is anything in its report to look at. */
  function saidOf(op, report) {
    const look = (report?.items || []).filter((i) => ['warning', 'loss'].includes(i.severity)).length, more = look ? FLOW.toLookAt(look) : '';
    if (RECORDS.has(op)) return [decisionsSummary(report)?.counted.split(/(?<=\.) /)[0], more].filter(Boolean).join(' ');
    if (op !== 'check') return '';   // (what a conversion or a comparison has to say is in its result, behind its button)
    const own = ownPlaces(report)?.counts?.places || 0;
    return look ? `${FLOW.checked(own).replace(/, nothing lost|: nothing lost/, '')} ${more}` : FLOW.checked(own);
  }

  /**
   * `files` as references of `type`, each kept for the steps after it (the page's outputs folder is
   * emptied by the next run): in this browser's working storage, or for the tab (outputs.js). The
   * user's own files (`own`) are held for the tab as they are, never copied.
   */
  async function refsHeld(files, type, { own = false } = {}) {
    const refs = await refsOf(files, type);
    for (const [i, r] of refs.entries()) { if (own) outs.hold(r, files[i]); else await outs.put(r, files[i]); }
    ctx.showKept();
    return refs;
  }
  async function outputsOf(op, run, s = null) {
    const gives = Object.entries(OPERATIONS[op].gives);
    if (!gives.length) return {};
    const [[slot, type]] = gives;
    // Mneme's revision writes its release report (<stem>.release.json) beside the dataset: the dataset alone is the step's result.
    const outputs = (run.outputs || []).filter((o) => !(op === 'revise' && o.name.endsWith('.release.json')));
    const files = run.work ? [run.work] : await Promise.all(outputs.map((o) => page.output(o.name)));
    // A Finish that had nothing to write wrote no file: what it was given is what goes on.
    if (!files.length && s && runOf(op) === 'apply' && slot === 'dataset' && s.options?.intoDataset !== false) return { [slot]: runner.inputsOf(ctx.wf, s.id).subjects };
    return { [slot]: files.length ? await refsHeld(files, type) : [] };
  }

  Object.assign(ctx, { began, ended, refsHeld });
}
