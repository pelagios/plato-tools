// The map-image tool: a map named on Wikimedia Commons as the image (slice 3 of docs/plans/georeference-a-map.md).
// Loaded by the tool's page (src/georef/app.js) as it is mounted, into #georef-commons, beside the place a local
// file is chosen. The pure part, and the rules the requests keep to, are src/engine/georef/commons.js.
//
// What happens, in order, and nothing sooner:
//   1. A file's name, or the address of its page, is typed. It is kept for the tab (sessionStorage,
//      'plato-tools.georef.commons': the words typed, nothing else), so that the reload a permission asks for
//      brings it back. Nothing is asked of any site by typing, or by the reload.
//   2. "Look it up" asks Commons ONE question about that file (permissions.fetch, under 'iiif:commons': no
//      cookies, no redirect followed, GET, and only once the three sites are allowed and in this load's policy).
//      It can be cancelled ("Cancel the question"), and is given up by itself after half a minute. A pause Commons
//      asks for, or that follows a failure, is kept for the tab (sessionStorage, 'plato-tools.georef.commons-pause':
//      when it ends, how many have run together, whether the tool's name could be sent; nothing else), so that a
//      reload does not end it.
//   3. What Commons says of it is shown, as text: its size, its licence, its author. Nothing is downloaded.
//   4. Only "Use this map" (the original; of a TIFF too, which the tool reads itself, src/georef/tiff-read.js) or "Use the lower-resolution copy" fetches the image, once, with its
//      progress shown and a Cancel. The original is checked against the size and the fingerprint (SHA-1) Commons
//      gave for it, and only then kept for the page's life; one that fails the check is dropped, with the answer
//      that described it, so that the next look-up asks Commons afresh.
//   5. The image is handed to the tool as a file is (take), with where it came from: from there on it is kept and
//      worked on exactly as a local file, and its licence is asked once, with what Commons gave offered to confirm.
// Nothing here writes to Commons, and no request carries anything of the person using the tool.
//
// What the checks read is window.__georef.commons: { phase: 'idle' | 'asking' | 'facts' | 'problem' | 'fetching' |
// 'taking', title, problem, wait, file, choice, progress, settled (how many look-ups have ended, however they ended, a cancelled one too),
// requests: { info, downloads, agent } (those handed to the permission's fetch, which may have refused them unsent) }.
import * as permissions from '../lib/permissions.js';
import { GEOREF_WORDS } from '../engine/words.js';
import { PERMISSION, MAX_BYTES, MAX_COPY_BYTES, MAX_TIFF_BYTES, USABLE, parseTitle, choiceOf, sameSize, sourceFor, fileNameFor, apiUserAgent, createCommonsClient, CommonsProblem, sha1Hex } from '../engine/georef/commons.js';
import { MAX_PIXELS } from './image.js';

const W = GEOREF_WORDS.commons;
const TYPED = 'plato-tools.georef.commons';   // sessionStorage: the file name typed, for the tab
const PAUSE = 'plato-tools.georef.commons-pause';   // sessionStorage: the pause Commons asked for, for the tab (the client reads it only as far as it can be true)
const memory = {
  read: () => { try { return JSON.parse(sessionStorage.getItem(PAUSE) || 'null'); } catch { return null; } },
  write: (v) => { try { sessionStorage.setItem(PAUSE, JSON.stringify(v)); } catch { /* storage refused: the pause lasts as long as the page */ } },
};
const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

/**
 * Mount the form in `root`. `host`: { take(file, source) (the tool takes the image; true once it has), state (the
 * tool's, for the checks), version, hasImage() }. Returns { cancel() (a fetch in flight is stopped: another image
 * was chosen), reset() (the map was forgotten: the form is as at first), fetching() }.
 */
