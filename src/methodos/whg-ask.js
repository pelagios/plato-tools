// Methodos: the World Historical Gazetteer, asked for as a workflow is begun, not first at the step that needs it.
//
// The page's Content Security Policy is written as the page loads, from the permissions allowed in this browser
// (src/lib/csp-head.js), and cannot be widened afterwards: a site allowed while the page is running can be used only
// from the next load. A workflow that looks places up in WHG used to meet that at its lookup, three or four steps in,
// with a file chosen and work done: allow, then reload. So the question is put at the start instead, when a reload
// costs nothing: a card says which step will ask the gazetteer and what it will see, and "Allow, and reload"
// records the permission (src/lib/permissions.js set, as the Permissions panel does) and loads the page again
// at once, so that the policy written at that load already holds the gazetteer's site. The policy's design is as it
// was: nothing is allowed without that click, nothing is sent by it, and the choice is in Permissions, to be changed
// there. "Ask me later" leaves it to the step, as before.
//
// Pure: what to ask, and its words. src/methodos/page.js draws the card (index.html, #whg-ask) and src/app.js allows
// and reloads.

import { reloaded } from '../engine/plain.js';

/** The operations that ask the World Historical Gazetteer. */
export const WHG_OPS = new Set(['lookup', 'lookup.levels']);

/**
 * What to put to the user of a workflow, or null: `steps` are its steps in order, each { op, title, st } ('done',
 * 'current', 'todo', 'unavailable'); `state` is the gazetteer's permission ('allowed', 'never', 'undecided') and
 * `inPolicy` whether this load's policy holds its sites; `enforced` false where the page's protection was not shown
 * to work (nothing is asked of any site then); `later`: the user said "Ask me later" of this workflow; `justAllowed`:
 * the page was loaded again for this, a moment ago.
 * `plain`: a scholar-facing workflow (Map your data), which is not asked here at all: its lookup asks, with one button, when
 * WHG is needed (src/app.js, allowShown), and the reload keeps the work.
 *   { kind: 'allow' | 'reload' | 'allowed', n, title }   (n: the number of the first step that asks WHG, from 1)
 * Asked only while that step is still to come: at the step itself the lookup's own panel says what is needed. Never
 * asked of a permission set to Never: the user has answered.
 */
export function whgAsk({ plain = false, steps = [], state = 'undecided', inPolicy = false, enforced = true, later = false, justAllowed = false } = {}) {
  if (plain) return null;
  const followed = steps.filter((s) => s.st !== 'unavailable');
  const i = followed.findIndex((s) => WHG_OPS.has(s.op));
  if (i < 0 || followed[i].st !== 'todo' || enforced === false) return null;
  const at = { n: i + 1, title: followed[i].title };
  if (state === 'allowed' && inPolicy) return justAllowed ? { kind: 'allowed', ...at } : null;
  if (later) return null;
  if (state === 'undecided') return { kind: 'allow', ...at };
  if (state === 'allowed') return { kind: 'reload', ...at };
  return null;
}

/** The card's words, by kind; the site in full once, then WHG. */
export const WHG_ASK = {
  allow: {
    heading: 'Allow the World Historical Gazetteer?',
    why: ({ n, keeping }) => `At step ${n}, places are looked up in the World Historical Gazetteer (WHG), which is another web site, so your browser must allow this page to reach it. The page reloads once, ${reloaded(keeping)}.`,
    what: 'Nothing from your data is sent now. At that step you see what would be sent before you send it. You can change this in Permissions.',
    yes: 'Allow, and reload',
    later: 'Ask me later',
  },
  reload: {
    heading: 'Reload the page now?',
    why: ({ n, keeping }) => `The World Historical Gazetteer (WHG) is allowed, and step ${n} can use it once the page has reloaded, ${reloaded(keeping)}.`,
    what: 'Nothing is sent by reloading. You can change this in Permissions.',
    yes: 'Reload the page',
    later: 'Later',
  },
  /** One line, with nothing to press: once the page has reloaded with WHG allowed, until the next step. */
  allowedSaid: 'The World Historical Gazetteer is allowed. Nothing from your data has been sent to it.',
  laterSaid: 'You will be asked again at the step that looks your places up.',
};
