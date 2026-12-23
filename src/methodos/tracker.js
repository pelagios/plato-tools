// Methodos on the page: the tracker drawn: render() puts the state (context.js) on the page, all of it each time, and tells the
// host the step the workflow is at (page.js puts the parts together).
import { plan } from '../engine/methodos/interview.js';
import { OPERATIONS } from '../engine/methodos/operations.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import * as runner from '../engine/methodos/runner.js';
import { LOCATE_TEXT, locateWords } from '../engine/words.js';
import { currentInput, startFiles } from './seams.js';
import { writesItself } from '../engine/methodos/containment.js';
import { whereWords, lower } from './layout.js';
import { lossyWords, PLAIN_WAITS, PLAIN_REVIEW_NEXT, PLAIN_REVIEW_FIRST, PLAIN_PUBLISH, publishNext, PRESS_SAVE } from '../engine/plain.js';
import { FLOW, runsItself } from '../engine/plain-flow.js';
import { PLAIN_COLUMNS } from '../engine/plain-columns.js';
import { chooseTable, doneWords, locatePlain, LOCATE_PLAIN, lookAtMap } from '../engine/plain-steps.js';
import { VIEW, onMap, mapWords, GEOREF_STEPS, georefOpen, PRESS, RECORDS, PAGE_TOOL, WHG_STEPS, runs } from './steps.js';
import { cannotItems, el, show, q } from './rows.js';

