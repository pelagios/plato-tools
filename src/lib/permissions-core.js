// The pure core of the toolbox's permissions: what a permission is, which sites each one lets the
// tools ask, and the Content Security Policy that follows from a set of them. No storage, no page, no
// imports, so that the command line can use it and so that the build can put it, as it is, into the
// first script of each page's <head> (scripts/vite-csp.mjs strips the word `export` and wraps it):
// keep it free of imports and of `export { … }` lists, and write nothing here that needs a page.
//
// A permission is (category, subject). The category is what the site learns:
// - basemap: a basemap's provider (a REGISTRY id, or the site of a basemap you pasted), which sees
//   which part of the world you look at;
// - iiif: a historical map's server (a site, or the REGISTRY's commons: Wikimedia Commons), which sees which map you view, and where;
// - allmaps: Allmaps' annotation service (a REGISTRY id), which learns which map was looked for;
// - gazetteer: a gazetteer's service (the REGISTRY's whg or wikidata, or another service's site), which
//   sees the names you look up (Wikidata, the coordinates too: it is asked for items near a place's point);
// - linked: a site a dataset links to (a site), which sees which of its pages you open;
// - collaborate: a service that keeps the projects you save in it (the REGISTRY's whg: WHG's Workbench),
//   which holds everything in them, and whose share links let others read them;
// - llm: a language-model service (the REGISTRY's anthropic, or the site of another, such as Ollama on this
//   computer), which learns every word of the text sent to it, and which key sent it.
// Its state is 'allowed', 'never', or, when nothing is recorded, 'undecided'.

/** The categories, each with whether a subject may be a site (an origin) rather than a REGISTRY id. */
export const CATEGORIES = {
  basemap: { sites: true },
  iiif: { sites: true },
  allmaps: { sites: false },
  gazetteer: { sites: true },
  linked: { sites: true },
  collaborate: { sites: false },
  llm: { sites: true },
};

/**
 * The services the tools know by name, by category: each declares EVERY site it asks (a style's
 * glyphs, sprites and tiles may be on sites other than its own: CARTO's are on six). Their names, for
 * people, are in permission-words.js.
 */
export const REGISTRY = {
  basemap: {
    openfreemap: { origins: ['https://tiles.openfreemap.org'] },
    osm: { origins: ['https://tile.openstreetmap.org'] },
    cawm: { origins: ['https://cawm.lib.uiowa.edu'] },
    dare: { origins: ['https://dh.gu.se'] },
    carto: { origins: ['https://basemaps.cartocdn.com', 'https://tiles.basemaps.cartocdn.com', 'https://tiles-a.basemaps.cartocdn.com', 'https://tiles-b.basemaps.cartocdn.com', 'https://tiles-c.basemaps.cartocdn.com', 'https://tiles-d.basemaps.cartocdn.com'] },
  },
  // Wikimedia Commons, asked for a map by its file name (src/engine/georef/commons.js): the API and the file's page; the original files; the smaller copies it makes.
  iiif: { commons: { origins: ['https://commons.wikimedia.org', 'https://upload.wikimedia.org', 'https://thumb.wikimedia.org'] } },
  allmaps: { allmaps: { origins: ['https://annotations.allmaps.org'] } },
  // Wikidata's API (src/engine/krisis/wikidata-search.js): the search before an item is made, and the reads that bring its Q-id back.
  gazetteer: { whg: { origins: ['https://whgazetteer.org', 'https://www.whgazetteer.org'] }, wikidata: { origins: ['https://www.wikidata.org'] } },
  linked: {},
  // WHG's Workbench, under https://whgazetteer.org/reconciliation/ (src/engine/workbench.js).
  collaborate: { whg: { origins: ['https://whgazetteer.org'] } },
  // Anthropic's Messages API (src/engine/hermes/text/providers/anthropic.js): the text, in parts, and the key's name in a header.
  llm: { anthropic: { origins: ['https://api.anthropic.com'] } },
};

export const STATES = ['allowed', 'never'];

