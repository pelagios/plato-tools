// The map-image tool's kept map, as the PAGE starts (src/app.js), whether or not the tool is ever opened.
//
// The tool keeps its image and control points in this browser's private file storage (OPFS, the folder
// 'georef-map': src/georef/store.js), so that the reload a permission asks for loses nothing. With "Keep my
// working data between visits" off, nothing of it may outlast the visit; and the tool itself can only see to
// that when it is opened, which it may never be again. So the page does, as it starts, as it does for the
// kept file (src/lib/kept-file.js, keptAtStart): the folder is removed unless working data is kept, or this
// load is the reload that follows allowing a permission (the tool's flag in sessionStorage, set just before
// that reload and read once here). Here, and not in src/georef/, so that the page does it without loading
// the tool: nothing in this file knows what the folder holds.

/** The folder in OPFS that holds the tool's one map, and the flag that says "this load follows a reload for a permission". */
export const FOLDER = 'georef-map', RELOADING = 'plato-tools.georef.reloading';
/** The BroadcastChannel on which a tab says that it changed what the folder holds: the others look again (src/georef/app.js). */
export const CHANNEL = 'plato-tools.georef.map';

/** Whether this load is that reload: read once, and the flag taken away, so that the next load is an ordinary one. */
export function takeReloadFlag(session = globalThis.sessionStorage) {
  try { const was = session.getItem(RELOADING) === '1'; session.removeItem(RELOADING); return was; } catch { return false; }
}

/**
 * Let the tool's kept map go unless it is to be kept: true when it was removed (or there was none), false
 * when it was left (`keeping`: working data is kept between visits; `reloaded`: takeReloadFlag()'s answer).
 * `root()` (OPFS's root directory) can be replaced, for the tests. Never throws.
 */
export async function forgetUnlessKept({ keeping, reloaded = false, root = () => navigator.storage.getDirectory() } = {}) {
  if (keeping !== false || reloaded) return false;
  try { await (await root()).removeEntry(FOLDER, { recursive: true }); } catch { /* none there, or no private storage */ }
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage('changed'); c.close(); } catch { /* no other tab is told */ }
  return true;
}
