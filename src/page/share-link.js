// A workflow shared by a link through WHG: opened from the address, once the page may ask WHG for it.
import * as permissions from '../lib/permissions.js';
import { sharedToken, isId } from '../engine/workbench.js';
import { $ } from './shared.js';
import { methodos } from './methodos-host.js';

// ---- A share link (#whg-shared=<token>; src/methodos/page.js viewShared) ------------------------------
// The token is a capability: whoever has it reads the project. It is taken out of the address at once
// (replaceState: in no later entry of the history, and not in a bookmark or a link copied from this page),
// never logged, and held in sessionStorage only across the reload the permission may need (the page's
// policy is written at load), then cleared. WHG is asked with no token of the user's.
const SHARED_HELD = 'plato-tools.whg-shared';
export let sharedHeld = null;
// A link whose read failed for now (WHG not reached): held in this tab's memory only, for "Try again". It is no
// longer in the address, so a reload loses it, and the page says to paste it again.
export let sharedRetry = null;
/** The share token in the address, which is removed from it; null when there is none. */
export function sharedFromAddress() {
  const t = sharedToken(location.hash);
  if (/whg-shared=/.test(location.hash)) { try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* kept as it was */ } }
  return t;
}
/** Read the shared workflow once the page may ask WHG; until then, say what it is, and ask for the permission. */
export function openShared(t) {
  if (t) sharedHeld = t;
  if (!sharedHeld) return;
  if (permissions.allowed('collaborate', 'whg')) {
    const go = sharedHeld;
    sharedHeld = null;
    try { sessionStorage.removeItem(SHARED_HELD); } catch { /* none kept */ }
    $('whg-shared-ask').hidden = true; $('whg-shared-retry').hidden = true; permissions.unneed($('whg-shared-needs'));
    sharedRetry = null;
    methodos.viewShared(go).then((r) => {
      if (!r?.retry) return;
      sharedRetry = go;
      $('whg-shared-ask-words').textContent = 'The workflow shared with you could not be read from WHG just now. Try again; the link is no longer in the address, so if you reload this page, paste the link again.';
      $('whg-shared-retry').hidden = false; $('whg-shared-ask').hidden = false;
    });
    return;
  }
  const st = permissions.needs($('whg-shared-needs'), 'collaborate', 'whg');
  // Held across the reload the permission may need; never once it is set to Never, which no reload changes.
  try { if (st === 'never') sessionStorage.removeItem(SHARED_HELD); else sessionStorage.setItem(SHARED_HELD, sharedHeld); } catch { /* for this load only */ }
  $('whg-shared-retry').hidden = true;
  $('whg-shared-ask-words').textContent = `This address opens a workflow someone shared with you through the World Historical Gazetteer, to read. To read it, this page asks WHG for it, which needs your permission: nothing of yours is sent, not even your token.${st === 'never' ? ' The World Historical Gazetteer Workbench is set to Never in Permissions: change it there to read it.' : ''}`;
  $('whg-shared-ask').hidden = false;
}
/** The share link's buttons; and the link in the address, or held over a reload, opened. */
export function wireShareLink() {
  $('whg-shared-retry').onclick = () => { const t = sharedRetry; sharedRetry = null; openShared(t); };
  $('whg-shared-not-now').onclick = () => {
    sharedHeld = null; sharedRetry = null;
    try { sessionStorage.removeItem(SHARED_HELD); } catch { /* none kept */ }
    $('whg-shared-ask').hidden = true; permissions.unneed($('whg-shared-needs'));
  };
  {
    let held = null;
    try { held = sessionStorage.getItem(SHARED_HELD); } catch { held = null; }
    openShared(sharedFromAddress() || (isId(held) ? held : null));
  }
  // Allowed: read now; set to Never: let go of the copy held for the reload, and say so.
  permissions.onChange(() => { if (sharedHeld) openShared(); });
}