// A plain origin, in lower case, with nothing after it: no path, no space, no quote, no semicolon, no
// wildcard; https, or http only for this computer (localhost, 127.0.0.1); a port, if any, of at most
// 65535 and without a leading zero. Only such a string ever reaches the policy, so nothing kept in
// storage can add a directive or widen one.
export const ORIGIN = /^https?:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[1-9][0-9]{0,4})?$/;
const ID = /^[a-z][a-z0-9-]{0,40}$/;

export function isOrigin(o) {
  if (typeof o !== 'string' || !ORIGIN.test(o)) return false;
  const m = /^(https?):\/\/([^:]+)(?::([0-9]+))?$/.exec(o);
  if (m[3] && Number(m[3]) > 65535) return false;
  return m[1] === 'https' || m[2] === 'localhost' || m[2] === '127.0.0.1';
}

/** The site (origin) of an http(s) address, or null. */
export function originOf(url) {
  try { const u = new URL(String(url)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null; } catch (e) { return null; }
}

/** The key a permission is kept under: 'category:subject'. */
export function keyOf(cat, subj) { return cat + ':' + subj; }

/** {cat, subj} from a key, or from a category and a subject; null for anything not a permission. */
export function parse(catOrKey, subj) {
  let cat = catOrKey;
  if (subj === undefined) {
    if (typeof catOrKey !== 'string') return null;
    const i = catOrKey.indexOf(':');
    if (i < 0) return null;
    cat = catOrKey.slice(0, i); subj = catOrKey.slice(i + 1);
  }
  if (typeof cat !== 'string' || typeof subj !== 'string' || !Object.prototype.hasOwnProperty.call(CATEGORIES, cat)) return null;
  if (ID.test(subj) && Object.prototype.hasOwnProperty.call(REGISTRY[cat], subj)) return { cat: cat, subj: subj };
  if (CATEGORIES[cat].sites && isOrigin(subj)) return { cat: cat, subj: subj };
  return null;
}

/** Every site a permission lets the tools ask; [] for anything not a permission. */
export function originsFor(cat, subj) {
  const p = parse(cat, subj);
  if (!p) return [];
  return isOrigin(p.subj) ? [p.subj] : REGISTRY[p.cat][p.subj].origins.slice();
}

/**
 * Grants as kept ({key: {state, at, added}}), cleaned: an entry that is not a permission, or whose
 * state is not one of STATES, is dropped, whatever put it there.
 */
export function normalise(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    const g = raw[key], p = parse(key);
    if (!p || !g || typeof g !== 'object' || STATES.indexOf(g.state) < 0) continue;
    const clean = { state: g.state };
    if (typeof g.at === 'string' && g.at.length <= 40) clean.at = g.at;
    if (g.added === true) clean.added = true;
    out[keyOf(p.cat, p.subj)] = clean;
  }
  return out;
}

/**
 * A permission's state: 'allowed', 'never' or 'undecided'. `tab` is the keys allowed for this tab
 * only. Never beats allowing for the tab: a site refused for good stays refused.
 */
export function check(grants, cat, subj, tab) {
  const p = parse(cat, subj);
  if (!p) return 'undecided';
  const k = keyOf(p.cat, p.subj), g = grants && Object.prototype.hasOwnProperty.call(grants, k) ? grants[k] : null;
  if (g && g.state === 'never') return 'never';
  if (g && g.state === 'allowed') return 'allowed';
  if (tab && tab.indexOf(k) >= 0) return 'allowed';
  return 'undecided';
}

/** Every site the allowed permissions name, each once, sorted: what the policy lets the page reach. */
export function allowedOrigins(grants, tab) {
  const keys = Object.keys(grants || {}).concat(tab || []), out = [];
  for (const k of keys) {
    const p = parse(k);
    if (!p || check(grants, p.cat, p.subj, tab) !== 'allowed') continue;
    for (const o of originsFor(p.cat, p.subj)) if (isOrigin(o) && out.indexOf(o) < 0) out.push(o);
  }
  return out.sort();
}

/**
 * The Content Security Policy for these sites (each checked again here). The page and the workers
 * it makes from a blob: may connect to, and show images from, this site and these only.
 */
