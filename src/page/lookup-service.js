// Krisis: the gazetteer a lookup asks: the one way every request goes, its permission and WHG's token; and what the panel says of it.
import { LOOKUP_WORDS, TOKEN_FIELD } from '../engine/words.js';
import { LOOKUP_SAID as LW } from '../engine/plain-review.js';
import * as permissions from '../lib/permissions.js';
import { createLookup, WHG_ENDPOINT, isWhg } from '../engine/gazetteer/index.js';
import { showTokenView, giveToken, rememberToken, forgetToken, noteInput, tokenHelpHtml, tokenRefused } from '../lib/token-field.js';
import { gazetteerPermission, permittedFetch } from '../engine/krisis/lookup.js';
import { tokenKept } from '../engine/plain-steps.js';
import { $, state, page, review, escapeHtml, isPlain } from './shared.js';
import { methodos } from './methodos-host.js';
import { render } from './review-place.js';
import { afterStop, lookupService, refreshPreview, offerResume, commitToken } from './lookup.js';
import { label, whenReleased } from '../lib/press.js';

// What another service's manifest said (manifestSettings), by its address, once a lookup has read it: the preview then shows its type.
export const manifests = new Map();
export const token = permissions.token;
/** The fetch every lookup is made with, the same function for all (the shared lookup keeps its first): Krisis's and Chora's adoption's. */
export const refusedToo = new Set();   // what else stops when a request is refused for want of permission (Chora's adoption: onRefused)
// A request with no answer is sent again by the lookup (gazetteer.js): the same body twice running, which is said while it waits.
let lastSent = null;
export const gazetteerFetch = permittedFetch(async (url, init) => {
  const body = init?.body ? String(init.body) : null;
  if (page.looking && body && body === lastSent && isPlain()) lookupSay(LOOKUP_WORDS.retrying);
  lastSent = body;
  const r = await permissions.fetch(url, init);
  if (r.ok) lastSent = null;
  return r;
}, (e) => { page.looking?.abort(e); for (const f of refusedToo) f(e); });
/** WHG's lookup: the one shared in the page (one request in flight, whoever asks). */
export const whgLookup = () => createLookup({ endpoint: WHG_ENDPOINT, fetch: gazetteerFetch });
/** Whether the permissions module allows a lookup of this service now (allowed, and in this load's policy). */
export const mayLookUp = (svc) => !svc.problem && permissions.allowed('gazetteer', gazetteerPermission(svc.service.endpoint));
/**
 * The one line for this service's permission, in `el`: the module's ("Needs permission: …", which opens
 * Permissions; nothing once it is allowed), or, while it is set to Never (where the module says nothing,
 * and a lookup would otherwise just vanish), "Not allowed: … is set to Never in Permissions." with a
 * button that opens the panel at that permission. Drawn again on every change of permission.
 */
