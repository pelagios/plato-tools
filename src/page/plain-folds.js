// What a scholar-facing workflow puts away on the page: the parts of step 2 that are not the step's own, folded, and its plain words
// in place of the page's own; all put back as they were when the workflow is left.
import { variantWords as VW } from '../engine/words.js';
import { LOOKUP_SAID as LW } from '../engine/plain-review.js';
import { PLAIN_SUGGESTIONS } from '../engine/plain-panels.js';
import { shows } from '../engine/plain-flow.js';
import { EXPERT_SUMMARY, EXPERT_NOTE, PLAIN_FINISH, PLAIN_PARTS, FINISH_EXPERT_SUMMARY, FINISH_EXPERT_NOTE, LOOKUP_EXPERT_SUMMARY, LOOKUP_EXPERT_NOTE, plainCites } from '../engine/plain.js';
import { PLAIN_PANEL } from '../engine/plain-steps.js';
import { $, table, review, isPlain } from './shared.js';
import { sayChosen, input } from './files.js';
import { isTable, renderColumns, renderColumnWarnings } from './columns.js';
import { idsUnder, columnsFold, asksUnder } from './column-offers.js';
import { LOOKUP_STEPS } from './tools.js';
import { scopeUi, methodos, workflowStep } from './methodos-host.js';
import { finishWords, redrawReview } from './review.js';
import { fillChoices, refreshPreview } from './lookup.js';
import { reviewWork, tokenHelp } from './lookup-service.js';
import { wikidata } from './wikidata.js';
import { citedSources } from './lookup-place.js';
import { hasRegions, drawRegions, regionIdentityWords } from './regions.js';
import { label } from '../lib/press.js';

// What step 2 holds besides a workflow step's own action, by a key: in a scholar-facing workflow each is put into the fold
// "More options (for experts)" (#expert) unless it is the step's own, and put back where it was when the workflow is left.
const EXPERT_PARTS = {
  main: '#action > .actions[data-tools="check convert figures"]', cubing: '#action > .actions.cubing', candidates: '#action > .actions.candidates', versions: '#action > .actions.versions',
  publishing: '#action > .actions.publishing', matching: '#action > .actions.matching', mapping: '#action > .actions.mapping', lookup: '#lookup', options: '#options',
};
const expertNodes = Object.fromEntries(Object.entries(EXPERT_PARTS).map(([k, sel]) => [k, document.querySelector(sel)]));
const movedMarks = new Map();
/** `node` put into `into` (a fold, the place under the step's title), or, with none, back where it was. */
export function put(node, into = null) {
  const mark = movedMarks.get(node);
  if (into) { if (!mark) { const m = document.createComment('moved'); node.before(m); movedMarks.set(node, m); } if (node.parentElement !== into) into.append(node); }
  else if (mark) { mark.replaceWith(node); movedMarks.delete(node); }
}
// The parts of the box of step 2 that are one step's own in a scholar-facing workflow, by the keys of plain-flow.js (SHOWS): hidden at every other step.
const STEP_PARTS = { columns: ['#columns'], reading: ['#reading'], spellings: ['#spellings'], preview: ['#action > .previewing', '#preview-result'] };
const stepNodes = Object.entries(STEP_PARTS).map(([k, sels]) => [k, sels.map((x) => document.querySelector(x))]);
const LOOKUP_GO = ['lookup-allow-card', 'regions-offer', 'regions-go', 'regions-open', 'lookup-permission', 'lookup-go', 'lookup-progress'];   // what a lookup is run with, put under the step's title
// The folds within a step's own panel, in a scholar-facing workflow: in the lookup, the service, the other names and spellings, the language, the
// filters and the queries exactly as sent (which places, and the button, are the choices left); at the review's end, the two ways of treating a
// changed decision and the candidate set (which the save makes for itself where the workflow needs it: finishReview). Each part is put into its
// fold, closed, and put back where it was when the workflow is left.
const INNER_FOLDS = [
  { box: 'lookup-expert', body: 'lookup-expert-body', summary: LOOKUP_EXPERT_SUMMARY, note: LOOKUP_EXPERT_NOTE, parts: ['#lookup .lookup-service', '#lookup-advanced', '#lookup-which'] },
  { box: 'finish-expert', body: 'finish-expert-body', summary: FINISH_EXPERT_SUMMARY, note: FINISH_EXPERT_NOTE, parts: ['#save-review', '#save-review-note', '.review-end .draft-answers', '.review-end .candidate-export'] },
].map((f) => ({ ...f, nodes: f.parts.map((sel) => document.querySelector(sel)) }));
const innerMarks = new Map();
// The page's own words for what a scholar-facing workflow says in plain ones (index.html, data-plain-words; the list beside "Prepare").
$('lookup-variants-text').textContent = VW.option;
const OWN_WORDS = new Map([...document.querySelectorAll('[data-plain-words]')].map((e) => [e, e.textContent]));
const OWN_PARTS = new Map([...document.querySelectorAll('#part option')].map((o) => [o, o.textContent]));
let plainShown = false;
/** Whether a part of a fold is folded now: which places are looked up is a choice only once some have been. */
const foldsNow = (node) => !(node.id === 'lookup-which' && reviewWork()?.lookups?.length && !hasRegions());
export function foldParts(plain) {
  for (const f of INNER_FOLDS) {
    const box = $(f.box), body = $(f.body);
    for (const node of f.nodes) {
      const fold = plain && foldsNow(node);
      if (fold && node.parentElement !== body) { const mark = document.createComment('expert'); node.before(mark); innerMarks.set(node, mark); body.append(node); }
      if (!fold && node.parentElement === body) { innerMarks.get(node).replaceWith(node); innerMarks.delete(node); }
    }
    box.hidden = !plain;
    if (!plain) box.open = false;
    box.querySelector('summary').textContent = f.summary; box.querySelector('.expert-note').textContent = f.note;
  }
}
/** The lookup's and the review's own parts in plain words, their expert's choices folded (a scholar-facing workflow), or as they are (outside one). */
function plainWords(plain) {
  foldParts(plain);
  for (const [e, own] of OWN_WORDS) e.textContent = plain ? (PLAIN_PANEL[e.dataset.plainWords] ?? PLAIN_FINISH[e.dataset.plainWords] ?? PLAIN_SUGGESTIONS[e.dataset.plainWords]) : own;
  label($('convert'), plain && methodos?.targetAt?.()?.choices?.length ? 'Download' : 'Convert');
  for (const [o, own] of OWN_PARTS) o.textContent = plain ? PLAIN_PARTS[o.value] : own;
  finishWords(plain);
  // The preview puts the queries exactly as sent where they belong (the fold, or under its own words), and a review open says what saving cites in the
  // words of the page as it now is: both drawn again when that changes (once the page's own script has run to its end: this is first called before it has).
  if (plain !== plainShown) { plainShown = plain; queueMicrotask(() => { scopeUi?.show(); tokenHelp(); fillChoices(); if (table.columns && isTable(input)) { renderColumns(); sayChosen(); } else columnsFold(); refreshPreview(); if (review.work) $('finish-cites').textContent = (plain ? plainCites : LW.cites)(citedSources()); regionIdentityWords(); if (!$('regions').hidden) drawRegions(); wikidata.refresh(); redrawReview(); }); }
}
/**
 * In a scholar-facing workflow, step 2 shows what is the step's own and nothing else, by the list in plain-flow.js (shows):
 * the columns at the first step alone, the token and the places at the lookup; what runs the step is under its title (#step-own).
 * The rest (Check and Convert, which run by themselves, the Data Cube, candidate sets, the version check and revision,
 * publishing, matching with another dataset, the options, the map's link) is in one fold, closed, "More options (for
 * experts)". Outside such a workflow every part is where it was.
 */
