// Methodos: the runner. Pure: no page, no storage, no engine call. A workflow's state is plain JSON;
// each function below is a transition, takes a state and returns a new one (the old is not changed),
// and throws, in words, when it does not apply. The transitions are the only way a state changes.
//
// The workflow's status:
//   idle       between steps: nothing is running, and next() takes the next step;
//   running    an automatic step is running;
//   waiting    waiting for the user: an interactive step, or a permission not yet given;
//   stopped    a data problem: the step's report says what to put right, and which step to run again;
//   failed     an execution failure: a fault in the tools, kept so that the step can be tried again;
//   cancelled  the user stopped the step that was running or waiting;
//   completed  every step is done or skipped.
// The three ways of stopping (waiting, stopped, failed) are kept apart, in the status and in the step.
import { OPERATIONS } from './operations.js';
import { checkHandoff, isRef } from './handoffs.js';
import { alternatives, applies, check, digest } from './recipe.js';

export const FORMAT = 1;
export const STATUSES = ['idle', 'running', 'waiting', 'stopped', 'failed', 'cancelled', 'completed'];
export const STEP_STATES = ['pending', 'skipped', 'running', 'waiting', 'stopped', 'failed', 'cancelled', 'done'];

export class TransitionError extends Error {
  constructor(message) { super(message); this.name = 'TransitionError'; }
}
const no = (s) => { throw new TransitionError(s); };

const clone = (state) => JSON.parse(JSON.stringify(state));
const stepOf = (state, id) => state.steps.find((s) => s.id === id) || no(`The workflow has no step "${id}".`);
const titleOf = (s) => `"${s.title}"`;

/**
 * Begin a workflow: the recipe, the answers to its questions, and the files chosen, as references
 * ({ files: [{ type, name, size, sha256 }] }). Refuses, before anything runs, answers it does not
 * ask or that are missing, and files of the wrong type. A step that would run an operation not
 * available yet is skipped, never run as something else, and keeps the reason (`unavailable`), as
 * the page shows it greyed (Stephen's decision, 2 October 2026): a later step that cannot do without
 * its output is refused when it is reached. `{ unavailable: 'refuse' }` refuses such a step at the
 * start instead.
 */
