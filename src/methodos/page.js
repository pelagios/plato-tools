// Methodos on the page: the interview, and the tracker that keeps the user's place in the workflow
// it chooses (docs/plans/methodos.md, sections 3 and 4.4, and phase 3 of section 9). Two
// self-contained components, each mounted on an element the host gives it, so that where they sit on
// the page can change without changing them; the host (src/app.js) is told the step the workflow is
// at through onStep, and narrows step 2 to that step's tool (#tool=) and says the step in #for-tool.
// A visitor who never opens Methodos sees the page as it was: nothing here runs until they do, bar
// reading the store for a workflow kept from before.
import { HAVE, WANT, choose, questionsFor, answersFor, answered, plan, feedbackUrl, baseAsked, baseAnswer, baseWhy } from '../engine/methodos/interview.js';
import { OPERATIONS } from '../engine/methodos/operations.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import * as runner from '../engine/methodos/runner.js';
import { refsOf, refsDiffer } from '../engine/methodos/handoffs.js';
import { atBoundary, reconcile, restartRemaining, recordOf } from '../engine/methodos/record.js';
import { writeProject, readProject, projectName, ProjectError, blobSource, newerWords } from '../engine/methodos/project.js';
import { fmtBytes, LOCATE_TEXT, locateWords, summary } from '../engine/words.js';
import { splitMatching } from '../engine/hermes/cluster.js';
import { outputStore } from './outputs.js';
import { stepAt, currentInput, startFiles, keptBy, keptFor, keptWords, distinct, projectWords, notKept } from './seams.js';
import { regionsSettled, notReviewed, relateProblem, unexported, reviewDiffers, writesItself, columnsProblem } from '../engine/methodos/containment.js';
import { stepMark, whereWords, lower } from './layout.js';
import { whgAsk as whgUpFront, WHG_ASK, WHG_OPS } from './whg-ask.js';
import { lossyWords, toolTip, PLAIN_WAITS, PLAIN_REVIEW_NEXT, PLAIN_REVIEW_FIRST, PLAIN_MAP, PLAIN_PUBLISH, plainPart, publishNext, PRESS_SAVE, onlyDecisions, decisionsSummary, ownPlaces, outcome } from '../engine/plain.js';
import { FLOW, STAGES, stagesOf, runsItself, backTo as lastOwn, reviewTally, downloadName, flatTally, brief, endCard, anyAnswer, faultyRows } from '../engine/plain-flow.js';
import { PASTED_FILE_NAME } from '../engine/hermes/pasted.js';
import { PLAIN_COLUMNS } from '../engine/plain-columns.js';
import { MODEL, mapOffer, chooseTable, PLAIN_ASKS, PLAIN_BASE, notIncluded, doneWords, locatePlain, LOCATE_PLAIN, lookAtMap } from '../engine/plain-steps.js';
import { whyWords, shareLink, ENROL, WorkbenchError, WORDS, capWords } from '../engine/workbench.js';
import { stateOf, fromSnapshot } from './whg.js';

// The input of each automatic operation that the page's run takes from the files chosen in step 1: a
// run is the step's only if those files are the ones the step takes (by size and SHA-256).
const MAIN = { check: 'files', 'check.cube': 'dataset', convert: 'files', compare: 'later', revise: 'later', 'publish.report': 'dataset', 'publish.mint': 'dataset', 'publish.site': 'dataset',
  'publish.w3id': 'dataset', match: 'subjects', lookup: 'subjects', 'lookup.levels': 'subjects', apply: 'subjects', 'relate.containment': 'subjects' };
// The page's run that does a step whose operation is not a run of its own: recording the decisions with
// the region each place is in is Krisis's Finish (its 'apply' run), on a review whose candidates are exported.
const RUN_OF = { 'relate.containment': 'apply' };
const runOf = (op) => RUN_OF[op] || op;
// The steps done in Chora, on the map (#chora): drawing on a dataset that went to it, tracing a map into a new one, or
// making a map of the dataset's places to share ("Make a map", #37).
const CHORA_STEPS = new Set(['place', 'trace', 'map.export']);
// The step at which the places are seen on the map before they are written out: it opens the map as those do, in its own
// words, and is done by saying so (the dataset handed on as it is), or by a dataset saved on the map from it (placed).
const VIEW = 'map.view';
const onMap = (op) => CHORA_STEPS.has(op) || op === VIEW;
// (In a workflow in plain words, a recipe's `plain`, the map is named as the map: src/engine/plain.js, PLAIN_MAP.)
const mapWords = (op, plain = false) => (op === VIEW ? 'See your places on the map' : plain ? PLAIN_MAP.open : 'Open Chora');
// The steps done in the map-image tool (#georef; src/georef/app.js): the image placed there, and its files saved from there.
// The tool's name is kept in one place (src/engine/georef/author.js) and written into the page as it is built: it is read from
// the page here, never spelt.
const GEOREF_STEPS = new Set(['georeference', 'georeference.save']);
const georefName = () => document.querySelector('#georef-h [data-georef-name]')?.textContent.trim() || 'the map image tool';
const georefOpen = () => `Open “${georefName()}”`;
/**
 * A step's tool and what it does, in a row of a list of steps: "Hermes: Match the columns to PLATO"; in a workflow in plain
 * words (a recipe's `plain`), the act first and the tool's own name after it, small, titled "Hermes: the tool that does this".
 */
function stepWords(s, plain, now = false) {
  const act = el('span', { className: 'track-act', textContent: s.title });
  if (!s.tool) return [act];
  const tool = el('span', { className: 'track-tool', textContent: s.tool });
  if (!plain) return [tool, ': ', act];
  // Its tooltip (src/lib/tooltip.js, data-tip: never a title attribute) at the step at hand alone: a tooltip's element is a stop for the keyboard, and a list of eleven steps would add eleven.
  if (now) tool.dataset.tip = toolTip(s.tool);
  return [act, ' ', tool];
}
/** What to put right, from a run's report with errors or a run that did not finish (as adapters.js's problemOf, without the engine). */
function problemOf(r) {
  const errors = r?.report?.errors || 0;
  if (!errors && !r?.incomplete) return null;
  const items = (r.report?.items || []).filter((i) => i.severity === 'error');
  return { words: items.slice(0, 3).map((i) => i.message).join(' ') || 'The data could not be read to the end, so nothing was written.', errors };
}

// The button that runs each automatic step, in its own words on the page (index.html): what the tracker says to press.
const PRESS = { check: 'Check', 'check.cube': 'Check the Data Cube', convert: 'Convert', compare: 'Compare with the earlier version…', revise: 'Revise against the earlier version…',
  match: 'Match with another dataset…', apply: 'Finish', 'relate.containment': 'Finish', 'publish.report': 'Prepare', 'publish.mint': 'Prepare', 'publish.site': 'Prepare', 'publish.w3id': 'Prepare' };
// The steps that record a review's decisions: the review they take is offered again ("Open the review") when it is not open (robust R-08).
const RECORDS = new Set(['apply', 'relate.containment']);
/**
 * How many attestations of a PLATO JSON file say which places are the same (each has "identities"), read as a stream; or,
 * with `key` "geometries", how many give a location.
 */
async function identitiesIn(file, key = 'identities') {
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

// Agora's parts, each in the words of its entry in the page's list beside "Prepare" (index.html, #part): what began()
// says when a run prepared another part than the step's. The browser checks read the two together.
const PARTS = { 'publish.report': 'Report on its description, and write the deposit metadata', 'publish.mint': 'Give every attestation a permanent address',
  'publish.site': 'Make a website for GitHub Pages', 'publish.w3id': 'Write the w3id redirect rules' };
// Each operation's tool on this page: the key of #tool=<key> (src/app.js, TOOLS), or null where the
// step is done elsewhere (Hermes's columns, at the drop zone; Chora, on the map, at #chora).
const PAGE_TOOL = {
  check: 'check', 'check.cube': 'figures', convert: 'convert', compare: 'versions', revise: 'versions', match: 'match', lookup: 'match', 'lookup.levels': 'match', review: 'match', apply: 'match', 'wikidata.items': 'match',
  'relate.containment': 'match', 'publish.report': 'publish', 'publish.mint': 'publish', 'publish.site': 'publish', 'publish.w3id': 'publish',
};
// The tools that the interview names when no workflow fits: their names, and where each is chosen.
const TOOL_LINKS = {
  read: ['Hermes', '#files', 'bring your file into PLATO'], check: ['Elenchos', '#tool=check', 'check it'], convert: ['Metaphrasis', '#tool=convert', 'convert it'],
  figures: ['Arithmos', '#tool=figures', 'figures as RDF Data Cube'], versions: ['Mneme', '#tool=versions', 'compare two versions'],
  publish: ['Agora', '#tool=publish', 'prepare it for publishing'], match: ['Krisis', '#tool=match', 'match it with another dataset, or a gazetteer'],
  chora: ['Chora', '#chora', 'see it on the map, and draw places'],
  get georef() { return [georefName(), '#georef', 'place a map image on the world map']; },
};
// The steps that ask the World Historical Gazetteer, which answers only queries that carry an account's token; its site; and
// the example files the page offers in step 1 (index.html, #try-files: the browser checks read the two addresses together).
const WHG_STEPS = WHG_OPS;   // the steps that ask the World Historical Gazetteer (whg-ask.js)
const WHG_SITE = 'https://whgazetteer.org/';
const EXAMPLES = './try/plato-tools-try-files.zip';
/**
 * One step of a list, as a row: a disabled checkbox (ticked when done, marked when current: layout.js,
 * stepMark), labelled by the step, whose state is also said in words, visually hidden, for a screen reader.
 * The state stays in li[data-step][data-state], which the browser checks read.
 */
function stepRow(id, st, ...body) {
  const m = stepMark(st);
  const li = el('li', { className: `track-step is-${st}` });
  li.dataset.step = id; li.dataset.state = st;
  if (m.current) li.setAttribute('aria-current', 'step');
  const box = el('input', { type: 'checkbox', className: 'track-check', disabled: true, checked: m.checked });
  if (m.current) box.dataset.current = '';
  li.append(el('label', { className: 'track-label' }, box,
    el('span', { className: 'track-body' }, el('span', { className: 'track-state visually-hidden', textContent: m.words }), ' ', ...body)));
  return li;
}
/** The heading a workflow in plain words lists its next steps under (plain-flow.js, STAGES), before the row `n` of `rows` where it changes; or null. */
function stageRow(rows, n) {
  const at = stagesOf(rows.map((r) => r.op));
  if (n && at[n] === at[n - 1]) return null;
  const li = el('li', { className: 'track-stage', textContent: STAGES[at[n]] });
  li.dataset.stage = STAGES[at[n]];
  return li;
}
/** What a workflow cannot carry (its recipe's `cannot`), each sentence a list item. */
const cannotItems = (cannot) => cannot.map((c) => el('li', { textContent: c }));
// The steps that are followed: a step not yet available is shown, and skipped.
const runs = (p) => p.steps.filter((s) => s.available === true);
const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k) => k != null)); return e; };
const show = (node) => { node.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); node.focus({ preventScroll: true }); };

/**
 * A list of a workflow's steps, each with its state in words (not only in colour): done, now, to come,
 * or not yet available and why (skipped, and not counted); the last says what was not done (`notes`).
 */
function stepList(list, steps, at, done, notes = [], plain = false) {
  list.replaceChildren();
  list.classList.toggle('plain', plain);
  for (const [n, s] of steps.entries()) {
    const st = s.available !== true ? 'unavailable' : done.includes(s.id) ? 'done' : s.id === at ? 'current' : 'todo';
    if (plain) list.append(...[stageRow(steps, n)].filter(Boolean));
    list.append(stepRow(s.id, st, ...stepWords(s, plain, st === 'current'),
      st === 'unavailable' ? el('span', { className: 'track-why', textContent: s.available }) : null,
      n === steps.length - 1 && notes.length ? el('span', { className: 'track-end', textContent: notes.join(' ') }) : null));
  }
}

/**
 * Mount Methodos: `banner` is the one line that opens the interview, hidden while the interview is
 * open or a workflow is followed; `interview` and `tracker` are the two components' elements
 * (index.html); `store` is phase 2's store (src/methodos/store.js, workflowStore()); `onStep(step)` is
 * told each step the workflow comes to, as { id, n, title, tool, text, link } (n: its place among the
 * steps followed, from 0; title: "Step n of N: Tool, what it does"; tool: a #tool= key or null; text: what
 * #for-tool says of the workflow, the step itself left to the title), and null
 * when it is left or every step is done. `page` is what the host gives of itself:
 *   files()          the files chosen in step 1;          choose(files)  choose these in step 1;
 *   pick()           open step 1's file picker;           output(name)   a File the last run wrote;
 *   ready()          a promise, settled when the engine is ready for a file;
 *   mapping()        the matching of columns shown, or null;
 *   reading()        optional: how the table is read, where a run must be told ({ sheet, headingRow, firstRowIsPlace }), or null;
 *   numbered()       optional: whether the rows of the table are numbered for ids ("Number the rows"), no column being the id;
 *   target()         the format chosen to convert to, as a conversion's target key;
 *   compareWith(files)  run the version check of the files chosen against `files`, as "Compare with the earlier version…" does once they are chosen;
 *   applyMapping(m, name)  show the matching `m` (as mapping() gave it, kept under `name`) for the table chosen, as a saved
 *                    matching loaded is; false when the file chosen is not a table, or is not recognised yet;
 *   review()         the review open, as { text, name }, or null;   reviewShown()  whether it is on the page;
 *   openWork(file)   open a Krisis work file, as "Resume a review" does;  pickWork()  choose one;
 *   ownTarget()      the format of the files chosen, as a conversion's target key, or null;
 *   base()           the base address in Options;  setBase(v)  write one there (the one store of it);
 *   forgetKept()     let the file kept from the main page go (src/lib/kept-file.js), with "Clear them";
 *   letGo(files)     a workflow is let go: keep the user's own files it held as the main page's kept file.
 *   parked()         the result of an earlier step's run, put away as the workflow went on, as { step, words }, or null;
 *   reopenResult()   show that result again.
 *   saveTarget(name) where a project is saved, asked for at the click: a promise of { write(chunk),
 *                    close(), abort() }, or of null when the user closed the save dialogue;
 *   secrets()        what a project must never hold (the WHG token), to refuse a part that does;
 *   openReview(file, files)  open a review read from a project, on `files` (chosen first, if none is).
 *   hasToken()       whether the WHG token is held;   askToken()  show the WHG section's token field, the focus in it;
 *   collaborate(el)  the "Needs permission" line for collaborate:whg, in `el`;   shareBase()  the page's own address.
 * `whg` is the page's dealings with WHG's Workbench (src/methodos/whg.js, whgProjects()), or null.
 * `build` is { version, commit } of these tools, written into a project; `projectFile` the input that chooses a project to
 * open, and `projectSaid` where what came of it is said while the tracker is not shown.
 * Returns { open(), chosen(files), placed(files), began(run), ended(run), keepChanged(on), id(), following(), viewShared(token),
 * openFromWhg(), shareTokens() }:
 * the host tells it the files chosen, the dataset a save in Chora wrote (placed), and each run of a tool as
 * it begins ({ op, files }) and ends ({ op, report, outputs, incomplete } or { op, error, partial } or
 * { op, waiting } or { op, cancelled }).
 */
