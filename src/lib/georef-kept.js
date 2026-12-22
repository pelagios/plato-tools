// The map-image tool's kept map, as the PAGE starts (src/app.js), whether or not the tool is ever opened.
//
// The tool keeps its image and control points in this browser's private file storage (OPFS, the folder
// 'georef-map': src/georef/store.js), so that the reload a permission asks for loses nothing. With "Keep my
// working data between visits" off, nothing of it may outlast the visit; and the tool itself can only see to
// that when it is opened, which it may never be again. So the page does, as it starts, as it does for the
// kept file (src/lib/kept-file.js, keptAtStart): the folder is removed unless working data is kept, or this
// load is the reload that follows allowing a permission (the tool's flag in sessionStorage, set just before
// that reload and read once here). Here, and not in src/georef/, so that the page does it without loading
// the tool: this file knows the names of the map's own three files, and nothing of what is in them.

/** The folder in OPFS that holds the tool's one map, and the flag that says "this load follows a reload for a permission". */
export const FOLDER = 'georef-map', RELOADING = 'plato-tools.georef.reloading';
/** The BroadcastChannel on which a tab says that it changed what the folder holds: the others look again (src/georef/app.js). */
export const CHANNEL = 'plato-tools.georef.map';

/** The map's own files in the folder, in the order they are let go: the control points first, so that a removal cut short never leaves them without their image. */
export const MAP_FILES = ['work.json', 'about.json', 'image'];
/** Let one file go: removed or, where the browser will not (something still holds it), written empty. True when nothing of it is left. */
async function letGo(dir, name) {
  try { await dir.removeEntry(name); return true; } catch (e) { if (e?.name === 'NotFoundError') return true; }
  try {
    const h = await dir.getFileHandle(name);
    await (await h.createWritable()).close();
    return (await h.getFile()).size === 0;
  } catch { return false; }
}
/**
 * Let the kept map go: each of its files by name, because a browser refuses to remove a folder while anything in it is open (tiles being made,
 * in this tab or another), and then keeps ALL of it. False when one could not be let go: the map is then still kept, and that must be said.
 * `rest`: whatever else the folder holds goes too (what the tool made of the map), as far as the browser lets it.
 */
export async function clearMap(root, { rest = false } = {}) {
  let top, dir;
  try { top = await root(); dir = await top.getDirectoryHandle(FOLDER, { create: false }); } catch { return true; /* none there, or no private storage */ }
  for (const name of MAP_FILES) if (!(await letGo(dir, name))) return false;
  if (!rest) return true;
  try { await top.removeEntry(FOLDER, { recursive: true }); return true; } catch { /* something in it is open: file by file */ }
  try {
    const names = []; for await (const [name] of dir.entries()) names.push(name);
    for (const name of names) { try { await dir.removeEntry(name); } catch { /* open: removed by the tab that has it, or at the next start (tiles-panel.js, sweepOld) */ } }
  } catch { /* gone already */ }
  return true;
}

/** Whether this load is that reload: read once, and the flag taken away, so that the next load is an ordinary one. */
export function takeReloadFlag(session = globalThis.sessionStorage) {
  try { const was = session.getItem(RELOADING) === '1'; session.removeItem(RELOADING); return was; } catch { return false; }
}

/**
 * Let the tool's kept map go unless it is to be kept: true when it was removed (or there was none), false
 * when it was left, or would not go (`keeping`: working data is kept between visits; `reloaded`: takeReloadFlag()'s answer).
 * `root()` (OPFS's root directory) can be replaced, for the tests. Never throws.
 */
export async function forgetUnlessKept({ keeping, reloaded = false, root = () => navigator.storage.getDirectory() } = {}) {
  if (keeping !== false || reloaded) return false;
  const gone = await clearMap(root, { rest: true });
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage('changed'); c.close(); } catch { /* no other tab is told */ }
  return gone;
}