export function start(recipe, answers = {}, files = {}, { unavailable = 'skip' } = {}) {
  if (unavailable !== 'skip' && unavailable !== 'refuse') no(`"${unavailable}" is not a way to treat a step not available yet: it is 'skip' or 'refuse'.`);
  check(recipe);
  const asks = recipe.asks || {};
  for (const k of Object.keys(answers)) if (!Object.hasOwn(asks, k)) no(`"${recipe.title}" does not ask "${k}".`);
  // A yes-or-no question with a default (recipe.js: 'will-mint', no unless answered) is answered by it when no answer
  // is given: a workflow saved before the question was asked carries on with the default, as the interview shows it.
  answers = { ...Object.fromEntries(Object.entries(asks).filter(([, q]) => q.kind === 'yes-no' && typeof q.default === 'boolean').map(([k, q]) => [k, q.default])), ...answers };
  for (const [k, q] of Object.entries(asks)) {
    const a = answers[k];
    if (a === undefined) { if (!q.optional) no(`"${recipe.title}" needs an answer to: ${q.question}`); continue; }
    const fits = q.kind === 'yes-no' ? typeof a === 'boolean' : q.kind === 'list' ? Array.isArray(a) && a.every((x) => typeof x === 'string')
      : q.kind === 'choice' ? q.choices.includes(a) : typeof a === 'string';
    if (!fits) no(`The answer to "${q.question}" is not ${q.kind === 'yes-no' ? 'yes or no' : q.kind === 'list' ? 'a list of words' : q.kind === 'choice' ? `one of ${q.choices.join(', ')}` : 'words'}.`);
  }
  const chosen = {};
  for (const [k, f] of Object.entries(recipe.files || {})) {
    // Files chosen late (the other dataset of a match) are chosen at the step that takes them (supply()).
    if (files[k] === undefined) { if (!f.optional && !f.late) no(`"${recipe.title}" needs ${f.words.toLowerCase()}.`); continue; }
    chosen[k] = checkHandoff(files[k], f.types, `"${recipe.title}" (${f.words.toLowerCase()})`).map((r) => ({ ...r }));
  }
  for (const k of Object.keys(files)) if (!Object.hasOwn(recipe.files || {}, k)) no(`"${recipe.title}" does not take files called "${k}".`);
  const steps = recipe.steps.map((s) => {
    const runs = applies(s, answers);
    const op = OPERATIONS[s.op];
    const missing = runs && op.available !== true;
    if (missing && unavailable === 'refuse') no(`The step "${s.title || op.title}" is not available yet. ${op.available}`);
    const options = {};
    for (const [k, v] of Object.entries(s.options || {})) {
      const val = typeof v === 'string' && v.startsWith('$') ? answers[v.slice(1)] : v;
      if (val !== undefined) options[k] = val;
    }
    return { id: s.id, op: s.op, title: s.title || op.title, from: { ...(s.from || {}) }, options, state: runs && !missing ? 'pending' : 'skipped', ...(missing ? { unavailable: op.available } : {}) };
  });
  // The files chosen late, by key, in the recipe's words: what inputsOf() says until they are chosen (supply()).
  const late = Object.fromEntries(Object.entries(recipe.files || {}).filter(([, f]) => f.late).map(([k, f]) => [k, f.words]));
  return { methodos: FORMAT, recipe: { key: recipe.key, version: recipe.version, digest: digest(recipe) }, answers: clone(answers), files: chosen,
    ...(Object.keys(late).length ? { late } : {}), status: 'idle', current: null, steps };
}

/** The steps that take the files `key` (a step's input from '$key'), in order: the first is the one they are chosen at. */
const takers = (state, key) => state.steps.filter((s) => Object.values(s.from).some((ref) => alternatives(ref).includes(`$${key}`)));
/** The first step that takes the files `key` and has been done, or is under way, with them; or undefined. */
const usedBy = (state, key) => takers(state, key).find((s) => ['done', 'running', 'waiting'].includes(s.state));
const lateFiles = (recipe, state, key) => {
  const f = recipe?.files?.[key];
  if (!f || !f.late) no(`"${recipe?.title ?? state.recipe.key}" does not take files called "${key}" at a step: ${f ? 'they are chosen at the start' : 'it has none of that name'}.`);
  if (recipe.key !== state.recipe.key) no(`This workflow follows "${state.recipe.key}", not "${recipe.title}".`);
  return f;
};

/**
 * Files chosen late, at the step that takes them (the recipe's files with `late`: the other dataset of a
 * match, chosen in Krisis at the match): recorded as references, as the files chosen at the start are,
 * and checked by them from then on, so that a run on other files is not the step's. The same files again
 * change nothing; others are refused, in words, until the ones recorded are forgotten (forget()).
 */
export function supply(state, recipe, key, refs) {
  const f = lateFiles(recipe, state, key);
  const checked = checkHandoff(refs, f.types, `"${recipe.title}" (${f.words.toLowerCase()})`).map((r) => ({ ...r }));
  const out = clone(state);
  const was = out.files[key];
  if (was && was.length === checked.length && was.every((r) => checked.some((x) => x.sha256 === r.sha256 && x.size === r.size))) return out;
  if (was) no(`${upperFirst(f.words)} ${was.length === 1 ? 'is' : 'are'} already chosen for this workflow (${was.map((r) => r.name).join(', ')}), so ${checked.map((r) => r.name).join(', ')} ${checked.length === 1 ? 'is' : 'are'} not taken: forget ${was.length === 1 ? 'it' : 'them'} first to choose another.`);
  out.files[key] = checked;
  return out;
}

