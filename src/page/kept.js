// The file kept from last time, offered as the page opens; and what goes when "Keep my working data" is turned off.
import { keptFileStore, keptLine, sameAbout, onChange as keptChanged } from '../lib/kept-file.js';
import { forgetUnlessKept as georefForgetUnlessKept } from '../lib/georef-kept.js';
import * as permissions from '../lib/permissions.js';
import { $, state } from './shared.js';
import { whenReady } from './run.js';
import { choose, files } from './files.js';
import { georef, georefLoading } from './georef-panel.js';
import { methodos } from './methodos-host.js';
import { progressKeepChanged } from './review-kept.js';

// ---- The kept file (src/lib/kept-file.js; Stephen, 12 October 2026) --------------------------------
// While "Keep my working data" is on, the latest file (or files) the user chose here, dropped, picked or
// pasted (or saved in Chora), is kept in this browser until they forget it, clear the workflow's files,
// turn the setting off, or choose another. Kept by the user's own choices only (keepChoice), never by a
// file the page or a workflow chose for them; and not while a workflow is followed, which keeps its own
// copy and hands it here when it is let go (letGo), so that there is one copy at a time. On a new visit
// or a reload it is offered, above the drop zone ("Kept from last time: … Use it / Forget it"), never
// chosen silently.
export const kept = keptFileStore({ keep: () => permissions.keepWorkingData() });
let shownOffer = null;   // the kept file as the offer shows it
/** Show the kept file's line: `what` is { offer: about } (the offer), { said: words } (a warning), or null (hidden). */
export function keptOffer(what) {
  const p = $('kept-file');
  p.hidden = !what;
  p.classList.toggle('warn', !!what?.said);
  p.querySelector('.kept-what').textContent = what?.offer ? `Kept from last time: ${keptLine(what.offer)}.` : what?.said || '';
  for (const b of p.querySelectorAll('button')) b.hidden = !what?.offer;
  shownOffer = what?.offer || null;
  state.keptOffer = what?.offer ? what.offer.files.map((f) => f.name) : null;
}
let latestChoice = 0;
/**
 * The user chose `list` (dropped, picked, pasted, or "Use it"): kept in place of what was, where working
 * data is kept; a file that cannot be kept is said. While a workflow is followed, nothing is written here
 * (the workflow keeps its own copy) and an earlier choice goes, as it is no longer the latest; `force`
 * is the workflow handing its file over when it is let go. A result for a choice no longer the latest
 * is not said. The promise settles with the result.
 */
export async function keepChoice(list, { force = false } = {}) {
  list = [...list];
  if (!list.length || !permissions.keepWorkingData()) return null;
  const mine = ++latestChoice;
  // In a workflow: an earlier choice goes; but the kept file itself, chosen again ("Use it"), is not
  // taken from under the workflow while it reads it (both copies stay, until either is let go).
  if (!force && methodos.following()) { if (!list.every((f) => kept.isKept(f))) await kept.forget(); return 'workflow'; }
  const r = await kept.keep(list);
  if (mine !== latestChoice) return r;
  state.kept = r;
  if (r === 'short' || r === 'failed') keptOffer({ said: `${list.map((f) => f.name).join(', ')} could not be kept in this browser (${r === 'short' ? 'it has not room enough' : 'it would not keep it'}): after a reload, choose ${list.length === 1 ? 'it' : 'them'} again.` });
  else if (r === 'kept' && $('kept-file').classList.contains('warn')) keptOffer(null);
  return r;
}
/** As the page starts: the kept file offered, unless a workflow taken up chooses its own file, or a file is chosen meanwhile. */
export async function keptAtStart() {
  if (!permissions.keepWorkingData()) { kept.forget(); return; }   // nothing is kept (a keep left in flight goes too), and nothing offered
  if (await whenReady === false) return;
  await methodos.takenUp();                     // a workflow taken up chooses its own file first
  if (files.length) return;
  const about = await kept.about();
  if (!about || files.length || !permissions.keepWorkingData()) return;
  keptOffer({ offer: about });
}
export function wireKept() {
  $('kept-use').onclick = async () => {
    const list = await kept.files();
    // Another tab changed it since the offer was drawn: the offer is drawn again, and nothing is chosen.
    if (!list || !sameAbout(list.about, shownOffer)) { keptOffer(list ? { offer: list.about } : null); return; }
    const dt = new DataTransfer(); for (const f of list) dt.items.add(f); $('picker').files = dt.files;
    choose(list); keepChoice(list);   // as if just dropped
  };
  $('kept-forget').onclick = async () => {
    await kept.forget();
    $('files-h').focus({ preventScroll: true });
  };
  // Forgotten or replaced, here (the Permissions panel) or in another tab: the offer is drawn again as it stands.
  keptChanged(() => { if (!$('kept-file').hidden && !$('kept-file').classList.contains('warn')) kept.about().then((a) => { if (!files.length) keptOffer(a ? { offer: a } : null); }); });
}
/** What follows a change of permission, "Keep my working data" among them. */
export function wireWorkingData() {
  // "Keep working data" turned off in the Permissions panel: Methodos's records go at once, not at its next save.
  let keptBefore = permissions.keepWorkingData();
  permissions.onChange(() => { const now = permissions.keepWorkingData(); if (now !== keptBefore) { keptBefore = now; methodos.keepChanged(now); progressKeepChanged(); if (!now) { kept.forget(); keptOffer(null); if (!georef && !georefLoading) georefForgetUnlessKept({ keeping: false }); } } });   // (the tool, once loaded, sees to its own: src/georef/app.js)
  // A permission decided, here or in the panel: the workflow's question about the World Historical Gazetteer follows it.
  permissions.onChange(() => methodos?.permissionsChanged());
}
