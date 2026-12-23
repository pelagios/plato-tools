// Methodos on the page: what of the tracker is in the centre of the page: something asked, the step's own buttons, and which
// of them is the one to press (page.js puts the parts together).
import { el, q } from './rows.js';

/** The centre: the question asked there, and the step's buttons under its title. */
export function mountCentre(ctx) {
  const { tracker, page, tMsg, endEl, doneB, pickB, downloadB, choraB, useB, reopenB, restartB, reviewB, compareB, runB, onB,
    chain, asIsB, locEl, locGoB, locSkipB, locAgainB, locUndoB, leaveB, keptEl } = ctx;

  // ---- Something asked, in the centre, in place of the step's buttons until it is answered ---------------------
  const questEl = el('div', { id: 'methodos-asked', className: 'flow-asked', role: 'group', hidden: true });
  questEl.setAttribute('aria-labelledby', 'methodos-asked-h');
  function ask(q) { ctx.quest = q; ctx.closeStrip(); ctx.render(false); questEl.querySelector('button')?.focus({ preventScroll: true }); questEl.scrollIntoView({ block: 'nearest', behavior: 'auto' }); }
  questEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'), now = ctx.quest || shownQuest;
    const a = b && now?.acts.find((x) => x.act === b.dataset.act);
    if (!a) return;
    ctx.quest = null;
    chain(async () => { await a.run?.(); ctx.render(false); });
  });
  let shownQuest = null;
  function drawQuest() {
    const now = shownQuest = ctx.quest;
    questEl.hidden = !now;
    if (now) document.body.dataset.asked = now.kind; else delete document.body.dataset.asked;
    if (!now) { delete questEl.dataset.kind; questEl.replaceChildren(); return; }
    const key = JSON.stringify([now.kind, now.head, now.text, now.acts.map((a) => a.words)]);
    if (questEl.dataset.kind === now.kind && questEl.dataset.key === key) return;   // as it is: the focus stays
    questEl.dataset.kind = now.kind; questEl.dataset.key = key;
    questEl.replaceChildren(el('h3', { id: 'methodos-asked-h', textContent: now.head }), el('p', { textContent: now.text }),
      el('p', { className: 'methodos-buttons' }, ...now.acts.flatMap((a) => { const b = el('button', { type: 'button', className: a.primary ? 'primary' : '', textContent: a.words }); b.dataset.act = a.act; return [b, ' ']; })));
  }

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
  const own = document.getElementById('step-own');   // the step's own controls, put there by the host (src/app.js, stepParts)
  function centre(on) {
    if (!head || on === ctx.centred) return;
    ctx.centred = on;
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
    if (!ctx.centred) return;
    const lead = [questEl.querySelector('button.primary'), pickB, useB, compareB, runB, onB, reviewB, downloadB, locGoB, locSkipB, ...['columns-own', 'columns-number', 'lookup-allow', 'regions-start', 'regions-go', 'lookup-resume', 'lookup-send', 'convert', 'publish'].map((id) => document.getElementById(id)).filter((b) => own?.contains(b)), choraB, doneB, reopenB, restartB].filter(Boolean);
    const shown = (b) => !b.hidden && !b.closest('[hidden]') && !(b === choraB && onMapNow());
    // Where the step's own button is in a panel below the title (the regions being settled), none of these is marked.
    const first = page.panelLeads?.() ? null : lead.find(shown);
    for (const b of lead) if (b.closest('#methodos-asked') === null) b.classList.toggle('primary', b === first);
  }
  function stepButtons() {
    if (ctx.centred) { hereEl.hidden = !IN_HERE.some((b) => !b.hidden) || !questEl.hidden; if (own) own.classList.toggle('asked', !questEl.hidden); onePrimary(); return; }
    const focused = hereEl.contains(document.activeElement) ? document.activeElement.dataset.presses : null;
    const now = tracker.hidden ? [] : [pickB, useB, compareB, downloadB, reviewB, locGoB, locSkipB, locAgainB, locUndoB, asIsB, doneB].filter((b) => !b.hidden);
    hereEl.replaceChildren(...now.flatMap((b) => { const c = el('button', { type: 'button', className: b.className, textContent: b.textContent }); c.dataset.presses = b.id; return [c, ' ']; }));
    hereEl.hidden = !now.length;
    if (head && head.lastElementChild !== hereEl) head.append(hereEl);   // after the step's words, which the host puts there
    if (focused) hereEl.querySelector(`[data-presses="${CSS.escape(focused)}"]`)?.focus();
  }

  Object.assign(ctx, { questEl, ask, drawQuest, footEl, discardEl, centre, onMapNow, onePrimary, stepButtons });
}