export function mountCommons(root, host) {
  const [cat, subj] = PERMISSION;
  const client = createCommonsClient({ agent: apiUserAgent(host.version), memory, fetch: (url, init) => permissions.fetch(url, { cat, subj, ...init }) });
  let phase = 'idle', title = null, file = null, choice = null, problem = null, wait = null, progress = null, flight = null, seq = 0, settled = 0;

  const form = el('form', null, { id: 'georef-commons-form', class: 'georef-commons-form' });
  const input = el('input', null, { id: 'georef-commons-title', maxlength: '600', size: '44', autocomplete: 'off', spellcheck: 'false' });
  const label = el('label', `${W.label} `); label.append(input);
  const find = el('button', W.find, { type: 'submit', id: 'georef-commons-find' });
  const stop = el('button', W.stop, { type: 'button', id: 'georef-commons-stop' }); stop.hidden = true;
  const fields = el('p', null, { class: 'georef-fields' }); fields.append(label, ' ', find, ' ', stop);
  const needs = el('p', null, { id: 'georef-commons-permission' }); needs.hidden = true;
  // The sentence that says it needs the permission is shown only while its line below is (styles.css: once allowed and in force, neither is).
  const note = el('p', `${W.note} `, { class: 'note' }); note.append(el('span', W.noteNeeds, { class: 'georef-commons-needs' }));
  form.append(el('h3', W.or, { id: 'georef-commons-h' }), fields, note, needs);
  const saidEl = el('p', '', { id: 'georef-commons-said', class: 'georef-commons-said', role: 'status', 'aria-live': 'polite' });
  const problemEl = el('p', '', { id: 'georef-commons-problem', class: 'warn', role: 'alert' }); problemEl.hidden = true;
  const facts = el('div', null, { id: 'georef-commons-facts', class: 'georef-commons-facts' }); facts.hidden = true;
  const bar = el('progress', null, { id: 'georef-commons-bar', max: '1', value: '0' });
  const barWords = el('span', '', { id: 'georef-commons-progress-words' });
  const cancelButton = el('button', W.cancel, { type: 'button', id: 'georef-commons-cancel' });
  const fetching = el('p', null, { id: 'georef-commons-progress', class: 'georef-commons-progress' }); fetching.hidden = true; fetching.append(bar, ' ', barWords, ' ', cancelButton);
  root.setAttribute('role', 'group'); root.setAttribute('aria-labelledby', 'georef-commons-h');
  root.replaceChildren(form, saidEl, problemEl, facts, fetching);

  const publish = () => {
    host.state.commons = { phase, title, problem, wait, progress, settled, choice: choice ? { ...choice } : null, requests: client.counts(),
      file: file ? { title: file.title, page: file.page, mime: file.mime, width: file.width, height: file.height, bytes: file.bytes, sha1: file.sha1, licence: file.licence, licenceUrl: file.licenceUrl,
        author: file.author, attribution: file.attribution, flagged: file.flagged, restricted: file.restricted, publicDomain: file.publicDomain, shareAlike: file.shareAlike, copy: file.copy ? { ...file.copy } : null } : null };
  };
  const say = (text) => { saidEl.textContent = text || ''; };
  const refuse = (kind, text) => { problem = kind; problemEl.textContent = text || ''; problemEl.hidden = !text; };
  /** A problem's words: the tool's own, or the permission's (which never hold an address). */
  const wordsOf = (e) => {
    const w = W.problem[e.kind];
    if (e.kind === 'rate' || e.kind === 'wait' || e.kind === 'network' || e.kind === 'timeout') return w(e.wait);
    if (e.kind === 'server') return w(e.status);
    if (e.kind === 'missing') return w(title);
    if (e.kind === 'tooLarge') return w(e.most);
    return typeof w === 'string' ? w : e.message || W.problem.network(e.wait);
  };
  const failed = (e, back) => { phase = back; wait = e.wait ?? null; refuse(e.kind, wordsOf(e)); say(''); draw(); };

  /** What Commons says of the file, each line as text, and what may be fetched of it. */
  function drawFacts() {
    if (!file) { facts.hidden = true; facts.replaceChildren(); return; }
    const out = [el('h3', W.facts.heading(file.title), { id: 'georef-commons-facts-h', tabindex: '-1' })];
    const link = el('a', W.facts.page, { href: file.page, target: '_blank', rel: 'noopener noreferrer', id: 'georef-commons-page' });
    const where = el('p'); where.append(link, ` ${W.facts.pageNote}`); out.push(where);
    out.push(el('p', file.width ? W.facts.size(file) : W.facts.notPicture(file), { id: 'georef-commons-size' }));
    if (file.licence) out.push(el('p', W.facts.licence(file.licence, file.licenceUrl), { id: 'georef-commons-licence' }));
    const flags = [file.flagged === 'missing' ? W.licence.missing : file.flagged === 'restricted' ? W.licence.restricted(file.licence, file.restricted) : file.flagged === 'unknown' ? W.licence.unknown(file.licence) : null,
      file.publicDomain ? W.licence.publicDomain : null, file.shareAlike ? W.licence.shareAlike(file.licence) : null,
      !file.publicDomain && !file.flagged && file.attributionRequired !== false ? W.licence.attribution : null].filter(Boolean);
    for (const f of flags) out.push(el('p', f, { class: file.flagged ? 'warn georef-commons-flag' : 'note georef-commons-flag' }));
    out.push(el('p', file.author ? W.facts.author(file.author) : W.facts.noAuthor, { id: 'georef-commons-author' }));
    if (file.credit) out.push(el('p', W.facts.credit(file.credit), { id: 'georef-commons-credit' }));
    if (file.attribution) out.push(el('p', W.facts.attribution(file.attribution), { id: 'georef-commons-attribution' }));
    out.push(el('p', W.facts.several, { id: 'georef-commons-several', class: 'note' }));
    if (file.description) out.push(el('p', W.facts.description(file.description), { id: 'georef-commons-description', class: 'note' }));
    out.push(el('p', W.facts.unchecked, { class: 'note' }));
    const act = el('p', null, { class: 'georef-commons-acts' });
    /** The lower-resolution copy: said, and the button for it (beside the original's, or in its place). */
    const copyOffer = () => {
      if (!choice.copy) return false;
      const same = sameSize(file.copy, file);
      out.push(el('p', same ? W.choice.copySame(file.copy.mime) : W.choice.copy(file.copy.mime), { id: 'georef-commons-copy' }));
      act.append(el('button', same ? W.choice.useCopySame : W.choice.useCopy, { type: 'button', id: 'georef-commons-use-copy' }));
      return true;
    };
    if (choice.original) {
      // A TIFF is read by the tool itself, which can still refuse it once it has arrived: its copy is offered beside it (the original is the first choice).
      out.push(el('p', choice.tiff ? W.choice.originalTiff(file) : W.choice.original(file.bytes), { id: 'georef-commons-choice' }));
      act.append(el('button', W.choice.use, { type: 'button', id: 'georef-commons-use', class: 'primary' }));
      if (choice.tiff) { if (copyOffer()) act.append(' '); }
    } else {
      const why = W.choice.why[choice.why];
      out.push(el('p', choice.why === 'kind' ? why(file.mime) : choice.why === 'pixels' ? why(file) : choice.why === 'bytes' ? why({ bytes: file.bytes, most: choice.most ?? MAX_BYTES }) : why, { id: 'georef-commons-choice', class: 'warn' }));
      if (!copyOffer() && choice.why !== 'notImage' && choice.why !== 'kind') out.push(el('p', W.choice.noCopy, { id: 'georef-commons-copy', class: 'warn' }));
    }
    act.append(' ', el('button', W.another, { type: 'button', id: 'georef-commons-another', class: 'link' }));
    out.push(act);
    facts.replaceChildren(...out);
    facts.hidden = false;
  }
  function draw() {
    const busy = phase === 'asking' || phase === 'fetching' || phase === 'taking';
    find.disabled = busy; input.readOnly = busy; stop.hidden = phase !== 'asking';
    fetching.hidden = phase !== 'fetching';
    if (phase === 'fetching' && progress) { bar.max = progress[1] || 1; bar.value = Math.min(progress[0], progress[1] || 1); barWords.textContent = W.progress(progress[0], progress[1]); }
    for (const b of facts.querySelectorAll('button')) b.disabled = busy;
    facts.hidden = !file;
    publish();
  }
  const remember = () => { try { if (input.value.trim()) sessionStorage.setItem(TYPED, input.value.slice(0, 600)); else sessionStorage.removeItem(TYPED); } catch { /* storage refused: typed again after a reload */ } };

  async function lookUp() {
    if (phase === 'asking' || phase === 'fetching' || phase === 'taking') return;
    const me = ++seq;
    file = null; choice = null; wait = null; drawFacts();
    const typed = parseTitle(input.value);
    title = typed.title ?? null;
    if (typed.error) { phase = 'problem'; settled += 1; refuse(typed.error, W.typed[typed.error]); say(''); draw(); return; }
    flight = new AbortController();
    refuse(null, ''); phase = 'asking'; say(W.asking); draw();
    let answer;
    try { answer = await client.info(typed.title, { signal: flight.signal }); } catch (e) { if (me === seq) { flight = null; settled += 1; failed(e, 'problem'); } return; }
    if (me !== seq) return;
    flight = null; settled += 1;
    // The title shown, linked to and recorded is the one Commons answers with (its own spelling of what was typed).
    if (answer.kind !== 'found') { if (answer.title) title = answer.title; failed({ kind: answer.kind === 'invalid' ? 'invalid' : answer.kind === 'missing' ? 'missing' : 'unanswered' }, 'problem'); return; }
    file = answer.file; title = file.title;
    choice = choiceOf(file, { maxPixels: MAX_PIXELS, maxBytes: MAX_BYTES });
    // A TIFF the reader has already refused in this page is not offered again (it would be fetched again to be refused again).
    if (choice.original && choice.tiff && client.refused(file)) choice = { original: false, why: 'tiffRefused', copy: choice.copy };
    phase = 'facts'; say(''); drawFacts(); draw();
    facts.querySelector('h3').focus({ preventScroll: true });
  }

  /** Fetch the image (the original, or the smaller copy), once, and hand it to the tool. */
  async function use(copy) {
    if (phase !== 'facts' || !file || (copy ? !choice.copy : !choice.original)) return;
    const me = ++seq, of = file, from = copy ? of.copy : of, most = copy ? MAX_COPY_BYTES : of.mime === 'image/tiff' ? MAX_TIFF_BYTES : MAX_BYTES;
    flight = new AbortController();
    refuse(null, ''); phase = 'fetching'; progress = [0, copy ? 0 : of.bytes]; say(''); draw();
    let last = 0, blob;
    try {
      blob = await client.download(from.url, { signal: flight.signal, maxBytes: most, expected: copy ? 0 : of.bytes,
        onProgress: (got, total) => { progress = [got, total]; const t = Date.now(); if (t - last > 120 || got === total) { last = t; if (me === seq) draw(); } } });
      if (me !== seq) return;
      phase = 'taking'; say(W.checking); draw();
      // The original is the file Commons described, to the byte, or it is not used: and only once it is known to be is it kept
      // (for a second "Use this map" on this page). A copy has no fingerprint to be checked against, so it is never kept.
      if (!copy) {
        if (blob.size !== of.bytes || (of.sha1 && (await sha1Hex(blob)) !== of.sha1)) throw new CommonsProblem('changed');
        client.keep(from.url, blob);
      }
    } catch (e) {
      const p = e instanceof CommonsProblem ? e : new CommonsProblem('network');
      // What Commons described is not what is there: the answer is dropped with anything kept of it, and the form goes back to asking.
      const stale = p.kind === 'changed' || p.kind === 'gone';
      if (stale) client.forget(from.url);
      if (me === seq) { flight = null; progress = null; if (stale) { file = null; choice = null; drawFacts(); } failed(Object.assign(p, { most }), stale ? 'problem' : 'facts'); }
      return;
    }
    if (me !== seq) return;
    flight = null; progress = null;
    // Its kind: the original's is what Commons says; the copy's is what was served, when that is one the tool reads.
    const type = copy ? (USABLE.includes(blob.type) ? blob.type : from.mime) : of.mime;
    const taken = await host.take(new File([blob], fileNameFor(of, copy, type), { type }), sourceFor(of, copy));
    if (me !== seq) return;
    if (taken === true) { reset({ keepSaid: true }); return; }
    // The tool refused it, and has said why (its own error line). A TIFF its reader could not take is not read again, nor held: only the copy is left.
    if (!copy && of.mime === 'image/tiff' && taken === 'refused') { client.release(from.url); client.refused(of, true); choice = { original: false, why: 'tiffRefused', copy: choice.copy }; drawFacts(); }
    phase = 'facts'; say(''); draw();
  }
  function cancel() {
    if (phase === 'asking') {                    // the question is given up: the client is told, and the next one is not kept waiting
      seq += 1; flight?.abort(); flight = null; settled += 1;
      phase = 'problem'; refuse('cancelled', W.problem.stopped); say(''); draw(); input.focus({ preventScroll: true });
      return;
    }
    if (phase !== 'fetching' && phase !== 'taking') return;
    seq += 1; flight?.abort(); flight = null; progress = null;
    phase = file ? 'facts' : 'idle'; refuse('cancelled', W.problem.cancelled); say(''); draw();
  }
  /** As at first: nothing typed, nothing shown, and nothing of any file kept (its answer and its bytes are dropped; a pause Commons asked for is not). */
  function reset({ keepSaid = false } = {}) {
    seq += 1; flight?.abort(); flight = null; client.clear();
    phase = 'idle'; title = null; file = null; choice = null; wait = null; progress = null;
    input.value = ''; remember(); refuse(null, ''); if (!keepSaid) say(''); drawFacts(); draw();
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); lookUp(); });
  input.addEventListener('input', remember);
  cancelButton.onclick = cancel; stop.onclick = cancel;
  facts.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.id === 'georef-commons-use') use(false);
    else if (b.id === 'georef-commons-use-copy') use(true);
    else if (b.id === 'georef-commons-another') { reset(); input.focus(); }
  });
  // The permission's one line (the module's own, which opens Permissions at it); nothing once it is allowed and in the policy.
  try { permissions.needs(needs, cat, subj); } catch { needs.hidden = true; }
  // A fetch in flight is lost by a reload: said before it, as a point half placed is.
  permissions.onBeforeReload(() => {}, { loses: () => (phase === 'fetching' || phase === 'taking' ? W.reloadLoses : null) });
  try { input.value = (sessionStorage.getItem(TYPED) || '').slice(0, 600); } catch { /* storage refused */ }
  draw();
  return { cancel, reset, fetching: () => phase === 'fetching' || phase === 'taking' };
}