export function needsLine(el, svc) {
  if (svc.problem) return permissions.unneed(el);
  const subj = gazetteerPermission(svc.service.endpoint), name = svc.whg ? undefined : svc.service.title;
  // Asked of the module in every state, so that the panel lists this service under its name.
  if (permissions.needs(el, 'gazetteer', subj, { name }) !== 'never') return;
  permissions.unneed(el);
  const key = permissions.keyOf('gazetteer', subj), b = document.createElement('button');
  b.type = 'button'; b.className = 'link'; b.textContent = LW.openPermissions;
  b.onclick = () => permissions.open({ focus: key });
  el.dataset.permission = key; el.classList.add('needs-permission'); el.hidden = false;
  el.append(LW.never(name || permissions.nameOf('gazetteer', subj)), ' — ', b);
}
/** The shared lookup takes the keeper's token, or none: at start (a token kept from before) and on every change. */
const passToken = () => { const t = token.get(); if (t) whgLookup().setToken(t); else whgLookup().clearToken(); };
/** The token's part of the panel, drawn from its keeper as Chora's is (src/lib/token-field.js). */
const showTokenState = () => showTokenView(token, { field: $('whg-token'), remember: $('whg-remember'), forget: $('whg-forget'), state: $('whg-token-state') });
/** WHG is the service chosen (its button, or another service's address that is WHG's). */
const whgChosen = () => document.querySelector('input[name="lookup-service"]:checked')?.value !== 'other' || isWhg($('lookup-endpoint').value.trim());
/** The token field and its buttons are shown only while WHG is the service (or the region review asks for the token). */
export function showTokenBox() { $('lookup-token').hidden = !(whgChosen() || review.tokenAsked); }
/** Open the panel at the token field, shown, with the focus in it. */
export function focusToken() { if ($('expert').contains($('lookup'))) $('expert').open = true; $('lookup').open = true; review.tokenAsked = !whgChosen(); showTokenBox(); $('whg-token').focus(); }
/** The review on screen, which a lookup adds to; null when none is (a lookup then begins one). */
export const reviewWork = () => (review.work && !$('review').hidden ? review.work : null);
export const hasLookups = () => !!review.work && ((review.work.lookups || []).length > 0 || review.work.others === null);
export const shortName = (service) => (isWhg(service.endpoint) ? LW.whg : service.title);
export const lookupOf = (id) => (review.work.lookups || []).find((l) => l.id === id);
/** Text cleaned of the token, for what the gazetteer module does not word itself (a fault's stack). The module cleans its own errors and a query's. */
export const scrub = (text) => { const t = token.get(); return t ? String(text).split(t).join('[token]') : String(text); };
export function lookupSay(text, warn = false) { const p = $('lookup-progress'); p.textContent = text; p.classList.toggle('warn', warn); p.classList.remove('failed'); }
/** A lookup that failed, in a scholar-facing workflow: what happened, what to do, and what the service said of it, folded. */
export function lookupFailed({ head, rest, details }) {
  const p = $('lookup-progress'), el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  p.replaceChildren(el('strong', head), ` ${rest}`);
  if (details) { const d = document.createElement('details'); d.append(el('summary', LOOKUP_WORDS.details), el('p', details)); p.append(d); }
  p.classList.add('warn', 'failed');
  methodos.reviewChanged?.();
}
/** Whether a lookup of this review has had any answer. */
export const anyAnswer = (w) => (w.lookups || []).some((l) => Object.values(l.queries || {}).some((x) => x.state === 'answered'));
export function lookupState(more) { state.lookup = { ...(state.lookup || {}), ...more }; }
/** Under each of the page's token fields: where to get one, and how to give it (in a scholar-facing workflow, in fewer words). */
/** A lookup that stopped because WHG refused the token: said beside the field, in place of where it is kept; and the button that sends it again, by its words. */
export function refusedAt(stopped) {
  if (stopped.kind === 'auth') { tokenRefused(token); showTokenState(); showWhgToken(); }
  return ['regions-go', 'regions-start', 'lookup-resume', 'lookup-send'].map($).find((b) => b?.closest('#step-own') && b.textContent.trim() && !b.hidden && !b.closest('[hidden]'))?.textContent.trim() || '';
}
export function tokenHelp() {
  const has = token.get() !== null;
  for (const id of ['whg-token-help', 'whgp-token-help']) $(id).innerHTML = tokenHelpHtml(escapeHtml, { has, ...(isPlain() ? { help: has ? TOKEN_FIELD.revoke : tokenKept } : {}) });
}
// The project in WHG's own token field (index.html #whgp-token, in the tracker's "Save, open or share the project"), as the
// lookup panel's: only what is typed or pasted is taken, Enter gives it for the tab, and it is never put back.
export function showWhgToken() { return showTokenView(token, { field: $('whgp-token'), remember: $('whgp-token-remember'), forget: $('whgp-token-forget'), state: $('whgp-token-state') }); }
export function wireToken() {
  // Remember my token: the token typed (or the one kept for the tab) is kept in this browser, as the
  // Permissions panel's "Remember my token in this browser" does; the field is emptied, and keeps the focus.
  // Enter in the token field gives it for the tab (leaving the field does too, by its change event).
  $('whg-token').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitToken(); } });
  $('whg-remember').onclick = () => { rememberToken(token, $('whg-token')); $('whg-token').focus(); };
  // Forget: the shared lookup sends no token from its next request, and the keeper forgets it and the
  // choice to remember it, so that the panel is as before a token was given. No message: the field's empty
  // state says it, and the advice on revoking a token is in the panel's help, not a message on Forget.
  $('whg-forget').onclick = () => { forgetToken(token, whgLookup(), $('whg-token')); $('whg-token').focus(); };
  // A token given or forgotten (here, in the Permissions panel, or in another tab) goes to the shared lookup.
  // (What is drawn of it waits for a button held down, whose press is what took the focus from the field: press.js.)
  token.onChange(() => { passToken(); whenReleased(showTokenState); });
  // A permission allowed or withdrawn (in the panel, or another tab): Send, and the review screen's buttons, follow.
  permissions.onChange(() => whenReleased(permissionsShown));
  function permissionsShown() {
    showTokenState();   // remembering the token (here or in the Permissions panel) is a change of permissions, not of the token
    if (page.looking) return;
    refreshPreview();
    if (afterStop) { const svc = lookupService(); if (mayLookUp(svc)) offerResume(svc); else $('lookup-resume').hidden = true; }
    if (review.work && !$('review').hidden && review.order.length) render(false);
  }
  // The token field's words, from the one place Chora's are from too.
  document.querySelector('label[for="whg-token"]').textContent = TOKEN_FIELD.label;
  label($('whg-remember'), TOKEN_FIELD.remember); label($('whg-forget'), TOKEN_FIELD.forget);
  tokenHelp();
  token.onChange(() => whenReleased(tokenHelp));
  document.querySelector('label[for="whgp-token"]').textContent = TOKEN_FIELD.label;
  label($('whgp-token-remember'), TOKEN_FIELD.remember); label($('whgp-token-forget'), TOKEN_FIELD.forget);
  $('whgp-token').addEventListener('input', noteInput);
  $('whgp-token').addEventListener('change', () => giveToken(token, $('whgp-token')));
  $('whgp-token').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); giveToken(token, $('whgp-token')); } });
  $('whgp-token-remember').onclick = () => { rememberToken(token, $('whgp-token')); $('whgp-token').focus(); };
  $('whgp-token-forget').onclick = () => { forgetToken(token, whgLookup(), $('whgp-token')); $('whgp-token').focus(); };
  const drawGiven = () => { showWhgToken(); methodos.tokenGiven(); };
  token.onChange(() => whenReleased(drawGiven));
  showWhgToken();
  showTokenState();
  showTokenBox();
  passToken();
}