/** The tracker: render(), and what to do next in words. */
export function mountTracker(ctx) {
  const { tracker, onStep, onScope, page, tList, tTitle, tWhere, tSaid, tMsg, doneB, backB, pickB, projectEl, downloadB, choraB,
    cannotEl, lateEl, useB, reopenB, restartB, reviewB, compareB, runB, onB, heldFor, chain, recipeOf, titleOf, fileKey, atStep,
    followed, mainInput, questEl, names, fromWhere, asIsB, locEl, locUnknown, locUnknownWords, locUnknownP, locGoB, locSkipB,
    locAgainB, locUndoB, locWho, leaveB, RUN_WORDS, sameRefs, sharedEl } = ctx;

  // At a phone's width the tracker is a strip, "Step n of N: …", that opens to the whole tracker and closes again.
  const strip = q(tracker, '#methodos-strip');
  strip.addEventListener('click', () => { const open = tracker.classList.toggle('open'); strip.setAttribute('aria-expanded', String(open)); });
  // Opened, it is closed again when the workflow comes to another step, or the tracker goes, so that it does not stay over the step.
  const closeStrip = () => { tracker.classList.remove('open'); strip.setAttribute('aria-expanded', 'false'); };
  let stripAt = null;   // the step the strip was last said for
  tList.addEventListener('click', (e) => {
    if (e.target.closest('.track-reopen')) page.reopenResult?.();
    const see = e.target.closest('.track-see');
    if (see) page.showResult?.(see.dataset.step);
    if (e.target.closest('.track-columns')) chain(() => ctx.goBackTo(ctx.wf.steps.find((x) => x.op === 'read.columns').id));
  });

  // What is said of the format chosen (rich R1) follows the choice, in the list beside Convert.
  document.getElementById('target')?.addEventListener('change', () => { if (ctx.wf && !ctx.changed) render(false); });

  function render(focus) {
    ctx.bannerNow();
    onScope?.();   // the Scope shown in the rail is the workflow's, or none (src/scope-page.js)
    // A workflow shared from WHG (viewShared) is shown in place of this browser's own, read-only, until closed or copied.
    const shown = ctx.viewing ? ctx.viewing.read.record : ctx.wf || ctx.changed?.record;
    const own = ctx.viewing ? null : ctx.changed;   // what the version rule said of this browser's own workflow, if it is shown
    if (!ctx.pending && !shown) { tracker.hidden = true; delete tracker.dataset.status; delete tracker.dataset.plain; closeStrip(); stripAt = null; ctx.quest = null; ctx.centre(false); questEl.hidden = true; ctx.drawEnd(false); delete document.body.dataset.asked; onStep(null); sharedEl.hidden = true; ctx.stepButtons(); ctx.drawWhgAsk(null); return; }
    tracker.hidden = false;
    // The last step of a workflow in plain words is named for what is done at it (its title in the recipe stays as it is).
    const heads = shown ? recipeOf(shown) : RECIPES[ctx.pending.key];
    const titled = (x) => (heads?.plain && x.op === 'convert' && heads.steps.find((r) => r.id === x.id)?.options?.target === '$target' ? { ...x, title: FLOW.download.heading } : x);
    let steps, at, rows;
    if (!shown) {
      const p = plan(ctx.pending.key, ctx.pending.answers);
      tracker.dataset.recipe = p.key; tTitle.textContent = p.title;
      steps = runs(p).map(titled); at = steps[0];
      rows = p.steps.map(titled).map((s) => ({ ...s, st: s.available !== true ? 'unavailable' : s.id === at.id ? 'current' : 'todo' }));
      tracker.dataset.status = 'pending';
    } else {
      const recipe = recipeOf(shown);
      tracker.dataset.recipe = shown.recipe.key; tTitle.textContent = recipe?.title || shown.recipe.key;
      steps = followed(shown).map(titled); at = own ? null : atStep(shown);
      rows = shown.steps.filter((s) => s.state !== 'skipped' || s.unavailable).map(titled).map((s) => {
        const op = OPERATIONS[s.op];
        return { id: s.id, op: s.op, said: s.state === 'done' ? s.result?.said || '' : '', tool: op.tool, title: titleOf(shown, s), available: s.unavailable || true, findings: s.findings || null,
          st: s.unavailable ? 'unavailable' : s.state === 'done' ? 'done' : at && s.id === at.id ? 'current' : 'todo', run: at && s.id === at.id ? s : null };
      });
      tracker.dataset.status = ctx.viewing ? 'shared' : own ? 'changed' : shown.status;
    }
    // The World Historical Gazetteer, asked for now if a step to come will ask it (whg-ask.js): this browser's own workflow only.
    ctx.drawWhgAsk(ctx.viewing || own ? null : steps.map((x) => ({ op: x.op, title: x.title, st: x.state === 'done' ? 'done' : at && x.id === at.id ? 'current' : 'todo' })), (shown || ctx.pending).id);
    // In plain words (a recipe's `plain`, Map your data): no tool's name in the headline, the act first in each row.
    const plain = !!(shown ? recipeOf(shown) : RECIPES[ctx.pending.key])?.plain;
    if (plain) tracker.dataset.plain = ''; else delete tracker.dataset.plain;
    ctx.centre(plain && !ctx.viewing && !own);
    ctx.trackList(tList, rows, ctx.pendingNotes(shown), plain);
    lateEl.replaceChildren(...ctx.lateRows(shown, ctx.pending));
    lateEl.hidden = !lateEl.childNodes.length;
    // What the workflow cannot carry from its files, folded below the buttons; hidden for a recipe that names nothing.
    const cannot = (shown ? recipeOf(shown) : RECIPES[ctx.pending.key])?.cannot || [];
    cannotEl.hidden = !cannot.length;
    cannotEl.querySelector('ul').replaceChildren(...cannotItems(cannot));
    const i = at ? steps.findIndex((s) => s.id === at.id) : -1;
    const s = i >= 0 ? steps[i] : null;
    const title = s && plain && !shown ? chooseTable(tTitle.textContent) : s ? whereWords(i, steps.length, OPERATIONS[s.op].tool, titleOf(shown, s), plain) : null;   // also the centre's title, and the strip's words
    const where = s ? `${title}.`
      : own ? own.words : `Every one of the ${steps.length} steps is done.${ctx.pendingNotes(shown).length ? ` ${ctx.pendingNotes(shown).join(' ')}` : ''}`;
    tWhere.textContent = where;
    strip.querySelector('.strip-where').textContent = title || where.replace(/\.$/, '');
    if ((s?.id ?? null) !== stripAt) { closeStrip(); stripAt = s?.id ?? null; }
    const run = s && RUN_WORDS[s.state] ? RUN_WORDS[s.state](s) : '';
    // The file: chosen through the tracker (its handle kept, where the browser gives one) before the
    // workflow starts, or after a reload when a step takes the file the workflow began with.
    let main = null;
    try { main = s && ctx.wf && !ctx.viewing ? mainInput(ctx.wf, s) || (s.op === 'read.columns' ? runner.inputsOf(ctx.wf, s.id).files : null) : null; } catch { main = null; }
    // Written out in the format it already has: ready to download as it is, and done once downloaded.
    const ready = !!(s && ctx.wf && !ctx.changed && !run && writesItself(s, page.ownTarget?.()) && main && sameRefs(main, ctx.chosenRefs));
    const partial = (s?.state === 'failed' || s?.state === 'cancelled') && s.partial ? Object.values(s.partial).flat()[0] : null;
    // Offered when the review is put away, or the one open is not of the match the workflow recorded.
    const openNow = page.review?.();
    const toReview = !ctx.viewing && !partial && ctx.reviewInput(s) && (!page.reviewShown?.() || (openNow && ctx.notTheMatch(s, openNow))) ? ctx.reviewInput(s) : null;
    const toCompare = !run ? ctx.compareInput(s) : null;
    // What the tracker says now: what is to be done next, in words, then any word about the last thing done.
    const op = s && OPERATIONS[s.op];
    let next = '';
    if (ctx.viewing) next = '';
    else if (!shown) {
      const words = fileKey(RECIPES[ctx.pending.key]) ? RECIPES[ctx.pending.key].files[fileKey(RECIPES[ctx.pending.key])].words : null;
      // A table may also be pasted, as a list of names (step 1's box): said where the workflow begins with one.
      next = !words ? 'Not started.' : /^The table\b/.test(words) ? 'Not started. Choose your table to begin (or paste a list of names).' : `Not started. Choose ${lower(words)} to begin.`;
    }
    // The matched places' locations: what would be done, in counts, before anything is (asked of the engine once); then one press.
    else if (s && s.op === 'locate' && ctx.wf && !ctx.changed && s.state !== 'running') {
      ctx.locateAsk(s);
      if (plain && ctx.loc.state === 'ready') next = locatePlain((locUnknown.checked && ctx.loc.withUnknownPlan.places) || ctx.loc.plan.places || []);
      else next = ctx.loc.state === 'asking' ? 'Counting the matched places whose location can be used…' : ctx.loc.state === 'failed' ? ctx.loc.words
        : `${locateWords(ctx.locCounts(), locUnknown.checked ? ctx.loc.withUnknownPlan.leftWhy : ctx.loc.plan.leftWhy)}${ctx.locCounts().use ? ` ${LOCATE_TEXT.point} Nothing is taken until you press the button.` : ''}`;
    }
    // The places seen on the map: said with how many locations there are to see, or that there is none yet.
    else if (s && s.op === VIEW && ctx.wf && !ctx.changed) {
      const went = currentInput(ctx.wf, s), n = went ? ctx.locationsOf(went) : null;
      next = n === 0 ? 'None of your places has a location yet, so the map has nothing to show. Say the step is done to go on; or open the map, put the places there by hand, and save there.'
        : `Open the map (“${mapWords(VIEW)}”)${n ? `: ${n.toLocaleString('en-GB')} ${n === 1 ? 'location is' : 'locations are'} on record` : ''}. Say when you have looked, and the step is done. A place you put there by hand is kept by saving on the map: the workflow then carries on with the file saved.`;
    }
    // The map's step has no "This step is done": its download in Chora does it, and nothing else can.
    else if (s && plain && s.op === 'review') next = PLAIN_REVIEW_NEXT;
    else if (s && op.kind === 'interactive') next = `This step is yours: it waits for ${(plain && PLAIN_WAITS[s.op]) || op.waitsFor}.${s.op === 'map.export' ? ' Open Chora, frame the view, and make the map there (“Make a map”).' : s.op === 'georeference.save' ? ' If you have saved them already, say that it is done.' : ' Say when it is done.'}`;
    else if (ready) next = `Ready to download: ${names(main)} is already in the format this workflow writes, so it is not converted into itself. Download it, and the step is done.`;
    else if (toCompare && sameRefs(main, ctx.chosenRefs)) next = `Press “Compare with ${names(toCompare)}”: the workflow kept that file for you, so there is none to find.`;
    else if (toReview && RECORDS.has(s.op)) next = `Press “Open the review (${toReview.name})”: the decisions you made are in it. Then press ${plain ? PRESS_SAVE : 'Finish, below the review'}.`;
    else if (s && !run && plain && WHG_STEPS.has(s.op)) next = 'Below, see what would be sent to the World Historical Gazetteer, then send it. The step is done when the answers are back.';
    // In plain words: the publishing steps say which entry of the list to choose and what the step does; the step that saves the decisions names its button as the page does.
    else if (s && !run && plain && PLAIN_PUBLISH[s.op]) next = publishNext(s.op);
    else if (s && !run && plain && RECORDS.has(s.op)) next = `Press ${PRESS_SAVE}.`;
    else if (s && !run) next = PRESS[s.op] ? `Press ${PRESS[s.op]} below.` : `Run ${OPERATIONS[s.op].tool ? `${OPERATIONS[s.op].tool}'s` : 'its'} ${lower(OPERATIONS[s.op].title)}; the step is done when the run finishes.`;
    // Written out in a format that cannot hold all the review decided: said before the run, with what does (rich R1).
    // (src/engine/plain.js, lossyWords: Linked Places Format and the tables keep each match as a link; the flat table also who decided it.)
    const lossy = s && ctx.wf && !ctx.changed && !run && s.op === 'convert' && main?.every((r) => r.type === 'dataset') && lossyWords(page.target?.(), 1) ? page.target() : null;
    const lost = lossy ? ctx.lossWords(lossy, ctx.identitiesOf(main)) : '';
    tracker.dataset.lossy = String(!!lost);
    if (ctx.centred) next = plainNext({ s, op, run, next, shown });
    const message = [ctx.note?.words, next, lost].filter(Boolean).join(' ');
    tMsg.textContent = message; tMsg.hidden = !message; tMsg.classList.toggle('warn', !!ctx.note?.warn);
    tSaid.textContent = [where, run, message].filter(Boolean).join(' ');
    // Not for the map's step: its download in Chora does it (mapped), and nothing chosen here could.
    doneB.hidden = !(s && op.kind === 'interactive' && s.op !== 'map.export' && !(plain && s.op === 'review') && !ctx.changed && ctx.wf);   // (in plain words the review has one button at its end, which does this step too: src/app.js, saveAndGoOn)
    doneB.textContent = plain ? doneWords(s?.op, ctx.onMapNow(), !!page.pasted?.()) : doneWords();
    if (plain && s) {
      // Not before it could be said: while the rows need numbers (that button goes on by itself), and until every region is settled.
      if (s.op === 'read.columns' && page.needsIds?.()) doneB.hidden = true;
      if (s.op === 'lookup.levels' && !page.regionsSettled?.()) doneB.hidden = true;
    }
    asIsB.hidden = !(s && s.op === 'place' && ctx.asIs === s.id && ctx.wf && !ctx.changed);
    backB.disabled = !ctx.wf || ctx.changed || !ctx.wf.steps.some((x) => x.state === 'done');
    restartB.hidden = ctx.changed?.action !== 'changed';
    leaveB.textContent = ctx.centred ? FLOW.leave : !shown ? 'Discard this workflow' : 'Leave the workflow';
    leaveB.classList.toggle('link', ctx.centred);
    downloadB.hidden = !ready;
    // The one link to where the step is done: Chora's map, or the map-image tool (hidden while that is shown: styles.css).
    const inGeoref = !!s && GEOREF_STEPS.has(s.op);
    choraB.hidden = !(s && (onMap(s.op) || inGeoref) && ctx.wf && !ctx.changed);
    choraB.textContent = inGeoref ? georefOpen() : mapWords(s?.op, plain);
    choraB.setAttribute('href', inGeoref ? '#georef' : '#chora');
    // The locate step's own controls: the box for sources with no licence stated (only where ticking it would use more), the one
    // press, a way on without, a way to count again after a failure; and, once done, a way to undo while it is the last step done.
    const atLoc = !!(s && s.op === 'locate' && ctx.wf && !ctx.changed && !ctx.viewing && s.state !== 'running' && ctx.loc), lc = atLoc ? ctx.locCounts() : null;
    // The box: only where ticking it would use a source with no licence stated, and in the number it would use (a place
    // matched to two such records, or to one beside a licensed one, would then have two that may be used, and is not among them).
    locUnknownP.hidden = !(lc && ctx.loc.withUnknownPlan.unknownUsed > 0);
    // (In plain words the places it would add are named, and what is written of them is said in the same sentence.)
    const byName = plain && lc ? (ctx.loc.withUnknownPlan.places || []).filter((x) => x.status === 'use' && x.unknown).map((x) => x.label) : [];
    locUnknownP.lastElementChild.hidden = byName.length > 0;
    if (lc) locUnknownWords.textContent = byName.length ? LOCATE_PLAIN.unknown(byName) : LOCATE_TEXT.unknownBox(ctx.loc.withUnknownPlan.unknownUsed, ctx.loc.plan.counts.unknownLicence);
    const held = lc?.use ? page.contributor?.() || null : null;
    locWho.hidden = !lc?.use;
    if (lc?.use) {
      // With the box ticked, only the name held on this page will do; without, the review's own reviewer is taken where none is held.
      const fromReview = !held && !locUnknown.checked && ctx.loc.reviewer;
      locWho.textContent = plain ? LOCATE_PLAIN.who(held?.name || (fromReview ? ctx.loc.reviewer : null)) : LOCATE_TEXT.who(held?.name || (fromReview ? ctx.loc.reviewer : null), !!fromReview);
      locWho.classList.toggle('warn', !held && !fromReview);
    }
    locGoB.hidden = !(lc && lc.use);
    if (lc?.use) locGoB.textContent = (plain ? LOCATE_PLAIN : LOCATE_TEXT).go(lc.use);
    locSkipB.hidden = !(atLoc && ctx.loc.state !== 'asking');
    locSkipB.textContent = LOCATE_TEXT.skip(lc?.use || 0);
    locAgainB.hidden = !(atLoc && ctx.loc.state === 'failed' && !!ctx.loc.files);
    locUndoB.hidden = !ctx.locateUndoable();
    locEl.hidden = locUnknownP.hidden && locGoB.hidden && locSkipB.hidden && locAgainB.hidden && locUndoB.hidden;
    if (ready && !ctx.centred) {
      downloadB.textContent = `Download ${names(main)}`;
      tList.querySelector('li.is-current .track-body')?.append(el('span', { className: 'track-run', textContent: 'Ready to download' }));
    }
    const begun = ctx.wf ? ctx.wf.files[fileKey(recipeOf(ctx.wf) || { files: {} })] : null;
    const needStart = !shown || (main && begun && main.every((r) => begun.some((x) => x.sha256 === r.sha256)) && !sameRefs(main, ctx.chosenRefs) && !main.every((r) => !!heldFor(r)));
    pickB.hidden = !needStart;
    pickB.textContent = ctx.keptHandle && ctx.wf ? `Open ${ctx.keptHandle.name} again` : 'Choose the file';
    const usable = main && !sameRefs(main, ctx.chosenRefs) && main.every((r) => !!heldFor(r)) ? main : null;
    useB.hidden = !usable || needStart; if (usable) useB.textContent = `Use ${names(usable)}${fromWhere(ctx.wf, s, usable)}`;
    reopenB.hidden = !partial;
    reviewB.hidden = !toReview;
    compareB.hidden = !toCompare || needStart || !!usable;
    if (toCompare) compareB.textContent = `Compare with ${names(toCompare)}${fromWhere(ctx.wf, s, toCompare)}`;
    if (toReview) reviewB.textContent = `Open the review (${toReview.name})`;
    if (ctx.centred && s) {
      // A step that is about to run by itself, or is running, has no button; its file is put in place without a word.
      const mine = usable && startFiles(ctx.wf).some((r) => usable.some((u) => u.sha256 === r.sha256)), moving = ctx.going === s.id || s.state === 'running';
      const ready_ = !!ctx.wf && !ctx.changed && !moving && !needStart && !usable && !toCompare;
      if (usable) useB.textContent = mine ? FLOW.goOnWith.mine(names(usable)) : FLOW.goOnWith.made;
      if (toCompare) compareB.textContent = FLOW.compareAgain;
      if (moving) for (const b of [useB, compareB, reviewB]) b.hidden = true;
      runB.hidden = !(ready_ && (runsItself(ctx.wf.recipe.key, s.id) || RECORDS.has(s.op)));
      runB.textContent = s.title;
      if (!runB.hidden) reviewB.hidden = true;
      onB.hidden = !(ready_ && s.op === 'lookup' && ctx.wf.earlier?.answered && heldFor(ctx.wf.earlier.work[0]));
      onB.textContent = FLOW.goOnToReview;
      // The file made and not yet on the computer: the same press again, and the list of formats beside it.
      downloadB.hidden = ctx.made?.id !== s.id;
      if (!downloadB.hidden) downloadB.textContent = FLOW.download.again(ctx.made.name);
      if (s.op === 'review' && toReview) doneB.hidden = true;   // nothing is decided on a review that is not open
    } else runB.hidden = onB.hidden = true;
    if (partial) reopenB.textContent = heldFor(partial) ? `Reopen ${partial.name}` : `Choose ${partial.name} again`;
    if (s && !ctx.changed && !ctx.viewing) {
      const p = ctx.wf ? { title: recipeOf(ctx.wf)?.title } : plan(ctx.pending.key, ctx.pending.answers);
      // The locate step has no tool of its own in the centre: what it would do is said there too, as in the tracker.
      onStep({ id: s.id, n: i, title, tool: PAGE_TOOL[s.op] ?? null,
        // (In plain words nothing is said twice: what to do is in the tracker's own message, which is in the centre too.)
        text: ctx.centred ? '' : `Methodos, ${p.title}.${op.kind === 'interactive' && op.waitsFor ? ` This step is yours: it waits for ${op.waitsFor}.` : ''}${s.op === 'locate' && next ? ` ${next}` : ''}`,
        link: ctx.centred ? null : onMap(s.op) ? { href: '#chora', words: mapWords(s.op, plain) } : GEOREF_STEPS.has(s.op) ? { href: '#georef', words: georefOpen() } : null });
    } else onStep(null);
    // Ready to download as it is: Download is the one primary action, so Convert, beside it in the centre, is not marked as one (simple S12).
    if (ready && !ctx.centred) document.getElementById('convert')?.classList.remove('primary');
    // The result of an earlier step's run, put away by the host as the workflow went on (src/app.js), is
    // summed up in that step's row, with a way to show it again.
    const parked = page.parked?.();
    const row = parked && tList.querySelector(`li[data-step="${CSS.escape(parked.step)}"][data-state="done"]`);
    if (row && !row.querySelector('.track-result')) row.append(el('span', { className: 'track-result' }, `${parked.words} `, el('button', { type: 'button', className: 'link track-reopen', textContent: 'Show its result' }))), ctx.foldDone();
    // Read-only: nothing of it can be done here; only copied, downloaded, or closed.
    sharedEl.hidden = !ctx.viewing;
    projectEl.hidden = !!ctx.viewing; backB.hidden = !!ctx.viewing; leaveB.hidden = !!ctx.viewing;
    if (ctx.viewing) {
      for (const b of [doneB, asIsB, pickB, useB, compareB, reopenB, reviewB, restartB, downloadB, choraB, locEl, runB, onB]) b.hidden = true;
      q(sharedEl, '#methodos-shared-words').textContent = `Read-only: “${ctx.viewing.title || shown.name || tTitle.textContent}”, shared with you through the World Historical Gazetteer, as it was last saved there (version ${ctx.viewing.version}). Nothing in it can be changed or run here: make your own copy to carry on with it, or download it as a project file.`;
    }
    ctx.drawQuest(); ctx.drawEnd(ctx.centred);
    requestAnimationFrame(ctx.headings);
    ctx.showKept();
    ctx.projectShow();
    ctx.stepButtons();
    // Focus on the tracker's heading, or, at a phone's width, where the heading is not shown, on its strip.
    if (focus) show(strip.offsetParent ? strip : q(tracker, 'h2'));
  }
  /**
   * What to do at the step at hand, in plain words, in the centre; '' where the step's button says it all. A step that
   * stopped says why, unless the page has said so itself where the lookup is (page.lookupSaid).
   */
  function plainNext({ s, op, run, next, shown }) {
    if (!shown) return ctx.note?.warn ? '' : 'Choose your table to begin (or paste a list of names).';
    if (!s) return '';
    if (ctx.made?.id === s.id || ctx.quest) return '';
    if (run && s.state !== 'waiting') return s.state === 'running' || (WHG_STEPS.has(s.op) && page.lookupSaid?.()) ? '' : run;
    if (s.op === 'read.columns' && page.pasted?.()) return `${PLAIN_COLUMNS.pasted.next} “${doneWords(s.op, false, true)}”.`;
    if (s.op === 'read.columns') return page.table?.() === 'table' ? `Check what each column of your table holds, below.${page.needsIds?.() ? '' : ` Then press “${doneWords(s.op)}”.`}` : '';
    if (s.op === 'lookup.levels') return page.regionsSettled?.() ? 'Every region is decided. Next, your places are looked for inside them.' : '';   // (which are still to decide is said there by the page, by name: src/app.js, regionsLead)
    if (s.op === 'review') {
      const t = page.reviewTally?.();
      if (!t) return 'Your suggestions are ready to decide on.';
      return t.none.length === t.total && !t.decided ? '' : t.open && !t.toSave ? PLAIN_REVIEW_FIRST : PLAIN_REVIEW_NEXT;   // (nothing found for any: the review says so, with the ways on)
    }
    if (s.op === 'lookup' && !onB.hidden) return FLOW.stillThere;
    if (s.op === 'lookup') return page.regionsBegun?.() ? 'Each place is looked for inside its own region.' : '';
    if (s.op === VIEW) { const went = currentInput(ctx.wf, s); return lookAtMap(went ? ctx.locationsOf(went) : null); }
    if (runsItself(ctx.wf.recipe.key, s.id) || (s.op === 'convert' && ctx.writesResult(s))) return '';
    return next;
  }

  // The review changed (a decision, a lookup's batch): what is said of it is drawn again, once for as many changes as come together.
  let redraw = null;
  const reviewChanged = () => { if (ctx.centred) redraw ??= setTimeout(() => { redraw = null; if (ctx.centred && !ctx.active) render(false); }, 0); };

  Object.assign(ctx, { strip, closeStrip, render, reviewChanged });
}
