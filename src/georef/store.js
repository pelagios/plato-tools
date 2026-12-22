// The map-image tool: the image and its control points, kept in this browser's private file storage
// (OPFS) from the first click, so that a reload loses nothing (the page reloads when a permission is
// allowed). One map at a time, in the folder 'georef-map': the image's bytes as 'image', then
// 'about.json' ({ kept: 1, name, size, type, sha256, width, height, chosen, and, for an image fetched from
// Wikimedia Commons, source: where it came from, src/engine/georef/commons.js }), written last so that a
// half-written copy is never taken for one, and 'work.json' ({ kept: 1, sha256, fit, points, licence,
// opacity }), written again at every change. Choosing another image replaces it; "Forget this map"
// removes the folder. Nothing leaves the computer.
//
// What OPFS holds can be written by any page of the site's origin on this computer (DEVELOPERS.md, "The
// shared origin"), so what is read back is checked: the description (aboutOf), every control point as a
// new one is (controlPoint), the fit as one offered, the licence as the form checks it. Every write and
// removal goes through one queue (after src/lib/kept-file.js), so that "Forget this map" is never
// overtaken by a write still in flight.
//
// The folder is one for every tab. So 'work.json' also carries `rev`, a word made afresh at every write, and each
// store remembers the image and the rev it last read or wrote: what it finds there now is its own only when both are
// the same. A write over anything else is refused and says why ('newer', 'elsewhere', 'gone'), so that no tab ever
// writes over, or removes, control points placed in another. Each step holds a Web Lock while it looks and writes,
// and gives up, as 'failed', when another tab has not let it go in LOCK_WAIT: a tab that hangs must not leave this one saying nothing.
import { controlPoint, FIT_CHOICES } from '../engine/georef/author.js';
import { sourceOf } from '../engine/georef/commons.js';
import { MAX_PIXELS, TYPES, licenceOf } from './image.js';
import { FOLDER, MAP_FILES, clearMap } from '../lib/georef-kept.js';

// The folder's name is the page's to know too (src/lib/georef-kept.js: it lets the folder go as it starts, when working data is not kept).
export { FOLDER };
export const [WORK, ABOUT, IMAGE] = MAP_FILES;
// The most control points read back: more than a fit takes (author.js, MAX_POINTS), on purpose. Points over that are said to be too many, and
// can be deleted or saved; read back only up to it, the rest would be lost by a reload without a word.
export const MAX_POINTS = 2000;
// A name the page can show as it is: no path, no control or invisible characters, at most 255.
const NAME = /^[^/\\\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]{1,255}$/;
const nameOk = (n) => typeof n === 'string' && NAME.test(n) && /\S/.test(n) && n !== '.' && n !== '..';
const whole = (v) => Number.isSafeInteger(v) && v > 0;

/** What `about.json` says, checked: { name, size, type, sha256, width, height, chosen, source? }, or null. `source` (an image from Wikimedia Commons) is there only when it is one (sourceOf). */
export function aboutOf(v) {
  if (!v || typeof v !== 'object' || v.kept !== 1 || !nameOk(v.name) || !Number.isSafeInteger(v.size) || v.size < 0) return null;
  if (!Object.hasOwn(TYPES, v.type) || typeof v.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(v.sha256)) return null;
  if (!whole(v.width) || !whole(v.height) || v.width * v.height > MAX_PIXELS) return null;
  if (typeof v.chosen !== 'string' || Number.isNaN(Date.parse(v.chosen))) return null;
  const source = sourceOf(v.source);
  return { name: v.name, size: v.size, type: v.type, sha256: v.sha256, width: v.width, height: v.height, chosen: v.chosen, ...(source ? { source } : {}) };
}
/**
 * What `work.json` says, checked against the image it is for: { fit, points, licence, opacity }. Work
 * for another image, or none, is the empty work; a point that is not one is left out.
 */
export function workOf(v, about) {
  const empty = { fit: 'helmert', points: [], licence: null, opacity: 0.7 };
  if (!v || typeof v !== 'object' || v.kept !== 1 || !about || v.sha256 !== about.sha256) return empty;
  const points = [];
  for (const p of Array.isArray(v.points) ? v.points.slice(0, MAX_POINTS) : []) {
    try { points.push(controlPoint(p, about)); } catch { /* not a control point: left out */ }
  }
  return {
    fit: Object.hasOwn(FIT_CHOICES, v.fit) ? v.fit : 'helmert', points, licence: licenceOf(v.licence, about.source ?? null),
    opacity: typeof v.opacity === 'number' && v.opacity >= 0 && v.opacity <= 1 ? v.opacity : 0.7,
  };
}

