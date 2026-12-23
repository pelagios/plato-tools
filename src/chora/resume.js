// Chora across the page's own reload, when the user allows a site (the Content Security Policy is
// written at load, so a site allowed is reachable only from the next one): the files open, the place
// chosen, where the map was, and the historical map waiting, kept in this browser's IndexedDB
// (`plato-tools-chora`, `kv`, under 'chora-resume'), taken once, and not used if older than FRESH. The
// files are the File objects themselves (they can be stored as they are; the browser keeps a reference
// to the file on disk, or a copy, and nothing leaves the computer). FRESH is two minutes: the reload is
// seconds, and what is kept here can be read by any page of the site's origin (DEVELOPERS.md, "The
// shared origin"), so nothing lingers.
const DB = 'plato-tools-chora', STORE = 'kv', KEY = 'chora-resume';
// Which keeping was taken already (its `at`), where the record had to be left in place (takeResume).
const TAKEN = 'chora-resume-taken';
// What the page split of before kept in the same store (the files handed to Chora's own page, the dataset
// handed back from it, and a stamp of a round trip): let go when Chora next starts, as nothing reads them now.
const GONE = ['chora-handoff', 'chora-handback', 'chora-handoff-alive'];
export const FRESH = 2 * 60 * 1000;
/** Whether what was kept (`{at}`) is recent enough to use. */
export const isFresh = (v, now = Date.now()) => !!v && typeof v.at === 'number' && now - v.at >= 0 && now - v.at < FRESH;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
/** One transaction on the store, its request's result. */
async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}

/** Keep `value` ({files, placeId, camera, maps}) for the page after the reload. Best effort: true if kept. */
export async function keepForReload(value) {
  try { await tx('readwrite', (s) => s.put({ ...value, files: [...(value.files || [])], at: Date.now() }, KEY)); return true; } catch { return false; }
}
/** The files kept are read whole into the page before what was kept is deleted, up to this much in all; beyond it, see takeResume(). */
export const READ_MOST = 100 * 2 ** 20;
/** `file` read whole, as a file of the page's own that needs nothing of the database's. */
const own = async (file) => new File([await file.arrayBuffer()], file.name, { type: file.type, lastModified: file.lastModified });
/**
 * What was kept for this load, or null: taken once, and deleted. The files are read first: a File given back by the
 * database reads, in WebKit (Safari), from the database's own copy, which goes with the record, so that a file whose record
 * was deleted as it was given back could not be opened a moment after ("The object can not be found here", about one reload in
 * four; measured December 2026). Files too large to be read into
 * memory, or that could not be read, are left where they are and marked as taken, so that they are not given twice; they
 * go when Chora next starts, or keeps something else.
 * What the page split of before left in the store goes too.
 */
export async function takeResume(now = Date.now()) {
  let v, taken;
  try { v = await tx('readonly', (s) => s.get(KEY)); taken = await tx('readonly', (s) => s.get(TAKEN)); } catch { return null; }
  let leave = false;
  if (isFresh(v, now) && v.at !== taken) {
    if ((v.files || []).reduce((n, f) => n + f.size, 0) > READ_MOST) leave = true;
    else { try { v = { ...v, files: await Promise.all((v.files || []).map(own)) }; } catch { leave = true; /* opened as it is: it says so if it cannot be */ } }
  } else v = null;
  try { await tx('readwrite', (s) => { let r; if (leave) r = s.put(v.at, TAKEN); for (const k of leave ? GONE : [KEY, TAKEN, ...GONE]) r = s.delete(k); return r; }); } catch { /* gone at the next start */ }
  return v;
}