export function mountMethodos({ banner, interview, tracker, store, onStep, onScope, tools, page, outputs = null, build = null, projectFile = null, projectSaid = null, whg = null }) {
  const q = (root, sel) => root.querySelector(sel);
  const have = q(interview, '#mq-have'), want = q(interview, '#mq-want'), more = q(interview, '#mq-more');
  const verdict = q(interview, '#methodos-verdict'), planEl = q(interview, '#methodos-plan');
  const startB = q(interview, '#methodos-start'), gridB = q(interview, '#methodos-grid'), heading = q(interview, 'h2');
  const yesNo = {};
  let choice = null, pending = null;

  // ---- The interview: two questions, and a third group of yes-or-no ones (each with its default where the recipe gives one), as radio buttons, each group a fieldset with its question as legend.
  const radios = (fs, name, items) => {
    const box = el('div', { className: 'choices' });
    for (const { key, words } of items) box.append(el('label', {}, el('input', { type: 'radio', name, value: key }), ' ', words));
    fs.append(box);
  };
  radios(have, 'methodos-have', HAVE);
  radios(want, 'methodos-want', WANT);
  const picked = (name) => q(interview, `input[name="${name}"]:checked`)?.value;

  /** Whether what the answers lead to is said in plain words (Map your data). */
  const plainChoice = () => choice?.kind === 'recipe' && !!RECIPES[choice.recipe]?.plain;
  function askMore() {
    for (const n of [...more.children]) if (n.tagName !== 'LEGEND') n.remove();
    const qs = questionsFor(choice);
    more.hidden = !qs.length;
    for (const { key, question, answers, default: dflt } of qs) {
      const fs = el('fieldset', { className: 'yes-no' }, el('legend', { textContent: (plainChoice() && PLAIN_ASKS[key]) || question }));
      fs.dataset.ask = key;
      const box = el('div', { className: 'choices' });
      // A question whose two answers are two ways of doing a thing says them in its own words, and has the one it defaults to chosen.
      for (const [v, w] of [['yes', answers?.[0] ?? 'Yes'], ['no', answers?.[1] ?? 'No']]) {
        const input = el('input', { type: 'radio', name: `methodos-ask-${key}`, value: v });
        const given = typeof yesNo[key] === 'boolean' ? yesNo[key] : dflt;
        if (typeof given === 'boolean') input.checked = given === (v === 'yes');
        box.append(el('label', {}, input, ' ', w));
      }
      fs.append(box); more.append(fs);
    }
  }

  // The base address, asked only for a workflow that mints addresses (interview.js baseAsked): one
  // field, pre-filled from Options' and written back there as it is typed, so that it has one store.
  const texts = {};
  function baseField() {
    const asked = baseAsked(choice, yesNo);
    let fs = q(more, '#methodos-base-q');
    if (fs && asked && fs.dataset.plain !== String(plainChoice() && !asked.needed)) { fs.remove(); fs = null; }   // asked in the other words
    if (!asked) { fs?.remove(); more.hidden = !questionsFor(choice).length; return; }
    if (!fs) {
      const plain = plainChoice() && !asked.needed;
      const input = el('input', { type: 'url', id: 'methodos-base', name: 'methodos-base', autocomplete: 'url', spellcheck: false, value: page.base?.() || '' });
      input.setAttribute('aria-describedby', 'methodos-base-help');
      const parts = [el('label', { htmlFor: 'methodos-base', textContent: plain ? PLAIN_BASE.question : asked.question }), input, el('p', { id: 'methodos-base-help', className: 'muted' })];
      // For a scholar, a question few have an answer to: behind its own fold, open where an address is held already.
      fs = el('div', { id: 'methodos-base-q', className: 'methodos-text' }, ...(plain ? [el('details', { open: !!input.value }, el('summary', { textContent: PLAIN_BASE.fold }), ...parts)] : parts));
      fs.dataset.plain = String(plain);
      more.append(fs);
    } else if (q(fs, '#methodos-base') !== document.activeElement) q(fs, '#methodos-base').value = page.base?.() || q(fs, '#methodos-base').value;
    // Said afresh: the words change with the answers (with regions, what leaving it empty does).
    q(fs, '#methodos-base-help').textContent = plainChoice() && !asked.needed ? PLAIN_BASE.help : `${asked.needed ? baseWhy(asked) : asked.why || 'Optional: minting takes it, where the dataset has none of its own.'} It is the base address in Options, which this changes too.`;
    const field = q(fs, '#methodos-base');
    field.required = asked.needed; field.setAttribute('aria-required', String(asked.needed));
    texts.base = field.value;
    more.hidden = false;
  }
  /** Options' base address changed by hand: the field shows it, and the workflow takes it (one store). */
  function baseChanged() {
    const f = q(more, '#methodos-base');
    if (!f || f === document.activeElement) return;
    f.value = page.base?.() || ''; texts.base = f.value;
    verdictNow();
  }
  interview.addEventListener('input', (e) => {
    if (e.target.id !== 'methodos-base') return;
    texts.base = e.target.value; page.setBase?.(e.target.value.trim());
    verdictNow();
  });

  function verdictNow() {
    startB.hidden = true; gridB.hidden = true; planEl.replaceChildren(); planEl.hidden = true;
    delete interview.dataset.recipe;
    if (!choice) { verdict.textContent = 'Answer the first two questions, and the workflow they lead to is shown here.'; return; }
    if (choice.kind === 'grid') {
      verdict.textContent = 'Then begin with the tools themselves: each card says what it does, and choosing one shows what it can do with your file.';
      gridB.hidden = false; return;
    }
    if (choice.kind === 'none') {
      verdict.textContent = `There is no workflow for this yet. ${choice.why} Meanwhile, these tools do it:`;
      const fb = el('a', { className: 'feedback', href: feedbackUrl(picked('methodos-have'), picked('methodos-want')), target: '_blank', rel: 'noopener noreferrer', textContent: 'Tell us what you wanted to do' });
      fb.append(el('span', { className: 'visually-hidden', textContent: ' (opens in a new tab)' }));
      const ul = el('ul', { className: 'meanwhile' });
      for (const k of choice.tools) {
        const [name, href, act] = TOOL_LINKS[k];
        const a = el('a', { href, textContent: name }); a.dataset.methodosTool = k;
        ul.append(el('li', {}, a, `: ${act}`));
      }
      planEl.append(ul);
      // "Nothing yet": two ways to begin at once, with files that are not theirs, or with a few names typed.
      if (picked('methodos-have') === 'nothing') {
        const zip = el('a', { id: 'methodos-try', href: EXAMPLES, download: '', textContent: 'download the example files' });
        const paste = el('button', { type: 'button', id: 'methodos-paste', className: 'link', textContent: 'paste a list of place names' });
        planEl.append(el('p', { className: 'track-note track-nothing' }, 'Nothing to hand? To try the tools at once, ', zip,
          ' (a zip, with what each should show), or ', paste, ', one name on each line. With either, answer “A list of place names” to the first question, and follow the workflow it leads to.'));
      }
      planEl.append(el('p', { className: 'feedback-line' }, fb, ': a new issue on GitHub, where a workflow for it can be asked for.'));
      planEl.hidden = false; return;
    }
    const recipe = RECIPES[choice.recipe];
    interview.dataset.recipe = recipe.key;
    if (!answered(choice, yesNo, texts)) {
      const bad = baseAsked(choice, yesNo)?.needed && (texts.base || '').trim() && !baseAnswer(texts.base);
      verdict.textContent = `This leads to the workflow “${recipe.title}”. Answer the questions under 3${baseAsked(choice, yesNo)?.needed ? ', the base address among them,' : ''} to see its steps.${bad ? ' The base address given is not a web address: it begins https:// (or http://).' : ''}`;
      return;
    }
    const p = plan(choice.recipe, answersFor(choice, yesNo, texts));
    verdict.textContent = `Your workflow: ${p.title}, in ${runs(p).length} steps.`;
    if (plainChoice()) planEl.append(el('p', { className: 'track-note track-model', textContent: MODEL }));
    const list = el('ol', { className: 'track' });
    list.setAttribute('role', 'list');   // list-style: none drops the list's semantics in Safari without it
    stepList(list, p.steps, null, [], p.notes, !!RECIPES[p.key]?.plain);
    planEl.append(list);
    const leftOut = plainChoice() ? notIncluded(p.left.map((s) => s.id)) : p.left.length ? `Left out by your answers: ${p.left.map((s) => lower(s.title)).join('; ')}.` : '';
    if (leftOut) planEl.append(el('p', { className: 'track-left', textContent: leftOut }));
    // What the workflow cannot carry from the files it begins with (the recipe's `cannot`), said before it is followed.
    if (p.cannot.length) planEl.append(el('p', { className: 'track-left', textContent: 'What it cannot carry from your files:' }), el('ul', { className: 'track-note track-cannot' }, ...cannotItems(p.cannot)));
    // What is to be known before it is followed (the recipe's `before`, under these answers): a gazetteer's daily cap.
    for (const w of p.before) planEl.append(el('p', { className: 'track-note track-before', textContent: w }));
    // A workflow that looks places up in the World Historical Gazetteer needs an account there, and its token: said here,
    // before it is followed, not first at the lookup, three steps in. In the page's words, not the recipe's: a recipe's
    // words are in its digest (recipe.js), and changing them would stop every workflow under way as "changed".
    if (runs(p).some((s) => WHG_STEPS.has(s.op))) {
      const a = el('a', { href: WHG_SITE, target: '_blank', rel: 'noopener noreferrer', textContent: 'whgazetteer.org' });
      a.append(el('span', { className: 'visually-hidden', textContent: ' (opens in a new tab)' }));
      planEl.append(el('p', { className: 'track-note track-before track-needs-whg' }, 'Looking the places up needs an account with the World Historical Gazetteer, and its token: the account is free, at ', a,
        ', and the token is on your profile there. The steps before the lookup need neither, and nothing is sent to the gazetteer until you allow it.'));
    }
    startB.textContent = `${plainChoice() ? 'Start' : 'Follow'} “${p.title}”`; startB.hidden = false;
    planEl.hidden = false;
  }

  interview.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'methodos-base') return;   // said as it is typed (the input listener above)
    if (t.name?.startsWith('methodos-ask-')) yesNo[t.name.slice(13)] = t.value === 'yes';
    else {
      const was = choice && choice.kind === 'recipe' ? choice.recipe : null;
      choice = choose(picked('methodos-have'), picked('methodos-want'));
      if (choice?.kind === 'recipe' && choice.recipe !== was) for (const k of Object.keys(yesNo)) if (!choice.ask.includes(k)) delete yesNo[k];
      askMore();
    }
    baseField();
    verdictNow();
  });
  // A tool named meanwhile is chosen as its card chooses it (src/app.js: step 2 narrowed, focus on step 1);
  // Chora's is a link to #chora, which opens the map (src/app.js, openChora).
  planEl.addEventListener('click', (e) => {
    // "paste a list of place names": the box under the drop zone (index.html, #paste), opened, the focus in it.
    if (e.target.closest('#methodos-paste')) {
      openPaste();
      return;
    }
    const a = e.target.closest('a[data-methodos-tool]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    const card = tools.querySelector(`.tool-link[data-tool="${a.dataset.methodosTool}"]`);
    close(false);
    if (card) { e.preventDefault(); card.click(); }
  });
  gridB.addEventListener('click', () => {
    close(false);
    const h = tools.querySelector('h2, h3');
    if (h) { if (!h.hasAttribute('tabindex')) h.tabIndex = -1; h.closest('nav, section')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); h.focus({ preventScroll: true }); }
  });
  q(interview, '#methodos-close').addEventListener('click', () => close(true));
  startB.addEventListener('click', () => startIt());
  async function startIt() {
    const recipe = RECIPES[choice.recipe];
    const p = plan(recipe.key, answersFor(choice, yesNo, texts));
    // A workflow followed before, begun or not, is left for this one: its record and its files go.
    const was = pending?.id;
    if (was) await store.dropPending(was);
    if (wf || changed) { await handOver(wf || changed.record); await outs.drop(keptBy(wf || changed.record)); await store.remove((wf || changed.record).id); }
    pending = { key: recipe.key, answers: answersFor(choice, yesNo, texts), id: `${recipe.key}-${Date.now().toString(36)}`, steps: p.steps.length };
    wf = null; wfScope = null; changed = null; note = null; active = null;
    // A workflow that begins from no file of the user's (Trace a historical map, whose dataset is made at its first
    // step) starts at once (Stephen, 14 October 2026): there is no file to wait for.
    if (!fileKey(recipe)) {
      wf = { ...runner.start(recipe, pending.answers, {}), id: pending.id };
      pending = null;
      say(GEOREF_STEPS.has(recipe.steps[0].op) ? 'Begun: the map image is chosen in the tool, so no file is chosen first.' : 'Begun: its first step makes the dataset, so no file is chosen first.');
      await keep(); close(false); render(true);
      return;
    }
    // Kept at once, before any file (Stephen, 4 October 2026): shown as not started, and discarded in one click.
    await store.savePending(pending);
    close(false);
    render(true);
    // A file already chosen in step 1 begins the workflow at once.
    const files = page.files();
    if (files.length) chosen(files);
  }

  // The opening's Start (index.html, #methodos-quick; also "Paste a list of names", and the offer made of a table chosen first):
  // Map your data begun with every answer its default, as if "A list of place names" and "Places on a map" were answered and
  // Start pressed. Should an answer be needed after all, the interview opens.
  async function quickStart() {
    for (const [name, v] of [['methodos-have', 'table'], ['methodos-want', 'map']]) q(interview, `input[name="${name}"][value="${v}"]`).checked = true;
    for (const k of Object.keys(yesNo)) delete yesNo[k];
    choice = choose('table', 'map');
    askMore(); baseField(); verdictNow();
    if (answered(choice, yesNo, texts)) await startIt(); else open();
  }
  const door = document.getElementById('methodos-door'), offerEl = document.getElementById('map-offer');
  q(door, '#methodos-quick')?.addEventListener('click', quickStart);
  offerEl?.querySelector('button').addEventListener('click', quickStart);
  /** The box a list of names is pasted in (under the drop zone), opened, the focus in it. */
  function openPaste() {
    const box = document.getElementById('paste');
    if (box) { box.open = true; box.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); box.querySelector('textarea')?.focus({ preventScroll: true }); }
  }
  q(door, '#methodos-quick-paste')?.addEventListener('click', async () => { await quickStart(); if (pending) openPaste(); });
  /** A table of places chosen with nothing followed: offered to Map your data, before every tool's own actions; the opening's card is then put away. */
  function offerMap() {
    const free = !banner.hidden && !viewing, chosenNow = !!page.files?.().length;
    if (door) door.hidden = !free || chosenNow;
    if (!offerEl) return;
    const was = offerEl.hidden;
    offerEl.hidden = !free || !chosenNow || page.table?.() !== 'table' || page.hasNames?.() === false;
    if (offerEl.hidden) return;
    const w = mapOffer(page.placesCounted?.() ?? null);
    offerEl.querySelector('strong').textContent = w.head; offerEl.querySelector('span').textContent = w.text; offerEl.querySelector('button').textContent = w.button;
    if (was) offerEl.scrollIntoView({ block: 'center', behavior: 'auto' });   // (step 2 was being brought into view as the file was recognised: that is stopped here, at the offer)
  }

  const bannerNow = () => { banner.hidden = !interview.hidden || !!wf || !!pending || !!changed; offerMap(); };
  const backTo = () => (banner.hidden ? document.querySelector('#methodos-card') : banner.querySelector('a'))?.focus();
  let opener = null;
  function open() {
    opener = document.activeElement !== document.body ? document.activeElement : null;
    interview.hidden = false; bannerNow();
    document.querySelector('#methodos-card')?.setAttribute('aria-current', 'true');   // marked as chosen while the interview is open
    if (!choice) verdictNow();
    show(heading);
  }
  function close(refocus) {
    interview.hidden = true; bannerNow();
    document.querySelector('#methodos-card')?.removeAttribute('aria-current');
    if (refocus) { if (opener?.isConnected && opener.offsetParent && !interview.contains(opener)) opener.focus(); else backTo(); }
  }

  // ---- The tracker: the workflow's steps, done, now, and to come, in the workflow rail. ------------
  // Before a file is chosen the workflow is `pending` (its recipe and answers, for this tab): the
  // runner starts when step 1's file is chosen (chosen()), and from then on the workflow is the
  // runner's state, kept as a record (src/engine/methodos/record.js) at every step boundary.
  const tList = q(tracker, '#methodos-track'), tTitle = q(tracker, '#methodos-tracker-title'), tWhere = q(tracker, '#methodos-tracker-where');
  const tSaid = q(tracker, '#methodos-said'), tMsg = q(tracker, '#methodos-message');
  const endEl = el('section', { id: 'methodos-end', className: 'flow-end', hidden: true });
  endEl.setAttribute('aria-labelledby', 'methodos-end-h');
  const doneB = q(tracker, '#methodos-done'), backB = q(tracker, '#methodos-back'), pickB = q(tracker, '#methodos-pick');
  // The project file's (below, "The project file"): looked up here, as render() draws them.
  const projectEl = q(tracker, '#methodos-project'), projectWhat = q(tracker, '#methodos-project-what');
  const ownBox = q(tracker, '#methodos-project-own'), ownWords = q(tracker, '#methodos-project-own-words');
  const saveP = q(tracker, '#methodos-save-project'), openP = q(tracker, '#methodos-open-project');
  const replaceEl = q(tracker, '#methodos-replace'), replaceWords = q(tracker, '#methodos-replace-words');
  const openBanner = banner.querySelector('#methodos-open-banner');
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
    if (e.target.closest('.track-columns')) chain(() => goBackTo(wf.steps.find((x) => x.op === 'read.columns').id));
  });
  const downloadB = q(tracker, '#methodos-download');
  const choraB = q(tracker, '#methodos-chora');   // Chora's step: "Open Chora" (#chora), in the tracker as under the centre's title
  const cannotEl = q(tracker, '#methodos-cannot');
  // The files the workflow chooses at a step (the other dataset of a match), named below the steps until they are chosen, and after.
  const lateEl = el('div', { id: 'methodos-late', hidden: true });
  tList.after(lateEl);
  lateEl.addEventListener('click', (e) => {
    const b = e.target.closest('button.methodos-forget');
    if (!b) return;
    chain(async () => {
      if (!wf || changed) return;
      const key = b.dataset.late, was = wf.files[key];
      wf = runner.forget(wf, recipeOf(wf), key);
      const still = new Set(startFiles(wf).map((r) => r.sha256));
      await outs.drop((was || []).filter((r) => !still.has(r.sha256)));   // not the table, were it the same file
      say(`${names(was || [])} is forgotten: match with the other dataset you want, and it is recorded with the workflow.`);
      await keep(); render(false);
    });
  });
  const useB = q(tracker, '#methodos-use'), reopenB = q(tracker, '#methodos-reopen'), restartB = q(tracker, '#methodos-restart');
  // The review a step waits for, opened again from the work file the step before made, once another run has put it away
  // (the check of a match's other dataset, between the match and its review), on the dataset it was made of.
  const reviewB = el('button', { type: 'button', id: 'methodos-open-review', hidden: true });
  reopenB.after(' ', reviewB);
  // The comparison a step asks for, with the file an earlier step made, which the workflow holds: one press, no file to find (simple S5).
  const compareB = el('button', { type: 'button', id: 'methodos-compare', className: 'primary', hidden: true });
  useB.after(' ', compareB);
  // In a workflow in plain words, a step that runs by itself and is not running (it stopped, the page was loaded again, it was gone back to): the button that runs it.
  const runB = el('button', { type: 'button', id: 'methodos-run', className: 'primary', hidden: true });
  const onB = el('button', { type: 'button', id: 'methodos-go-on', hidden: true });   // at a lookup gone back to: on to the review as it was (goBackTo)
  compareB.after(' ', runB, ' ', onB);
  /** The file(s) the compare step at hand compares with, when an earlier step made them and this browser holds every one; or null. */
  function compareInput(s) {
    if (!s || s.op !== 'compare' || !wf || changed || viewing || s.state === 'running') return null;
    let refs;
    try { refs = runner.inputsOf(wf, s.id, { late: 'leave' }).earlier; } catch { return null; }
    return refs?.length && refs.every((r) => !!heldFor(r)) && fromWhere(wf, s, refs) ? refs : null;
  }
  compareB.addEventListener('click', () => {
    const s = wf && !changed ? atStep() : null, refs = compareInput(s);
    if (!refs) return;
    let main = null;
    try { main = mainInput(wf, s); } catch { main = null; }
    if (main && !sameRefs(main, chosenRefs)) { say(`Choose ${names(main)} first (“Use ${names(main)}”): it is the file this step compares with ${names(refs)}.`, true); render(false); return; }
    page.compareWith?.(refs.map(heldFor));
  });
  // What is said of the format chosen (rich R1) follows the choice, in the list beside Convert.
  document.getElementById('target')?.addEventListener('change', () => { if (wf && !changed) render(false); });
  const reviewCounts = new Map();   // a review's SHA-256 to the number of its decisions that say so
  /** Whether the `count` decisions a dataset records are those of this workflow's own review (its places' and its regions'), and not decisions that came with it. */
  function madeHere(count) {
    const by = wf?.steps.find((x) => x.op === 'review' && x.state === 'done'), ref = by?.outputs?.work?.[0], f = ref && heldFor(ref);
    if (!f) return false;
    if (!reviewCounts.has(ref.sha256)) {
      reviewCounts.set(ref.sha256, null);
      f.text().then((t) => { reviewCounts.set(ref.sha256, (JSON.parse(t).candidates || []).filter((c) => ['match', 'distinct'].includes(c.decision?.kind)).length); render(false); }).catch(() => {});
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
        identitiesIn(f, key).then((k) => { counts.set(r.sha256, k); render(false); }, () => counts.set(r.sha256, 0));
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
  let wf = null;            // the runner's state, as a record ({ id, name, created, saved, ...state })
  let wfScope = null;       // the workflow's Scope (Issue #33), kept beside the runner's state and written with it (keep())
  let changed = null;       // a record the version rule would not carry on: { record, words } (reconcile's 'changed' or 'refuse')
  let note = null;          // what the tracker says beside the steps: { words, warn }
  let active = null;        // the run under way that is the current step's: { id, op }
  let chosenRefs = null;    // the files chosen in step 1, as references
  let handle = null, handleFile = null;   // the FileSystemFileHandle the workflow's file was chosen through, if any (Chromium)
  let keptHandle = null;    // the handle kept for a resumed workflow
  const outs = outputs || outputStore();   // the files the steps made, by SHA-256, to hand on to the next step (src/methodos/outputs.js)
  const heldFor = (r) => outs.held(r);
  let queue = Promise.resolve();
  const chain = (fn) => (queue = queue.then(fn).catch((e) => { say(e.message || String(e), true); render(false); }));
  const say = (words, warn = false) => { note = words ? { words, warn } : null; };
  const recipeOf = (r) => RECIPES[r.recipe?.key];
  /** A step's title as it is shown: the columns of a list pasted here are names to look over, which its user never put in columns. (No `state` yet: the workflow is planned, and waits for its file.) */
  const titleOf = (state, s) => (state && s.op === 'read.columns' && recipeOf(state)?.plain && state.files[fileKey(recipeOf(state))]?.[0]?.name === PASTED_FILE_NAME ? PLAIN_COLUMNS.pasted.title : s.title);
  /** Whether the workflow followed is one said in plain words (a recipe's `plain`: Map your data). */
  const plainWf = () => !!(wf && recipeOf(wf)?.plain);
  // The key of the files a workflow begins with, step 1's; undefined for a recipe that begins from none (Trace a historical map).
  const fileKey = (recipe) => Object.keys(recipe?.files || {}).find((k) => !recipe.files[k].late);

  /** The step the workflow is at: the one running or waiting, else the one that stopped, failed or was cancelled, else the next to do. */
  const atStep = (state = wf) => stepAt(state);
  const followed = (state) => state.steps.filter((s) => s.state !== 'skipped');
  /**
   * The references the step at hand takes from the files chosen in step 1 (its main input), or null; throws in words if an
   * earlier step is not done. Worked out without the files chosen at the step itself (a match's other dataset, not chosen
   * yet: runner.inputsOf, late 'leave'), so that the dataset the match takes, which an earlier step made and only this
   * browser holds, is offered ("Use …") and chosen again before the other one is.
   */
  function mainInput(state, s) {
    const slot = MAIN[s.op];
    if (!slot) return null;
    return runner.inputsOf(state, s.id, { late: 'leave' })[slot] || null;
  }
  async function keep() {
    if (!wf || !atBoundary(wf)) return;
    // The Scope is the page's own copy (wfScope), never a transition's: a step's run that began before the Scope
    // was changed, and ends after, writes its state without losing the change.
    const state = { ...wf };
    delete state.scope;
    const { record, kept } = await store.save(wfScope ? { ...state, scope: wfScope } : state, { name: wf.name || (chosenRefs?.[0]?.name) });
    wf = record;
    tracker.dataset.kept = kept;
    // The handle is kept only for the file the workflow began with (a later file chosen is a step's, not this).
    if (handle && handleFile && kept === 'browser' && sameRefs(chosenRefs, wf.files[fileKey(recipeOf(wf) || { files: {} })])) await store.keepHandle?.(wf.id, handle);
  }

  // A run on the page is the current step's only if it is the step's operation, on the step's file.
  function began(run) {
    chain(async () => {
      // A run under way that is the step's stays the step's: another run beginning meanwhile (a lookup
      // sent while a finishing runs) is not, and must not make the first one's end go unheard.
      if (active || !wf || changed) return;
      const s = atStep();
      // Agora's "Prepare" run on another part than the step's (its list, beside the button, left where it was): said, in
      // the list's own words, as a run on other files is; never dropped without a word.
      if (s && PARTS[s.op] && PARTS[run.op] && s.op !== run.op) {
        // (In plain words the step's own message, which follows this one, says which entry to choose: it is not said twice.)
        if (plainWf()) say(`This run is not counted as the step “${s.title}”: it prepared another part, “${plainPart(run.op)}”.`, true);
        else say(`This run is not counted as the step “${s.title}”: it prepared another part, “${PARTS[run.op]}”. Choose “${PARTS[s.op]}” in the list beside “Prepare”, and press Prepare again.`, true);
        render(false); return;
      }
      if (!s || runOf(s.op) !== run.op || OPERATIONS[s.op].kind !== 'automatic') return;
      let w = ['stopped', 'failed', 'cancelled'].includes(s.state) ? runner.invalidate(wf, s.id) : wf;
      // The files chosen at this step (the other dataset of a match, chosen in Krisis's "Match with another
      // dataset…"): recorded with the workflow the first time, and from then on a run on others is not the step's,
      // as a run on another table is not (by size and SHA-256). Kept in this browser once the run is the step's.
      const late = [];
      for (const [slot, key] of lateOf(w, s)) {
        const given = [...(run[slot] || [])], words = lower(recipeOf(w).files[key].words);
        if (!given.length) { say(`This run is not counted as the step “${s.title}”: it was not given ${words}.`, true); render(false); return; }
        const refs = await refsOf(given, 'files');
        const was = w.files[key];
        if (was && !sameRefs(was, refs)) {
          say(`This run is not counted as the step “${s.title}”: ${names(refs)} is not ${names(was)}, ${words} this workflow recorded (the size or SHA-256 differs). ${s.op === 'match' ? `Match with ${names(was)} as it was` : s.op === 'revise' ? `Revise against ${names(was)} as it was` : `Choose ${names(was)} in step 1, as it was, and run it again`}${runner.forgettable(w, key) ? `, or forget it (“Forget ${names(was)}”, below the steps) to ${s.op === 'revise' ? 'revise against' : 'match with'} another` : ''}.`, true); render(false); return;
        }
        w = runner.supply(w, recipeOf(w), key, refs);
        late.push(...refs.map((r, i) => [r, given[i]]));
      }
      const main = mainInput(w, s);
      const differ = main ? await refsDiffer(main, [...(run.files || [])]) : [];
      if (differ.length) { say(notTheFiles(s, main, differ), true); render(false); return; }
      // A comparison is the step's only against the file the step takes as the earlier one (simple S5): the one an
      // earlier step made, which the tracker offers by name ("Compare with …"), or the same file chosen from disk.
      if (s.op === 'compare') {
        let earlier = null;
        try { earlier = runner.inputsOf(w, s.id).earlier || null; } catch { earlier = null; }
        const given = [...(run.earlier || [])];
        if (earlier && (await refsDiffer(earlier, given)).length) {
          say(`This run is not counted as the step “${s.title}”: it compared with ${given.map((f) => f.name).join(', ') || 'no file'}, which is not ${names(earlier)}${fromWhere(w, s, earlier)}, the file this step compares with (the size or SHA-256 differs). ${earlier.every((r) => !!heldFor(r)) ? `Press “Compare with ${names(earlier)}”.` : `Compare with ${names(earlier)}, as it was.`}`, true); render(false); return;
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
          render(false); return;
        }
        if (s.options?.exportCandidates === true) {
          const r = page.review();
          let why;
          try { why = r ? unexported(JSON.parse(r.text), { plain: plainWf() }) : 'There is no review open.'; } catch { why = 'The review open cannot be read.'; }
          if (why) { say(`This run is not counted as the step “${s.title}”: ${why}`, true); render(false); return; }
        }
      }
      // Finish counts as recording the regions only on a review that can be recorded so (PLATO #23, option B).
      if (s.op === 'relate.containment') {
        const r = page.review();
        let why;
        try { why = r ? relateProblem(JSON.parse(r.text), { plain: plainWf() }) : 'There is no review open.'; } catch { why = 'The review open cannot be read.'; }
        if (why) { say(`This run is not counted as the step “${s.title}”: ${why}`, true); render(false); return; }
      }
      w = w.status === 'waiting' && w.current === s.id ? runner.resume(w, s.id) : runner.next(w);
      if (w.current !== s.id) return;
      wf = w; active = { id: s.id, op: run.op };
      // Each kept, or said not to be, by name, beside the table's note (keepOwn).
      for (const [r, f] of late) {
        outs.hold(r, f);
        const how = await outs.keepOwn(r, f);
        ownMissed = notKept(ownMissed, [r], how === 'short' || how === 'failed' ? [{ name: r.name, sha256: r.sha256, why: how }] : []);
      }
      say(null); render(false);
    });
  }
  /** The run under way has ended: its outputs and report are the step's result; or it waits, found a problem, failed, or was stopped. */
  function ended(run) {
    chain(async () => {
      // Every step done: the result written in another format too, and put on the computer in the same press.
      if (!active && plainWf() && !atStep() && run.op === 'convert' && run.outputs?.length) { await deliverMore(run); return; }
      if (!active || active.op !== run.op || !wf || wf.current !== active.id) return;
      const { id } = active; active = null;
      let clean = false, words = null, lost = null;
      const s = wf.steps.find((x) => x.id === id);
      const partial = run.partial ? { [Object.keys(OPERATIONS[s.op].gives)[0]]: await refsHeld([run.partial], Object.values(OPERATIONS[s.op].gives)[0]) } : undefined;
      if (run.cancelled) wf = runner.cancel(wf, id, partial);
      else if (run.waiting) wf = runner.waiting(wf, id, run.waiting);
      else if (run.error) wf = runner.fail(wf, id, run.error, partial);
      else {
        const problem = problemOf(run);
        // A step whose problems do not stop the workflow (the check of a match's other dataset): done, with a report; one that could not read its file stops.
        if (problem && s.options?.problems === 'report' && !run.incomplete) {
          try { wf = runner.complete(wf, id, await outputsOf(s.op, run), { findings: problem }); } catch (e) { wf = runner.fail(wf, id, e); }
        } else if (problem) wf = runner.stop(wf, id, problem);
        else {
          try {
            const outputs = await outputsOf(s.op, run, s);
            // Decisions that write nothing (none made, or suggestions only set aside): the dataset goes on as it was, and the workflow with it.
            if (runOf(s.op) === 'apply' && outputs.dataset?.length && !run.outputs?.length) words = FLOW.nothingToSave;
            // The last step of a workflow in plain words: the file is made, and the step is done when it has been downloaded.
            if (plainWf() && writesResult(s)) { made = await madeFile(id, outputs, run.target, run.report); wf = runner.waiting(wf, id, 'the file to be downloaded.'); }
            else { wf = runner.complete(wf, id, outputs, plainWf() && runsItself(wf.recipe.key, id) ? { result: { said: words || saidOf(s.op, run.report) } } : {}); clean = true; if (s.op === 'lookup') delete wf.earlier; }
            // Locations the table gives that could not be read: the check is done, and the workflow waits, so that the columns can be put right before anything is made of them.
            if (plainWf() && s.op === 'check') { const sum = summary(run.report, 'check'); if (sum.warn) { lost = [sum.problems, run.report.counts['locations lost'] < run.report.counts['locations given'] ? faultyRows(run.report) : '']; clean = false; } }
          } catch (e) { wf = runner.fail(wf, id, e); }
        }
      }
      say(lost ? FLOW.lost(...lost, atStep()?.title) : words, !!lost);
      if (clean) arrive();
      await keep(); render(false);
      if (made?.id === id) await deliver(); else await carryOn();
    });
  }
  /** Whether step `s` writes the workflow's result, in the format chosen beside its button. */
  const writesResult = (s) => s.op === 'convert' && recipeOf(wf)?.steps.find((r) => r.id === s.id)?.options?.target === '$target';
  /** A step that ran by itself, in one line for its row: what was checked, and whether there is anything in its report to look at. */
  function saidOf(op, report) {
    const look = (report?.items || []).filter((i) => ['warning', 'loss'].includes(i.severity)).length, more = look ? FLOW.toLookAt(look) : '';
    if (RECORDS.has(op)) return [decisionsSummary(report)?.counted.split(/(?<=\.) /)[0], more].filter(Boolean).join(' ');
    if (op !== 'check') return '';   // (what a conversion or a comparison has to say is in its result, behind its button)
    const own = ownPlaces(report)?.counts?.places || 0;
    return look ? `${FLOW.checked(own).replace(/, nothing lost|: nothing lost/, '')} ${more}` : FLOW.checked(own);
  }

  // ---- A workflow in plain words carries on by itself (src/engine/plain-flow.js) ----------------------------
  // Come to a step from one that ended cleanly (`going`, that step's id), the file the step takes is chosen for it where
  // this browser holds it, and a step that asks nothing of anybody is run. A step gone back to, taken up after a reload,
  // or stopped, is not `going`: its button waits to be pressed, so that nothing runs over and over.
  let going = null, bringing = null, waitingTo = null;
  let cameTo = null;   // the step come to by going on (not back, nor after a reload), for the locations' step, which counts before it knows whether it asks anything
  const arrive = () => { going = cameTo = plainWf() ? atStep()?.id ?? null : null; };
  /** The file(s) step `s` works on chosen in step 1, where they are held and another is chosen: true once they are on their way (detected() then carries on). */
  function bring(s) {
    const main = currentInput(wf, s);
    if (!main || sameRefs(main, chosenRefs) || !main.every((r) => !!heldFor(r))) return false;
    if (bringing !== s.id) { bringing = s.id; page.choose(main.map(heldFor)); }
    return true;
  }
  async function carryOn() {
    clearTimeout(waitingTo);
    if (!plainWf() || changed || viewing || active) return;
    const s = atStep();
    if (!s || going !== s.id) return;
    if (bring(s)) return;
    bringing = null;
    if (!runsItself(wf.recipe.key, s.id)) { going = null; return; }
    const main = currentInput(wf, s);
    if (!main || !sameRefs(main, chosenRefs)) { going = null; render(false); return; }   // not held here any more: asked for by its button
    // The decisions, where saving them would write nothing: not run, and no name is asked for them.
    if (s.op === 'apply') {
      let tally = null;
      try { const [ref] = runner.inputsOf(wf, s.id).work, f = heldFor(ref) || await outs.get(ref); tally = f ? reviewTally(JSON.parse(await f.text())) : null; } catch { tally = null; }
      if (tally && !tally.toSave) {
        wf = runner.complete(locateTake(s), s.id, { dataset: main }, { result: { said: FLOW.nothingToSave } });
        say(FLOW.nothingToSave); arrive(); await keep(); render(false); await carryOn(); return;
      }
    }
    // Still looking at the file, or at work: tried again when it is recognised, and after a moment.
    if (page.idle?.() === false) { waitingTo = setTimeout(() => chain(carryOn), 150); return; }
    going = null;
    await runStep(s);
  }
  /** Step `s` run as its own button would run it. */
  async function runStep(s) {
    if (s.op === 'compare') { const refs = compareInput(s); if (refs) page.compareWith?.(refs.map(heldFor)); else render(false); return; }
    // The review the decisions are in, open again first where it was put away.
    if (RECORDS.has(s.op) && !page.reviewShown?.()) { const ref = reviewInput(s); if (ref) await openKept(heldFor(ref)); }
    page.run?.(runOf(s.op));
    render(false);
  }
  runB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    if (!plainWf() || !s || active || changed || viewing) return;
    say(null);
    going = s.id; await carryOn();
  }));

  // ---- What it made, put on the computer: the last step's one press ------------------------------------------
  let made = null;    // the result made and not yet downloaded: { id, outputs, file, name, target, counts }
  let extra = null, wanted = null;   // the last file written after every step was done: { name, target }; the format asked for of a dataset still being looked at
  const tableName = () => wf?.files[fileKey(recipeOf(wf))]?.[0]?.name;
  /** What is in the file, counted: the spreadsheet's own rows, or else the review's decisions; null where neither can be read. */
  async function countsOf(file, target) {
    try {
      if (target === 'table-flat' && !/\.gz$/i.test(file.name) && file.size < 40e6) {
        const kept = (await ownTable())?.kept, of = kept && splitMatching(kept).columns;   // the heading the user's table has its names under
        return brief(flatTally(await file.text(), of ? Object.keys(of).find((h) => of[h] === 'name') : null, of ? Object.keys(of).filter((h) => of[h] === 'within') : []));
      }
      const by = wf.steps.find((x) => x.op === 'review' && x.state === 'done'), ref = by?.outputs?.work?.[0], f = ref && (heldFor(ref) || await outs.get(ref));
      return f ? brief(reviewTally(JSON.parse(await f.text()))) : null;
    } catch { return null; }
  }
  /** What format `target` cannot hold (lossyWords): in plain words the button beside the list is Download, so the list is not said to be beside Convert. */
  const lossWords = (target, n) => (plainWf() ? lossyWords(target, n, madeHere(n)).replace(/, (?:the format )?chosen beside Convert,/, (_, at, all) => (all.slice(0, at).includes(',') ? ',' : '')) : lossyWords(target, n, madeHere(n)));
  /** How many decisions the dataset the result was written from records (the convert step's own input). */
  const identitiesWritten = async () => {
    const s = followed(wf).find(writesResult);
    let n = 0;
    try { for (const r of runner.inputsOf(wf, s.id).files) n += await identitiesIn(heldFor(r)); } catch { return null; }
    return n;
  };
  /** What a file made leaves out, or what WHG would say of it (outcome, plain.js), in sentences. */
  const leavesOut = async (target, report) => {
    const o = report && outcome(report);
    return o ? [...(o.kind === 'whg' ? [o.head, ...o.reasons.map((r) => `${r.words}${r.remedy ? ` ${r.remedy}` : ''}`)] : []), ...o.notes, o.scope].filter(Boolean) : [lossWords(target, await identitiesWritten())].filter(Boolean);
  };
  async function madeFile(id, outputs, target, report = null) {
    const ref = Object.values(outputs).flat()[0], file = heldFor(ref), leaves = await leavesOut(target, report);
    return { id, outputs, file, target, leaves, name: downloadName(tableName(), ref.name, target), counts: await countsOf(file, target) };
  }
  async function deliver() {
    const s = atStep();
    if (!made || !s || s.id !== made.id) { made = null; return; }
    if (!await page.saveFile(made.file, made.name)) { say(FLOW.download.notYet(made.name), true); render(false); return; }
    const { outputs, name, target, counts, leaves } = made;
    made = null; extra = null;
    wf = runner.complete(wf.status === 'waiting' ? runner.resume(wf, s.id) : wf, s.id, outputs, { result: { file: name, target: target || '', ...(counts ? { counts } : {}), ...(leaves.length ? { leaves } : {}) } });
    say(null); arrive(); await keep(); render(false); await carryOn();
  }
  async function deliverMore(run) {
    const f = await page.output(run.outputs[0].name), name = downloadName(tableName(), f.name, run.target);
    if (await page.saveFile(f, name)) extra = { name, target: run.target, leaves: await leavesOut(run.target, run.report) };
    render(false);
  }

  /** Every step done: the result in another format, `target`, from the dataset the last step took (chosen again first, where another is). */
  function writeToo(target) {
    const last = lastWritten(), main = last && runner.inputsOf(wf, last.id).files;
    if (!main?.every((r) => !!heldFor(r))) { say(`Choose ${names(main || [])} again first, in “Choose your data”.`, true); render(false); return; }
    if (sameRefs(main, chosenRefs)) { wanted = null; page.convertTo?.(target); return; }
    wanted = target; page.choose(main.map(heldFor));
  }
  const lastWritten = () => followed(wf).find((x) => writesResult(x) && x.state === 'done') || null;
  const nameOnly = (r) => ({ file: r?.name, target: wf.answers?.target });
  /** The card a workflow in plain words ends on: what was downloaded and what is in it, and what may be done next (plain-flow.js, endCard). */
  function drawEnd(on) {
    const last = on && wf && !atStep() ? lastWritten() : null;
    endEl.hidden = !last;
    if (!last) { endEl.replaceChildren(); delete endEl.dataset.key; return; }
    const out = last.outputs && Object.values(last.outputs).flat()[0], r = last.result?.file ? last.result : nameOnly(out), c = endCard(r), key = JSON.stringify([r, extra]);
    if (endEl.dataset.key === key) return;   // as it is: the focus, and the fold, stay
    endEl.dataset.key = key;
    const b = (act, textContent, className = '') => { const x = el('button', { type: 'button', textContent, className }); x.dataset.act = act; return x; };
    const isFull = /^plato-json/.test(r.target || '');
    const also = [...(isFull ? [] : [b('full', c.also.full)]), ...(r.target === 'table-flat' ? [] : [b('sheet', c.also.sheet)]), b('map', c.also.map), ...(/^lpf2/.test(r.target || '') ? [] : [b('whg', c.also.whg)]), b('other', c.also.other)];
    endEl.replaceChildren(el('h2', { id: 'methodos-end-h', tabIndex: -1, textContent: c.head }),
      el('p', { className: 'end-main methodos-buttons' }, b('again', c.again, 'primary')),
      ...(c.counted ? [el('p', { className: 'end-counted', textContent: c.counted })] : []), ...(c.missed ? [el('p', { className: 'end-missed', textContent: c.missed })] : []),
      ...(extra ? [el('p', { className: 'end-extra good', role: 'status', textContent: `Downloaded too: ${extra.name}.` }), ...(extra.leaves?.length ? [el('ul', { className: 'end-extra-leaves' }, ...extra.leaves.map((w) => el('li', { textContent: w })))] : [])] : []),
      el('h3', { textContent: 'Also' }), el('p', { className: 'end-also methodos-buttons' }, ...also.flatMap((x) => [x, ' '])), ...(isFull ? [] : [el('p', { className: 'track-note', textContent: c.also.fullNote })]),
      el('h3', { textContent: 'Next' }), el('p', { className: 'end-next methodos-buttons' }, ...(c.back ? [b('back', c.back), ' '] : []), b('save', c.save), ' ', b('another', c.another)), el('p', { className: 'track-note', textContent: `${c.save}: ${lower(c.saveNote)}` }),
      ...(r.leaves?.length ? [el('details', { className: 'end-leaves', open: /^lpf2/.test(r.target || '') }, el('summary', { textContent: c.leaves }), el('ul', {}, ...r.leaves.map((w) => el('li', { textContent: w }))))] : []));
  }
  endEl.addEventListener('click', (e) => {
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (!act || !wf) return;
    if (act === 'save') { saveP.click(); return; }
    if (act === 'map') { location.hash = '#chora'; return; }
    if (act === 'other') { page.otherFormats?.(); return; }
    if (act === 'another') { const again = () => quickStart(); chain(async () => { if (!await askDiscard(again)) leave(again); }); return; }
    chain(async () => {
      const last = lastWritten();
      if (!last) return;
      if (act === 'whg') { writeToo('lpf2'); return; }
      if (act === 'sheet') { writeToo('table-flat'); return; }
      if (act === 'back') { await goBackTo('review', { then: () => page.toReview?.({ all: true }) }); return; }
      const ref = act === 'full' ? runner.inputsOf(wf, last.id).files[0] : Object.values(last.outputs).flat()[0], f = heldFor(ref) || await outs.get(ref);
      if (!f) { say(`${ref.name} is no longer kept in this browser: go back a step to make it again.`, true); render(false); return; }
      const name = act === 'full' ? downloadName(tableName(), ref.name) : last.result?.file || ref.name;
      if (await page.saveFile(f, name) && act === 'full') extra = { name, target: 'plato-json' };
      render(false);
    });
  });

  // ---- Another table chosen (M1) ------------------------------------------------------------------------------
  /**
   * The file chosen in step 1 is recognised, for a workflow in plain words: `table`, its columns are read; else it is no table.
   * The workflow begins with a table and with nothing else; at the columns another table takes the place of the first
   * without a word where nothing has been made yet, nor ever was (`further`); else it is asked whether to start again with it.
   */
  function tableRead(table) {
    offerMap();
    return chain(async () => {
      if (viewing || changed || !chosenRefs) return;
      if (pending && RECIPES[pending.key]?.plain) {
        if (!table) say(FLOW.notATable, true);
        else await beginWith(page.files());
        render(false); return;
      }
      if (!plainWf()) return;
      const s = atStep(), first = wf.files[fileKey(recipeOf(wf))] || [], ours = keptBy(wf);
      if (chosenRefs.every((r) => ours.some((x) => x.sha256 === r.sha256))) return;   // the workflow's own
      if (!table) {
        // (A dataset saved from the map, or chosen for the step that sees or draws the places there, is no table, and is that step's.)
        if (s?.op === 'read.columns' || page.table?.() !== 'other') { say(FLOW.notATable, true); render(false); }
        else if (s && !onMap(s.op)) { say(FLOW.keptFirst(names(first)), false); going = null; render(false); bring(s); }
        return;
      }
      if (s?.op === 'read.columns' && !wf.further && !lookedUp()) { await startAgain(chosenRefs[0]?.name === PASTED_FILE_NAME ? null : FLOW.nowUsing(names(chosenRefs)), false); return; }
      const was = leftAs, decided = await decisionsMade() || 0, same = names(chosenRefs) === names(first);
      const w = FLOW.otherTable({ name: names(chosenRefs), first: names(first), same, decided });
      ask({ kind: 'other-table', head: w.head, text: w.text, acts: [
        { act: 'yes', words: w.yes, primary: true, run: () => startAgain(FLOW.startedAgain(names(chosenRefs)), true) },
        { act: 'no', words: w.no, run: async () => { const step = atStep(); bringing = null; if (step?.op === 'read.columns') putBack = was; if (step && !bring(step) && first.every((r) => !!heldFor(r))) page.choose(first.map(heldFor)); say(FLOW.keptFirst(names(first))); render(false); } }] });
    });
  }
  /** Begun with the files chosen: the workflow pending becomes the runner's state. */
  async function beginWith(files) {
    const recipe = RECIPES[pending.key];
    // Its Scope, if one was given before the file (src/engine/krisis/scope.js), goes into the record.
    wf = { ...runner.start(recipe, pending.answers, { [fileKey(recipe)]: chosenRefs }), id: pending.id };
    wfScope = pending.scope ?? null;
    pending = null;
    say(plainWf() ? null : `Begun with ${names(chosenRefs)}.`);
    await keep(); await store.dropPending(wf.id); await keepOwn(files);
  }
  /** The workflow begun again with the table chosen now, in place of the one it had; `columns`: the choices made for the first are kept where the headings are the same (how the first was read, its sheet and the row of its headings, is not: this table has its own). */
  async function startAgain(words, columns) {
    const old = wf, recipe = recipeOf(old), by = old.steps.find((x) => x.op === 'read.columns' && x.state === 'done'), ref = by?.outputs?.mapping?.[0];
    let mapping = null;
    if (columns && ref) { try { mapping = splitMatching(JSON.parse(await (heldFor(ref) || await outs.get(ref)).text())).columns; } catch { mapping = null; } }
    wf = { ...runner.start(recipe, old.answers, { [fileKey(recipe)]: chosenRefs }), id: old.id, ...(old.created ? { created: old.created } : {}) };
    active = null; going = null; loc = null; asIs = null; made = null; extra = null; ownMissed = []; matchingDue = false; putBack = null;
    page.putAwayReview?.();
    const now = new Set(chosenRefs.map((r) => r.sha256));
    await outs.drop(keptBy(old).filter((r) => !now.has(r.sha256)));
    say(words); await keep(); await keepOwn(page.files()); render(false);
    if (mapping) {
      const here = new Set(page.headings?.() || []), kept = Object.fromEntries(Object.entries(mapping).filter(([h]) => here.has(h)));
      if (Object.keys(kept).length) page.applyMapping?.(kept, ref.name);
    }
  }
  /** Whether anything was looked up in this workflow, or a review of it is open: what going back past the lookup, or another table, would lose. */
  const lookedUp = () => !!wf && (!!page.reviewShown?.() || !!wf.earlier || !!wf.reviewing || wf.steps.some((x) => (WHG_STEPS.has(x.op) || x.op === 'review') && (x.state === 'done' || !!x.partial)));
  /**
   * How many decisions the review of this workflow holds: the one open; else counted from the one kept (a workflow begun
   * under an earlier version has no count of its own). Null where there is a review and its decisions cannot be told: the
   * lookup's own file, as the decisions made since are in the review alone.
   */
  async function decisionsMade() {
    const open = page.reviewTally?.();
    if (open) return open.decided;
    const done = wf?.steps.find((x) => x.op === 'review' && x.state === 'done');
    if (Number.isInteger(done?.result?.decided)) return done.result.decided;
    const ref = done?.outputs?.work?.[0] || wf?.earlier?.work?.[0];
    try { const f = ref && (heldFor(ref) || await outs.get(ref)); if (f) return reviewTally(JSON.parse(await f.text())).decided; } catch { /* not to be read: not known */ }
    return lookedUp() ? null : 0;
  }

  // ---- Something asked, in the centre, in place of the step's buttons until it is answered ---------------------
  let quest = null;   // { kind, head, text, acts: [{ act, words, primary, run }] }
  const questEl = el('div', { id: 'methodos-asked', className: 'flow-asked', role: 'group', hidden: true });
  questEl.setAttribute('aria-labelledby', 'methodos-asked-h');
  function ask(q) { quest = q; closeStrip(); render(false); questEl.querySelector('button')?.focus({ preventScroll: true }); questEl.scrollIntoView({ block: 'nearest', behavior: 'auto' }); }
  questEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'), now = quest || shownQuest;
    const a = b && now?.acts.find((x) => x.act === b.dataset.act);
    if (!a) return;
    quest = null;
    chain(async () => { await a.run?.(); render(false); });
  });
  let shownQuest = null;
  function drawQuest() {
    const now = shownQuest = quest;
    questEl.hidden = !now;
    if (now) document.body.dataset.asked = now.kind; else delete document.body.dataset.asked;
    if (!now) { delete questEl.dataset.kind; questEl.replaceChildren(); return; }
    const key = JSON.stringify([now.kind, now.head, now.text, now.acts.map((a) => a.words)]);
    if (questEl.dataset.kind === now.kind && questEl.dataset.key === key) return;   // as it is: the focus stays
    questEl.dataset.kind = now.kind; questEl.dataset.key = key;
    questEl.replaceChildren(el('h3', { id: 'methodos-asked-h', textContent: now.head }), el('p', { textContent: now.text }),
      el('p', { className: 'methodos-buttons' }, ...now.acts.flatMap((a) => { const b = el('button', { type: 'button', className: a.primary ? 'primary' : '', textContent: a.words }); b.dataset.act = a.act; return [b, ' ']; })));
  }
  /**
   * `files` as references of `type`, each kept for the steps after it (the page's outputs folder is
   * emptied by the next run): in this browser's working storage, or for the tab (outputs.js). The
   * user's own files (`own`) are held for the tab as they are, never copied.
   */
  async function refsHeld(files, type, { own = false } = {}) {
    const refs = await refsOf(files, type);
    for (const [i, r] of refs.entries()) { if (own) outs.hold(r, files[i]); else await outs.put(r, files[i]); }
    showKept();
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
    if (!files.length && s && runOf(op) === 'apply' && slot === 'dataset' && s.options?.intoDataset !== false) return { [slot]: runner.inputsOf(wf, s.id).subjects };
    return { [slot]: files.length ? await refsHeld(files, type) : [] };
  }
  const names = (refs) => refs.map((r) => r.name).join(', ');
  const fromWhere = (state, s, refs) => {
    const by = state.steps.find((x) => x.state === 'done' && Object.values(x.outputs || {}).flat().some((r) => refs.some((m) => m.sha256 === r.sha256)));
    return by ? ` (made by the step “${by.title}”)` : '';
  };
  const notTheFiles = (s, main, differ) => `These are not the files the step “${s.title}” takes: ${differ.join(', ')} ${differ.length === 1 ? 'differs' : 'differ'}. Choose ${names(main)}${fromWhere(wf, s, main)} in step 1, as ${main.length === 1 ? 'it was' : 'they were'}, and run it again; a run on other files is not counted.`;

  /** Files chosen in step 1: they begin a workflow that is pending, and are checked against the step's file in one under way. */
  function chosen(files) {
    // At the columns, the matching shown is held as another file takes its place: "Keep the first file" puts it back.
    if (plainWf() && atStep()?.op === 'read.columns' && sameRefs(currentInput(wf, atStep()), chosenRefs)) { const m = matchingNow(); leftAs = m ? { mapping: JSON.parse(JSON.stringify(m)), name: 'columns.json' } : null; }
    offerMap();
    chain(async () => {
      files = [...(files || [])];
      if (!files.length) return;
      if (handleFile && files[0] !== handleFile) { handle = null; handleFile = null; }
      chosenRefs = await refsOf(files, 'files');
      matchingDue = true;   // once they are recognised (detected()), a matching of columns a step kept for them is shown again
      quest = null;   // what was asked of the file chosen before is not asked of this one
      if (pending && !wf && fileKey(RECIPES[pending.key])) {
        // In plain words the workflow begins with a table, once it is known to be one (tableRead); a file already looked at is known now.
        if (RECIPES[pending.key].plain) { const known = page.table?.(); if (known) tableRead(known === 'table'); return; }
        await beginWith(files); render(false); return;
      }
      if (!wf || changed) return;
      await keepOwn(files);
      const s = atStep();
      if (!s) return;
      // In plain words, the step's own file needs no word said of it, and another is spoken of once it is known what it is (tableRead).
      if (plainWf()) { if (note?.warn && sameRefs(currentInput(wf, s), chosenRefs)) { say(null); render(false); } return; }
      let main = null;
      try { main = s.op === 'read.columns' ? runner.inputsOf(wf, s.id).files : mainInput(wf, s); } catch { main = null; }
      if (!main) return;
      const differ = await refsDiffer(main, files);
      say(differ.length ? notTheFiles(s, main, differ) : `${names(main)}: the file${main.length === 1 ? '' : 's'} this step takes.`, !!differ.length);
      render(false);
    });
  }

  /**
   * The user's own file(s) the workflow began with, chosen now: kept in this browser for the workflow's
   * lifetime (outputs.js keepOwn; Stephen, 12 October 2026), where working data is kept, so that the main
   * page chooses them again by itself after a reload, in any browser.
   */
  async function keepOwn(files) {
    // The files chosen as one of the workflow's own (the table it began with; the other dataset, chosen at the match).
    const start = wf ? Object.values(wf.files).find((refs) => sameRefs(refs, chosenRefs)) || [] : [];
    if (!start.length) return;
    // What could not be kept (no room, or the browser would not) is said in the tracker, by name.
    const missed = [];
    for (const r of start) {
      const i = chosenRefs.findIndex((x) => x.sha256 === r.sha256);
      if (i < 0) continue;
      const how = await outs.keepOwn(r, files[i]);
      if (how === 'short' || how === 'failed') missed.push({ name: r.name, sha256: r.sha256, why: how });
    }
    ownMissed = notKept(ownMissed, start, missed);   // a note for each file, the others' kept
    showKept();
  }
  let ownMissed = [];   // the user's own files that could not be kept in this browser, and why

  /**
   * The table chosen again (after a reload, or by hand) once its columns' step is done: the matching that step kept
   * (columns.json, its result: resultOf) is put back in the Columns panel, as "Use a saved matching…" would, where the
   * page would otherwise show its guesses afresh and the steps after it run on them without a word (found 13 November
   * 2026: a reload made another dataset than the one the user specified). Once for each choice of the file, when it is
   * recognised; said in the tracker. Where the matching is no longer held (working data not kept, and the tab reloaded),
   * that is said instead, as a warning: the columns shown are then guesses, and a run takes the matching shown.
   */
  let matchingDue = false, leftAs = null;
  async function restoreMatching() {
    // Gone back to the columns: shown as they were matched, the step not being done any more.
    if (putBack && atStep()?.op === 'read.columns' && sameRefs(currentInput(wf, atStep()), chosenRefs)) { if (page.applyMapping?.(putBack.mapping, putBack.name)) putBack = null; matchingDue = false; return; }
    if (!matchingDue || !wf || changed || viewing) return;
    const made = wf.steps.find((x) => x.op === 'read.columns' && x.state === 'done');
    let table = null;
    try { table = made ? runner.inputsOf(wf, made.id).files : null; } catch { table = null; }
    if (!table || !sameRefs(table, chosenRefs)) return;
    const [ref] = made.outputs?.mapping || [];
    let kept;
    try { const f = ref && (heldFor(ref) || await outs.get(ref)); kept = f ? JSON.parse(await f.text()) : undefined; } catch { kept = undefined; }
    const lost = `The matching of columns made at the step “${made.title}” is no longer held in this browser, so the columns shown are guessed afresh: put them right in the Columns panel before a step is run, as a run takes the matching shown.`;
    if (!kept || typeof kept !== 'object' || Array.isArray(kept)) { matchingDue = false; say([note?.words, lost].filter(Boolean).join(' '), true); return; }
    // Not yet (the file is still being looked at): tried again when it is recognised. Never, for a file that is no table.
    if (!page.applyMapping?.(kept, ref.name)) return;
    matchingDue = false;
    if (plainWf() && atStep()?.op !== 'check') return;   // not a word of columns at a step that has none on it
    say([note?.words, `The columns are matched as you left them at the step “${made.title}” (${ref.name}, kept with the workflow), not guessed afresh.`].filter(Boolean).join(' '), !!note?.warn);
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

  // ---- What only the user can say: an interactive step's result, taken from the page as it stands.
  /** The columns as they are matched on the page, with how the table is read where that is not simply; or null. */
  function matchingNow() { const m = page.mapping(), reading = m && page.reading?.(); return m ? (reading ? { columns: m, reading } : m) : null; }
  async function resultOf(s) {
    if (s.op === 'read.columns') {
      const m = page.mapping();
      if (!m) throw new Error('Choose the table in step 1 and match its columns first: there is no matching of columns yet.');
      // A table the steps after could not use is told so here, with the remedy, not three steps on (simple S1, robust R-07).
      const why = columnsProblem(m, { recipe: wf.recipe?.key, numbered: !!page.numbered?.() });
      if (why) throw new Error(why);
      // With how the table is read (its sheet, the row of its headings), where that was not simply its first row: the steps after read it so too.
      return { mapping: await refsHeld([new File([JSON.stringify(matchingNow(), null, 2)], 'columns.json', { type: 'application/json' })], 'mapping') };
    }
    if (s.op === 'lookup.levels') {
      // The region review open on the page, of the dataset this step takes, with every region settled.
      const r = page.review();
      if (!r) throw new Error(`There is no review open: begin the region review (press "${plainWf() ? 'Find the regions' : 'Review the regions level by level'}", below) on the dataset, and settle every region first.`);
      const work = JSON.parse(r.text);
      const other = notReviewed(work, runner.inputsOf(wf, s.id).subjects || []);
      if (other.length) throw new Error(`The review open was not made of ${other.join(', ')}, the dataset this step takes: choose it in step 1, and begin the region review on it.`);
      regionsSettled(work);
      return { work: await refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') };
    }
    if (s.op === 'review') {
      const r = page.review();
      if (!r) throw new Error('There is no review open: look the places up, and decide on the candidates, first.');
      const why = notTheMatch(s, r);
      if (why) throw new Error(`${why} ${reviewInput(s) ? `Open the review the match made (“Open the review (${reviewInput(s).name})”), and decide there.` : 'Do the match again with the files it took.'}`);
      return { work: await refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') };
    }
    if (s.op === 'wikidata.items') {
      // Issue #36: the review open, with whatever the "Wikidata items" panel recorded in it (the search, the batch, the
      // Q-ids), is the step's result: optional, so a review with nothing minted is handed on as it is, and said so.
      const r = page.review();
      if (!r) throw new Error('There is no review open: open the review this workflow made (“Open the review”), and use its panel “Wikidata items”; or say the step is done with the review open, if there is no item to make.');
      const work = JSON.parse(r.text);
      const other = notReviewed(work, runner.inputsOf(wf, s.id).subjects || []);
      if (other.length) throw new Error(`The review open was not made of ${other.join(', ')}, the dataset this step takes: open the review this workflow made.`);
      const minted = Object.keys(work.mint?.qids || {}).length;
      say(minted ? `${minted} Wikidata ${minted === 1 ? 'item' : 'items'} recorded in the review: the next step writes ${minted === 1 ? 'it' : 'them'} into the dataset.` : 'No Wikidata item was recorded in the review: the workflow goes on with the review as it is.');
      return { work: await refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') };
    }
    if (s.op === 'place') {
      // By hand: the dataset saved in Chora, chosen in step 1 (as its save chooses it), or another.
      const files = page.files();
      if (!files.length) throw new Error(plainWf() ? PLAIN_MAP.chooseSaved : 'Choose the dataset you saved in Chora in step 1 first.');
      // The very dataset that went to Chora (still chosen in step 1, as Chora shows it) is not taken as the step's result
      // unasked: nothing drawn there is in it. Two plain ways on: the file saved there, or "Nothing to draw".
      const went = currentInput(wf, s), refs = await refsOf(files, 'dataset');
      if (went && sameRefs(went, refs)) {
        asIs = s.id;
        throw new Error(plainWf() ? PLAIN_MAP.unchanged(names(went)) : `${names(went)} is the dataset that went to Chora, as it was: nothing drawn there is in it. Save it in Chora once you have drawn, or choose the file you saved there in “Choose your data”; or, if there was nothing to draw, say so (“Nothing to draw: go on with this dataset”).`);
      }
      return { dataset: await refsHeld(files, 'dataset', { own: true }) };
    }
    if (s.op === 'trace') {
      // By hand: the dataset traced and saved in Chora, chosen in step 1 (as its save chooses it). Nothing went to
      // this step: its dataset is made there, from the map.
      const files = page.files();
      if (!files.length) throw new Error('Trace the places in Chora and save the dataset there first: its save chooses it in “Choose your data”, and does this step.');
      return { dataset: await refsHeld(files, 'dataset', { own: true }) };
    }
    if (s.op === VIEW) {
      // Seen, and said so: the dataset that was shown is handed on as it is (one saved on the map from it does the step by itself: placed).
      const went = currentInput(wf, s);
      if (!went) throw new Error(`The step “${s.title}” has no dataset to hand on: an earlier step is not done.`);
      return { dataset: went };
    }
    if (s.op === 'map.export') throw new Error('Make the map in Chora (“Make a map”, under its places) and download it there: its download does this step.');
    if (s.op === 'georeference') {
      // Said done: only once the tool has an image and has fitted it (the image and its points are the tool's, kept by it; nothing is handed on).
      const g = page.georef?.();
      if (!g?.image) throw new Error(`${georefOpen()}, choose the map image there and place its control points first: the step is done once the image is fitted.`);
      if (!g.fitted) throw new Error(`${g.image} is not fitted yet (${g.points === 1 ? '1 control point' : `${g.points} control points`}): place points in the tool until it says how the image is fitted, then say the step is done.`);
      return {};
    }
    if (s.op === 'georeference.save') {
      const g = page.georef?.();
      if (!g?.saved?.length) throw new Error('No file has been saved from the tool since this page was loaded: save the ones you want there (“Save the georeference”, under the control points). The first one saved does this step.');
      return {};
    }
    throw new Error(`The step “${s.title}” is done by the tools, when its run finishes.`);
  }
  async function finishInteractive(s, outputs) {
    const tally = plainWf() && s.op === 'review' ? page.reviewTally?.() : null;
    let w = wf.status === 'idle' ? runner.next(wf) : wf;
    if (w.current !== s.id) throw new Error(`The workflow is not at the step “${s.title}”.`);
    wf = runner.complete(w, s.id, outputs, tally ? { result: { decided: tally.decided, matched: tally.matched } } : {});
    asIs = null;
    if (s.op !== 'wikidata.items') say(null);   // its result says what it recorded (resultOf)
    arrive();
    await keep(); render(false);
  }
  /**
   * The dataset a save in Chora wrote (`files`, as chosen in step 1 by the page), from the dataset Chora
   * had open (`base`): with the workflow at its step "place", and `base` the dataset that went to that
   * step, the step's result, and the step is done (kept like a run's output). Saved from another dataset,
   * the step is not done, and both here and under the save it is said why. Resolves with what to say of it
   * under Chora's save, in words, or null when the workflow is not at that step.
   */
  function placed(files, base, { traced = false } = {}) {
    return new Promise((resolve) => chain(async () => {
      const s = wf && !changed ? atStep() : null;
      // Chora's two steps: drawing on a dataset that went to it ("place"), or tracing a map into a new one ("trace").
      // And the step at which the places are seen on the map: a dataset saved there from the one shown (a place put there by hand) is its result.
      if (!s || !onMap(s.op)) { resolve(null); return; }
      // The step "trace" takes no dataset to guard by: it is done only by a save of places traced from a map.
      if (s.op === 'trace' && !traced) {
        const why = `It was not saved from a map traced into a new dataset (it adds no place traced from a map), so the step “${s.title}” is not done with it.`;
        say(`${why} Trace the map into a new dataset in Chora (“Trace into a new dataset”), and save there; or choose a dataset you traced and saved there, and say the step is done.`, true); render(false);
        resolve(why); return;
      }
      const went = currentInput(wf, s);
      if (went && base && !sameRefs(went, await refsOf([...base], 'dataset'))) {
        const why = `It was saved from ${[...base].map((f) => f.name).join(', ')}, not from ${names(went)}, the dataset that went to the step “${s.title}”, so the step is not done with it.`;
        say(`${why} ${plainWf() ? PLAIN_MAP.notFromIt(names(went)) : `Open ${names(went)} in Chora and save there, or choose a file saved from it and say the step is done.`}`, true); render(false);
        resolve(why); return;
      }
      try { await finishInteractive(s, { dataset: await refsHeld([...files], 'dataset') }); } catch (e) { say(e.message, true); render(false); resolve(null); return; }
      chain(carryOn);
      const next = atStep();
      say(plainWf() ? PLAIN_MAP.saved(names(files), s.title) : `${names(files)}, saved in Chora: the step “${s.title}” is done with it.`); render(false);
      resolve(`The workflow's step “${s.title}” is done with it${next ? `, and the workflow goes on to “${next.title}”: leave the map to carry on` : ''}.`);
    }).then(() => resolve(null)));
  }
  /**
   * A map made in Chora and downloaded (`files`: the SVG or the PNG, #37), from the dataset Chora had open (`base`):
   * with the workflow at its step "map.export", and `base` the dataset that went to that step, the step's result, a
   * hand-off of type `map`, and the step is done. Made from another dataset, it is not, and both here and under the
   * download it is said why. Resolves with what to say of it, in words, or null when the workflow is not at that step.
   */
  function mapped(files, base) {
    return new Promise((resolve) => chain(async () => {
      const s = wf && !changed ? atStep() : null;
      // The step done already by one download (the SVG, say), and the other (the PNG) downloaded after: both are its result.
      const last = wf && !changed && !s ? [...wf.steps].reverse().find((x) => x.state === 'done') : null;
      if (last?.op === 'map.export') {
        try { wf = runner.addOutputs(wf, last.id, { map: await refsHeld([...files], 'map') }); await keep(); }
        catch (e) { say(e.message, true); render(false); resolve(null); return; }
        say(`${names(files)}, made in Chora: kept with the step “${last.title}”, beside what it gave before.`); render(false);
        resolve(`It is kept with the workflow's step “${last.title}”, beside the map downloaded before.`); return;
      }
      if (!s || s.op !== 'map.export') { resolve(null); return; }
      const went = currentInput(wf, s);
      if (went && base && !sameRefs(went, await refsOf([...base], 'dataset'))) {
        const why = `It was made from ${[...base].map((f) => f.name).join(', ')}, not from ${names(went)}, the dataset that went to the step “${s.title}”, so the step is not done with it.`;
        say(`${why} Open ${names(went)} in Chora, and make the map from it.`, true); render(false);
        resolve(why); return;
      }
      try { await finishInteractive(s, { map: await refsHeld([...files], 'map') }); } catch (e) { say(e.message, true); render(false); resolve(null); return; }
      say(`${names(files)}, made in Chora: the step “${s.title}” is done with it.`); render(false);
      resolve(`The workflow's step “${s.title}” is done with it.`);
    }).then(() => resolve(null)));
  }
  /**
   * A file of the georeference saved in the map-image tool (`name`): with the workflow at its step "georeference.save", the
   * step is done (the file is the user's, on their computer: the workflow keeps no copy and hands nothing on). Resolves with
   * what to say of it under the save, in words, or null when the workflow is not at that step.
   */
  function georefSaved(kind, name) {
    return new Promise((resolve) => chain(async () => {
      const s = wf && !changed ? atStep() : null;
      if (!s || s.op !== 'georeference.save') { resolve(null); return; }
      try { await finishInteractive(s, {}); } catch (e) { say(e.message, true); render(false); resolve(null); return; }
      say(`${name}, saved from the tool: the step “${s.title}” is done. The other files can still be saved there.`); render(false);
      resolve(`The workflow's step “${s.title}” is done with it.`);
    }).then(() => resolve(null)));
  }
  // "Nothing to draw: go on with this dataset": offered once "This step is done" found the dataset that
  // went to Chora unchanged; the step is done with it, as it went, said in words.
  let asIs = null;   // the step "place" whose "This step is done" found the dataset unchanged
  const asIsB = el('button', { type: 'button', id: 'methodos-as-is', hidden: true, textContent: 'Nothing to draw: go on with this dataset' });
  doneB.after(' ', asIsB);
  asIsB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    if (!s || s.op !== 'place' || asIs !== s.id) return;
    const went = currentInput(wf, s);
    if (!went) return;
    await finishInteractive(s, { dataset: went });
    say(plainWf() ? PLAIN_MAP.nothingDrawn(names(went)) : `Nothing drawn in Chora: the workflow goes on with ${names(went)}, as it went there.`); render(false);
    await carryOn();
  }));
  /** The step at hand said done. `sure`: the places still open in the review have been asked about. */
  async function sayDone(sure = false) {
    const s = atStep();
    if (!s || OPERATIONS[s.op].kind !== 'interactive') return;
    const open = !sure && plainWf() && s.op === 'review' ? page.reviewTally?.()?.open || 0 : 0;
    if (open) {
      const w = FLOW.stillOpen(open);
      ask({ kind: 'still-open', head: w.head, text: w.text, acts: [{ act: 'yes', words: w.yes, primary: true, run: () => sayDone(true) }, { act: 'no', words: w.no, run: () => page.toReview?.() }] });
      return;
    }
    try { await finishInteractive(s, await resultOf(s)); } catch (e) { say(e.message, true); if (s.op === 'read.columns' && note) note.columns = true; render(false); return; }
    if (wf.earlier && s.op === 'lookup.levels') { wf.earlier.work = wf.steps.find((x) => x.id === s.id).outputs.work; await keep(); }
    if (!atStep()) q(tracker, '#methodos-leave').focus();
    await carryOn();
  }
  doneB.addEventListener('click', () => chain(() => sayDone()));
  /** The columns are not as they were (one chosen, the rows numbered): what was said of them when the step was refused is said no more. */
  const columnsChanged = () => { if (!centred || atStep()?.op !== 'read.columns') return; if (note?.columns) say(null); reviewChanged(); };
  // ---- The matched places' locations, taken together (the step "Use the locations of the places you matched";
  // src/engine/chora/locate.js). The tracker first says what would be done, in counts (asked of the engine once for the
  // dataset and the review the step takes, both the workflow's own, held in this browser: nothing is chosen in step 1, and
  // nothing is asked of any other site), and waits for one press. Sources whose licence is not stated are used only if the
  // box is ticked, which the engine writes into the note of each such location. Undone, while it is the last step done, the
  // workflow is back at the step with the dataset as it was (the dataset written with the locations is a file of its own).
  const locEl = el('div', { id: 'methodos-locate', className: 'methodos-locate', hidden: true });
  const locUnknown = el('input', { type: 'checkbox', id: 'methodos-locate-unknown' });
  const locUnknownWords = el('span');
  const locUnknownP = el('p', { className: 'methodos-locate-unknown', hidden: true }, el('label', {}, locUnknown, ' ', locUnknownWords), ' ', el('span', { className: 'warn', textContent: LOCATE_TEXT.unknownWarning }));
  const locGoB = el('button', { type: 'button', id: 'methodos-locate-go', className: 'primary', hidden: true });
  const locSkipB = el('button', { type: 'button', id: 'methodos-locate-skip', hidden: true });
  const locAgainB = el('button', { type: 'button', id: 'methodos-locate-again', hidden: true, textContent: 'Count again' });
  const locUndoB = el('button', { type: 'button', id: 'methodos-locate-undo', hidden: true, textContent: 'Undo: take those locations out again' });
  // In whose name the locations will be recorded, said beside the button before it is pressed.
  const locWho = el('p', { id: 'methodos-locate-who', className: 'methodos-locate-who', hidden: true });
  locEl.append(locUnknownP, el('p', { className: 'methodos-buttons' }, locGoB, ' ', locSkipB, ' ', locAgainB, ' ', locUndoB), locWho);
  tMsg.after(locEl);
  let loc = null;   // what the engine said it would do: { key, state: 'asking' | 'ready' | 'failed', refs, files, text, plan, withUnknown, words }
  /** The dataset and the review the locate step `s` takes: their references, and the files held here (null where one is no longer held). */
  function locateInputs(s) {
    let inputs;
    try { inputs = runner.inputsOf(wf, s.id); } catch { return null; }
    const files = (inputs.dataset || []).map(heldFor), work = inputs.work?.[0] ? heldFor(inputs.work[0]) : null;
    return { refs: inputs.dataset, key: [...inputs.dataset, ...(inputs.work || [])].map((r) => r.sha256).join(' '), files: files.length && files.every(Boolean) ? files : null, work: work || null };
  }
  /** What the step would do, asked of the engine once for its dataset and review (nothing is written); the tracker is drawn again with the answer. */
  function locateAsk(s) {
    const inp = locateInputs(s), key = inp?.key ?? `none ${s.id}`;
    if (loc?.key === key) return;
    locUnknown.checked = false;
    if (!inp?.files || !inp.work || !page.locate) {
      loc = { key, state: 'failed', refs: inp?.refs || null, files: null,
        words: 'The dataset and the review this step takes are no longer held in this browser, so the locations cannot be counted: go back a step (“Back a step”) and record the decisions again; or go on without them.' };
      return;
    }
    const mine = loc = { key, state: 'asking', refs: inp.refs, files: inp.files };
    inp.work.text().then((text) => { mine.text = text; return page.locate(inp.files, text, { planOnly: true }); }).then((r) => {
      if (loc !== mine) return;
      const problem = problemOf(r);
      if (problem || !r.plan) Object.assign(mine, { state: 'failed', words: `The locations could not be counted: ${problem?.words || 'the engine gave no answer.'}` });
      else Object.assign(mine, { state: 'ready', plan: r.plan, withUnknown: r.withUnknown, withUnknownPlan: r.withUnknownPlan || { leftWhy: {}, unknownUsed: 0 }, reviewer: r.reviewer || null });
      render(false);
      // No location to take, and none that a tick would add: there is nothing to ask, and a workflow in plain words goes on.
      if (plainWf() && cameTo === s.id && mine.state === 'ready' && !mine.plan.counts.use && !(mine.withUnknownPlan.unknownUsed > 0)) locSkip();
    }, (e) => {
      if (loc !== mine) return;
      Object.assign(mine, { state: 'failed', words: e?.kind === 'busy' ? 'Another run is under way, so the locations are not counted yet: press “Count again” when it has ended.' : `The locations could not be counted: ${e?.message || e}` });
      render(false);
    });
  }
  /** The locate step, when the workflow is at it and it is not running; else null. */
  const atLocate = () => { const s = wf && !changed && !viewing ? atStep() : null; return s && s.op === 'locate' && s.state !== 'running' ? s : null; };
  /** The counts as they stand: with the sources whose licence is not stated, if the box is ticked. */
  const locCounts = () => (loc?.state === 'ready' ? (locUnknown.checked ? loc.withUnknown : loc.plan.counts) : null);
  /** The locate step taken (running), as began() takes a step for a run of the page's. */
  function locateTake(s) {
    let w = ['stopped', 'failed', 'cancelled'].includes(s.state) ? runner.invalidate(wf, s.id) : wf;
    w = w.status === 'waiting' && w.current === s.id ? runner.resume(w, s.id) : runner.next(w);
    if (w.current !== s.id) throw new Error(`The workflow is not at the step “${s.title}”.`);
    return w;
  }
  locUnknown.addEventListener('change', () => render(false));
  locAgainB.addEventListener('click', () => { loc = null; render(false); });
  // Declined, or nothing to use: the dataset is handed on as it was.
  const locSkip = () => chain(async () => {
    const s = atLocate();
    if (!s || active) return;
    const went = loc?.refs || locateInputs(s)?.refs;
    if (!went) return;
    const c = loc?.plan?.counts, alreadyThere = !!c?.located && c.located === c.matched;   // every match has a location of its own already
    wf = runner.complete(locateTake(s), s.id, { dataset: went }, { result: { locate: { taken: 0, why: 'declined' }, ...(plainWf() ? { said: alreadyThere ? FLOW.kept : FLOW.located(0) } : {}) } });
    loc = null;
    say(plainWf() ? null : `No location was taken from the matches: the workflow goes on with ${names(went)}, as it was.`);
    arrive(); await keep(); render(false); await carryOn();
  });
  locSkipB.addEventListener('click', locSkip);
  // The one press: the locations counted are taken, in the name the page holds for the reviewer (asked once, for the review:
  // not asked again here); with none held, the engine takes the review's own reviewer, and with neither stops, saying so.
  // Not so with the box ticked: using a source with no licence stated is recorded in the name held on this page at this
  // press, never one taken from the review, so with none held nothing is run, and the tracker asks for it.
  locGoB.addEventListener('click', () => chain(async () => {
    const s = atLocate(), mine = loc, counts = locCounts();
    if (!s || active || !counts?.use) return;
    const allowUnknown = locUnknown.checked;
    const who = page.contributor?.() || undefined;
    if (allowUnknown && !who) { say(LOCATE_TEXT['no-name-for-choice'], true); render(false); return; }
    wf = locateTake(s); active = { id: s.id, op: 'locate' };
    say(null); render(false);
    const end = (fn) => chain(async () => {
      if (active?.id !== s.id || wf?.current !== s.id) return;
      active = null; loc = null;
      try { await fn(); } catch (e) { wf = runner.fail(wf, s.id, e); }
      await keep(); render(false);
    });
    page.locate(mine.files, mine.text, { allowUnknown, contributor: who }).then((r) => end(async () => {
      const problem = problemOf(r);
      if (problem) { wf = runner.stop(wf, s.id, problem); return; }
      const files = await Promise.all((r.outputs || []).map((o) => page.output(o.name)));
      const made = files.length ? await refsHeld(files, 'dataset') : mine.refs;
      // What was chosen is kept with the step, in the workflow's record (and so in a project file): whether a source with no
      // licence stated was used, how many, and in whose name; beside the note on each such location in the dataset itself.
      const b = r.batch;
      wf = runner.complete(wf, s.id, { dataset: made }, { result: { locate: b ? { taken: b.used.length, batch: b.id, by: b.contributor.name, allowUnknown: b.allowUnknown, unknown: b.unknown } : { taken: 0, why: 'nothing-usable' }, ...(plainWf() ? { said: FLOW.located(b?.used.length || 0) } : {}) } });
      const done = files.length ? LOCATE_TEXT.done(r.batch?.used?.length ?? counts.use, names(files), r.batch?.unknown || 0) : LOCATE_TEXT.nothing;
      say(plainWf() ? null : done);
      // Chosen in step 1, so that the next step takes it and the map, opened, shows it; what the tracker says of the file
      // chosen (chosen(), next in the queue) is said after what was done here, not in place of it. The copy kept for the
      // workflow is the one chosen, not the run's own file, which the next run (Check) removes before it reads it (keptFor).
      arrive(); bringing = going;   // (the file is chosen here; what comes next carries on once it is recognised)
      if (files.length) { page.choose(keptFor(made, files, heldFor)); chain(async () => { if (!wf || plainWf()) return; say(`${done}${note?.words && note.words !== done ? ` ${note.words}` : ''}`, !!note?.warn); render(false); }); }
      else chain(carryOn);
    }), (e) => end(async () => { wf = runner.fail(wf, s.id, e); }));
  }));
  /** The locate step, when it is the last step done and it added locations: it can be undone. Else null. */
  function locateUndoable() {
    if (!wf || changed || viewing || active || wf.current) return null;
    const last = wf.steps.filter((x) => x.state === 'done').pop();
    if (!last || last.op !== 'locate') return null;
    let went = null;
    try { went = runner.inputsOf(wf, last.id).dataset; } catch { return null; }
    return sameRefs(went, last.outputs?.dataset) ? null : last;
  }
  locUndoB.addEventListener('click', () => chain(async () => {
    const last = locateUndoable();
    if (!last) return;
    const made = last.outputs?.dataset || [];
    let went = null;
    try { went = runner.inputsOf(wf, last.id).dataset; } catch { went = null; }
    wf = runner.invalidate(wf, last.id); loc = null; asIs = null;
    // Step 1 has the dataset with the locations chosen (the copy kept, which is let go here): the dataset as it was
    // before them is chosen in its place, where it is held, so that no file whose bytes are gone is left chosen.
    const before = keptFor(went, null, heldFor), words = LOCATE_TEXT.undone(last.title);
    await outs.drop(made);
    say(words); await keep(); render(false);
    if (before) { page.choose(before); chain(async () => { if (!wf) return; say(`${words}${note?.words && note.words !== words ? ` ${note.words}` : ''}`, !!note?.warn); render(false); }); }
  }));
  const leaveB = q(tracker, '#methodos-leave'), keptEl = q(tracker, '#methodos-kept'), clearB = q(tracker, '#methodos-clear-kept');
  // Below 60rem the tracker is a strip, folded, and its buttons are inside it: the step's own buttons ("This step is done",
  // "Choose the file", "Use …", "Download …", "Open the review …") are shown under the centre's title as well (styles.css,
  // .step-actions: at that width only), each pressing the tracker's own, so that there is one of each to keep right.
  // "Open Chora" is there already, in the step's words (#for-tool).
  const head = document.getElementById('workflow-head');
  const hereEl = el('p', { id: 'methodos-here', className: 'methodos-buttons step-actions', hidden: true });
  head?.append(hereEl);
  hereEl.addEventListener('click', (e) => { const b = e.target.closest('button[data-presses]'); if (b) q(tracker, `#${CSS.escape(b.dataset.presses)}`)?.click(); });
  // In a workflow in plain words the centre says what to do, once, and holds the step's own buttons, at every width: the
  // tracker's message, its buttons and the locations' controls are themselves put there (not copied), and the rail keeps the
  // list of steps, "Back a step", and, at its foot, what is kept and the way to stop. Put back for any other workflow.
  const footEl = el('div', { className: 'track-foot' });
  const discardEl = el('div', { id: 'methodos-discard', className: 'flow-asked', role: 'group', hidden: true });
  discardEl.setAttribute('aria-labelledby', 'methodos-discard-h');
  q(tracker, '#methodos-said').before(discardEl, footEl);
  const CENTRE = [questEl, tMsg, locEl], IN_HERE = [pickB, useB, compareB, runB, onB, downloadB, choraB, reopenB, reviewB, restartB, doneB, asIsB];
  const placesOf = new Map();
  let centred = false;
  const own = document.getElementById('step-own');   // the step's own controls, put there by the host (src/app.js, stepParts)
  function centre(on) {
    if (!head || on === centred) return;
    centred = on;
    if (!on) { for (const [node, mark] of placesOf) mark.replaceWith(node); placesOf.clear(); return; }
    const move = (node, into) => { const mark = document.createComment('plain'); if (node.isConnected) node.before(mark); else tMsg.after(mark); placesOf.set(node, mark); into.append(node); };
    hereEl.replaceChildren();
    for (const node of IN_HERE) { move(node, hereEl); hereEl.append(' '); }
    for (const node of CENTRE) move(node, head);
    for (const node of [keptEl, leaveB]) move(node, footEl);
    // Under the title: what is asked, else the step's one button; then what to do, in words.
    document.getElementById('workflow-title').after(questEl, hereEl, ...(own ? [own] : []), tMsg, locEl, endEl);
  }
  /**
   * In a workflow in plain words one button is marked as the one to press, the first of these that is shown; every
   * other is as plain as the rest. Called as the tracker is drawn, and by the host when its own of them change (src/app.js).
   */
  const onMapNow = () => document.body.dataset.chora !== undefined;   // the map is open (its link is then not shown: styles.css)
  function onePrimary() {
    if (!centred) return;
    const lead = [questEl.querySelector('button.primary'), pickB, useB, compareB, runB, onB, reviewB, downloadB, locGoB, locSkipB, ...['columns-own', 'columns-number', 'lookup-allow', 'regions-start', 'regions-go', 'lookup-resume', 'lookup-send', 'convert', 'publish'].map((id) => document.getElementById(id)).filter((b) => own?.contains(b)), choraB, doneB, reopenB, restartB].filter(Boolean);
    const shown = (b) => !b.hidden && !b.closest('[hidden]') && !(b === choraB && onMapNow());
    // Where the step's own button is in a panel below the title (the regions being settled), none of these is marked.
    const first = page.panelLeads?.() ? null : lead.find(shown);
    for (const b of lead) if (b.closest('#methodos-asked') === null) b.classList.toggle('primary', b === first);
  }
  function stepButtons() {
    if (centred) { hereEl.hidden = !IN_HERE.some((b) => !b.hidden) || !questEl.hidden; if (own) own.classList.toggle('asked', !questEl.hidden); onePrimary(); return; }
    const focused = hereEl.contains(document.activeElement) ? document.activeElement.dataset.presses : null;
    const now = tracker.hidden ? [] : [pickB, useB, compareB, downloadB, reviewB, locGoB, locSkipB, locAgainB, locUndoB, asIsB, doneB].filter((b) => !b.hidden);
    hereEl.replaceChildren(...now.flatMap((b) => { const c = el('button', { type: 'button', className: b.className, textContent: b.textContent }); c.dataset.presses = b.id; return [c, ' ']; }));
    hereEl.hidden = !now.length;
    if (head && head.lastElementChild !== hereEl) head.append(hereEl);   // after the step's words, which the host puts there
    if (focused) hereEl.querySelector(`[data-presses="${CSS.escape(focused)}"]`)?.focus();
  }
  /** What of the workflow's files this browser keeps (the user's own and the steps'), said beside a way to clear it; or that nothing is kept. */
  let keptAsked = 0;
  function showKept() {
    const n = ++keptAsked;
    outs.kept().then(({ files }) => {
      if (n !== keptAsked) return;
      const keeping = outs.keeping ? outs.keeping() : true;
      const mine = new Set(startFiles(wf || changed?.record).map((r) => r.sha256)), own = files.filter((f) => mine.has(f.sha256)).length;
      const plain = centred && keeping && files.length && !(wf ? ownMissed : []).length;
      // (In plain words: what the person wants to know, that the page can be closed; and, at the end, what is still here.)
      const words = plain ? (wf && !atStep() ? `${FLOW.stillKept(own, files.length - own, files.reduce((k, f) => k + (f.size || 0), 0))} ` : `${FLOW.stays} `) : keptWords({ files, own: startFiles(wf || changed?.record), keeping, workflow: !!(wf || changed || pending), missed: wf ? ownMissed : [] });
      keptEl.hidden = !words || tracker.hidden || !!viewing;
      keptEl.firstChild.textContent = words;
      clearB.hidden = !keeping || centred;   // (cleared from Permissions, or with "Stop and discard…")
      tracker.dataset.keptOwn = String(keeping && files.some((f) => startFiles(wf || changed?.record).some((r) => r.sha256 === f.sha256)));
    }).catch(() => { keptEl.hidden = true; });
  }
  clearB.addEventListener('click', () => chain(async () => {
    await outs.clear(); await page.forgetKept?.(); showKept();   // the file kept from the main page (src/lib/kept-file.js) goes too
    say('Your file and the files the steps made are cleared from this browser: a step that takes one now asks for it to be chosen.');
    render(false);
  }));
  // A step that writes its file in the format it already has: the file chosen, downloaded as it is, is the step's output.
  downloadB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    const files = page.files();
    if (wf && s && made?.id === s.id) { await deliver(); return; }
    if (!wf || !s || !files.length || !writesItself(s, page.ownTarget?.())) return;
    const main = mainInput(wf, s);
    if (!main || !sameRefs(main, chosenRefs)) return;
    if (plainWf()) { made = await madeFile(s.id, { dataset: await refsHeld(files, 'dataset', { own: true }) }, page.ownTarget?.()); wf = runner.waiting(locateTake(s), s.id, 'the file to be downloaded.'); await keep(); await deliver(); return; }
    const url = URL.createObjectURL(files[0]);
    const a = el('a', { href: url, download: files[0].name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    let w = wf.status === 'idle' ? runner.next(wf) : wf;
    if (w.current !== s.id) throw new Error(`The workflow is not at the step “${s.title}”.`);
    wf = runner.complete(w, s.id, { dataset: await refsHeld(files, 'dataset', { own: true }) });
    say(`${names(main)}: downloaded as it is. The step is done.`);
    await keep(); render(false);
  }));
  backB.addEventListener('click', () => chain(async () => {
    const last = wf && [...wf.steps].reverse().find((s) => s.state === 'done');
    if (!last) return;
    // In plain words, back to the last step that was the user's own: the ones that ran by themselves run again when it is done.
    if (plainWf()) { await goBackTo(lastOwn(wf.recipe.key, wf.steps.filter((x) => x.state === 'done').map((x) => x.id)) || last.id); return; }
    wf = runner.invalidate(wf, last.id); active = null; asIs = null;
    say(null); await keep(); render(false);
    if (backB.disabled) doneB.focus();
  }));
  let putBack = null;   // a matching of columns to be shown again once its table is recognised: { mapping, name }
  /**
   * Back to the step `id`, in a workflow in plain words: it and what followed it are to be done again, with what the user
   * chose there as it was (the columns as they were matched; the review with its decisions), and its file chosen.
   * Back at a lookup, the review its answers were in is kept with the workflow (`earlier`), so that nothing decided is
   * lost: "Go on to your suggestions" goes on with it, and a lookup adds to it. Back before the lookup its answers
   * cannot stand, as they are of the places made from the columns: that is asked first (`sure`: it was).
   */
  async function goBackTo(id, { then = null, sure = false } = {}) {
    const to = wf?.steps.find((x) => x.id === id && x.state === 'done');
    if (!to || active) return;
    const loses = lookedUp() && wf.steps.indexOf(to) < wf.steps.findIndex((x) => WHG_STEPS.has(x.op) || x.op === 'review');
    if (loses && !sure) {
      const w = FLOW.goBack({ decided: await decisionsMade() });
      ask({ kind: 'go-back', head: w.head, text: w.text, acts: [{ act: 'no', words: w.no, primary: true }, { act: 'yes', words: w.yes, run: () => goBackTo(id, { then, sure: true }) }] });
      return;
    }
    const earlier = !loses && WHG_STEPS.has(to.op) ? await reviewNow(to) : null;
    const [ref] = to.op === 'read.columns' ? to.outputs?.mapping || [] : to.op === 'review' ? to.outputs?.work || [] : [], f = ref && (heldFor(ref) || await outs.get(ref));
    if (wf.status === 'waiting') wf = runner.cancel(wf, wf.current);
    wf = runner.invalidate(wf, id);
    if (earlier) wf.earlier = earlier; else delete wf.earlier;
    if (to.op === 'read.columns') wf.further = true;   // (no longer the beginning: another table here is asked about)
    if (loses) { page.putAwayReview?.(); delete wf.reviewing; }
    going = null; cameTo = null; bringing = null; asIs = null; loc = null; made = null; extra = null; quest = null;
    say(null); await keep(); render(false);
    if (to.op === 'read.columns') {
      if (f && !sameRefs(currentInput(wf, to), chosenRefs)) { try { putBack = { mapping: JSON.parse(await f.text()), name: ref.name }; } catch { putBack = null; } }
      bring(atStep());
    } else if (to.op === 'review') { if (f && !page.reviewShown?.()) await openKept(f); }
    else if (!bring(atStep())) await openEarlier();
    bringing = null;
    render(false); then?.();
    if (backB.disabled) doneB.focus();
  }
  /** The review as it now is, to be kept with the workflow while the lookup `to` is gone back to: { work: references, answered: whether any place has an answer in it }; or null. */
  async function reviewNow(to) {
    const r = page.reviewShown?.() ? page.review() : null, done = wf.steps.find((x) => x.op === 'review' && x.state === 'done');
    const work = r ? await refsHeld([new File([r.text], r.name, { type: 'application/json' })], 'work.krisis') : done?.outputs?.work || wf.earlier?.work || to?.outputs?.work;
    const f = work?.[0] && (heldFor(work[0]) || await outs.get(work[0]));
    if (!f) return null;
    try { return { work, answered: anyAnswer(JSON.parse(await f.text())) }; } catch { return null; }
  }
  /** At a lookup gone back to: the review kept is open, so that what is looked up is added to it (after a reload too: src/app.js, reopenReview). */
  async function openEarlier() {
    const s = atStep();
    if (!wf || changed || viewing || !s || !WHG_STEPS.has(s.op) || page.reviewShown?.()) return;
    // Else the review its regions are decided in, which no step has given yet: as this browser keeps it while it is made
    // (`reviewing`, its key: holdReview), or as the regions' step gave it.
    const settled = wf.steps.find((x) => x.op === 'lookup.levels' && x.state === 'done')?.outputs?.work?.[0], ref = wf.earlier?.work?.[0] || settled;
    const f = (ref && heldFor(ref)) || (wf.reviewing && await page.reviewKept?.(wf.reviewing));
    if (f) await openKept(f);
  }
  /** The regions' review has begun: its key kept with the workflow, so that a reload finds it again, and that one alone. */
  function holdReview(key) {
    const s = atStep();
    if (!plainWf() || !s || s.op !== 'lookup.levels' || wf.reviewing === key) return;
    wf.reviewing = key; chain(keep);
  }
  onB.addEventListener('click', () => chain(async () => {
    const s = atStep();
    if (!plainWf() || s?.op !== 'lookup' || active || changed || viewing) return;
    const now = await reviewNow();
    if (!now) return;
    wf = runner.complete(locateTake(s), s.id, { work: now.work });
    delete wf.earlier;
    say(null); await keep();
    if (!page.reviewShown?.()) await openKept(heldFor(now.work[0]));
    render(false);
  }));
  // In a workflow in plain words, "Stop and discard…", at the foot of the rail: asked first, wherever anything would be lost, with a way to keep a copy.
  let afterDiscard = null;
  async function askDiscard(then = null) {
    const steps = wf ? wf.steps.filter((x) => x.state === 'done').length : 0, decided = plainWf() ? await decisionsMade() || 0 : 0;
    if (!plainWf() || (!steps && !decided)) return false;
    const mine = new Set(startFiles(wf).map((r) => r.sha256)), w = FLOW.discard({ decided, made: distinct(keptBy(wf)).filter((r) => !mine.has(r.sha256)).length });
    afterDiscard = then;
    const button = (act, words) => { const b = el('button', { type: 'button', textContent: words }); b.dataset.act = act; return b; };
    discardEl.replaceChildren(el('h3', { id: 'methodos-discard-h', textContent: w.head }), el('p', { textContent: w.text }), el('p', { className: 'methodos-buttons' }, button('save', w.save), ' ', button('yes', w.yes), ' ', button('no', w.no)));
    // Asked where it was pressed: under the card the workflow ends on, or at the foot of the rail (which is folded away at a phone's width).
    if (then) endEl.after(discardEl); else footEl.before(discardEl);
    discardEl.hidden = false; discardEl.scrollIntoView({ block: 'nearest', behavior: 'auto' }); discardEl.querySelector('[data-act="no"]').focus({ preventScroll: true });
    return true;
  }
  discardEl.addEventListener('click', (e) => {
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'save') { saveP.click(); return; }   // asked still: the copy first, then the choice
    discardEl.hidden = true;
    if (act === 'yes') leave(afterDiscard); else (afterDiscard ? endEl.querySelector('[data-act="another"]') : leaveB)?.focus();
  });
  leaveB.addEventListener('click', () => chain(async () => { if (!await askDiscard()) leave(); }));
  const leave = (then = null) => chain(async () => {
    const id = wf?.id || changed?.record.id, was = pending?.id;
    if (wf || changed) await handOver(wf || changed.record);
    await outs.drop(keptBy(wf || changed?.record));
    wf = null; wfScope = null; pending = null; changed = null; active = null; note = null; handle = handleFile = keptHandle = null; asIs = null; ownMissed = [];
    whgLink = null; whgLinkFor = null; whgReset();
    if (id) await store.remove(id);
    if (was) await store.dropPending(was);
    going = null; made = null; extra = null; quest = null; putBack = null; discardEl.hidden = true;
    render(false); backTo();
    then?.();
  });
  restartB.addEventListener('click', () => chain(async () => {
    if (!changed || changed.action !== 'changed') return;
    wf = restartRemaining(changed.record, recipeOf(changed.record)); wfScope = wf.scope ?? null; changed = null;
    const again = wf.files[fileKey(recipeOf(wf))] || [];
    say(`Carried on under the recipe as it is now.${again.length ? ` Choose ${names(again)} again in step 1.` : ''}`);
    await keep(); render(false);
  }));
  // Choosing the workflow's file from the tracker keeps its handle where the browser gives one, so that
  // resuming is one click; elsewhere it is step 1's own picker.
  pickB.addEventListener('click', () => chain(async () => {
    if (keptHandle) {
      try {
        const ok = (await keptHandle.queryPermission?.({ mode: 'read' })) === 'granted' || (await keptHandle.requestPermission?.({ mode: 'read' })) === 'granted';
        if (ok) { const f = await keptHandle.getFile(); handle = keptHandle; handleFile = f; page.choose([f]); return; }
      } catch { /* moved, or refused: chosen again */ }
      keptHandle = null; render(false);
    }
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const [h] = await window.showOpenFilePicker();
        const f = await h.getFile(); handle = h; handleFile = f; page.choose([f]);
      } catch (e) { if (e?.name !== 'AbortError') page.pick(); }
    } else page.pick();
  }));
  useB.addEventListener('click', () => {
    const s = atStep(), main = s && wf ? (() => { try { return mainInput(wf, s); } catch { return null; } })() : null;
    const files = main?.map(heldFor);
    if (files?.length && files.every(Boolean)) page.choose(files);
  });
  /**
   * Words for a review open (page.review()) that is not of the files the match before step `s` took (its
   * dataset and the other dataset recorded: containment.js reviewDiffers), or null. Only after a match: a
   * lookup's review has no other dataset to be mistaken for.
   */
  function notTheMatch(s, r) {
    let made;
    try { const [id] = String(s.from.work || '').split('.'); made = wf.steps.find((x) => x.id === id); } catch { made = null; }
    if (!made || made.op !== 'match' || made.state !== 'done') return null;
    let work;
    try { work = JSON.parse(r.text); } catch { return 'The review open cannot be read.'; }
    let inputs;
    try { inputs = runner.inputsOf(wf, made.id); } catch { return null; }
    return reviewDiffers(work, { subjects: inputs.subjects, others: inputs.others });
  }
  /** The work file the review step at hand takes, kept in this browser, or null. */
  function reviewInput(s = wf && !changed && !viewing ? atStep() : null) {
    // At a step that records the decisions too (robust R-08): the review the step takes, decisions and all, which a
    // reload put away, so that Finish is there to press again; also after a Finish that was not counted, or failed.
    const records = !!s && RECORDS.has(s.op);
    if (viewing || !s || !(records || ['review', 'wikidata.items'].includes(s.op)) || !(records ? s.state !== 'running' && s.state !== 'done' : ['pending', 'waiting'].includes(s.state))) return null;
    let ref;
    try { [ref] = runner.inputsOf(wf, s.id).work; } catch { return null; }
    return ref && heldFor(ref) ? ref : null;
  }
  /** The review kept as the file `f` opened, on the dataset it was made of (chosen first, where it is held): that dataset's references, or none. */
  async function openKept(f) {
    let made = [];
    try { made = JSON.parse(await f.text()).subjects?.files || []; } catch { /* opened as it is: Krisis says what is wrong */ }
    const subjects = made.map((r) => heldFor(r)).filter(Boolean);
    const all = subjects.length === made.length ? subjects : [];
    if (all.length && !sameRefs(chosenRefs, made)) page.choose(all);
    await page.openReview?.(f, all);
    return { made, all };
  }
  reviewB.addEventListener('click', () => chain(async () => {
    const ref = reviewInput();
    if (!ref) return;
    const f = heldFor(ref), { made, all } = await openKept(f);
    const records = RECORDS.has(atStep()?.op);
    if (plainWf()) say(records ? 'Your review is open again, with the decisions you made.' : 'Your review is open again.');   // what to press comes after it, as the step's own words
    else say(`${f.name} is open again${all.length ? `, on ${names(made)}` : ''}${records ? `, with the decisions you made: press Finish, below the review, to record them.` : ': decide on the candidates, and say when the step is done.'}`); render(false);
  }));
  reopenB.addEventListener('click', () => {
    const s = atStep();
    const [ref] = s?.partial ? Object.values(s.partial).flat() : [];
    const f = ref && heldFor(ref);
    if (f) { page.openWork(f); say(`${f.name} is open again: the lookup done again begins from it, and asks only for the places not yet answered.`); render(false); }
    else page.pickWork();
  });

  /**
   * A file dropped in step 1, with the handle the browser gave for it (a promise, of null when it gave
   * none): kept as the picker's is, if it is a file's handle (a folder's, or anything else, is not).
   * Told before chosen(), so that the handle is settled when the file is.
   */
  function dropped(asked, file) {
    chain(async () => {
      let h = null;
      try { h = await asked; } catch { h = null; }
      if (h && h.kind === 'file' && typeof h.getFile === 'function' && h.name === file.name) { handle = h; handleFile = file; }
      else if (handleFile !== file) { handle = null; handleFile = null; }
    });
  }
  /** "Keep working data" changed in the Permissions panel: the record moves at once (turned off, nothing is left in IndexedDB). */
  function keepChanged(on) {
    chain(async () => {
      if (wf && atBoundary(wf)) await keep();
      else if (!on) await store.forgetKept();
      if (pending) await store.savePending(pending);
      // The link to WHG, held here, is kept again where the record now is (turned off, for the tab).
      const linked = wf || changed?.record;
      if (whg && linked && whgLinkFor === linked.id && whgLink) await whg.setLink(linked.id, whgLink);
      // Turned on: the user's own file, held for the tab, is kept from now as the steps' files are.
      if (on && wf) {
        const missed = [];
        for (const r of startFiles(wf)) { const f = outs.held(r); if (f) { const how = await outs.keepOwn(r, f); if (how === 'short' || how === 'failed') missed.push({ name: r.name, sha256: r.sha256, why: how }); } }
        ownMissed = missed;
      }
      if (!on) {
        await outs.forget();   // the workflow's files: for the tab only from now, and cleared from the browser at once
        // A kept file already chosen in step 1 is chosen again from the tab's copy, as the stored one is gone.
        const now = page.files(), refs = chosenRefs || [];
        if (now.length && refs.length === now.length && refs.every((x) => outs.held(x) && outs.held(x) !== now[refs.indexOf(x)])) page.choose(refs.map((x) => outs.held(x)));
      }
      showKept();
      render(false);
    });
  }

  const RUN_WORDS = {
    running: () => 'Running.',
    waiting: (s) => `Waiting: ${s.why}`,
    stopped: (s) => `Stopped: ${s.problem.words}${s.problem.errors ? ` (${s.problem.errors} ${s.problem.errors === 1 ? 'error' : 'errors'})` : ''} Put it right and run this step again.`,
    failed: (s) => `Failed: ${s.error}${/[.!?]$/.test(s.error) ? '' : '.'} Nothing is lost: run this step again.${s.partial ? ' What it had done is kept, to begin from.' : ''}`,
    cancelled: (s) => `Stopped by you: run this step again when you are ready.${s.partial ? ' What it had done is kept, to begin from.' : ''}`,
  };
  // ---- The World Historical Gazetteer, asked for as the workflow is begun (whg-ask.js; index.html, #whg-ask) ----
  // The page's policy is written as it loads, so a site allowed later needs a reload: asked here, before any work, the
  // reload costs nothing, and the policy of that load holds the gazetteer. "Ask me later" (of this workflow) and "the page
  // was loaded again for this" are the tab's own (sessionStorage): they are not the workflow's record.
  const askEl = document.getElementById('whg-ask'), askSaid = document.getElementById('whg-ask-said');
  const ASK_LATER = 'plato-tools.methodos.whg-ask-later', ASK_ALLOWED = 'plato-tools.methodos.whg-ask-allowed';
  const tabGet = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const tabSet = (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* refused: asked again */ } };
  let asked = null, askFor = null, laterHere = null, askOf = [null, null];
  // Drawn again as it was last asked (a permission decided, a button of the card pressed): the card alone, not the tracker.
  const redrawWhgAsk = () => drawWhgAsk(...askOf);
  // What is said of it afterwards ("allowed", "you will be asked again") is of the step it was said at, and goes with it.
  const stepOfAsk = (steps) => String(steps?.findIndex((x) => x.st === 'current') ?? '');
  function sayOfWhg(words, steps) { if (askSaid) { askSaid.textContent = words; askSaid.dataset.step = stepOfAsk(steps); askSaid.hidden = false; } }
  function drawWhgAsk(steps, id = null) {
    if (!askEl) return;
    askOf = [steps, id];
    const later = id !== null && (laterHere === id || tabGet(ASK_LATER) === id), just = tabGet(ASK_ALLOWED) === '1';
    const plainOne = !!(wf ? recipeOf(wf) : pending && RECIPES[pending.key])?.plain;
    asked = steps && page.whg ? whgUpFront({ plain: plainOne, steps, ...page.whg(), later, justAllowed: just }) : null;
    // Loaded again with the gazetteer allowed: said in one line, with nothing to press, until the next step.
    const allowed = asked?.kind === 'allowed';
    if (allowed) { asked = null; tabSet(ASK_ALLOWED, null); sayOfWhg(WHG_ASK.allowedSaid, steps); }
    askFor = id;
    // The confirmation is shown once, for the workflow it was allowed in: with nothing to say of it any more, it is forgotten.
    if (just && !allowed && steps && page.whg?.().inPolicy) tabSet(ASK_ALLOWED, null);
    askEl.hidden = !asked;
    if (askSaid && (asked || !steps || askSaid.dataset.step !== stepOfAsk(steps))) { askSaid.hidden = true; askSaid.textContent = ''; }
    if (!asked) { delete askEl.dataset.kind; return; }
    const w = WHG_ASK[asked.kind];
    askEl.dataset.kind = asked.kind;
    askEl.querySelector('#whg-ask-h').textContent = w.heading;
    askEl.querySelector('#whg-ask-why').textContent = w.why({ ...asked, keeping: outs.keeping ? outs.keeping() : true });
    askEl.querySelector('#whg-ask-what').textContent = w.what;
    askEl.querySelector('#whg-ask-yes').textContent = w.yes;
    const lb = askEl.querySelector('#whg-ask-later'); lb.hidden = !w.later; lb.textContent = w.later || '';
  }
  askEl?.querySelector('#whg-ask-yes').addEventListener('click', async () => {
    if (!asked) return;
    // Allowed by this click and no other; then the page loads again (permissions.reload keeps what is open, and asks first
    // if anything would be lost: then the card stays, as "Reload the page now?").
    tabSet(ASK_ALLOWED, '1');
    const went = await (asked.kind === 'allow' ? page.allowWhg() : page.reloadPage());
    if (!went) redrawWhgAsk();
  });
  askEl?.querySelector('#whg-ask-later').addEventListener('click', () => {
    if (!asked) return;
    laterHere = askFor; tabSet(ASK_LATER, askFor); tabSet(ASK_ALLOWED, null);
    redrawWhgAsk();
    sayOfWhg(WHG_ASK.laterSaid, askOf[0]);
  });
  function render(focus) {
    bannerNow();
    onScope?.();   // the Scope shown in the rail is the workflow's, or none (src/scope-page.js)
    // A workflow shared from WHG (viewShared) is shown in place of this browser's own, read-only, until closed or copied.
    const shown = viewing ? viewing.read.record : wf || changed?.record;
    const own = viewing ? null : changed;   // what the version rule said of this browser's own workflow, if it is shown
    if (!pending && !shown) { tracker.hidden = true; delete tracker.dataset.status; delete tracker.dataset.plain; closeStrip(); stripAt = null; quest = null; centre(false); questEl.hidden = true; drawEnd(false); delete document.body.dataset.asked; onStep(null); sharedEl.hidden = true; stepButtons(); drawWhgAsk(null); return; }
    tracker.hidden = false;
    // The last step of a workflow in plain words is named for what is done at it (its title in the recipe stays as it is).
    const heads = shown ? recipeOf(shown) : RECIPES[pending.key];
    const titled = (x) => (heads?.plain && x.op === 'convert' && heads.steps.find((r) => r.id === x.id)?.options?.target === '$target' ? { ...x, title: FLOW.download.heading } : x);
    let steps, at, rows;
    if (!shown) {
      const p = plan(pending.key, pending.answers);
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
      tracker.dataset.status = viewing ? 'shared' : own ? 'changed' : shown.status;
    }
    // The World Historical Gazetteer, asked for now if a step to come will ask it (whg-ask.js): this browser's own workflow only.
    drawWhgAsk(viewing || own ? null : steps.map((x) => ({ op: x.op, title: x.title, st: x.state === 'done' ? 'done' : at && x.id === at.id ? 'current' : 'todo' })), (shown || pending).id);
    // In plain words (a recipe's `plain`, Map your data): no tool's name in the headline, the act first in each row.
    const plain = !!(shown ? recipeOf(shown) : RECIPES[pending.key])?.plain;
    if (plain) tracker.dataset.plain = ''; else delete tracker.dataset.plain;
    centre(plain && !viewing && !own);
    trackList(tList, rows, pendingNotes(shown), plain);
    lateEl.replaceChildren(...lateRows(shown, pending));
    lateEl.hidden = !lateEl.childNodes.length;
    // What the workflow cannot carry from its files, folded below the buttons; hidden for a recipe that names nothing.
    const cannot = (shown ? recipeOf(shown) : RECIPES[pending.key])?.cannot || [];
    cannotEl.hidden = !cannot.length;
    cannotEl.querySelector('ul').replaceChildren(...cannotItems(cannot));
    const i = at ? steps.findIndex((s) => s.id === at.id) : -1;
    const s = i >= 0 ? steps[i] : null;
    const title = s && plain && !shown ? chooseTable(tTitle.textContent) : s ? whereWords(i, steps.length, OPERATIONS[s.op].tool, titleOf(shown, s), plain) : null;   // also the centre's title, and the strip's words
    const where = s ? `${title}.`
      : own ? own.words : `Every one of the ${steps.length} steps is done.${pendingNotes(shown).length ? ` ${pendingNotes(shown).join(' ')}` : ''}`;
    tWhere.textContent = where;
    strip.querySelector('.strip-where').textContent = title || where.replace(/\.$/, '');
    if ((s?.id ?? null) !== stripAt) { closeStrip(); stripAt = s?.id ?? null; }
    const run = s && RUN_WORDS[s.state] ? RUN_WORDS[s.state](s) : '';
    // The file: chosen through the tracker (its handle kept, where the browser gives one) before the
    // workflow starts, or after a reload when a step takes the file the workflow began with.
    let main = null;
    try { main = s && wf && !viewing ? mainInput(wf, s) || (s.op === 'read.columns' ? runner.inputsOf(wf, s.id).files : null) : null; } catch { main = null; }
    // Written out in the format it already has: ready to download as it is, and done once downloaded.
    const ready = !!(s && wf && !changed && !run && writesItself(s, page.ownTarget?.()) && main && sameRefs(main, chosenRefs));
    const partial = (s?.state === 'failed' || s?.state === 'cancelled') && s.partial ? Object.values(s.partial).flat()[0] : null;
    // Offered when the review is put away, or the one open is not of the match the workflow recorded.
    const openNow = page.review?.();
    const toReview = !viewing && !partial && reviewInput(s) && (!page.reviewShown?.() || (openNow && notTheMatch(s, openNow))) ? reviewInput(s) : null;
    const toCompare = !run ? compareInput(s) : null;
    // What the tracker says now: what is to be done next, in words, then any word about the last thing done.
    const op = s && OPERATIONS[s.op];
    let next = '';
    if (viewing) next = '';
    else if (!shown) {
      const words = fileKey(RECIPES[pending.key]) ? RECIPES[pending.key].files[fileKey(RECIPES[pending.key])].words : null;
      // A table may also be pasted, as a list of names (step 1's box): said where the workflow begins with one.
      next = !words ? 'Not started.' : /^The table\b/.test(words) ? 'Not started. Choose your table to begin (or paste a list of names).' : `Not started. Choose ${lower(words)} to begin.`;
    }
    // The matched places' locations: what would be done, in counts, before anything is (asked of the engine once); then one press.
    else if (s && s.op === 'locate' && wf && !changed && s.state !== 'running') {
      locateAsk(s);
      if (plain && loc.state === 'ready') next = locatePlain((locUnknown.checked && loc.withUnknownPlan.places) || loc.plan.places || []);
      else next = loc.state === 'asking' ? 'Counting the matched places whose location can be used…' : loc.state === 'failed' ? loc.words
        : `${locateWords(locCounts(), locUnknown.checked ? loc.withUnknownPlan.leftWhy : loc.plan.leftWhy)}${locCounts().use ? ` ${LOCATE_TEXT.point} Nothing is taken until you press the button.` : ''}`;
    }
    // The places seen on the map: said with how many locations there are to see, or that there is none yet.
    else if (s && s.op === VIEW && wf && !changed) {
      const went = currentInput(wf, s), n = went ? locationsOf(went) : null;
      next = n === 0 ? 'None of your places has a location yet, so the map has nothing to show. Say the step is done to go on; or open the map, put the places there by hand, and save there.'
        : `Open the map (“${mapWords(VIEW)}”)${n ? `: ${n.toLocaleString('en-GB')} ${n === 1 ? 'location is' : 'locations are'} on record` : ''}. Say when you have looked, and the step is done. A place you put there by hand is kept by saving on the map: the workflow then carries on with the file saved.`;
    }
    // The map's step has no "This step is done": its download in Chora does it, and nothing else can.
    else if (s && plain && s.op === 'review') next = PLAIN_REVIEW_NEXT;
    else if (s && op.kind === 'interactive') next = `This step is yours: it waits for ${(plain && PLAIN_WAITS[s.op]) || op.waitsFor}.${s.op === 'map.export' ? ' Open Chora, frame the view, and make the map there (“Make a map”).' : s.op === 'georeference.save' ? ' If you have saved them already, say that it is done.' : ' Say when it is done.'}`;
    else if (ready) next = `Ready to download: ${names(main)} is already in the format this workflow writes, so it is not converted into itself. Download it, and the step is done.`;
    else if (toCompare && sameRefs(main, chosenRefs)) next = `Press “Compare with ${names(toCompare)}”: the workflow kept that file for you, so there is none to find.`;
    else if (toReview && RECORDS.has(s.op)) next = `Press “Open the review (${toReview.name})”: the decisions you made are in it. Then press ${plain ? PRESS_SAVE : 'Finish, below the review'}.`;
    else if (s && !run && plain && WHG_STEPS.has(s.op)) next = 'Below, see what would be sent to the World Historical Gazetteer, then send it. The step is done when the answers are back.';
    // In plain words: the publishing steps say which entry of the list to choose and what the step does; the step that saves the decisions names its button as the page does.
    else if (s && !run && plain && PLAIN_PUBLISH[s.op]) next = publishNext(s.op);
    else if (s && !run && plain && RECORDS.has(s.op)) next = `Press ${PRESS_SAVE}.`;
    else if (s && !run) next = PRESS[s.op] ? `Press ${PRESS[s.op]} below.` : `Run ${OPERATIONS[s.op].tool ? `${OPERATIONS[s.op].tool}'s` : 'its'} ${lower(OPERATIONS[s.op].title)}; the step is done when the run finishes.`;
    // Written out in a format that cannot hold all the review decided: said before the run, with what does (rich R1).
    // (src/engine/plain.js, lossyWords: Linked Places Format and the tables keep each match as a link; the flat table also who decided it.)
    const lossy = s && wf && !changed && !run && s.op === 'convert' && main?.every((r) => r.type === 'dataset') && lossyWords(page.target?.(), 1) ? page.target() : null;
    const lost = lossy ? lossWords(lossy, identitiesOf(main)) : '';
    tracker.dataset.lossy = String(!!lost);
    if (centred) next = plainNext({ s, op, run, next, shown });
    const message = [note?.words, next, lost].filter(Boolean).join(' ');
    tMsg.textContent = message; tMsg.hidden = !message; tMsg.classList.toggle('warn', !!note?.warn);
    tSaid.textContent = [where, run, message].filter(Boolean).join(' ');
    // Not for the map's step: its download in Chora does it (mapped), and nothing chosen here could.
    doneB.hidden = !(s && op.kind === 'interactive' && s.op !== 'map.export' && !(plain && s.op === 'review') && !changed && wf);   // (in plain words the review has one button at its end, which does this step too: src/app.js, saveAndGoOn)
    doneB.textContent = plain ? doneWords(s?.op, onMapNow(), !!page.pasted?.()) : doneWords();
    if (plain && s) {
      // Not before it could be said: while the rows need numbers (that button goes on by itself), and until every region is settled.
      if (s.op === 'read.columns' && page.needsIds?.()) doneB.hidden = true;
      if (s.op === 'lookup.levels' && !page.regionsSettled?.()) doneB.hidden = true;
    }
    asIsB.hidden = !(s && s.op === 'place' && asIs === s.id && wf && !changed);
    backB.disabled = !wf || changed || !wf.steps.some((x) => x.state === 'done');
    restartB.hidden = changed?.action !== 'changed';
    leaveB.textContent = centred ? FLOW.leave : !shown ? 'Discard this workflow' : 'Leave the workflow';
    leaveB.classList.toggle('link', centred);
    downloadB.hidden = !ready;
    // The one link to where the step is done: Chora's map, or the map-image tool (hidden while that is shown: styles.css).
    const inGeoref = !!s && GEOREF_STEPS.has(s.op);
    choraB.hidden = !(s && (onMap(s.op) || inGeoref) && wf && !changed);
    choraB.textContent = inGeoref ? georefOpen() : mapWords(s?.op, plain);
    choraB.setAttribute('href', inGeoref ? '#georef' : '#chora');
    // The locate step's own controls: the box for sources with no licence stated (only where ticking it would use more), the one
    // press, a way on without, a way to count again after a failure; and, once done, a way to undo while it is the last step done.
    const atLoc = !!(s && s.op === 'locate' && wf && !changed && !viewing && s.state !== 'running' && loc), lc = atLoc ? locCounts() : null;
    // The box: only where ticking it would use a source with no licence stated, and in the number it would use (a place
    // matched to two such records, or to one beside a licensed one, would then have two that may be used, and is not among them).
    locUnknownP.hidden = !(lc && loc.withUnknownPlan.unknownUsed > 0);
    // (In plain words the places it would add are named, and what is written of them is said in the same sentence.)
    const byName = plain && lc ? (loc.withUnknownPlan.places || []).filter((x) => x.status === 'use' && x.unknown).map((x) => x.label) : [];
    locUnknownP.lastElementChild.hidden = byName.length > 0;
    if (lc) locUnknownWords.textContent = byName.length ? LOCATE_PLAIN.unknown(byName) : LOCATE_TEXT.unknownBox(loc.withUnknownPlan.unknownUsed, loc.plan.counts.unknownLicence);
    const held = lc?.use ? page.contributor?.() || null : null;
    locWho.hidden = !lc?.use;
    if (lc?.use) {
      // With the box ticked, only the name held on this page will do; without, the review's own reviewer is taken where none is held.
      const fromReview = !held && !locUnknown.checked && loc.reviewer;
      locWho.textContent = plain ? LOCATE_PLAIN.who(held?.name || (fromReview ? loc.reviewer : null)) : LOCATE_TEXT.who(held?.name || (fromReview ? loc.reviewer : null), !!fromReview);
      locWho.classList.toggle('warn', !held && !fromReview);
    }
    locGoB.hidden = !(lc && lc.use);
    if (lc?.use) locGoB.textContent = (plain ? LOCATE_PLAIN : LOCATE_TEXT).go(lc.use);
    locSkipB.hidden = !(atLoc && loc.state !== 'asking');
    locSkipB.textContent = LOCATE_TEXT.skip(lc?.use || 0);
    locAgainB.hidden = !(atLoc && loc.state === 'failed' && !!loc.files);
    locUndoB.hidden = !locateUndoable();
    locEl.hidden = locUnknownP.hidden && locGoB.hidden && locSkipB.hidden && locAgainB.hidden && locUndoB.hidden;
    if (ready && !centred) {
      downloadB.textContent = `Download ${names(main)}`;
      tList.querySelector('li.is-current .track-body')?.append(el('span', { className: 'track-run', textContent: 'Ready to download' }));
    }
    const begun = wf ? wf.files[fileKey(recipeOf(wf) || { files: {} })] : null;
    const needStart = !shown || (main && begun && main.every((r) => begun.some((x) => x.sha256 === r.sha256)) && !sameRefs(main, chosenRefs) && !main.every((r) => !!heldFor(r)));
    pickB.hidden = !needStart;
    pickB.textContent = keptHandle && wf ? `Open ${keptHandle.name} again` : 'Choose the file';
    const usable = main && !sameRefs(main, chosenRefs) && main.every((r) => !!heldFor(r)) ? main : null;
    useB.hidden = !usable || needStart; if (usable) useB.textContent = `Use ${names(usable)}${fromWhere(wf, s, usable)}`;
    reopenB.hidden = !partial;
    reviewB.hidden = !toReview;
    compareB.hidden = !toCompare || needStart || !!usable;
    if (toCompare) compareB.textContent = `Compare with ${names(toCompare)}${fromWhere(wf, s, toCompare)}`;
    if (toReview) reviewB.textContent = `Open the review (${toReview.name})`;
    if (centred && s) {
      // A step that is about to run by itself, or is running, has no button; its file is put in place without a word.
      const mine = usable && startFiles(wf).some((r) => usable.some((u) => u.sha256 === r.sha256)), moving = going === s.id || s.state === 'running';
      const ready_ = !!wf && !changed && !moving && !needStart && !usable && !toCompare;
      if (usable) useB.textContent = mine ? FLOW.goOnWith.mine(names(usable)) : FLOW.goOnWith.made;
      if (toCompare) compareB.textContent = FLOW.compareAgain;
      if (moving) for (const b of [useB, compareB, reviewB]) b.hidden = true;
      runB.hidden = !(ready_ && (runsItself(wf.recipe.key, s.id) || RECORDS.has(s.op)));
      runB.textContent = s.title;
      if (!runB.hidden) reviewB.hidden = true;
      onB.hidden = !(ready_ && s.op === 'lookup' && wf.earlier?.answered && heldFor(wf.earlier.work[0]));
      onB.textContent = FLOW.goOnToReview;
      // The file made and not yet on the computer: the same press again, and the list of formats beside it.
      downloadB.hidden = made?.id !== s.id;
      if (!downloadB.hidden) downloadB.textContent = FLOW.download.again(made.name);
      if (s.op === 'review' && toReview) doneB.hidden = true;   // nothing is decided on a review that is not open
    } else runB.hidden = onB.hidden = true;
    if (partial) reopenB.textContent = heldFor(partial) ? `Reopen ${partial.name}` : `Choose ${partial.name} again`;
    if (s && !changed && !viewing) {
      const p = wf ? { title: recipeOf(wf)?.title } : plan(pending.key, pending.answers);
      // The locate step has no tool of its own in the centre: what it would do is said there too, as in the tracker.
      onStep({ id: s.id, n: i, title, tool: PAGE_TOOL[s.op] ?? null,
        // (In plain words nothing is said twice: what to do is in the tracker's own message, which is in the centre too.)
        text: centred ? '' : `Methodos, ${p.title}.${op.kind === 'interactive' && op.waitsFor ? ` This step is yours: it waits for ${op.waitsFor}.` : ''}${s.op === 'locate' && next ? ` ${next}` : ''}`,
        link: centred ? null : onMap(s.op) ? { href: '#chora', words: mapWords(s.op, plain) } : GEOREF_STEPS.has(s.op) ? { href: '#georef', words: georefOpen() } : null });
    } else onStep(null);
    // Ready to download as it is: Download is the one primary action, so Convert, beside it in the centre, is not marked as one (simple S12).
    if (ready && !centred) document.getElementById('convert')?.classList.remove('primary');
    // The result of an earlier step's run, put away by the host as the workflow went on (src/app.js), is
    // summed up in that step's row, with a way to show it again.
    const parked = page.parked?.();
    const row = parked && tList.querySelector(`li[data-step="${CSS.escape(parked.step)}"][data-state="done"]`);
    if (row && !row.querySelector('.track-result')) row.append(el('span', { className: 'track-result' }, `${parked.words} `, el('button', { type: 'button', className: 'link track-reopen', textContent: 'Show its result' }))), foldDone();
    // Read-only: nothing of it can be done here; only copied, downloaded, or closed.
    sharedEl.hidden = !viewing;
    projectEl.hidden = !!viewing; backB.hidden = !!viewing; leaveB.hidden = !!viewing;
    if (viewing) {
      for (const b of [doneB, asIsB, pickB, useB, compareB, reopenB, reviewB, restartB, downloadB, choraB, locEl, runB, onB]) b.hidden = true;
      q(sharedEl, '#methodos-shared-words').textContent = `Read-only: “${viewing.title || shown.name || tTitle.textContent}”, shared with you through the World Historical Gazetteer, as it was last saved there (version ${viewing.version}). Nothing in it can be changed or run here: make your own copy to carry on with it, or download it as a project file.`;
    }
    drawQuest(); drawEnd(centred);
    requestAnimationFrame(headings);
    showKept();
    projectShow();
    stepButtons();
    // Focus on the tracker's heading, or, at a phone's width, where the heading is not shown, on its strip.
    if (focus) show(strip.offsetParent ? strip : q(tracker, 'h2'));
  }
  /**
   * What to do at the step at hand, in plain words, in the centre; '' where the step's button says it all. A step that
   * stopped says why, unless the page has said so itself where the lookup is (page.lookupSaid).
   */
  function plainNext({ s, op, run, next, shown }) {
    if (!shown) return note?.warn ? '' : 'Choose your table to begin (or paste a list of names).';
    if (!s) return '';
    if (made?.id === s.id || quest) return '';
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
    if (s.op === VIEW) { const went = currentInput(wf, s); return lookAtMap(went ? locationsOf(went) : null); }
    if (runsItself(wf.recipe.key, s.id) || (s.op === 'convert' && writesResult(s))) return '';
    return next;
  }
  const sameRefs = (a, b) => !!a && !!b && a.length === b.length && a.every((r) => b.some((x) => x.sha256 === r.sha256 && x.size === r.size));
  // The files a step takes that are chosen at it (a recipe's `late` files, by its slot and the files' key): [[slot, key]].
  const lateOf = (state, s) => Object.entries(s.from).map(([slot, ref]) => [slot, ref.startsWith('$') ? ref.slice(1) : null])
    .filter(([, key]) => key && recipeOf(state)?.files?.[key]?.late);
  /**
   * The files a workflow chooses at a step, said from the start: "The other dataset: not yet chosen…", or by
   * name once chosen, with a way to forget them while no step has been done with them (runner.forget).
   */
  function lateRows(state, pend) {
    const recipe = state ? recipeOf(state) : pend ? RECIPES[pend.key] : null;
    if (!recipe) return [];
    return Object.entries(recipe.files || {}).filter(([, f]) => f.late).map(([key, f]) => {
      const at = recipe.steps.find((s) => Object.values(s.from || {}).includes(`$${key}`));
      const got = state?.files?.[key];
      const p = el('p', { className: 'track-late', textContent: got ? `${f.words}: ${names(got)}.`
        : `${f.words}: not yet chosen. It is chosen at the step “${at?.title || OPERATIONS[at?.op]?.title}”${at?.op === 'match' ? ", with Krisis's “Match with another dataset…”" : at?.op === 'revise' ? ", with Mneme's “Revise against the earlier version…”" : ''}.` });
      p.dataset.late = key; p.dataset.chosen = String(!!got);
      // Not for a workflow shared from WHG, read-only: its files are not this browser's to forget.
      if (got && wf && !changed && !viewing && state === wf && runner.forgettable(state, key)) {
        const b = el('button', { type: 'button', className: 'link methodos-forget', textContent: `Forget ${names(got)}` });
        b.dataset.late = key;
        p.append(' ', b);
      }
      return p;
    });
  }
  /** What a step done with a report found (runner.complete's findings). */
  const findingsWords = (f) => `Done, with a report: ${f.words.trim().replace(/[.]+$/, '')}${f.errors ? ` (${f.errors} ${f.errors === 1 ? 'problem' : 'problems'})` : ''}. This does not stop the workflow.`;
  const pendingNotes = (state) => (state ? (!RECIPES[state.recipe.key] ? [] : state.steps.filter((s) => s.unavailable).map((s) => plan(state.recipe.key, state.answers).notes[plan(state.recipe.key, state.answers).unavailable.indexOf(s.id)]).filter(Boolean))
    : plan(pending.key, pending.answers).notes);

  /** In the rail the list scrolls where it is longer than the room: a heading whose first step is below the edge would head nothing, and is not shown until it does. */
  function headings() {
    const edge = tList.getBoundingClientRect().bottom, all = [...tList.querySelectorAll('.track-stage')];
    const cut = all.map((h) => !!h.nextElementSibling && h.nextElementSibling.getBoundingClientRect().top + 12 > edge && tList.scrollHeight > tList.clientHeight + 1);
    all.forEach((h, i) => h.classList.toggle('is-cut', cut[i]));
  }
  tList.addEventListener('scroll', headings, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(foldDone).observe(tList);
  // In the rail, where the list of steps is longer than the room, the groups whose every step is done are folded to one line each, the
  // earliest first and no more than it takes, so that the steps to come are in view; opened by hand, a group stays open.
  const opened = { wf: null, stages: new Set(), of(id) { if (id !== this.wf) { this.wf = id; this.stages.clear(); } } };
  function foldDone() {
    const heads = tList.classList.contains('plain') && centred ? [...tList.querySelectorAll('.track-stage')] : [];
    const groups = heads.map((h) => { const of = []; for (let x = h.nextElementSibling; x && !x.classList.contains('track-stage'); x = x.nextElementSibling) of.push(x); return { h, of, done: of.every((x) => x.dataset.state === 'done' && !x.querySelector('.track-reopen')) }; });   // (a result put away while it ran keeps its row in sight)
    const fold = ({ h, of }, on) => {
      for (const x of of) x.hidden = on;
      h.classList.toggle('is-folded', on);
      h.style.counterIncrement = on ? `track ${of.filter((x) => !x.matches('.is-unavailable')).length}` : '';   // (the steps after keep their numbers)
      h.replaceChildren(h.dataset.stage);
      if (!on && !opened.stages.has(h.dataset.stage)) return;
      const b = el('button', { type: 'button', className: 'link', textContent: on ? 'Show' : 'Hide' });
      b.setAttribute('aria-expanded', String(!on)); b.setAttribute('aria-label', `${on ? 'Show' : 'Hide'} the steps of “${h.dataset.stage}”`);
      h.append(...[on ? el('span', { className: 'stage-done', textContent: ': done' }) : null, ' ', b].filter(Boolean));
    };
    for (const g of groups) if (g.done || g.h.querySelector('button')) fold(g, false);
    const over = () => tList.scrollHeight > tList.clientHeight + 1;
    for (const g of groups) { if (!over()) break; if (g.done && !opened.stages.has(g.h.dataset.stage)) fold(g, true); }
    headings();
  }
  tList.addEventListener('click', (e) => {
    const h = e.target.closest('.track-stage button')?.closest('.track-stage');
    if (!h) return;
    const stage = h.dataset.stage, on = opened.stages.has(stage);
    if (on) opened.stages.delete(stage); else opened.stages.add(stage);
    foldDone();
    [...tList.querySelectorAll('.track-stage')].find((x) => x.dataset.stage === stage)?.querySelector('button')?.focus({ preventScroll: true });
  });

  /** The tracker's list: each step with its checkbox and its state in words, and the step at hand with how its run went. */
  function trackList(list, rows, notes, plain = false) {
    list.replaceChildren();
    list.classList.toggle('plain', plain);
    if (plain) opened.of(wf?.id || pending?.id);
    for (const [n, s] of rows.entries()) {
      const words = s.run && RUN_WORDS[s.run.state] ? (plain && centred ? FLOW.state[s.run.state] : RUN_WORDS[s.run.state](s.run)) : '';
      if (plain) list.append(...[stageRow(rows, n)].filter(Boolean));
      const li = stepRow(s.id, s.st, ...stepWords(s, plain, s.st === 'current'),
        s.st === 'unavailable' ? el('span', { className: 'track-why', textContent: s.available }) : null,
        words ? el('span', { className: `track-run${['stopped', 'failed'].includes(s.run.state) ? ' warn' : ''}`, textContent: words }) : null,
        s.findings ? el('span', { className: 'track-findings warn', textContent: findingsWords(s.findings) }) : null,
        n === rows.length - 1 && notes.length ? el('span', { className: 'track-end', textContent: notes.join(' ') }) : null);
      if (s.run && s.run.state !== 'pending') li.dataset.run = s.run.state;
      // In plain words a step done is summed up in its row, with its result behind a button; and the columns may be gone back to (asked first, once anything was looked up: goBackTo).
      if (plain && centred && s.st === 'done' && s.op) {
        const kept = page.resultOf?.(s.id), acts = [];
        if (kept) { const b = el('button', { type: 'button', className: 'link track-see', textContent: FLOW.seeResult }); b.dataset.step = s.id; acts.push(b); }
        if (s.op === 'read.columns' && wf?.status !== 'running' && !active) { const b = el('button', { type: 'button', className: 'link track-columns', textContent: FLOW.changeColumns }); acts.push(b); }
        if (s.said || acts.length) li.append(el('span', { className: 'track-result' }, ...(s.said ? [`${s.said} `] : []), ...acts.flatMap((b) => [b, ' '])));
      }
      list.append(li);
    }
    foldDone();
  }

  // A workflow kept from before is taken up by the version rule (record.js, reconcile()), whose words the
  // tracker shows: the newest, begun or not.
  const takenUp = Promise.all([store.list(), store.pendings()]).then(([[r], [pd]]) => chain(async () => {
    if (wf || pending) return;
    if (pd && (!r || pd.saved > r.saved)) {
      if (!RECIPES[pd.key]) { await store.dropPending(pd.id); return; }
      try { plan(pd.key, pd.answers); } catch { await store.dropPending(pd.id); return; }
      pending = { id: pd.id, key: pd.key, answers: pd.answers, ...(pd.scope ? { scope: pd.scope } : {}) };
      say('Taken up where it was left: chosen before any file.');
      render(false); return;
    }
    if (!r) return;
    const v = reconcile(r, recipeOf(r));
    if (v.action === 'continue') { if (await takeUp(v, r)) return; } else changed = { action: v.action, record: r, words: v.words };
    render(false);
  })).catch(() => {});
  /**
   * Carry on with `v.state`, the version rule's 'continue' for the record `r` (kept from before, or read
   * from a project): the files kept in this browser are taken for the tab, and the file the step works
   * on, the user's own or a step's, is chosen again (seams.js currentInput): at Chora's step, the dataset
   * that went to the map, so that it is shown without choosing it. `opened` is said first (a project
   * opened, whose record is kept here from now). True once it has drawn the tracker and chosen the file.
   */
  async function takeUp(v, r, opened = '') {
    wf = v.state; wfScope = wf.scope ?? null;
    if (wf.status !== r.status || opened) await keep();   // a step the page was closed in is failed, and kept so
    keptHandle = await store.handleFor?.(wf.id) || null;
    for (const ref of keptBy(wf)) await outs.get(ref);   // the user's file and the steps' kept in this browser, for the tab
    const s = atStep();
    const main = currentInput(wf, s);
    const ready = main && main.every((x) => !!heldFor(x)) ? main.map(heldFor) : null;
    const chosenAgain = ready ? ` ${names(main)} is chosen again in “Choose your data”.` : '';
    const first = [opened, v.words].filter(Boolean).join(' ');
    if (s?.op === 'place') say([first, plainWf() ? PLAIN_MAP.takenUp(chosenAgain) : `At Chora's step:${chosenAgain} Open Chora to draw: its save does this step with the dataset it writes. Or choose a dataset you saved in Chora before, and say the step is done.`].filter(Boolean).join(' '));
    else if (s?.op === 'trace') say([first, 'At Chora\'s step: open Chora to trace the map. What you have traced and not yet saved is kept there; its save does this step with the dataset it writes.'].filter(Boolean).join(' '));
    else if (s?.op === 'map.export') say([first, `At Chora's step:${chosenAgain} Open Chora, frame the view and make the map there (“Make a map”): its download does this step.`].filter(Boolean).join(' '));
    else if (ready) say([first, `Taken up where it was left, with ${names(main)}${fromWhere(wf, s, main)}, kept in this browser: it is chosen in step 1 for you.`].filter(Boolean).join(' '));
    else say([first, main ? `Taken up where it was left. Choose ${names(main)} again in step 1 to carry on: the file is checked to be the one the workflow recorded.` : 'Taken up where it was left.'].filter(Boolean).join(' '));
    if (!ready) return false;
    render(false);
    if (plainWf()) say(opened || null);   // where it was left is where it is: said by the list, and by the step (what was opened, and that it was whole, is said)
    // Chosen for the step once the engine is ready, unless the user has chosen a file meanwhile.
    const ok = await page.ready?.();
    if (ok !== false && !chosenRefs && !page.files().length) {
      // What is said here stays: the user did not choose the file, so what the tracker says of it (chosen(), next in the queue) comes after, not in
      // its place. A project opened said that every part was checked, and what was left out of it, for a quarter of a second.
      const taken = note;
      page.choose(ready);
      chain(async () => { if (!wf || !taken?.words || note?.words === taken.words || (!note && !plainWf())) return; say([taken.words, note?.words].filter(Boolean).join(' '), taken.warn || note?.warn); render(false); });
    }
    return true;
  }
  // The files chosen are recognised (their format known): what the step at hand offers may change with it.
  // The review changed (a decision, a lookup's batch): what is said of it is drawn again, once for as many changes as come together.
  let redraw = null;
  const reviewChanged = () => { if (centred) redraw ??= setTimeout(() => { redraw = null; if (centred && !active) render(false); }, 0); };
  const detected = () => chain(async () => {
    if (!wf) return;
    await restoreMatching(); render(false);
    if (wanted && !atStep()) { const t = wanted; wanted = null; page.convertTo?.(t); return; }
    await carryOn();
  });
  // following(): a workflow is followed, begun or about to begin with the files chosen (pending): what is
  // chosen is the workflow's, so the main page does not choose its kept file over it on a return (src/app.js, keptAtStart).
  // takenUp(): settled once a workflow kept from before is taken up (and its file chosen again), or found to be none.
  // Scope (Issue #33): the workflow's, kept in its record (or with it while it is pending), saved when it is
  // changed, and gone with the workflow. scope() is the record's as kept, to be read through scope.js's
  // normaliseScope, or null; setScope(s) keeps a new one, refused (false) when no workflow can take it.
  // The new Scope is the workflow's at once (what is drawn next reads it); only the writing waits its turn.
  // A record the version rule would not carry on (`changed`) has its Scope too, edited and kept with it.
  const scopeNow = () => (wf ? wfScope : pending ? pending.scope : changed ? changed.record.scope : null) ?? null;
  function setScope(s) {
    if (!wf && !pending && !changed) return false;
    if (wf) wfScope = s;
    else if (pending) pending = { ...pending, scope: s };
    else changed = { ...changed, record: { ...changed.record, scope: s } };
    const was = { wf: !!wf, pending, record: changed?.record };
    chain(async () => {
      if (was.wf) await keep();
      else if (was.pending) await store.savePending(was.pending);
      else if (was.record) await store.save(was.record);
      render(false);
    });
    return true;
  }
  // ---- The project file (src/engine/methodos/project.js; plan #34, item A2) --------------------------
  // "Save the project" writes the whole workflow into one .platoproj: its record (the Scope in it), the
  // user's own file (unless the box is unticked), the files its steps made, and the review open; never
  // the token (refused if a part holds it), a permission or this browser's
  // storage (the reviewer's name only where a review records who decided). "Open a project" reads one
  // back, checking every part's hash as it streams, writing the
  // files into this browser's outputs folder as they arrive, and takes the workflow up at its step as a
  // reload does; a workflow already open is let go only once the user has said so. Nothing read from it
  // runs or asks anything: the user carries on.
  let replacing = null;   // the project chosen while a workflow is open, until the user says whether to replace it
  let fromNewer = null;   // the id of a workflow opened from a project of a later minor: what newer tools added is not saved again
  const IN_MEMORY = 512 * 1024 * 1024;   // the most a project's files may come to, held in the tab's memory (working data not kept)
  /** Where the project's words go: the tracker's message while it is shown, else the line under the banner. */
  function tell(words, warn = false) {
    if (!tracker.hidden) { say(words, warn); render(false); return; }
    if (!projectSaid) return;
    projectSaid.textContent = words; projectSaid.hidden = !words; projectSaid.classList.toggle('warn', warn);
  }
  /** The workflow as a record to save: the runner's state with the page's Scope, as keep() writes it; or a record the version rule would not carry on. */
  const toSave = () => {
    if (wf) { const st = { ...wf }; delete st.scope; return recordOf(wfScope ? { ...st, scope: wfScope } : st, { name: wf.name || chosenRefs?.[0]?.name }); }
    return changed ? changed.record : null;
  };
  function projectShow() {
    const st = wf || changed?.record;
    if (projectSaid && !tracker.hidden) projectSaid.hidden = true;   // what was said under the banner is the tracker's to say now
    // A workflow chosen before any file has nothing to save yet; a project can be opened in its place.
    q(projectEl, '#methodos-project-save').hidden = !st; saveP.hidden = !st;
    whgShow();
    if (!st) return;
    const own = startFiles(st);
    ownBox.closest('label').hidden = !own.length;
    ownWords.textContent = own.length ? `Put my own ${own.length === 1 ? 'file' : 'files'} in it (${own.map((r) => `${r.name}, ${fmtBytes(r.size)}`).join('; ')})` : '';
    projectWhat.textContent = projectWords(st, { review: page.review?.()?.name || null, withOwn: ownBox.checked });
    saveP.disabled = !!wf && !atBoundary(wf);
  }
  projectEl.addEventListener('toggle', projectShow);
  ownBox.addEventListener('change', projectShow);
  saveP.addEventListener('click', () => {
    const record = toSave();
    if (!record) return;
    if (wf && !atBoundary(wf)) { say('A step is running: save the project once it has finished.', true); render(false); return; }
    const name = projectName(record);
    // Asked for at the click, where the browser's save dialogue may be opened; written once it is chosen.
    const target = page.saveTarget(name);
    chain(async () => {
      const out = await target;
      if (!out) return;   // the save dialogue was closed
      try {
        const parts = await projectParts(record);
        const { files, left } = parts, r = parts.review;
        const { size } = await writeProject(parts, (c) => out.write(c));
        await out.close();
        const missed = left.filter((x) => x.why === 'not-kept').map((x) => x.ref.name);
        tracker.dataset.project = name;
        say(`Saved ${name} (${fmtBytes(size)}): ${files.length} ${files.length === 1 ? 'file' : 'files'}${r ? `, the review open (${r.name})` : ''} and the workflow at its step. Keep it as you would your data.${fromNewer === record.id ? ' What newer PLATO tools had added to the project it was opened from is not in it.' : ''}${missed.length ? ` Not in it, as this browser no longer keeps ${missed.length === 1 ? 'it' : 'them'}: ${missed.join(', ')}; whoever opens it chooses ${missed.length === 1 ? 'it' : 'them'} again where a step needs ${missed.length === 1 ? 'it' : 'them'}.` : ''}`);
      } catch (e) {
        try { await out.abort(); } catch { /* nothing written */ }
        say(e.message || String(e), true);
      }
      render(false);
    });
  });
  /**
   * What a project of `record` holds, as writeProject() takes it: the files the workflow names that this
   * browser keeps (the user's own unless the box is unticked), those it does not as `left`, the review
   * open, these tools, the secrets no part may hold; and `own(ref)`, whether a file is the user's own.
   */
  async function projectParts(record) {
    const mine = new Set(startFiles(record).map((r) => r.sha256));
    const files = [], left = [];
    for (const ref of distinct(keptBy(record))) {
      if (!ownBox.checked && mine.has(ref.sha256)) { left.push({ ref, why: 'left-out' }); continue; }
      const f = await outs.get(ref);
      if (f) files.push({ ref, blob: f }); else left.push({ ref, why: 'not-kept' });
    }
    const r = page.review?.();
    return { record, files, left, review: r ? { name: r.name, text: r.text } : null, tools: build, refuse: page.secrets?.() || [], own: (ref) => mine.has(ref.sha256) };
  }
  const pickProject = () => { if (projectFile) { projectFile.value = ''; projectFile.click(); } };
  openP.addEventListener('click', pickProject);
  openBanner?.addEventListener('click', pickProject);
  projectFile?.addEventListener('change', () => {
    const [f] = projectFile.files || [];
    if (!f) return;
    openOrAsk(f, f.name);
  });
  /**
   * Open the project `blob` (a file chosen, or one from WHG: `opts`, as openProject takes them); while a
   * workflow is open, asked first, in words, with the safe choice focused. `opts.what` names it in the question.
   */
  function openOrAsk(blob, name, opts = {}) {
    if (wf || pending || changed) {
      replacing = { blob, name, opts };
      const now = wf || changed?.record;
      replaceWords.textContent = `“${now ? now.name || recipeOf(now)?.title : RECIPES[pending.key].title}” is open. Open ${opts.what || name} in its place? This workflow, and the files this browser keeps for it, are let go: save it as a project first to keep it.`;
      replaceEl.hidden = false; projectEl.open = true;
      render(false);
      q(replaceEl, '#methodos-replace-no').focus();
      return;
    }
    chain(() => openProject(blob, name, opts));
  }
  q(replaceEl, '#methodos-replace-yes').addEventListener('click', () => { const r = replacing; replacing = null; replaceEl.hidden = true; if (r) chain(() => openProject(r.blob, r.name, r.opts)); });
  q(replaceEl, '#methodos-replace-no').addEventListener('click', () => { replacing = null; replaceEl.hidden = true; say('The project was not opened: this workflow stays as it was.'); render(false); openP.focus(); });

  /**
   * Open the project `blob` (a File, or the project of a WHG project), called `name`: read and checked whole
   * before anything of the workflow open is let go. `whg`: it came from WHG (whg.js open(), or the copy a
   * conflict gave), and its link is kept once it is open. `copy`: it is the user's own copy of a workflow
   * shared from WHG ({ version, title }): it is given an id of its own, and not linked; only where it came
   * from is kept (never the share link).
   */
  async function openProject(blob, name, { whg: got = null, copy = null } = {}) {
    const file = { name };
    tell(`Reading ${name}…`);
    const old = wf || changed?.record || null;
    const ours = new Set([...(old ? keptBy(old) : []).map((r) => r.sha256), ...(await outs.kept()).files.map((f) => f.sha256)]);
    // What a refused project may have written into this browser (any file part it names, whole or begun), and was not kept before it, goes again.
    const undo = async (parts) => outs.drop((parts || []).filter((p) => !ours.has(p.sha256)).map((p) => ({ sha256: p.sha256 })));
    let read;
    try {
      read = await readProject(blobSource(blob), {
        name,
        // Room for its files before any is written: the browser's own estimate, with a margin (a tenth, and
        // a megabyte); held in memory (working data not kept), at most IN_MEMORY.
        room: async (bytes) => {
          if (!outs.keeping()) {
            if (bytes > IN_MEMORY) throw new ProjectError(`Its files come to ${fmtBytes(bytes)}, and with "Keep my working data" off they would be held in this tab's memory, which takes at most ${fmtBytes(IN_MEMORY)}: turn it on (Permissions) and open the project again.`);
            return;
          }
          let e = null;
          try { e = await navigator.storage?.estimate?.(); } catch { /* not said */ }
          if (e && typeof e.quota === 'number' && e.quota - (e.usage || 0) < bytes * 1.1 + 1e6)
            throw new ProjectError(`Its files come to ${fmtBytes(bytes)}, and this browser has room for ${fmtBytes(Math.max(0, e.quota - (e.usage || 0)))} (a private window has very little), so nothing of it was written.`);
        },
        sink: async (part) => {
          const w = await outs.writer({ type: 'files', name: part.name, size: part.size, sha256: part.sha256 }, { own: part.own });
          const kept = (e) => new ProjectError(`${part.name} could not be kept in this browser (${e?.name === 'QuotaExceededError' ? 'it has not room enough' : 'it would not keep it'}), so the project was not opened.`);
          return { write: async (c) => { try { await w.write(c); } catch (e) { throw kept(e); } }, close: async () => { try { return await w.close(); } catch (e) { throw kept(e); } }, abort: () => w.abort() };
        },
      });
    } catch (e) {
      await undo(e.fileParts);
      tell(`${file.name} was not opened. ${e.message || e}`, true);
      return;
    }
    const recipe = RECIPES[read.record.recipe.key];
    const origin = read.record.id;
    if (copy) read.record = { ...read.record, id: `${read.record.recipe.key}-${Date.now().toString(36)}` };
    const v = reconcile(read.record, recipe);
    if (v.action === 'refuse') { await undo(read.files.map((c) => c.part)); tell(`${file.name} was not opened. ${v.words}`, true); return; }
    // The new record is kept first, and only then the workflow open let go (its user's file handed over as
    // Leave does): a tab that dies between the two leaves two workflows, never none.
    await store.save(v.action === 'continue' ? v.state : read.record);
    const fresh = new Set(read.files.map((c) => c.part.sha256));
    if (old) { await handOver(old); await outs.drop(keptBy(old).filter((r) => !fresh.has(r.sha256))); if (old.id !== read.record.id) await store.remove(old.id); }
    if (pending) await store.dropPending(pending.id);
    fromNewer = read.newer ? read.record.id : null;
    wf = null; wfScope = null; pending = null; changed = null; active = null; note = null; handle = handleFile = keptHandle = null; asIs = null; ownMissed = [];
    chosenRefs = null;
    if (projectSaid) { projectSaid.hidden = true; projectSaid.textContent = ''; }
    const by = read.manifest.tools.version === build?.version ? '' : ` (saved by PLATO tools ${read.manifest.tools.version})`;
    const what = copy ? `Your own copy of “${copy.title || read.record.name}”, shared from WHG (version ${copy.version} there)${by}, every part checked: a new workflow of this browser's, not linked to the one shared.`
      : got ? `Opened “${got.title || read.record.name}” from WHG (version ${got.version})${by}, every part checked.` : `Opened the project ${file.name}${by}, every part checked.`;
    const opened = `${what}${read.newer ? ` ${newerWords(read.manifest)}` : ''}${(read.manifest.left || []).some((x) => x.why === 'too-large') ? ` Left out to fit WHG: ${read.manifest.left.filter((x) => x.why === 'too-large').map((x) => x.name).join(', ')}; choose ${read.manifest.left.filter((x) => x.why === 'too-large').length === 1 ? 'it' : 'them'} again where a step needs ${read.manifest.left.filter((x) => x.why === 'too-large').length === 1 ? 'it' : 'them'}.` : ''}`;
    // What is kept of WHG beside the workflow, once it is open: its link (opened from there), or where a copy came from.
    const linkUp = async () => {
      const st = wf || changed?.record;
      if (!whg || !st) return;
      if (got) { whgLink = await whg.opened(toSave(), got, page.review?.()?.text ?? null); whgLinkFor = st.id; }
      else if (copy) { whgLink = { origin: { workflowId: origin, version: copy.version, title: String(copy.title || '').slice(0, 300) } }; whgLinkFor = st.id; await whg.setLink(st.id, whgLink); }
      projectShow();
    };
    // The base address the workflow was begun under, into Options if it has none (said; nothing is run with it).
    const base = typeof read.record.answers?.base === 'string' ? read.record.answers.base : '';
    const baseSet = base && !page.base?.() ? (page.setBase?.(base), ` The base address in Options is set to ${base}, the workflow's.`) : '';
    // A hand-back from Chora's page of before (projects saved until 13 October 2026), at Chora's step: the
    // file it names is said, to be chosen by hand; nothing waits for it now.
    const atPlace = v.action === 'continue' && stepAt(v.state)?.op === 'place';
    const hb = atPlace && read.handback ? (recipeOf(read.record)?.plain ? PLAIN_MAP.handback(names(read.handback.files)) : ` Chora had saved ${names(read.handback.files)}: choose it in step 1, and say the step is done.`) : '';
    if (v.action !== 'continue') {
      changed = { action: v.action, record: read.record, words: v.words };
      await store.save(read.record);
      say(`${opened}${baseSet} ${v.words}`);
      render(true); await linkUp(); return;
    }
    const took = await takeUp(v, read.record, `${opened}${baseSet}${hb}`);
    if (!took) render(true); else show(strip.offsetParent ? strip : q(tracker, 'h2'));
    // The review open when it was saved is opened again, on the dataset it was made of, as "Resume a review" opens one.
    if (read.review) {
      const subjects = read.review.work.subjects?.files || [];
      const held = subjects.map((r) => outs.held(r)).filter(Boolean);
      await page.openReview?.(new File([read.review.text], read.review.name, { type: 'application/json' }), held.length === subjects.length ? held : []);
      projectShow();
    }
    await linkUp();
  }
  // ---- The project in WHG's Workbench (src/methodos/whg.js; plan #34, item A1) ----------------------
  // "Save to WHG" keeps the project there as the project file holds it (in its envelope: src/engine/
  // workbench.js), only when asked and at a step boundary (D3), in the personal team (D4); one too large
  // for WHG's cap goes without its largest files, which are said before saving (D1). A newer save in WHG is
  // never saved over (D2): the copy there is offered, or this one as a new project. "Open from WHG" lists
  // your projects there, opens one as a file is opened, and deletes one, asked in the page. "Share a
  // read-only link" makes a link anyone can read the project with, said so beside it. Every request goes
  // through permissions.fetch under collaborate:whg with the token in its header only; a refusal is said in
  // words (workbench.js WORDS), and nothing kept in this browser is lost by one.
  const whgEl = q(tracker, '#whg-project'), whgNeeds = q(tracker, '#whg-needs'), whgState = q(tracker, '#whg-state'), whgLeaves = q(tracker, '#whg-leaves');
  const whgSaveB = q(tracker, '#whg-save'), whgOpenB = q(tracker, '#whg-open'), whgShareB = q(tracker, '#whg-share'), whgUnshareB = q(tracker, '#whg-unshare');
  const whgHistoryB = q(tracker, '#whg-history'), whgHistoryBox = q(tracker, '#whg-history-box'), whgHistoryUl = q(tracker, '#whg-history-list'), whgHistoryWords = q(tracker, '#whg-history-words');
  const whgChoice = q(tracker, '#whg-choice'), whgLinkEl = q(tracker, '#whg-link'), whgSaid = q(tracker, '#whg-said'), whgTokenBox = q(tracker, '#whgp-token-box');
  const listBox = document.getElementById('whg-projects'), listUl = document.getElementById('whg-projects-list'), listSaidEl = document.getElementById('whg-projects-said');
  const sharedEl = q(tracker, '#methodos-shared');
  const SHARE_WARNING = 'Anyone with this link can read this workflow as it is kept in WHG: the names in it, your decisions, the reviewer’s name and any files it holds. It always shows your newest save to WHG, not the workflow as it is here now. Stop sharing, and the link opens nothing.';
  const whenWords = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'before' : `on ${d.toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`; };
  const ROLE_WORDS = { owner: 'Yours', editor: 'You can edit it', viewer: 'You can read it' };
  let whgLink = null, whgLinkFor = null;   // the link of the workflow shown to its project in WHG (store.js), and that workflow's id
  let planned = null;                      // what a save to WHG would leave out, for the workflow as it was measured: { key, words }
  let askedToken = false;                  // WHG refused the token, or none was held: the section's token field is shown
  const shareTokens = new Set();           // the share links' tokens seen in this tab: secrets that a project file refuses (page.secrets)
  let viewing = null;                      // a workflow shared from WHG, shown read-only: { read, blob, name, title, version }
  /** Say `words` in `where` (a warning if `warn`), with `extra` (a link) after them; nothing hides it. */
  const sayIn = (where) => (words, warn = false, extra = null) => {
    where.replaceChildren(); where.hidden = !words; where.classList.toggle('warn', !!warn);
    if (words) where.append(words);
    if (extra) where.append(' ', extra);
  };
  const whgSay = sayIn(whgSaid), listSay = sayIn(listSaidEl);
  /** While WHG asks for a pause (429): the seconds counted down where the request was asked, then it is made once more. */
  const pause = (sayIt) => async (secs) => {
    for (let i = secs; i > 0; i--) { sayIt(`WHG asks for a pause: trying again in ${i} ${i === 1 ? 'second' : 'seconds'}…`); await new Promise((r) => setTimeout(r, 1000)); }
  };
  /** A refusal, in words, where it was asked: the token field opened for a token refused or missing, WHG's page named for its beta. */
  function whgFailed(e, action, sayIt = whgSay) {
    if (e?.kind === 'token' || e?.kind === 'unauthenticated') {
      askedToken = true;
      // The field where the request was asked: the list of your projects, shown with no workflow open, or the tracker's part.
      if (sayIt === listSay && tracker.hidden) listSaidEl.after(whgTokenBox); else { whgNeeds.after(whgTokenBox); projectEl.open = true; }
      whgTokenBox.hidden = false; page.askToken?.();
    }
    const link = e?.kind === 'beta' ? el('a', { href: ENROL, target: '_blank', rel: 'noopener noreferrer', textContent: 'WHG’s development page (opens in a new tab)' }) : null;
    sayIt(whyWords(e, action), true, link);
  }
  function whgReset() { whgHistoryBox.hidden = true; whgChoice.hidden = true; whgLinkEl.hidden = true; whgSay(null); planned = null; }
  /** The WHG part of the folded "Save, open or share the project", drawn with it (projectShow). */
  function whgShow() {
    whgEl.hidden = !whg;
    if (!whg) return;
    const st = viewing ? null : wf || changed?.record;
    page.collaborate?.(whgNeeds);
    if (!tracker.hidden && whgTokenBox.parentElement !== whgEl) whgNeeds.after(whgTokenBox);
    whgTokenBox.hidden = !askedToken && !!page.hasToken?.();
    whgSaveB.hidden = !st; whgShareB.hidden = !st;
    whgSaveB.disabled = !!wf && !atBoundary(wf);
    if (!st) { whgState.textContent = 'Open a project kept in WHG, or save a workflow there once one is begun.'; whgLeaves.hidden = true; whgUnshareB.hidden = true; return; }
    if (whgLinkFor !== st.id) {
      whgLinkFor = st.id; whgLink = null; whgReset();
      whg.linkFor(st.id).then((l) => { if (whgLinkFor === st.id) { whgLink = l; whgShow(); } }).catch(() => {});
    }
    const l = whgLink?.projectId ? whgLink : null;
    whgUnshareB.hidden = !l?.shared;
    whgHistoryB.hidden = !l;
    if (!l) whgHistoryBox.hidden = true;
    whgShareB.textContent = l?.shared ? 'Show the read-only link' : 'Share a read-only link';
    if (!projectEl.open) return;   // what follows is measured only while it is shown
    const review = page.review?.() || null;   // serialised once here, for the digest and the plan
    const now = stateOf(toSave(), review?.text ?? null);
    whgState.textContent = !l
      ? `Not saved to WHG.${whgLink?.origin ? ` This is your own copy of “${whgLink.origin.title || 'a workflow'}”, shared from WHG (version ${whgLink.origin.version} there), and is not linked to it.` : ''} Saved there, it is kept in your own workbench, as the project file holds it.`
      : `${l.state === now ? `Saved to WHG ${whenWords(l.savedAt)}, as version ${l.version}.` : `Not saved to WHG since ${whenWords(l.savedAt)}: the workflow has changed since (WHG has version ${l.version}).`}${l.shared ? ' Shared: anyone with its link can read it.' : ''}`;
    planLeaves(st, review);
  }
  /** What a save to WHG would leave out now, measured as it would be sent (whg.js fit()), said before saving; once for each state of the workflow. */
  function planLeaves(st, review) {
    if (wf && !atBoundary(wf)) return;
    const key = `${st.id}|${st.saved}|${ownBox.checked}|${review?.name || ''}|${review?.text?.length || 0}`;
    if (planned?.key === key) { whgLeaves.textContent = planned.words || ''; whgLeaves.hidden = !planned.words; return; }
    planned = { key, words: null };
    const record = toSave();
    projectParts(record).then((parts) => whg.fit(parts, whgLink?.projectId ? whgLink : null)).then((f) => {
      const n = f.tooLarge.length;
      return n ? `Too large for WHG with every file: ${f.tooLarge.map((r) => r.name).join(', ')} will not go to WHG (${capWords()}). The workflow${review ? ' and the review' : ''} will, and ${n === 1 ? 'the file left out is' : 'each file left out is'} listed in it, to be chosen again where a step needs ${n === 1 ? 'it' : 'them'}.` : '';
    }, (e) => (e instanceof WorkbenchError || e instanceof ProjectError ? e.message : '')).then((words) => {
      if (planned?.key !== key) return;
      planned.words = words; whgLeaves.textContent = words; whgLeaves.hidden = !words;
    });
  }
  /** A choice in words, with its buttons ([words, fn], the first focused); each done in its turn. */
  function whgAsk(words, buttons) {
    q(whgChoice, '#whg-choice-words').textContent = words;
    const row = q(whgChoice, '.whg-choice-buttons');
    row.replaceChildren(...buttons.map(([w, fn], i) => { const b = el('button', { type: 'button', textContent: w }); b.dataset.choice = String(i); b.onclick = () => { whgChoice.hidden = true; chain(fn); }; return b; }));
    whgChoice.hidden = false; projectEl.open = true;
    row.querySelector('button')?.focus();
  }
  whgSaveB.addEventListener('click', () => {
    const record = toSave();
    if (!record || !whg || viewing) return;
    if (wf && !atBoundary(wf)) { whgSay('A step is running: save to WHG once it has finished.', true); return; }
    whgChoice.hidden = true;
    chain(async () => {
      const link = await whg.linkFor(record.id);
      if (link?.projectId) { await whgSave(record, link); return; }
      // No link here: a project in WHG may hold this workflow already (saved from another browser), to save to rather than beside.
      whgSay('Looking in your projects in WHG for this workflow…');
      let found;
      try { found = await whg.matches(record, pause(whgSay)); } catch (e) { whgFailed(e, 'save'); return; }
      if (!found.length) { await whgSave(record, null); return; }
      const [m] = found;
      whgSay(null);
      whgAsk(`Your projects in WHG hold this workflow already: “${m.title}”, version ${m.version}, saved ${whenWords(m.updated)}. Save to it, or as a new WHG project?`,
        [['Save to it', () => whgSave(record, { projectId: m.id, version: m.version, title: m.title, shared: !!m.shared })], ['Save as a new WHG project', () => whgSave(record, null)]]);
    });
  });
  /** Save `record` to WHG: to `to` (its link, or a match), or as a new project. A newer save in WHG is offered, never saved over. */
  async function whgSave(record, to) {
    whgSay(to ? 'Saving to WHG…' : 'Saving to WHG, as a new project in your workbench…');
    let res;
    try {
      const parts = await projectParts(record);
      res = await whg.save({ project: parts, to, review: parts.review?.text ?? null, shared: !!(to && (to.shared || (whgLink?.projectId === to.projectId && whgLink.shared))), wait: pause(whgSay) });
    } catch (e) {
      if (e instanceof WorkbenchError && e.kind === 'conflict') {
        whgSay('WHG has a newer save: asking who made it…');
        // Who saved it, and when, if WHG says (a failure here only leaves the names out).
        const who = to ? await whg.savedBy(to.projectId, e.version, pause(whgSay)) : null;
        whgSay(null);
        whgAsk(WORDS.newer(e.version, who?.by ? who.by : '', who?.created ? whenWords(who.created) : ''), [
          ['Open the copy on WHG', async () => {
            let got;
            try { got = { ...fromSnapshot(e.snapshot, to.title || whgLink?.title || record.name), projectId: to.projectId, version: e.version, shared: !!(to.shared || (whgLink?.projectId === to.projectId && whgLink.shared)) }; } catch (x) { whgFailed(x, 'open'); return; }
            openOrAsk(got.blob, got.name, { whg: got, what: `WHG's copy (version ${e.version})` });
          }],
          ['Save mine as a new WHG project', () => whgSave(record, null)],
        ]);
        return;
      }
      if (e?.kind === 'gone') { whgLink = await whg.linkFor(record.id); whgLinkFor = record.id; }
      whgFailed(e, 'save'); render(false); return;
    }
    whgLink = res.link; whgLinkFor = record.id; askedToken = false;
    const left = res.tooLarge.map((r) => r.name), one = left.length === 1;
    whgSay(`Saved to WHG${res.created ? ', as a new project in your workbench' : ''} (version ${res.link.version}, ${fmtBytes(res.size)}).${left.length ? ` Not in it, as too large for WHG: ${left.join(', ')}; whoever opens it chooses ${one ? 'it' : 'them'} again where a step needs ${one ? 'it' : 'them'}.` : ''}`);
    render(false);
  }

  // "Open from WHG": your projects there, each to open or (yours) delete; shown below the tracker, or alone.
  function openFromWhg() {
    if (!whg) return;
    listBox.hidden = false; listUl.replaceChildren(); listSay('Asking WHG for your projects…');
    page.collaborate?.(document.getElementById('whg-projects-needs'));
    show(document.getElementById('whg-projects-h'));
    chain(async () => {
      let list;
      try { list = await whg.list(pause(listSay)); } catch (e) { whgFailed(e, 'list', listSay); return; }
      listSay(list.length ? `${list.length} ${list.length === 1 ? 'project' : 'projects'} of PLATO tools in your WHG workbench, the newest first.`
        : 'You have no PLATO tools projects in WHG yet. “Save to WHG”, under a workflow’s “Save, open or share the project”, keeps one there.');
      listUl.replaceChildren(...list.map(projectItem));
    });
  }
  function projectItem(p) {
    const li = el('li');
    li.dataset.project = p.id; li.dataset.role = p.role;
    const openB = el('button', { type: 'button', className: 'whg-open-one', textContent: 'Open' });
    openB.addEventListener('click', () => chain(async () => {
      listSay(`Opening “${p.title}” from WHG…`);
      let got;
      try { got = await whg.open(p.id, pause(listSay)); } catch (e) { whgFailed(e, 'open', listSay); return; }
      listSay(null); listBox.hidden = true;
      if (viewing) { viewing = null; render(false); }
      openOrAsk(got.blob, got.name, { whg: got, what: `“${p.title}” from WHG` });
    }));
    li.append(el('span', { className: 'whg-title', textContent: p.title || 'Untitled' }),
      el('span', { className: 'whg-about', textContent: `${ROLE_WORDS[p.role] || 'In a team of yours'}; saved ${whenWords(p.updated)}, version ${p.version}${p.shared ? '; shared' : ''}.` }), openB);
    if (p.role === 'owner') {
      const delB = el('button', { type: 'button', className: 'whg-delete', textContent: 'Delete' });
      delB.addEventListener('click', () => confirmDelete(li, p, delB));
      li.append(' ', delB);
    }
    return li;
  }
  /** Delete a project from WHG, asked first in the page (never in a browser's dialogue), "Keep it" focused. */
  function confirmDelete(li, p, delB) {
    li.querySelector('.whg-confirm')?.remove();
    const yes = el('button', { type: 'button', className: 'whg-delete-yes', textContent: 'Delete it' }), no = el('button', { type: 'button', className: 'whg-delete-no', textContent: 'Keep it' });
    const box = el('span', { className: 'whg-confirm' }, `Delete “${p.title}” from WHG? This cannot be undone${p.shared ? ', and its share link stops working' : ''}; a workflow open in a browser stays there. `, yes, ' ', no);
    li.append(box); delB.disabled = true; no.focus();
    no.addEventListener('click', () => { box.remove(); delB.disabled = false; delB.focus(); });
    yes.addEventListener('click', () => chain(async () => {
      try { await whg.remove(p.id, pause(listSay)); } catch (e) { whgFailed(e, 'delete', listSay); return; }
      // A workflow here linked to it is linked no longer.
      const st = wf || changed?.record;
      if (st && whgLink?.projectId === p.id) { await whg.forget(st.id); whgLink = await whg.linkFor(st.id); }
      li.remove();
      listSay(`Deleted “${p.title}” from WHG.`);
      if (!listUl.children.length) listSay(`Deleted “${p.title}” from WHG. You have no other PLATO tools projects there.`);
      document.getElementById('whg-projects-close').focus();
      render(false);
    }));
  }
  whgOpenB.addEventListener('click', openFromWhg);
  document.getElementById('whg-open-banner')?.addEventListener('click', openFromWhg);
  document.getElementById('whg-projects-close').addEventListener('click', () => { listBox.hidden = true; listSay(null); (tracker.hidden ? backTo() : whgOpenB.focus()); });

  // "History": the saves of the project in WHG, who saved each and when; "Restore this version" saves one as
  // a new version on top of the newest (never over it), and opens it here in the workflow's place, asked first.
  whgHistoryB.addEventListener('click', () => chain(async () => {
    const st = wf || changed?.record;
    const l = st && whgLinkFor === st.id && whgLink?.projectId ? whgLink : null;
    if (!l || !whg) return;
    if (!whgHistoryBox.hidden) { whgHistoryBox.hidden = true; return; }
    whgSay('Asking WHG for the history of this project…');
    let list;
    try { list = await whg.history(l.projectId, pause(whgSay), st.id); } catch (e) { whgLink = await whg.linkFor(st.id); whgFailed(e, 'history'); render(false); return; }
    whgSay(null);
    whgHistoryWords.textContent = list.length ? `${list.length} ${list.length === 1 ? 'save' : 'saves'} of this project in WHG, the newest first (WHG keeps the newest 25).` : 'WHG lists no saves of this project.';
    whgHistoryUl.replaceChildren(...list.map((v, i) => {
      const li = el('li');
      li.dataset.version = String(v.version);
      li.append(el('span', { className: 'whg-title', textContent: `Version ${v.version}${i === 0 ? ' (the newest)' : ''}` }),
        el('span', { className: 'whg-about', textContent: `Saved ${v.created ? whenWords(v.created) : 'at a time WHG does not say'}${v.by ? ` by ${v.by}` : ''}.` }));
      if (i > 0) {
        const b = el('button', { type: 'button', className: 'whg-restore', textContent: 'Restore this version' });
        b.addEventListener('click', () => whgAsk(`Restore version ${v.version}${v.by ? `, saved by ${v.by}` : ''}? WHG gets it as a new version on top of the newest (version ${list[0].version}); no version is overwritten or lost. It is then opened here in place of this workflow, whose files this browser keeps are let go: save it as a project first to keep it.`,
          [['Restore it', () => whgRestore(st, l, v)], ['Keep things as they are', () => {}]]));
        li.append(' ', b);
      }
      return li;
    }));
    whgHistoryBox.hidden = false; projectEl.open = true;
  }));
  async function whgRestore(st, l, v) {
    whgSay(`Restoring version ${v.version} as a new version in WHG…`);
    let got;
    try { got = await whg.restore(l.projectId, v.version, pause(whgSay), { title: l.title, shared: !!l.shared }); } catch (e) {
      if (e instanceof WorkbenchError && e.kind === 'conflict') {
        const who = await whg.savedBy(l.projectId, e.version, pause(whgSay));
        whgSay(`${WORDS.newer(e.version, who?.by || '', who?.created ? whenWords(who.created) : '')} Open the history again to see it.`, true);
        whgHistoryBox.hidden = true; return;
      }
      if (e?.kind === 'gone') whgLink = await whg.linkFor(st.id);
      whgFailed(e, 'restore'); render(false); return;
    }
    whgHistoryBox.hidden = true;
    whgSay(`Version ${v.version} is restored in WHG as version ${got.version}.`);
    openOrAsk(got.blob, got.name, { whg: got, what: `version ${v.version}, restored in WHG as version ${got.version}` });
  }
  // "Share a read-only link": the project as last saved to WHG, readable by anyone with the link.
  whgShareB.addEventListener('click', () => chain(async () => {
    const st = wf || changed?.record;
    if (!st || !whg) return;
    whgSay('Asking WHG for a read-only link…');
    let token;
    try { token = await whg.share(st.id, pause(whgSay)); } catch (e) { whgLink = await whg.linkFor(st.id); whgFailed(e, 'share'); render(false); return; }
    shareTokens.add(token);
    whgLink = await whg.linkFor(st.id);
    const url = q(whgLinkEl, '#whg-link-url');
    url.value = shareLink(page.shareBase?.() || location.href, token);
    q(whgLinkEl, '#whg-link-words').textContent = SHARE_WARNING;
    whgLinkEl.hidden = false; whgSay(null);
    render(false);
    url.focus(); url.select();
  }));
  q(whgLinkEl, '#whg-copy').addEventListener('click', () => {
    const url = q(whgLinkEl, '#whg-link-url');
    const done = () => whgSay('The link is copied.');
    const by = () => { url.focus(); url.select(); whgSay('Copy it from the box: it is selected.'); };
    try { navigator.clipboard.writeText(url.value).then(done, by); } catch { by(); }
  });
  whgUnshareB.addEventListener('click', () => chain(async () => {
    const st = wf || changed?.record;
    if (!st || !whg) return;
    try { await whg.unshare(st.id, pause(whgSay)); } catch (e) { whgFailed(e, 'share'); return; }
    whgLink = await whg.linkFor(st.id);
    whgLinkEl.hidden = true; q(whgLinkEl, '#whg-link-url').value = '';
    whgSay('Sharing stopped: its link opens nothing now. Sharing it again makes a new link.');
    render(false); whgShareB.focus();
  }));
  // The token given (or forgotten) in the section's field, or anywhere: the field is drawn again.
  const tokenGiven = () => { if (page.hasToken?.()) askedToken = false; projectShow(); };

  /**
   * A share link (#whg-shared=<token>, read and removed from the address by the host): the workflow it
   * opens, read from WHG with no token, checked as a project file is (readProject, nothing written), and
   * shown read-only in the tracker, every action off but "Make my own copy", "Download .platoproj" and
   * "Close". Opened again, it shows WHG's newest save, never a second copy. Resolves with { ok, retry }: `retry`
   * when WHG could not be read for now (the host holds the link to try again).
   */
  function viewShared(token) {
    if (!whg) return Promise.resolve(null);
    shareTokens.add(token);
    // After a workflow kept from before is taken up, so that what is said of the shared one is not said over.
    const go = () => chain(async () => {
      if (viewing) { viewing = null; render(false); }   // another link: the one shown before is closed, whatever this one opens
      tell('Reading the shared workflow from WHG…');
      let got;
      try { got = await whg.shared(token, pause((w) => tell(w))); } catch (e) {
        tell(whyWords(e, 'shared'), true);
        // WHG not reached, or not answering as it should, for now: the host offers to try again.
        return { ok: false, retry: e instanceof WorkbenchError && ['network', 'permission', 'server', 'rate', 'bad-answer'].includes(e.kind) };
      }
      let read;
      try { read = await readProject(blobSource(got.blob), { name: got.name }); } catch (e) { tell(`The shared workflow was not opened. ${e.message || e}`, true); return { ok: false, retry: false }; }
      viewing = { read, blob: got.blob, name: got.name, title: got.title, version: got.version };
      if (projectSaid) { projectSaid.hidden = true; projectSaid.textContent = ''; }
      say(null); render(true);
      q(sharedEl, '#methodos-shared-copy').focus();
      return { ok: true };
    });
    return takenUp.then(go, go);
  }
  q(sharedEl, '#methodos-shared-copy').addEventListener('click', () => {
    const v = viewing;
    if (!v) return;
    viewing = null; render(false);
    openOrAsk(v.blob, v.name, { copy: { version: v.version, title: v.title }, what: `your own copy of “${v.title || v.read.record.name}”` });
  });
  q(sharedEl, '#methodos-shared-download').addEventListener('click', () => {
    if (!viewing) return;
    const a = el('a', { href: URL.createObjectURL(viewing.blob), download: viewing.name, rel: 'noopener' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  });
  q(sharedEl, '#methodos-shared-close').addEventListener('click', () => { viewing = null; say(null); render(false); if (tracker.hidden) backTo(); else show(q(tracker, 'h2')); });

  // step(): the step at hand, { id, op, answers }, or null: Chora reads it (its step "trace" is done there, from the map).
  /**
   * The format the step at hand writes, for the list beside Convert (src/app.js, fillTargets): { step, value, choices },
   * or null where the step converts nothing. `value` is the format the step names, or the workflow's answer where the
   * recipe leaves it to the question "In what format do you want the result?"; `choices` that question's, in its order
   * (the formats listed first, in plain words), and none for a step whose format is fixed.
   */
  const targetAt = () => {
    if (!wf || changed || viewing) return null;
    const asks = (x) => recipeOf(wf)?.steps.find((r) => r.id === x.id)?.options?.target === '$target';
    const s = atStep();
    // Every step done, the last of them the one that wrote the result: the same list, so that the result can be written in another format too.
    if (!s) { const last = followed(wf).at(-1); return last?.op === 'convert' && last.state === 'done' && asks(last) ? { step: last.id, value: null, choices: recipeOf(wf).asks?.target?.choices || [], ended: true } : null; }
    if (s.op !== 'convert') return null;
    return { step: s.id, value: typeof s.options?.target === 'string' ? s.options.target : null, choices: asks(s) ? recipeOf(wf).asks?.target?.choices || [] : [] };
  };
  /**
   * An answer to one of the recipe's questions changed at the workflow's first step (the regions, offered at the columns
   * once the table is seen to give them), as if it had been given at the start: the plan is made again with it. Nothing is
   * done yet at that step, so nothing is lost; at any later step it changes nothing.
   */
  function answer(key, value) {
    chain(async () => {
      const recipe = wf && !changed && !viewing ? recipeOf(wf) : null, s = recipe && atStep();
      if (!s || s.id !== wf.steps[0].id || !Object.hasOwn(recipe.asks || {}, key) || wf.answers[key] === value) return;
      wf = { ...wf, ...runner.start(recipe, { ...wf.answers, [key]: value }, wf.files) };
      say(null); await keep(); render(false);
    });
  }
  /**
   * The table the workflow began with and the columns as they were matched, for its result to give back (hermes/generic.js,
   * ownTable), and the names its matches have in the gazetteer, from the reviews made ({ address: name }: a match recorded
   * has no place for one); null when they are not held.
   */
  async function ownTable() {
    const made = wf && !changed && !viewing ? wf.steps.find((x) => x.op === 'read.columns' && x.state === 'done') : null, ref = made?.outputs?.mapping?.[0];
    if (!ref) return null;
    const held = async (r) => heldFor(r) || await outs.get(r);
    try {
      const files = await Promise.all(runner.inputsOf(wf, made.id).files.map(held)), kept = await held(ref);
      if (!kept || !files.every(Boolean)) return null;
      const names = {};
      for (const x of wf.steps) for (const r of (x.state === 'done' && x.outputs?.work) || []) {
        const f = await held(r);
        for (const c of (f && JSON.parse(await f.text()).candidates) || []) if (c.decision?.kind === 'match' && c.other?.label) names[c.candidate_candidate] = c.other.label;
      }
      return { files, kept: JSON.parse(await kept.text()), names };
    } catch { return null; }
  }
  const stepNow = () => { const s = wf && !changed && !viewing ? atStep() : null; return s ? { id: s.id, op: s.op, next: followed(wf)[followed(wf).indexOf(s) + 1]?.op ?? null, answers: { ...wf.answers } } : null; };
  /** The map opened, or left: the step's own button is said, and marked, as it now stands. */
  const mapShown = () => { if (centred) { doneB.textContent = doneWords(atStep()?.op, onMapNow()); onePrimary(); } };
  return { open, chosen, tableName, tableRead, offerMap, mapShown, onePrimary, reviewChanged, columnsChanged, allowWhgHere: (first) => (first ? page.allowWhg() : page.reloadPage()), openEarlier: () => chain(openEarlier), holdReview, asIs: () => (atStep() ? downloadB : endEl.querySelector('[data-act="full"]') || endEl.querySelector('[data-act="again"]'))?.click(), carryOn: () => chain(carryOn), goBackTo: (id, more) => chain(() => goBackTo(id, more)), placed, mapped, georefSaved, began, ended, dropped, keepChanged, permissionsChanged: () => redrawWhgAsk(), detected, baseChanged, targetAt, id: () => wf?.id || null, step: stepNow, answer, ownTable, following: () => !!(wf || pending || changed), takenUp: () => takenUp,
    scope: scopeNow, setScope, scoped: () => !!(wf || pending || changed), viewShared, openFromWhg, shareTokens: () => [...shareTokens], tokenGiven };
}