/** The control points of `work.json` when there is no description to check them against: each checked by itself. */
function loosePoints(v) {
  const out = [];
  if (v?.kept === 1) for (const p of Array.isArray(v.points) ? v.points.slice(0, MAX_POINTS) : []) { try { out.push(controlPoint(p)); } catch { /* not a control point */ } }
  return out;
}

const LOCK = 'plato-tools.georef.map';
/** How long to wait for another tab to let the lock go, in milliseconds. */
export const LOCK_WAIT = 10000;
const newRev = () => [...crypto.getRandomValues(new Uint8Array(8))].map((v) => v.toString(16).padStart(2, '0')).join('');
const revOf = (v) => (typeof v?.rev === 'string' ? v.rev : null);
/**
 * The store. `root()` (OPFS's root directory), `estimate()`, `locks` and `wait` can be replaced, for the tests. `told()` is called after every
 * change made here, for the page to tell the other tabs.
 */
export function georefStore({ root = () => navigator.storage.getDirectory(), estimate = () => navigator.storage.estimate(), locks = globalThis.navigator?.locks, wait = LOCK_WAIT, told = () => {} } = {}) {
  let queue = Promise.resolve();
  const locked = (fn) => {
    if (!locks?.request) return fn();
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), wait);
    return Promise.resolve(locks.request(LOCK, { signal: ctl.signal }, () => { clearTimeout(timer); return fn(); })).finally(() => clearTimeout(timer));
  };
  /** One step, after those before it. `busy`: the answer when the lock could not be had (else the step rejects). */
  const serial = (fn, busy) => {
    const run = queue.then(() => locked(fn)).catch((e) => { if (busy !== undefined && e?.name === 'AbortError') return busy; throw e; });
    queue = run.catch(() => {}); return run;
  };
  const folder = async (create) => (await root()).getDirectoryHandle(FOLDER, { create });
  const write = async (dir, name, blob) => { await blob.stream().pipeTo(await (await dir.getFileHandle(name, { create: true })).createWritable()); };
  const readJson = async (dir, name) => { try { return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text()); } catch { return null; } };
  let mine = null;   // { sha, rev }: the image kept and the work on it, as this store last read or wrote them; null: nothing there is this store's
  /**
   * What the folder holds now: { about, sha, rev, work (as read), points (how many), own }, or null when it holds no map. Control points whose
   * description cannot be read are still a map (`about` null): nothing takes their place unasked.
   */
  const there = async () => {
    let dir;
    try { dir = await folder(false); } catch { return null; }
    const about = aboutOf(await readJson(dir, ABOUT));
    const work = await readJson(dir, WORK), rev = revOf(work);
    if (!about) { const n = loosePoints(work).length; return n ? { about: null, sha: typeof work.sha256 === 'string' ? work.sha256 : null, rev, work, points: n, own: false } : null; }
    return { about, sha: about.sha256, rev, work, points: workOf(work, about).points.length, own: !!mine && mine.sha === about.sha256 && mine.rev === rev };
  };
  /** Whether this store's map is what the folder holds: 'kept', or why not: 'newer' (the same image, its work written since by another tab), 'elsewhere' (another map), 'gone'. */
  const standing = (now, sha256) => (!now ? 'gone' : now.own && mine.sha === sha256 ? 'kept' : now.sha === sha256 ? 'newer' : 'elsewhere');
  return {
    /**
     * Keep `file` (the image chosen) in place of what was kept, described by `about` ({ type, sha256, width,
     * height, source? }): 'kept', 'short' (the browser says it has not the room), 'failed', 'elsewhere', or 'lost'
     * (its bytes can no longer be read). Only 'kept' leaves anything of it. This store's own map kept before is let go either way (it is not the one being worked on); a map with
     * control points that is NOT this store's (another tab's, or one that could not be opened) is left as it is, and the answer
     * is 'elsewhere', unless `over`: the user said that it is to be replaced.
     */
    keepImage(file, about, { now = new Date(), over = false } = {}) {
      return serial(async () => {
        const was = await there();
        if (was && !was.own && was.points && !over) { mine = null; return 'elsewhere'; }
        // A file read back from the folder is gone with it: with no bytes to keep, what is there now is not removed for it.
        if (over) { try { await file.slice(-1).arrayBuffer(); } catch { return 'lost'; } }
        const a = aboutOf({ kept: 1, name: file.name, size: file.size, type: about.type, sha256: about.sha256, width: about.width, height: about.height, chosen: now.toISOString(), source: about.source });
        let e = null;
        try { e = await estimate(); } catch { /* not said: tried */ }
        // The room the map there now takes is counted as free: it goes. Not another tab's while this one cannot be put in its place.
        const no = !a ? 'failed' : e && typeof e.quota === 'number' && e.quota - (e.usage || 0) + (was?.about?.size ?? 0) < file.size * 1.1 + 1e6 ? 'short' : null;
        if (no && was && !was.own && was.points) { mine = null; return no; }
        mine = null;
        // The map's own files only: tiles and GeoTIFFs in the folder may not be saved to disk yet, in this tab or another (each tab lets its own go: tiles-panel.js).
        if (!(await clearMap(root))) { told(); return 'failed'; }
        if (no) { told(); return no; }
        let how = 'kept';
        try {
          const dir = await folder(true);
          await write(dir, IMAGE, file);
          if ((await (await dir.getFileHandle(IMAGE)).getFile()).size !== file.size) throw new Error('not kept whole');
          await write(dir, ABOUT, new Blob([JSON.stringify({ kept: 1, ...a })]));
          mine = { sha: a.sha256, rev: null };
        } catch { await clearMap(root); how = 'failed'; }
        told();
        return how;
      }, 'failed');
    },
    /**
     * The image chosen again for control points kept without it (read(), `file` null, or an image that could not be opened): when it is the very
     * image they were placed on (its SHA-256, and its size in pixels where that is known), its bytes are kept beside them again:
     * { how: 'kept' or 'failed', work }. Null when it is not, and nothing is touched.
     */
    resume(file, about) {
      return serial(async () => {
        const now = await there();
        if (!now?.points || now.sha !== about.sha256 || (now.about && (now.about.width !== about.width || now.about.height !== about.height))) return null;
        const a = aboutOf({ kept: 1, name: file.name, size: file.size, type: about.type, sha256: about.sha256, width: about.width, height: about.height, chosen: new Date().toISOString(), source: about.source ?? now.about?.source });
        const work = a && workOf(now.work, a);
        if (!work || work.points.length !== now.points) return null;
        let how = 'kept';
        mine = { sha: a.sha256, rev: now.rev };
        try {
          const dir = await folder(false), rev = newRev();
          await write(dir, IMAGE, file);
          await write(dir, ABOUT, new Blob([JSON.stringify({ kept: 1, ...a })]));
          await write(dir, WORK, new Blob([JSON.stringify({ ...now.work, rev })]));   // a new rev: this map is in a tab's hands again
          mine = { sha: a.sha256, rev };
        } catch { how = 'failed'; }
        told();
        return { how, work, about: a };
      });
    },
    /** Keep the work on the image kept (its `sha256`): 'kept' once written; else nothing is, and why (standing(), above; or 'failed': the browser would not write it). `over`: the user said that these points are to replace another tab's of the same image. */
    keepWork(sha256, work, { over = false } = {}) {
      return serial(async () => {
        const how = standing(await there(), sha256);
        if (how !== 'kept' && !(over && how === 'newer')) return how;
        const rev = newRev();
        try {
          await write(await folder(false), WORK, new Blob([JSON.stringify({ kept: 1, sha256, rev, fit: work.fit, points: work.points, licence: work.licence ?? null, opacity: work.opacity })]));
        } catch { return 'failed'; }
        mine = { sha: sha256, rev };
        told();
        return 'kept';
      }, 'failed');
    },
    /** Whether the map of `sha256` is still this store's, and still kept (standing(), above): asked when another tab says that it changed something. */
    check: (sha256) => serial(async () => standing(await there(), sha256)),
    /** The map in the folder that is not this store's, to say what it is: { name (null when its description cannot be read), points }, or null. */
    other: () => serial(async () => { const now = await there(); return now && !now.own ? { name: now.about?.name ?? null, points: now.points } : null; }),
    /** What was read cannot be used: it is left where it is, and is no longer this store's to write over. */
    leave() { mine = null; },
    /**
     * What is kept, checked: { file, about, work, sha, rev }, the file under its own name, or null. A copy that is not whole is let go, unless
     * there are control points with it: those are given with `file` null (and `about` null when that is what cannot be read), are left where
     * they are, and are not this store's to write over.
     */
    read() {
      return serial(async () => {
        let dir;
        try { dir = await folder(false); } catch { return null; }
        const about = aboutOf(await readJson(dir, ABOUT));
        let blob = null;
        try { blob = await (await dir.getFileHandle(IMAGE)).getFile(); } catch { blob = null; }
        const work = await readJson(dir, WORK), rev = revOf(work);
        if (!about || !blob || blob.size !== about.size) {
          mine = null;
          const points = about ? workOf(work, about).points : loosePoints(work);
          if (points.length) return { file: null, about, work: { points }, sha: about?.sha256 ?? work.sha256 ?? null, rev };
          await clearMap(root, { rest: true }); return null;
        }
        mine = { sha: about.sha256, rev };
        return { file: new File([blob], about.name, { type: about.type }), about, work: workOf(work, about), sha: about.sha256, rev };
      });
    },
    /**
     * Let it all go, after any write in flight: working data is not kept; or, with the `sha256` of the map in hand, the user's "Forget this map",
     * which does not take another map, with control points, that another tab has put there since (nor, given the `rev` it was read with, the same
     * map when a tab has written it since). 'gone', 'elsewhere' (that other map stays), or 'failed': the browser would not let it go, and it is still kept.
     */
    forget(sha256 = null, { rev } = {}) {
      return serial(async () => {
        const now = sha256 ? await there() : null, other = !!now && !now.own && now.points > 0 && (now.sha !== sha256 || (rev !== undefined && now.rev !== rev));
        if (!other && !(await clearMap(root, { rest: true }))) { told(); return 'failed'; }
        mine = null;
        if (other) return 'elsewhere';
        told();
        return 'gone';
      }, 'failed');
    },
    /** Every write asked so far is done. */
    settled: () => queue,
  };
}

