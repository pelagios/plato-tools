// Methodos on the page: the interview, its questions and the workflow they lead to, and what begins one: "Follow", the
// opening's Start, and the offer made of a table chosen first (page.js puts the parts together; the rules are in
// src/engine/methodos/interview.js).
import { HAVE, WANT, choose, questionsFor, answersFor, answered, plan, feedbackUrl, baseAsked, baseAnswer, baseWhy } from '../engine/methodos/interview.js';
import { RECIPES } from '../engine/methodos/recipes/index.js';
import * as runner from '../engine/methodos/runner.js';
import { keptBy } from './seams.js';
import { lower } from './layout.js';
import { MODEL, mapOffer, PLAIN_ASKS, PLAIN_BASE, notIncluded } from '../engine/plain-steps.js';
import { GEOREF_STEPS, TOOL_LINKS, WHG_STEPS, WHG_SITE, EXAMPLES, runs } from './steps.js';
import { cannotItems, reduceMotion, el, show, stepList, q } from './rows.js';
import { label } from '../lib/press.js';

/** The interview: its questions, its verdict, and the starting of a workflow (its state from then on is the tracker's). */
export function mountInterview(ctx) {
  const { banner, interview, store, tools, page, outs, say, fileKey, keep } = ctx;

  const have = q(interview, '#mq-have'), want = q(interview, '#mq-want'), more = q(interview, '#mq-more');
  const verdict = q(interview, '#methodos-verdict'), planEl = q(interview, '#methodos-plan');
  const startB = q(interview, '#methodos-start'), gridB = q(interview, '#methodos-grid'), heading = q(interview, 'h2');
  const yesNo = {};
  let choice = null;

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
    label(startB, `${plainChoice() ? 'Start' : 'Follow'} “${p.title}”`); startB.hidden = false;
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
    const was = ctx.pending?.id;
    if (was) await store.dropPending(was);
    if (ctx.wf || ctx.changed) { await ctx.handOver(ctx.wf || ctx.changed.record); await outs.drop(keptBy(ctx.wf || ctx.changed.record)); await store.remove((ctx.wf || ctx.changed.record).id); }
    ctx.pending = { key: recipe.key, answers: answersFor(choice, yesNo, texts), id: `${recipe.key}-${Date.now().toString(36)}`, steps: p.steps.length };
    ctx.wf = null; ctx.wfScope = null; ctx.changed = null; ctx.note = null; ctx.active = null;
    // A workflow that begins from no file of the user's (Trace a historical map, whose dataset is made at its first
    // step) starts at once (Stephen, 14 October 2026): there is no file to wait for.
    if (!fileKey(recipe)) {
      ctx.wf = { ...runner.start(recipe, ctx.pending.answers, {}), id: ctx.pending.id };
      ctx.pending = null;
      say(GEOREF_STEPS.has(recipe.steps[0].op) ? 'Begun: the map image is chosen in the tool, so no file is chosen first.' : 'Begun: its first step makes the dataset, so no file is chosen first.');
      await keep(); close(false); ctx.render(true);
      return;
    }
    // Kept at once, before any file (Stephen, 4 October 2026): shown as not started, and discarded in one click.
    await store.savePending(ctx.pending);
    close(false);
    ctx.render(true);
    // A file already chosen in step 1 begins the workflow at once.
    const files = page.files();
    if (files.length) ctx.chosen(files);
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
  for (const id of ['methodos-quick-banner', 'methodos-quick-interview']) document.getElementById(id)?.addEventListener('click', quickStart);
  /** The box a list of names is pasted in (under the drop zone), opened, the focus in it. */
  function openPaste() {
    const box = document.getElementById('paste');
    if (box) { box.open = true; box.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); box.querySelector('textarea')?.focus({ preventScroll: true }); }
  }
  q(door, '#methodos-quick-paste')?.addEventListener('click', async () => { await quickStart(); if (ctx.pending) openPaste(); });
  /** A table of places chosen with nothing followed: offered to Map your data, before every tool's own actions; the opening's card is then put away. */
  function offerMap() {
    const free = !banner.hidden && !ctx.viewing, chosenNow = !!page.files?.().length;
    // A tool chosen by its card is what the visitor came for: the opening's card is put away, and the banner has the way to it.
    const other = !!page.toolChosen?.(), hides = !free || chosenNow || other;
    if (door && hides && !door.hidden && door.contains(document.activeElement)) document.getElementById('files-h')?.focus({ preventScroll: true });
    if (door) door.hidden = hides;
    const again = q(banner, '#banner-door'); if (again) again.hidden = !free || chosenNow || !other;
    if (!offerEl) return;
    const was = offerEl.hidden;
    offerEl.hidden = !free || !chosenNow || page.table?.() !== 'table' || page.hasNames?.() === false;
    if (offerEl.hidden) return;
    const w = mapOffer(page.placesCounted?.() ?? null);
    offerEl.querySelector('strong').textContent = w.head; offerEl.querySelector('span').textContent = w.text; offerEl.querySelector('button').textContent = w.button;
    if (was) offerEl.scrollIntoView({ block: 'center', behavior: 'auto' });   // (step 2 was being brought into view as the file was recognised: that is stopped here, at the offer)
  }

  const bannerNow = () => { banner.hidden = !interview.hidden || !!ctx.wf || !!ctx.pending || !!ctx.changed; offerMap(); };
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

  Object.assign(ctx, { baseChanged, quickStart, offerMap, bannerNow, backTo, open });
}
