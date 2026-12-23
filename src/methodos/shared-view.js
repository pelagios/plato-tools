// Methodos on the page: a workflow shared from the World Historical Gazetteer by a link, shown read-only (page.js puts the parts together).
import { readProject, blobSource } from '../engine/methodos/project.js';
import { whyWords, WorkbenchError } from '../engine/workbench.js';
import { el, show, q } from './rows.js';

/** The shared workflow, in place of this browser's own until it is copied or closed. */
export function mountSharedView(ctx) {
  const { tracker, projectSaid, whg, chain, say, takenUp, sharedEl, shareTokens } = ctx;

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
      if (ctx.viewing) { ctx.viewing = null; ctx.render(false); }   // another link: the one shown before is closed, whatever this one opens
      ctx.tell('Reading the shared workflow from WHG…');
      let got;
      try { got = await whg.shared(token, ctx.pause((w) => ctx.tell(w))); } catch (e) {
        ctx.tell(whyWords(e, 'shared'), true);
        // WHG not reached, or not answering as it should, for now: the host offers to try again.
        return { ok: false, retry: e instanceof WorkbenchError && ['network', 'permission', 'server', 'rate', 'bad-answer'].includes(e.kind) };
      }
      let read;
      try { read = await readProject(blobSource(got.blob), { name: got.name }); } catch (e) { ctx.tell(`The shared workflow was not opened. ${e.message || e}`, true); return { ok: false, retry: false }; }
      ctx.viewing = { read, blob: got.blob, name: got.name, title: got.title, version: got.version };
      if (projectSaid) { projectSaid.hidden = true; projectSaid.textContent = ''; }
      say(null); ctx.render(true);
      q(sharedEl, '#methodos-shared-copy').focus();
      return { ok: true };
    });
    return takenUp.then(go, go);
  }
  q(sharedEl, '#methodos-shared-copy').addEventListener('click', () => {
    const v = ctx.viewing;
    if (!v) return;
    ctx.viewing = null; ctx.render(false);
    ctx.openOrAsk(v.blob, v.name, { copy: { version: v.version, title: v.title }, what: `your own copy of “${v.title || v.read.record.name}”` });
  });
  q(sharedEl, '#methodos-shared-download').addEventListener('click', () => {
    if (!ctx.viewing) return;
    const a = el('a', { href: URL.createObjectURL(ctx.viewing.blob), download: ctx.viewing.name, rel: 'noopener' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  });
  q(sharedEl, '#methodos-shared-close').addEventListener('click', () => { ctx.viewing = null; say(null); ctx.render(false); if (tracker.hidden) ctx.backTo(); else show(q(tracker, 'h2')); });

  Object.assign(ctx, { viewShared });
}