/**
 * The files chosen late forgotten, so that others may be chosen (supply()): only while no step has been
 * done with them, or is under way on them. Once one has, that step is done again first (invalidate(),
 * which takes the other steps that take them with it).
 */
export function forget(state, recipe, key) {
  const f = lateFiles(recipe, state, key);
  const out = clone(state);
  const was = out.files[key];
  if (!was) return out;
  const used = usedBy(out, key);
  if (used) no(`${upperFirst(f.words)} (${was.map((r) => r.name).join(', ')}) cannot be forgotten: the step ${titleOf(used)} ${used.state === 'done' ? 'was done with' : 'is under way on'} ${was.length === 1 ? 'it' : 'them'}. Do that step again first.`);
  delete out.files[key];
  return out;
}
/** Whether the files chosen late can be forgotten now: chosen, and no step done or under way with them. */
export const forgettable = (state, key) => !!state.files?.[key] && !usedBy(state, key);
const upperFirst = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const lowerFirst = (w) => w.charAt(0).toLowerCase() + w.slice(1);

/**
 * The references each input of a step resolves to, from the files chosen and the steps done; an input from a skipped step is left out.
 * Files chosen late and not chosen yet stop it, in words, unless `{ late: 'leave' }`, which leaves their input out: the step's
 * other inputs (the dataset an earlier step made, which a match takes with the other dataset) can then be said, and offered,
 * before the late files are chosen. A step is never taken with an input left out so: next() reads its inputs without it.
 */
export function inputsOf(state, stepId, { late = 'refuse' } = {}) {
  if (late !== 'refuse' && late !== 'leave') no(`"${late}" is not a way to treat files not yet chosen: it is 'refuse' or 'leave'.`);
  const s = stepOf(state, stepId);
  const op = OPERATIONS[s.op];
  const inputs = {};
  for (const [slot, ref] of Object.entries(s.from)) {
    let got, left = false;
    for (const a of alternatives(ref)) {
      if (a.startsWith('$')) {
        got = state.files[a.slice(1)]; if (got) break;
        // Files chosen late, not chosen yet: the step waits for them, said in the recipe's words (or, if asked, their input is left out).
        if (Object.hasOwn(state.late || {}, a.slice(1))) {
          if (late === 'leave') { left = true; continue; }
          no(`The step ${titleOf(s)} cannot be done yet: ${lowerFirst(state.late[a.slice(1)])} is not chosen. Choose it at this step.`);
        }
        continue;
      }
      const [id, out] = a.split('.');
      const p = stepOf(state, id);
      if (p.state === 'done') { got = p.outputs[out]; break; }
      if (p.state !== 'skipped') no(`The step ${titleOf(s)} takes "${slot}" from ${titleOf(p)}, which is not done.`);
    }
    if (got === undefined) { if (!left && !op.takes[slot].optional) no(`The step ${titleOf(s)} has nothing for "${slot}": every step it could take it from was skipped.`); continue; }
    inputs[slot] = checkHandoff(got, op.takes[slot].types, `"${slot}" of the step ${titleOf(s)}`);
  }
  return inputs;
}

/**
 * Take the next step: the first one pending, its inputs checked. An automatic step is then running;
 * an interactive one is waiting for the user, saying for what. With no step left, the workflow is
 * completed.
 */
export function next(state) {
  if (state.status !== 'idle') no(`The next step is taken only between steps, and the workflow is ${state.status}.`);
  const out = clone(state);
  const s = out.steps.find((x) => x.state === 'pending');
  if (!s) { out.status = 'completed'; return out; }
  inputsOf(out, s.id);
  const op = OPERATIONS[s.op];
  out.current = s.id;
  if (op.kind === 'interactive') { s.state = 'waiting'; s.why = `Waiting for ${op.waitsFor}.`; out.status = 'waiting'; }
  else { s.state = 'running'; out.status = 'running'; }
  return out;
}

