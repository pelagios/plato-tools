// The tools: choosing one narrows step 2 to what it does, and the address keeps the choice.
import { runsItself } from '../engine/plain-flow.js';
import { PLAIN_TOOLS } from '../engine/plain.js';
import { $, state, escapeHtml, isPlain, hashParam, reduceMotion } from './shared.js';
import { input } from './files.js';
import { expertFold } from './plain-folds.js';
import { choraShown, choraInHash, openChora, leaveChora } from './chora-panel.js';
import { georefShown, georefInHash, openGeoref, leaveGeoref } from './georef-panel.js';
import { chronosShown, chronosInHash, openChronos, leaveChronos } from './chronos-panel.js';
import { methodos, workflowStep } from './methodos-host.js';
import { sharedFromAddress, openShared } from './share-link.js';

// ---- The tools, chosen first or not at all -------------------------------------------------------
// The data can be chosen first, and step 2 then offers everything that can be done with it, Chora's
// map included; or a tool's card can be chosen, before the data or after, and step 2 is narrowed to
// what that tool does (each part of step 2 names, in data-tools, the tools it is for). The choice is
// kept in the address as #tool=<key>, replaced rather than added to the history, so that a reload or
// a link keeps it. The keys are not the ids of step 2's buttons (#check would scroll to the button,
// not choose the tool). Hermes, the readers, narrows nothing: its card goes to the drop zone. Chora's
// card is a link to #chora, which opens it here, with the files chosen (chora-panel.js, openChora).
const GUIDE = 'https://plato.pelagios.org/guide/tools.html';
const TOOLS = {
  check: { name: 'Elenchos', what: 'the check', heading: 'Check it', guide: ['checking', 'What it checks'] },
  convert: { name: 'Metaphrasis', what: 'conversion', heading: 'Convert it', guide: ['converting', 'What each format keeps'] },
  figures: { name: 'Arithmos', what: 'statistical figures, converted to N-Triples with the RDF Data Cube option (ticked, under Options), and the Data Cube checked', heading: 'Convert its figures to RDF Data Cube, or check its Data Cube', guide: ['converting', 'Converting, in the guide'] },
  versions: { name: 'Mneme', what: 'the version check, and revising a new version against the earlier one: choose the new version here, and you will be asked for the earlier one', heading: 'Compare it with the earlier version, or revise it against the earlier one', guide: ['comparing-two-versions', 'What it reports'] },
  publish: { name: 'Agora', what: 'publishing', heading: 'Prepare it for publishing', guide: ['publishing-your-dataset', 'What publishing takes'] },
  match: { name: 'Krisis', what: 'match review', heading: 'Match it with another dataset', guide: ['match-review', 'How to review matches'] },
};
const EVERY_ACTION = $('action-what').textContent;
// A workflow's steps whose action is the lookup's panel (#lookup, among Krisis's parts of step 2), and step 2's heading
// at each: the step's own action is then what the centre shows, the panel open (onStep) and not called optional, and
// the buttons that match with another dataset, which are not the step's, hidden.
export const LOOKUP_STEPS = { lookup: 'Look its places up in a gazetteer', 'lookup.levels': 'Identify the regions its places are in' };
export let tool = null;
// Hermes chosen: it narrows nothing, and is not kept in the address, but its card is marked and #for-tool
// says what it reads, until another card or a file's action is chosen.
export let hermesChosen = false;
const HERMES = 'For <strong>Read my table</strong> <span class="greek-name">Hermes</span>, the readers: your file is read when you drop it, whether annotations from Recogito, a TEI edition, a CSV file or workbook, or GeoJSON. Then choose what to do with it.';
const toolFromHash = () => { const k = hashParam('tool'); return k && /^[a-z]+$/.test(k) && TOOLS[k] ? k : null; };
export function chooseTool(key) {
  const was = tool;
  tool = TOOLS[key] ? key : null;
  hermesChosen = key === 'read';
  if (was === 'figures' && tool !== 'figures') leaveFigures();
  // Arithmos with a file that is already N-Triples: there is nothing to convert it to that carries the
  // Data Cube, so the step offers the check instead, and says why; and "Check the Data Cube" (shown for Arithmos
  // anyway, and marked cube-check so that it is shown here, where the other parts are for Elenchos's check).
  const asCheck = tool === 'figures' && input?.format === 'ntriples';
  const shownFor = asCheck ? 'check' : tool;
  for (const el of document.querySelectorAll('#action [data-tools]')) {
    const for_ = el.dataset.tools.split(' ');
    el.hidden = !!tool && !for_.includes(shownFor) && !(asCheck && for_.includes('cube-check'));
  }
  const looksUp = (tool === 'match' && LOOKUP_STEPS[workflowStep?.op]) || null;
  if (looksUp) document.querySelector('#action .actions.matching').hidden = true;
  $('lookup-optional').hidden = !!looksUp;
  // Convert stands alone when Check is not shown, and is then the step's main button.
  $('convert').classList.toggle('primary', shownFor === 'convert' || shownFor === 'figures');
  $('action-what').textContent = asCheck ? 'Check it: it is already N-Triples' : looksUp || (tool ? TOOLS[tool].heading : EVERY_ACTION);
  $('action').classList.toggle('narrowed', !!tool);
  for (const a of document.querySelectorAll('#toolbox .tool-link[data-tool]')) {
    if (a.dataset.tool === (hermesChosen ? 'read' : tool)) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
  }
  const note = $('for-tool');
  note.hidden = !tool && !hermesChosen && !(workflowStep && (workflowStep.text || workflowStep.link));
  note.textContent = '';
  if (workflowStep?.text || workflowStep?.link) {   // a Methodos workflow's step, said first (src/methodos/page.js)
    const w = document.createElement('span');
    w.className = 'workflow-step'; w.textContent = workflowStep.text;
    if (workflowStep.link) {
      // The step's link ("Open Chora"), with its full stop: hidden while what it opens is shown (styles.css).
      const a = document.createElement('a'); a.href = workflowStep.link.href; a.textContent = workflowStep.link.words;
      const s = document.createElement('span'); s.className = 'step-link'; s.append(a, '.');
      w.append(' ', s);
    }
    note.append(w, ' ');
  }
  if (tool && isPlain()) {
    // A scholar-facing workflow: the step is said in its title; here only where the guide explains it. No tool is named (Stephen, 22 December 2026).
    const [anchor, words] = TOOLS[tool].guide;
    // (No help is offered under a step that runs by itself: there is nothing to do there to be helped with.)
    if (!runsItself($('methodos-tracker').dataset.recipe, workflowStep?.id)) note.insertAdjacentHTML('beforeend', `<a href="${GUIDE}#${anchor}">${words}</a>`);
    note.hidden = !note.textContent.trim();
  } else if (tool) {
    const [anchor, words] = TOOLS[tool].guide, name = TOOLS[tool].name;
    note.insertAdjacentHTML('beforeend', `For <strong>${escapeHtml(PLAIN_TOOLS[name])}</strong> <span class="greek-name">${name}</span>, ${escapeHtml(TOOLS[tool].what)}. <a href="${GUIDE}#${anchor}">${words}</a>. `);
    const all = document.createElement('button');
    all.type = 'button'; all.className = 'link'; all.id = 'every-action'; all.textContent = 'Show every action';
    all.onclick = () => { chooseTool(null); setHash(null); focusStep1(); };
    note.appendChild(all);
    if (tool === 'figures' && !asCheck) presetFigures();
  }
  expertFold();
  if (hermesChosen) note.insertAdjacentHTML('beforeend', HERMES);
  // In a workflow #for-tool sits under the step's title (workflowMode): the two shown or hidden together.
  if (note.parentElement === $('workflow-head')) $('workflow-head').hidden = $('workflow-title').hidden && note.hidden && !isPlain();
  Object.assign(state, { tool });
  methodos?.offerMap();   // (the opening's card is shown while no tool is chosen)
}
// Arithmos: Convert to N-Triples, with the Data Cube option (in Options) ticked. Applied again when a
// file is detected, since the list of formats to convert to is made then. Leaving Arithmos for another
// tool, or for every action, undoes both: the format chosen before it (or the first offered) comes
// back, and the Data Cube option is cleared, so that a later conversion adds no Data Cube unasked.
let beforeFigures = null;
function presetFigures() {
  const sel = $('target');
  if (beforeFigures === null) beforeFigures = sel.value;
  if ([...sel.options].some((o) => o.value === 'ntriples')) { sel.value = 'ntriples'; sel.onchange(); }
  $('cube').checked = true;
}
function leaveFigures() {
  const sel = $('target');
  $('cube').checked = false;
  if (sel.options.length) {
    sel.value = [...sel.options].some((o) => o.value === beforeFigures) ? beforeFigures : sel.options[0].value;
    sel.onchange();
  }
  beforeFigures = null;
}
export function setHash(key) {
  // While Chora is on screen the address is #chora, so that a reload or a link comes back to it.
  const hash = choraShown() ? '#chora' : georefShown() ? '#georef' : chronosShown() ? (chronosInHash() ? location.hash : '#chronos') : key ? `#tool=${key}` : '';
  if (hash === location.hash) return;   // as it is: no entry rewritten for nothing
  try { history.replaceState(history.state, '', location.pathname + location.search + hash); } catch {}
}
export function focusStep1() {
  // Step 1 folded to its one line (in a workflow, its file chosen): step 2, which the tool narrowed, instead.
  const h = $('files').classList.contains('folded') && !$('action').hidden ? $('action-h') : $('files-h');
  h.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  h.focus({ preventScroll: true });
}
/** The cards and the address choose a tool; and the tool the address names, as the page starts. */
export function wireTools() {
  $('toolbox').addEventListener('click', (e) => {
    // A first tap on a card's name shows its tooltip, and goes no further (src/lib/tooltip.js).
    if (e.defaultPrevented) return;
    const a = e.target.closest('.tool-link[data-tool]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    leaveChora(); leaveGeoref(); leaveChronos();   // a tool chosen while the map (or another tool of the centre) is shown: back to the steps
    if (a.dataset.tool === 'read') {          // Hermes: to the drop zone, with every action still offered
      chooseTool('read'); setHash(null);
      $('drop').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
      $('picker').focus({ preventScroll: true });
      return;
    }
    chooseTool(a.dataset.tool); setHash(a.dataset.tool); focusStep1();
  });
  window.addEventListener('hashchange', () => {
    if (/whg-shared=/.test(location.hash)) { openShared(sharedFromAddress()); return; }   // a share link pasted into the address bar
    if (choraInHash()) { openChora(); return; }
    if (georefInHash()) { openGeoref(); return; }
    if (chronosInHash()) { openChronos(); return; }
    if (choraShown()) leaveChora();
    if (georefShown()) leaveGeoref();
    if (chronosShown()) leaveChronos();
    chooseTool(toolFromHash()); if (location.hash === '#methodos') methodos.open();
  });
  chooseTool(toolFromHash());
}
