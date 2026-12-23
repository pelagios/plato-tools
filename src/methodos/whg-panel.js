// Methodos on the page: the project kept in the World Historical Gazetteer's Workbench: saved, listed, opened, restored, shared
// and deleted, and the words said of each (page.js puts the parts together; what is done is src/methodos/whg.js).
import { atBoundary } from '../engine/methodos/record.js';
import { ProjectError } from '../engine/methodos/project.js';
import { fmtBytes } from '../engine/words.js';
import { whyWords, shareLink, ENROL, WorkbenchError, WORDS, capWords } from '../engine/workbench.js';
import { stateOf, fromSnapshot } from './whg.js';
import { el, show, q } from './rows.js';
import { label } from '../lib/press.js';

/** The part "In the World Historical Gazetteer" of the tracker's folded project, and the list of your projects there. */
export function mountWhgPanel(ctx) {
  const { tracker, page, whg, projectEl, ownBox, chain } = ctx;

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

  const SHARE_WARNING = 'Anyone with this link can read this workflow as it is kept in WHG: the names in it, your decisions, the reviewer’s name and any files it holds. It always shows your newest save to WHG, not the workflow as it is here now. Stop sharing, and the link opens nothing.';
  const whenWords = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'before' : `on ${d.toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`; };
  const ROLE_WORDS = { owner: 'Yours', editor: 'You can edit it', viewer: 'You can read it' };
  let planned = null;                      // what a save to WHG would leave out, for the workflow as it was measured: { key, words }
  let askedToken = false;                  // WHG refused the token, or none was held: the section's token field is shown
  const shareTokens = new Set();           // the share links' tokens seen in this tab: secrets that a project file refuses (page.secrets)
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
    const st = ctx.viewing ? null : ctx.wf || ctx.changed?.record;
    page.collaborate?.(whgNeeds);
    if (!tracker.hidden && whgTokenBox.parentElement !== whgEl) whgNeeds.after(whgTokenBox);
    whgTokenBox.hidden = !askedToken && !!page.hasToken?.();
    whgSaveB.hidden = !st; whgShareB.hidden = !st;
    whgSaveB.disabled = !!ctx.wf && !atBoundary(ctx.wf);
    if (!st) { whgState.textContent = 'Open a project kept in WHG, or save a workflow there once one is begun.'; whgLeaves.hidden = true; whgUnshareB.hidden = true; return; }
    if (ctx.whgLinkFor !== st.id) {
      ctx.whgLinkFor = st.id; ctx.whgLink = null; whgReset();
      whg.linkFor(st.id).then((l) => { if (ctx.whgLinkFor === st.id) { ctx.whgLink = l; whgShow(); } }).catch(() => {});
    }
    const l = ctx.whgLink?.projectId ? ctx.whgLink : null;
    whgUnshareB.hidden = !l?.shared;
    whgHistoryB.hidden = !l;
    if (!l) whgHistoryBox.hidden = true;
    label(whgShareB, l?.shared ? 'Show the read-only link' : 'Share a read-only link');
    if (!projectEl.open) return;   // what follows is measured only while it is shown
    const review = page.review?.() || null;   // serialised once here, for the digest and the plan
    const now = stateOf(ctx.toSave(), review?.text ?? null);
    whgState.textContent = !l
      ? `Not saved to WHG.${ctx.whgLink?.origin ? ` This is your own copy of “${ctx.whgLink.origin.title || 'a workflow'}”, shared from WHG (version ${ctx.whgLink.origin.version} there), and is not linked to it.` : ''} Saved there, it is kept in your own workbench, as the project file holds it.`
      : `${l.state === now ? `Saved to WHG ${whenWords(l.savedAt)}, as version ${l.version}.` : `Not saved to WHG since ${whenWords(l.savedAt)}: the workflow has changed since (WHG has version ${l.version}).`}${l.shared ? ' Shared: anyone with its link can read it.' : ''}`;
    planLeaves(st, review);
  }
  /** What a save to WHG would leave out now, measured as it would be sent (whg.js fit()), said before saving; once for each state of the workflow. */
  function planLeaves(st, review) {
    if (ctx.wf && !atBoundary(ctx.wf)) return;
    const key = `${st.id}|${st.saved}|${ownBox.checked}|${review?.name || ''}|${review?.text?.length || 0}`;
    if (planned?.key === key) { whgLeaves.textContent = planned.words || ''; whgLeaves.hidden = !planned.words; return; }
    planned = { key, words: null };
    const record = ctx.toSave();
    ctx.projectParts(record).then((parts) => whg.fit(parts, ctx.whgLink?.projectId ? ctx.whgLink : null)).then((f) => {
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
    const record = ctx.toSave();
    if (!record || !whg || ctx.viewing) return;
    if (ctx.wf && !atBoundary(ctx.wf)) { whgSay('A step is running: save to WHG once it has finished.', true); return; }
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
      const parts = await ctx.projectParts(record);
      res = await whg.save({ project: parts, to, review: parts.review?.text ?? null, shared: !!(to && (to.shared || (ctx.whgLink?.projectId === to.projectId && ctx.whgLink.shared))), wait: pause(whgSay) });
    } catch (e) {
      if (e instanceof WorkbenchError && e.kind === 'conflict') {
        whgSay('WHG has a newer save: asking who made it…');
        // Who saved it, and when, if WHG says (a failure here only leaves the names out).
        const who = to ? await whg.savedBy(to.projectId, e.version, pause(whgSay)) : null;
        whgSay(null);
        whgAsk(WORDS.newer(e.version, who?.by ? who.by : '', who?.created ? whenWords(who.created) : ''), [
          ['Open the copy on WHG', async () => {
            let got;
            try { got = { ...fromSnapshot(e.snapshot, to.title || ctx.whgLink?.title || record.name), projectId: to.projectId, version: e.version, shared: !!(to.shared || (ctx.whgLink?.projectId === to.projectId && ctx.whgLink.shared)) }; } catch (x) { whgFailed(x, 'open'); return; }
            ctx.openOrAsk(got.blob, got.name, { whg: got, what: `WHG's copy (version ${e.version})` });
          }],
          ['Save mine as a new WHG project', () => whgSave(record, null)],
        ]);
        return;
      }
      if (e?.kind === 'gone') { ctx.whgLink = await whg.linkFor(record.id); ctx.whgLinkFor = record.id; }
      whgFailed(e, 'save'); ctx.render(false); return;
    }
    ctx.whgLink = res.link; ctx.whgLinkFor = record.id; askedToken = false;
    const left = res.tooLarge.map((r) => r.name), one = left.length === 1;
    whgSay(`Saved to WHG${res.created ? ', as a new project in your workbench' : ''} (version ${res.link.version}, ${fmtBytes(res.size)}).${left.length ? ` Not in it, as too large for WHG: ${left.join(', ')}; whoever opens it chooses ${one ? 'it' : 'them'} again where a step needs ${one ? 'it' : 'them'}.` : ''}`);
    ctx.render(false);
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
      if (ctx.viewing) { ctx.viewing = null; ctx.render(false); }
      ctx.openOrAsk(got.blob, got.name, { whg: got, what: `“${p.title}” from WHG` });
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
      const st = ctx.wf || ctx.changed?.record;
      if (st && ctx.whgLink?.projectId === p.id) { await whg.forget(st.id); ctx.whgLink = await whg.linkFor(st.id); }
      li.remove();
      listSay(`Deleted “${p.title}” from WHG.`);
      if (!listUl.children.length) listSay(`Deleted “${p.title}” from WHG. You have no other PLATO tools projects there.`);
      document.getElementById('whg-projects-close').focus();
      ctx.render(false);
    }));
  }
  whgOpenB.addEventListener('click', openFromWhg);
  document.getElementById('whg-open-banner')?.addEventListener('click', openFromWhg);
  document.getElementById('whg-projects-close').addEventListener('click', () => { listBox.hidden = true; listSay(null); (tracker.hidden ? ctx.backTo() : whgOpenB.focus()); });

  // "History": the saves of the project in WHG, who saved each and when; "Restore this version" saves one as
  // a new version on top of the newest (never over it), and opens it here in the workflow's place, asked first.
  whgHistoryB.addEventListener('click', () => chain(async () => {
    const st = ctx.wf || ctx.changed?.record;
    const l = st && ctx.whgLinkFor === st.id && ctx.whgLink?.projectId ? ctx.whgLink : null;
    if (!l || !whg) return;
    if (!whgHistoryBox.hidden) { whgHistoryBox.hidden = true; return; }
    whgSay('Asking WHG for the history of this project…');
    let list;
    try { list = await whg.history(l.projectId, pause(whgSay), st.id); } catch (e) { ctx.whgLink = await whg.linkFor(st.id); whgFailed(e, 'history'); ctx.render(false); return; }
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
      if (e?.kind === 'gone') ctx.whgLink = await whg.linkFor(st.id);
      whgFailed(e, 'restore'); ctx.render(false); return;
    }
    whgHistoryBox.hidden = true;
    whgSay(`Version ${v.version} is restored in WHG as version ${got.version}.`);
    ctx.openOrAsk(got.blob, got.name, { whg: got, what: `version ${v.version}, restored in WHG as version ${got.version}` });
  }
  // "Share a read-only link": the project as last saved to WHG, readable by anyone with the link.
  whgShareB.addEventListener('click', () => chain(async () => {
    const st = ctx.wf || ctx.changed?.record;
    if (!st || !whg) return;
    whgSay('Asking WHG for a read-only link…');
    let token;
    try { token = await whg.share(st.id, pause(whgSay)); } catch (e) { ctx.whgLink = await whg.linkFor(st.id); whgFailed(e, 'share'); ctx.render(false); return; }
    shareTokens.add(token);
    ctx.whgLink = await whg.linkFor(st.id);
    const url = q(whgLinkEl, '#whg-link-url');
    url.value = shareLink(page.shareBase?.() || location.href, token);
    q(whgLinkEl, '#whg-link-words').textContent = SHARE_WARNING;
    whgLinkEl.hidden = false; whgSay(null);
    ctx.render(false);
    url.focus(); url.select();
  }));
  q(whgLinkEl, '#whg-copy').addEventListener('click', () => {
    const url = q(whgLinkEl, '#whg-link-url');
    const done = () => whgSay('The link is copied.');
    const by = () => { url.focus(); url.select(); whgSay('Copy it from the box: it is selected.'); };
    try { navigator.clipboard.writeText(url.value).then(done, by); } catch { by(); }
  });
  whgUnshareB.addEventListener('click', () => chain(async () => {
    const st = ctx.wf || ctx.changed?.record;
    if (!st || !whg) return;
    try { await whg.unshare(st.id, pause(whgSay)); } catch (e) { whgFailed(e, 'share'); return; }
    ctx.whgLink = await whg.linkFor(st.id);
    whgLinkEl.hidden = true; q(whgLinkEl, '#whg-link-url').value = '';
    whgSay('Sharing stopped: its link opens nothing now. Sharing it again makes a new link.');
    ctx.render(false); whgShareB.focus();
  }));
  // The token given (or forgotten) in the section's field, or anywhere: the field is drawn again.
  const tokenGiven = () => { if (page.hasToken?.()) askedToken = false; ctx.projectShow(); };

  Object.assign(ctx, { shareTokens, pause, whgReset, whgShow, openFromWhg, tokenGiven });
}