/** The step the workflow is at, which must be `stepId` and in one of `states`. */
function current(out, stepId, states, doing) {
  const s = stepOf(out, stepId);
  if (out.current !== stepId || !states.includes(s.state)) no(`The step ${titleOf(s)} cannot be ${doing}: it is ${s.state}${out.current && out.current !== stepId ? `, and the workflow is at ${titleOf(stepOf(out, out.current))}` : ''}.`);
  return s;
}
const clean = (s) => { for (const k of ['why', 'problem', 'error', 'partial', 'discarded', 'progress', 'findings', 'result']) delete s[k]; };

/** The outputs given exactly as the operation declares them: each one, of its type. */
function checkOutputs(s, outputs) {
  const op = OPERATIONS[s.op];
  const given = outputs || {};
  for (const k of Object.keys(given)) if (!Object.hasOwn(op.gives, k)) no(`${op.title} gives no "${k}", so the step ${titleOf(s)} cannot be done with it.`);
  const kept = {};
  for (const [k, type] of Object.entries(op.gives)) kept[k] = checkHandoff(given[k], [type], `the output "${k}" of the step ${titleOf(s)}`).map((r) => ({ ...r }));
  return kept;
}

/**
 * The step is done, with its outputs (references, of the types its operation gives). `findings`, given
 * only for a step whose problems do not stop the workflow (its options say `problems: 'report'`: the check
 * of the other dataset of a match), is what its report found, as stop() takes it ({ words, errors? }):
 * kept with the step, "done, with a report", and shown with it. `result`, if given, is kept with the step too (s.result),
 * until the step is done again.
 */
export function complete(state, stepId, outputs, { findings, result } = {}) {
  const out = clone(state);
  const s = current(out, stepId, ['running', 'waiting'], 'done');
  if (s.state === 'waiting' && OPERATIONS[s.op].kind !== 'interactive') no(`The step ${titleOf(s)} is waiting to run, not done: it is resumed, and it is done when it has run.`);
  if (findings && s.options?.problems !== 'report') no(`The step ${titleOf(s)} stops for the problems it finds: it is not done with them.`);
  if (findings && (typeof findings.words !== 'string' || !findings.words.trim())) no(`The step ${titleOf(s)} cannot be done with a report that does not say what it found.`);
  s.outputs = checkOutputs(s, outputs);
  clean(s);
  if (findings) s.findings = { words: findings.words, ...(Number.isSafeInteger(findings.errors) ? { errors: findings.errors } : {}) };
  // What the step did that its files do not say on their face, kept with it in the workflow's record (and so in a
  // project file): a plain object of plain values (the locate step: whether a source with no licence stated was used, and by whom).
  if (result !== undefined) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) no(`The step ${titleOf(s)} cannot be done with a result that is not a plain record of what it did.`);
    s.result = clone(result);
  }
  s.state = 'done';
  out.current = null; out.status = 'idle';
  return out;
}

/**
 * A step already done is given more of its outputs, of the types its operation gives (a map's step: the PNG
 * downloaded after the SVG, both the step's result). Only an interactive step that is done, and only the last
 * step done, so that nothing a later step took is changed; a reference it holds already (by SHA-256) is not
 * added again. Refused, in words, otherwise.
 */
export function addOutputs(state, stepId, outputs) {
  const out = clone(state);
  const s = out.steps.find((x) => x.id === stepId);
  if (!s) no(`There is no step "${stepId}".`);
  if (s.state !== 'done' || OPERATIONS[s.op].kind !== 'interactive') no(`The step ${titleOf(s)} is not a step of yours that is done, so nothing can be added to what it gave.`);
  if (out.steps.some((x) => x.state === 'done' && out.steps.indexOf(x) > out.steps.indexOf(s))) no(`A later step has been done since the step ${titleOf(s)}: what it gave is not changed now.`);
  const more = checkOutputs(s, Object.fromEntries(Object.keys(OPERATIONS[s.op].gives).map((k) => [k, outputs?.[k] ?? s.outputs[k]])));
  for (const [k, refs] of Object.entries(more)) {
    const have = s.outputs[k] || [];
    s.outputs[k] = [...have, ...refs.filter((r) => !have.some((h) => h.sha256 === r.sha256))];
  }
  return out;
}