export function expertFold() {
  const plain = isPlain(), op = workflowStep?.op || '', body = $('expert-body'), box = $('expert'), mine = shows(op), under = $('step-own');
  const writing = plain && op === 'convert' && !!methodos?.targetAt?.()?.choices?.length, asks = plain && LOOKUP_STEPS[op];
  // Under the title: the format and Download, at the step that writes the result; Prepare, at a publishing step; Send, and what is said of it, at a lookup.
  const own = { main: writing, publishing: mine.includes('publishing'), lookup: mine.includes('lookup') || mine.includes('token'), options: mine.includes('options') || mine.includes('base') };
  for (const [key, node] of Object.entries(expertNodes)) {
    if (!node) continue;
    put(node, !plain ? null : !own[key] ? body : key === 'main' || key === 'publishing' ? under : null);
  }
  for (const id of LOOKUP_GO) put($(id), asks ? under : null);
  $('lookup').classList.toggle('token-only', plain && op === 'lookup.levels');
  for (const [key, nodes] of stepNodes) for (const n of nodes) n?.classList.toggle('off-step', plain && !mine.includes(key));
  // Nothing of the box is the step's own: what is left of it is the fold.
  $('action').classList.toggle('only-more', plain && !mine.length);
  under.hidden = !under.children.length;
  // Everything put in the fold is there to be used, whatever tool the step has (chooseTool shows the parts of one tool alone).
  if (plain) for (const n of [...body.children, ...body.querySelectorAll('[data-tools]')]) n.hidden = false;
  box.hidden = !plain || !body.children.length;
  if (!plain) box.open = false;
  box.querySelector('summary').textContent = EXPERT_SUMMARY; box.querySelector('.expert-note').textContent = EXPERT_NOTE;
  plainWords(plain);
  if (!plain || op !== 'read.columns' || !table.columns) { idsUnder(false); asksUnder(false); $('columns').classList.remove('is-pasted'); }
  if (table.columns && $('columns-warnings')) renderColumnWarnings();   // what is said of the columns follows the step, and the answer on regions
  // The step is said in the centre's title: step 2's own heading ("Check it, convert it, …") is for the tools used on their own.
  $('action-h').hidden = plain;
  methodos?.onePrimary?.();
}