// ---- What the tool remembers of how it is used (not working data: two choices, in this browser's localStorage) ----
// Which of the two panes is shown ('both' | 'image' | 'world', or null: not chosen, so the width decides), and whether
// the places near a click are to be offered ('yes' | 'no', or null: not asked yet). Kept as the background map's
// choice is (src/chora/basemaps.js): no file, no name, nothing of the map. What is read back is checked, as above.
export const PREFS = 'plato-tools.georef.prefs';
export const SHOW_CHOICES = ['both', 'image', 'world'];
/** What the kept text says, checked: { show, nearby }, each null when not said or not one of its choices. */
export function prefsOf(v) {
  const o = v && typeof v === 'object' ? v : {};
  return { show: SHOW_CHOICES.includes(o.show) ? o.show : null, nearby: o.nearby === 'yes' || o.nearby === 'no' ? o.nearby : null };
}
/**
 * The choices kept: { read(), set(part) }. `storage()` can be replaced, for the tests. Nothing is held between calls while the
 * storage answers: every read is of the storage itself, and a set changes only the part given in what the storage says NOW. Another
 * tab may have changed the answer about nearby places since this one last looked, and a tab that held its own copy would go on
 * sending under a consent since withdrawn, and write it back with its next change of pane. A browser that refuses storage keeps
 * the choices for the page only.
 */