/** The running step waits for the user (a permission not yet given), saying for what. */
export function waiting(state, stepId, why) {
  const out = clone(state);
  const s = current(out, stepId, ['running'], 'made to wait');
  if (typeof why !== 'string' || !why.trim()) no(`The step ${titleOf(s)} cannot wait without saying for what.`);
  s.state = 'waiting'; s.why = why; out.status = 'waiting';
  return out;
}

/** An automatic step that was waiting (for a permission) runs again. */
export function resume(state, stepId) {
  const out = clone(state);
  const s = current(out, stepId, ['waiting'], 'resumed');
  if (OPERATIONS[s.op].kind === 'interactive') no(`The step ${titleOf(s)} is done by you, not run: it is finished when its result is given.`);
  delete s.why;
  s.state = 'running'; out.status = 'running';
  return out;
}

/**
 * A data problem: the step found something in the data to put right. `problem` is { words, errors? }:
 * what to put right, in a line or two, and how many errors the report counts. The report itself is
 * not kept in the state. Which step to run again is said: this one.
 */
export function stop(state, stepId, problem) {
  const out = clone(state);
  const s = current(out, stepId, ['running'], 'stopped for a problem in the data');
  if (!problem || typeof problem.words !== 'string' || !problem.words.trim()) no(`The step ${titleOf(s)} cannot stop without saying what to put right.`);
  s.state = 'stopped';
  s.problem = { words: problem.words, ...(Number.isSafeInteger(problem.errors) ? { errors: problem.errors } : {}), rerun: s.id };
  out.current = null; out.status = 'stopped';
  return out;
}

/**
 * An execution failure: a fault in the tools, not in the data. The workflow is kept, to try again.
 * What the step had done before it failed (`partial`, references of the types it gives: a lookup's
 * answers received before the service refused) is kept as cancel() keeps it, only if its operation
 * keeps partial results, so that the step done again begins from it.
 */
export function fail(state, stepId, error, partial) {
  const out = clone(state);
  const s = current(out, stepId, ['running', 'waiting'], 'failed');
  s.state = 'failed';
  s.error = String(error && (error.message || error) || 'The step failed.').split('\n')[0];
  delete s.why;
  if (partial && Object.keys(partial).length) {
    if (OPERATIONS[s.op].cancel === 'keeps-partial') s.partial = checkOutputs(s, partial);
    else s.discarded = Object.values(partial).flat().filter(isRef).map((r) => r.name);
  }
  out.current = null; out.status = 'failed';
  return out;
}

/**
 * The user stops the step that is running or waiting. What it had done (`partial`, references of the
 * types it gives) is kept only if its operation keeps partial results; otherwise their names are
 * listed in `discarded`, for the page to remove, as a stopped conversion's half-written file is.
 */
export function cancel(state, stepId, partial) {
  const out = clone(state);
  const s = current(out, stepId, ['running', 'waiting'], 'cancelled');
  const op = OPERATIONS[s.op];
  delete s.why;
  s.state = 'cancelled';
  if (partial && Object.keys(partial).length) {
    if (op.cancel === 'keeps-partial') s.partial = checkOutputs(s, partial);
    else s.discarded = Object.values(partial).flat().filter(isRef).map((r) => r.name);
  }
  out.current = null; out.status = 'cancelled';
  return out;
}

/** The engine's own counts for the step under way ({ reviewed: 124, total: 310 }); never a percentage it did not measure. */
export function progress(state, stepId, counts) {
  const out = clone(state);
  const s = current(out, stepId, ['running', 'waiting'], 'given progress');
  if (!counts || !Object.values(counts).every(Number.isSafeInteger)) no(`Progress is counted in whole numbers the tools measured.`);
  s.progress = { ...counts };
  return out;
}

