// Methodos on the page: the card that asks for the World Historical Gazetteer (page.js puts the parts together; what is asked,
// and when, is src/methodos/whg-ask.js).
import { label } from '../lib/press.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import { whgAsk as whgUpFront, WHG_ASK } from './whg-ask.js';

/** The card (index.html, #whg-ask): drawn as the tracker is, and its two buttons. */
export function mountWhgCard(ctx) {
  const { page, outs, recipeOf } = ctx;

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
    const plainOne = !!(ctx.wf ? recipeOf(ctx.wf) : ctx.pending && RECIPES[ctx.pending.key])?.plain;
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
    label(askEl.querySelector('#whg-ask-yes'), w.yes);
    const lb = askEl.querySelector('#whg-ask-later'); lb.hidden = !w.later; label(lb, w.later || '');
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

  Object.assign(ctx, { redrawWhgAsk, drawWhgAsk });
}
