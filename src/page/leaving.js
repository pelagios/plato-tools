// Leaving the page or reloading it: what would be lost, said first.
import * as permissions from '../lib/permissions.js';
import { RELOAD_LOSES } from '../lib/permission-words.js';
import { $, state, page, review } from './shared.js';
import { files } from './files.js';
import { choraShown, chora } from './chora-panel.js';
import { georef } from './georef-panel.js';
import { methodos, workflowStep } from './methodos-host.js';
import { placesWaiting } from './lookup.js';

/** The Permissions panel mounted, and what a reload or leaving would lose. */
export function wireLeaving() {
  // The Permissions panel, from the header's button; and the proof that the page's policy is enforced
  // (state.canary), without which no other site is asked from this page.
  permissions.mount({ state });
  // A reload for a permission cannot keep the files chosen here (the browser gives a page no way back to
  // a file without the user choosing it again): it says so in the panel first, and may be cancelled.
  // A tool that keeps more (Krisis's review) says what it would lose the same way, with onBeforeReload.
  // Chora, shown with these files open, keeps them across the reload, and they are chosen here again
  // (src/chora/resume.js); while it is starting, or its engine is in another tab, they are lost as on any reload.
  // So does a workflow (src/methodos/outputs.js): the table it began with and every file its steps made are kept in this
  // browser while working data is kept, and chosen again as it is taken up after the reload, so nothing is said to be lost.
  const workflowKeepsFiles = () => !!workflowStep && !!methodos?.id() && permissions.keepWorkingData();
  permissions.onBeforeReload(() => {}, { loses: () => (files.length && !(choraShown() && chora?.holds(files)) && !workflowKeepsFiles() ? RELOAD_LOSES.files(files.map((f) => f.name)) : null) });
  // (Not the page's own reading of the places, which a change of permission itself sets off and the next load does again: it is no run of the user's.)
  permissions.onBeforeReload(() => {}, { loses: () => (page.busy && !placesWaiting ? RELOAD_LOSES.running : null) });
  permissions.onBeforeReload(() => {}, { loses: () => (review.work && review.unsaved ? RELOAD_LOSES.review(review.unsaved) : null) });
  // Leaving the page, reloading it or closing the tab (robust-R-02, R-06): the browser asks first, in its own words, while
  // a review on screen holds decisions that neither a saved file nor a workflow has, and while a lookup is running, whose
  // answers so far are in this page alone; and while the map-image tool has control points that this browser has not kept, or a file made and not
  // yet saved (src/georef/app.js, unsaved). A reload for a permission has asked already, in the panel (above), and is let through.
  let leaveAsked = false;
  const leaveLoses = () => (page.looking ? 'lookup' : review.work && !$('review').hidden && review.unsaved > review.handedOver ? 'review' : georef?.unsaved() ? 'georef' : null);
  permissions.onBeforeReload(() => { leaveAsked = true; });
  window.addEventListener('beforeunload', (e) => {
    if (leaveAsked || !leaveLoses()) return;
    e.preventDefault(); e.returnValue = true;
  });
}