export function georefPrefs({ storage = () => globalThis.localStorage } = {}) {
  let own = null;   // only where the storage refuses
  const read = () => {
    let text;
    try { text = storage().getItem(PREFS); } catch { return { ...(own ?? prefsOf(null)) }; }
    try { return prefsOf(JSON.parse(text ?? 'null')); } catch { return prefsOf(null); }
  };
  return {
    read,
    set(part) {
      const next = prefsOf({ ...read(), ...part });
      try { storage().setItem(PREFS, JSON.stringify(next)); own = null; } catch { own = next; /* storage refused: kept for this page only */ }
      return { ...next };
    },
  };
}

// How the tool's page is used (not working data): the drawing mode chosen (null: not chosen yet, so Point), and whether the control points'
// pane and the fit's notes were left open. Kept in this browser apart from the preferences above, under its own key.
export const UI_PREFS = 'plato-tools.georef.ui';
export const DRAW_MODES = ['point', 'box'];
/**
 * What the kept text says, checked: { draw, points, fit, read, takePos, takeName }. `read`: whether a name is read from the image when a box is drawn
 * (null: not chosen; the first reading the user asks for sets it true, and the checkbox sets it either way); `takePos` and `takeName`: what a record
 * chosen from the list gives the point, its position and its modern name (both on until switched off).
 */
export function uiOf(o) {
  return { draw: DRAW_MODES.includes(o?.draw) ? o.draw : null, points: o?.points === true, fit: o?.fit === true, read: o?.read === true ? true : o?.read === false ? false : null, takePos: o?.takePos !== false, takeName: o?.takeName !== false };
}
export function georefUi({ storage = () => globalThis.localStorage } = {}) {
  let own = null;
  const read = () => { try { return uiOf(JSON.parse(storage().getItem(UI_PREFS) ?? 'null')); } catch { return own ?? uiOf(null); } };
  return {
    read,
    set(part) {
      const next = uiOf({ ...read(), ...part });
      try { storage().setItem(UI_PREFS, JSON.stringify(next)); own = null; } catch { own = next; }
      return next;
    },
  };
}
