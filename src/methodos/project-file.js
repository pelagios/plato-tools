// Methodos on the page: the workflow saved as a project file, and one opened (page.js puts the parts together; the file itself is
// src/engine/methodos/project.js).
import { RECIPES } from '../engine/methodos/recipes/index.js';
import { atBoundary, reconcile, recordOf } from '../engine/methodos/record.js';
import { writeProject, readProject, projectName, ProjectError, blobSource, newerWords } from '../engine/methodos/project.js';
import { fmtBytes } from '../engine/words.js';
import { stepAt, startFiles, keptBy, distinct, projectWords } from './seams.js';
import { PLAIN_MAP } from '../engine/plain.js';
import { show, q } from './rows.js';

/** "Save the project", "Open a project", and the question asked before one takes the place of the workflow open. */
export function mountProjectFile(ctx) {
  const { tracker, store, page, build, projectFile, projectSaid, whg, projectEl, projectWhat, ownBox, ownWords, saveP, openP,
    replaceEl, replaceWords, openBanner, strip, outs, chain, say, recipeOf, names } = ctx;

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
    if (!tracker.hidden) { say(words, warn); ctx.render(false); return; }
    if (!projectSaid) return;
    projectSaid.textContent = words; projectSaid.hidden = !words; projectSaid.classList.toggle('warn', warn);
  }
  /** The workflow as a record to save: the runner's state with the page's Scope, as keep() writes it; or a record the version rule would not carry on. */
  const toSave = () => {
    if (ctx.wf) { const st = { ...ctx.wf }; delete st.scope; return recordOf(ctx.wfScope ? { ...st, scope: ctx.wfScope } : st, { name: ctx.wf.name || ctx.chosenRefs?.[0]?.name }); }
    return ctx.changed ? ctx.changed.record : null;
  };
  function projectShow() {
    const st = ctx.wf || ctx.changed?.record;
    if (projectSaid && !tracker.hidden) projectSaid.hidden = true;   // what was said under the banner is the tracker's to say now
    // A workflow chosen before any file has nothing to save yet; a project can be opened in its place.
    q(projectEl, '#methodos-project-save').hidden = !st; saveP.hidden = !st;
    ctx.whgShow();
    if (!st) return;
    const own = startFiles(st);
    ownBox.closest('label').hidden = !own.length;
    ownWords.textContent = own.length ? `Put my own ${own.length === 1 ? 'file' : 'files'} in it (${own.map((r) => `${r.name}, ${fmtBytes(r.size)}`).join('; ')})` : '';
    projectWhat.textContent = projectWords(st, { review: page.review?.()?.name || null, withOwn: ownBox.checked });
    saveP.disabled = !!ctx.wf && !atBoundary(ctx.wf);
  }
  projectEl.addEventListener('toggle', projectShow);
  ownBox.addEventListener('change', projectShow);
  saveP.addEventListener('click', () => {
    const record = toSave();
    if (!record) return;
    if (ctx.wf && !atBoundary(ctx.wf)) { say('A step is running: save the project once it has finished.', true); ctx.render(false); return; }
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
      ctx.render(false);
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
    if (ctx.wf || ctx.pending || ctx.changed) {
      replacing = { blob, name, opts };
      const now = ctx.wf || ctx.changed?.record;
      replaceWords.textContent = `“${now ? now.name || recipeOf(now)?.title : RECIPES[ctx.pending.key].title}” is open. Open ${opts.what || name} in its place? This workflow, and the files this browser keeps for it, are let go: save it as a project first to keep it.`;
      replaceEl.hidden = false; projectEl.open = true;
      ctx.render(false);
      q(replaceEl, '#methodos-replace-no').focus();
      return;
    }
    chain(() => openProject(blob, name, opts));
  }
  q(replaceEl, '#methodos-replace-yes').addEventListener('click', () => { const r = replacing; replacing = null; replaceEl.hidden = true; if (r) chain(() => openProject(r.blob, r.name, r.opts)); });
  q(replaceEl, '#methodos-replace-no').addEventListener('click', () => { replacing = null; replaceEl.hidden = true; say('The project was not opened: this workflow stays as it was.'); ctx.render(false); openP.focus(); });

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
    const old = ctx.wf || ctx.changed?.record || null;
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
    if (old) { await ctx.handOver(old); await outs.drop(keptBy(old).filter((r) => !fresh.has(r.sha256))); if (old.id !== read.record.id) await store.remove(old.id); }
    if (ctx.pending) await store.dropPending(ctx.pending.id);
    fromNewer = read.newer ? read.record.id : null;
    ctx.wf = null; ctx.wfScope = null; ctx.pending = null; ctx.changed = null; ctx.active = null; ctx.note = null; ctx.handle = ctx.handleFile = ctx.keptHandle = null; ctx.asIs = null; ctx.ownMissed = [];
    ctx.chosenRefs = null;
    if (projectSaid) { projectSaid.hidden = true; projectSaid.textContent = ''; }
    const by = read.manifest.tools.version === build?.version ? '' : ` (saved by PLATO tools ${read.manifest.tools.version})`;
    const what = copy ? `Your own copy of “${copy.title || read.record.name}”, shared from WHG (version ${copy.version} there)${by}, every part checked: a new workflow of this browser's, not linked to the one shared.`
      : got ? `Opened “${got.title || read.record.name}” from WHG (version ${got.version})${by}, every part checked.` : `Opened the project ${file.name}${by}, every part checked.`;
    const opened = `${what}${read.newer ? ` ${newerWords(read.manifest)}` : ''}${(read.manifest.left || []).some((x) => x.why === 'too-large') ? ` Left out to fit WHG: ${read.manifest.left.filter((x) => x.why === 'too-large').map((x) => x.name).join(', ')}; choose ${read.manifest.left.filter((x) => x.why === 'too-large').length === 1 ? 'it' : 'them'} again where a step needs ${read.manifest.left.filter((x) => x.why === 'too-large').length === 1 ? 'it' : 'them'}.` : ''}`;
    // What is kept of WHG beside the workflow, once it is open: its link (opened from there), or where a copy came from.
    const linkUp = async () => {
      const st = ctx.wf || ctx.changed?.record;
      if (!whg || !st) return;
      if (got) { ctx.whgLink = await whg.opened(toSave(), got, page.review?.()?.text ?? null); ctx.whgLinkFor = st.id; }
      else if (copy) { ctx.whgLink = { origin: { workflowId: origin, version: copy.version, title: String(copy.title || '').slice(0, 300) } }; ctx.whgLinkFor = st.id; await whg.setLink(st.id, ctx.whgLink); }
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
      ctx.changed = { action: v.action, record: read.record, words: v.words };
      await store.save(read.record);
      say(`${opened}${baseSet} ${v.words}`);
      ctx.render(true); await linkUp(); return;
    }
    const took = await ctx.takeUp(v, read.record, `${opened}${baseSet}${hb}`);
    if (!took) ctx.render(true); else show(strip.offsetParent ? strip : q(tracker, 'h2'));
    // The review open when it was saved is opened again, on the dataset it was made of, as "Resume a review" opens one.
    if (read.review) {
      const subjects = read.review.work.subjects?.files || [];
      const held = subjects.map((r) => outs.held(r)).filter(Boolean);
      await page.openReview?.(new File([read.review.text], read.review.name, { type: 'application/json' }), held.length === subjects.length ? held : []);
      projectShow();
    }
    await linkUp();
  }

  Object.assign(ctx, { tell, toSave, projectShow, projectParts, openOrAsk });
}