export function policyFor(origins) {
  const ok = (origins || []).filter(isOrigin);
  const sites = ok.length ? ' ' + ok.join(' ') : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:" + sites,
    "connect-src 'self' blob:" + sites,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/**
 * Chora's basemap consents from before there were permissions (a list of origins under
 * 'chora-basemap-consent'), as grants: a provider of the REGISTRY whose every site is in the list
 * becomes basemap:<id>; every other site in it, basemap:<site>, as a pasted basemap's. Grants already
 * made are not changed. Returns new grants; the caller removes the old key.
 */
export function migrateBasemapConsent(grants, legacy, now) {
  const out = Object.assign({}, grants || {});
  const list = (Array.isArray(legacy) ? legacy : []).filter(isOrigin);
  const used = [];
  const at = now || new Date().toISOString();
  for (const id of Object.keys(REGISTRY.basemap)) {
    const os = REGISTRY.basemap[id].origins;
    if (os.every((o) => list.indexOf(o) >= 0)) {
      if (!out[keyOf('basemap', id)]) out[keyOf('basemap', id)] = { state: 'allowed', at: at };
      used.push.apply(used, os);
    }
  }
  for (const o of list) {
    if (used.indexOf(o) >= 0 || out[keyOf('basemap', o)]) continue;
    out[keyOf('basemap', o)] = { state: 'allowed', at: at, added: true };
  }
  return out;
}

/**
 * Whether a site is one the tools refuse for being plain http (not https), a site elsewhere than this
 * computer: IIIF addresses often are. Such a site is never a permission (isOrigin); asking for one is
 * refused as 'insecure', with words, not thrown.
 */
export function isInsecure(o) {
  if (typeof o !== 'string') return false;
  const m = /^http:\/\/([a-z0-9.-]+)(:[0-9]+)?$/.exec(o);
  return !!m && m[1] !== 'localhost' && m[1] !== '127.0.0.1';
}

/**
 * The one rule for an answer to a request made under a permission, for the page's fetch and for a
 * Node one alike: null when it may be used; {kind: 'moved'} when it is a redirect (a browser's opaque
 * one, with redirect: 'manual', or Node's 3xx, whose Location is not followed either), or
 * {kind: 'moved', landed} when it came from a site that is not one of `sites`; {kind: 'network'} when
 * there is no answer. A status that is not a redirect (404, say) is the caller's to read.
 */
export function checkAnswer(r, url, sites) {
  if (!r) return { kind: 'network' };
  if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) return { kind: 'moved' };
  const landed = originOf(r.url || url);
  if (landed && (sites || []).indexOf(landed) < 0) return { kind: 'moved', landed: landed };
  return null;
}

/**
 * The command line has no settings: the flag is the consent. `gazetteer` (from --gazetteer, a REGISTRY
 * id or a service's address) and `allowHost` (from each --allow-host) become grants for that run
 * alone, to be read with check(). A value of --allow-host that names a service of the REGISTRY (allmaps,
 * say) grants that service; a site grants it for `hostCategory` only, the category of what the command
 * fetches (iiif for georeferences' maps), and with no hostCategory it is refused, not granted for every
 * category. A value that is not a site or a known service, or an http site, is returned in `refused`,
 * for the command to report.
 */
export function fromFlags(flags) {
  const grants = {}, refused = [];
  const f = flags || {};
  for (const g of [].concat(f.gazetteer || [])) {
    const s = String(g);
    const p = parse('gazetteer', s) || parse('gazetteer', originOf(s) || '');
    if (p) grants[keyOf(p.cat, p.subj)] = { state: 'allowed' }; else refused.push(s);
  }
  for (const h of [].concat(f.allowHost || [])) {
    const s = String(h);
    const service = Object.keys(REGISTRY).filter((c) => Object.prototype.hasOwnProperty.call(REGISTRY[c], s));
    if (ID.test(s) && service.length === 1) { grants[keyOf(service[0], s)] = { state: 'allowed' }; continue; }
    const o = isOrigin(s) ? s : originOf(s);
    const p = f.hostCategory && o ? parse(f.hostCategory, o) : null;
    if (p) grants[keyOf(p.cat, p.subj)] = { state: 'allowed' }; else refused.push(s);
  }
  return { grants: grants, refused: refused };
}