/**
 * Do a step again: it, and every step that took its outputs (and so on, down), go back to pending,
 * as WHG resets the levels below a changed parent; so does a step that stopped, failed or was
 * cancelled, which has to be done again in any case. What a cancelled or failed step kept is kept for
 * the step to begin from only when that step is the one done again: below it, it was made from what
 * is now reset. Not while a step is running, nor while another is waiting.
 */
export function invalidate(state, stepId) {
  const out = clone(state);
  const s = stepOf(out, stepId);
  if (s.state === 'pending' || s.state === 'skipped') no(`The step ${titleOf(s)} is ${s.state}: there is nothing to do again.`);
  const cur = out.current ? stepOf(out, out.current) : null;
  if (cur && (cur.state === 'running' || cur.id !== stepId)) no(`The step ${titleOf(s)} cannot be done again while ${titleOf(cur)} is ${cur.state}.`);
  const reset = new Set([stepId]);
  const cascade = () => { for (const x of out.steps) {
    if (['stopped', 'failed', 'cancelled'].includes(x.state)) reset.add(x.id);
    if (Object.values(x.from).some((ref) => alternatives(ref).some((a) => reset.has(a.split('.')[0])))) reset.add(x.id);
  } };
  cascade();
  // Done again, the step that files chosen late are chosen at (the first that takes them) takes the other
  // steps that take them with it, so that they may be forgotten and others chosen (forget(), supply()),
  // and no step stays done with the files they replace.
  const late = Object.keys(out.late || {}).filter((k) => reset.has(takers(out, k)[0]?.id));
  if (late.length) { for (const k of late) for (const x of takers(out, k)) reset.add(x.id); cascade(); }
  for (const x of out.steps) {
    if (!reset.has(x.id) || x.state === 'skipped') continue;
    const partial = x.id === stepId && (x.state === 'cancelled' || x.state === 'failed') ? x.partial : undefined;
    clean(x); delete x.outputs;
    if (partial) x.partial = partial;
    x.state = 'pending';
  }
  out.current = null; out.status = 'idle';
  return out;
}

/** The state as text, to keep or to download. */
export const serialise = (state) => JSON.stringify(state);

/** A state from text, refused in words if it is not one. */
export function deserialise(text) {
  let s;
  try { s = JSON.parse(text); } catch { no('This is not a workflow record: it is not JSON.'); }
  if (!s || s.methodos !== FORMAT) no(`This is not a workflow record of a version these tools read (${FORMAT}).`);
  if (!STATUSES.includes(s.status) || !Array.isArray(s.steps) || !s.recipe || typeof s.recipe.digest !== 'string') no('This workflow record is damaged: it has no status, steps or recipe.');
  const refsOk = (refs) => Array.isArray(refs) && refs.every(isRef);
  for (const x of s.steps) {
    if (!x || !STEP_STATES.includes(x.state) || !OPERATIONS[x.op] || !x.from || typeof x.from !== 'object') no(`This workflow record is damaged: the step "${x?.id}" is not one the tools know.`);
    for (const refs of Object.values({ ...x.outputs, ...x.partial })) if (!refsOk(refs)) no(`This workflow record is damaged: an output of the step "${x.id}" is not a reference to a file.`);
  }
  for (const refs of Object.values(s.files || {})) if (!refsOk(refs)) no('This workflow record is damaged: a file chosen is not a reference to a file.');
  if (s.earlier !== undefined && !refsOk(s.earlier?.work)) no('This workflow record is damaged: the review kept with it is not a reference to a file.');
  if (s.reviewing !== undefined && !/^[0-9a-f]{64}$/.test(s.reviewing)) no('This workflow record is damaged: the review it names is not named by its key.');
  const cur = s.current === null ? null : s.steps.find((x) => x.id === s.current);
  if (s.current !== null && !(cur && ['running', 'waiting'].includes(cur.state))) no('This workflow record is damaged: the step it is at is not running or waiting.');
  return s;
}
