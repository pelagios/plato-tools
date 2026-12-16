// What the permissions panel and the "Needs permission" lines say, in one place: plain British
// English. The panel itself is src/lib/permissions-panel.js; what a permission is, permissions-core.js.

/** The promise, said once on the main page and as the panel's opening sentence. */
export const PROMISE = 'Your files stay on your computer, and nothing is sent to any other site unless you allow it.';

/** Each category: its heading, and what a site of that kind learns. */
export const CATEGORY_WORDS = {
  basemap: { heading: 'Background maps', learns: 'A background map’s provider sees which part of the world you look at, and your address on the internet, as any website does.' },
  iiif: { heading: 'Historical maps', learns: 'A historical map’s server sees which map you view, and which parts of it; so does the site its description (its manifest) or its georeference is on. Tracing from a map asks its server for the part you click, in more detail. Wikimedia Commons, asked for a map by its file name, sees which file that is and that it was fetched, and is told the name of the tool that asks; nothing is ever written or uploaded there.' },
  allmaps: { heading: 'Georeferences', learns: 'Allmaps learns which map a georeference was looked for. Opening a map in the Allmaps Editor sends Allmaps the map’s address.' },
  gazetteer: { heading: 'Gazetteers', learns: 'A gazetteer sees the names you look up in it, and their language where one is sent with them. Wikidata also sees the coordinates of each place searched before an item is made for it (it is asked for items near that point), and, when your new items are read back, the Wikidata user name you type.' },
  linked: { heading: 'Linked sites', learns: 'A site your data links to sees which of its pages you open.' },
  collaborate: { heading: 'Projects kept in WHG', learns: 'The World Historical Gazetteer keeps each project you save to it whole, as a project file holds it: your workflow, your answers, the files in it, the review with its decisions and the reviewer’s name. Anyone you give a share link to can read it too. It is asked only when you save, open, delete or share a project there, or open a share link.' },
  llm: { heading: 'Language-model services', learns: 'A language-model service learns every word of the text you send it, and which key sent it. What it does with them, keeping them or learning from them, is under its own terms, which these tools do not know. It may charge for each use of your key: the tools show an estimate before anything is sent, and stop at the ceiling you set, but the service’s own bill is the one that counts.' },
};

/** The services the tools know by name. */
export const SERVICE_NAMES = {
  'basemap:openfreemap': 'OpenFreeMap',
  'basemap:osm': 'OpenStreetMap',
  // Its tiles are served by the University of Iowa Libraries, which sees the part of the world looked at (the category's words).
  'basemap:cawm': 'Consortium of Ancient World Mappers',
  // Its tiles are served by the University of Gothenburg, which sees the part of the world looked at.
  'basemap:dare': 'Digital Atlas of the Roman Empire',
  'basemap:carto': 'CARTO',
  'iiif:commons': 'Wikimedia Commons',
  'allmaps:allmaps': 'Allmaps',
  'gazetteer:whg': 'World Historical Gazetteer',
  'gazetteer:wikidata': 'Wikidata',
  'collaborate:whg': 'World Historical Gazetteer Workbench',
  'llm:anthropic': 'Anthropic',
};

/** How a service on more than two sites is named in short. */
export const SITES_IN_SHORT = {
  'basemap:carto': 'CARTO’s map servers (basemaps.cartocdn.com and its tile servers)',
  'iiif:commons': 'commons.wikimedia.org (which describes each file), and upload.wikimedia.org and thumb.wikimedia.org (which send the images)',
};

/** A permission's name for people: a known service's, else its site's host. */
export function nameOf(cat, subj) {
  const k = `${cat}:${subj}`;
  if (SERVICE_NAMES[k]) return SERVICE_NAMES[k];
  try { return new URL(subj).host; } catch { return subj; }
}

const listOf = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export const PANEL = {
  title: 'Permissions',
  shared: 'These tools are on plato.pelagios.org, which they share with PLATO’s own pages (its guide and its specification). So what this browser keeps for them (your permissions, your choices, keys such as a pasted background map’s or the World Historical Gazetteer token if you remember it, and your working data) can be read, on this computer only, by any page of plato.pelagios.org.',
  sitesHeading: 'Sites these tools may ask',
  sitesIntro: 'Each is asked only once you allow it. “Not decided” means a tool will ask you first; “Never” means the tool does without it, and does not ask again.',
  links: 'A link in your data (to a source, say, or to an ORCID) is followed only when you click it: that is a visit you make yourself, outside these permissions, and the site visited is told nothing of this page.',
  allowed: 'Allowed',
  undecided: 'Not decided',
  never: 'Never',
  allowTab: 'Allow for this tab',
  forTab: 'Allowed for this tab only.',
  added: (date) => (date ? `Added on ${date}.` : 'Added in this browser.'),
  sitesOf: (origins) => `Asks ${listOf(origins.map((o) => o.replace(/^https:\/\//, '')))}.`,
  // A service on many sites is named in short, with the whole list on request.
  sitesShort: (key, origins) => `Asks ${SITES_IN_SHORT[key] || `${origins[0].replace(/^https:\/\//, '')} and ${origins.length - 1} more of its servers`}.`,
  allSites: (n) => `All ${n} sites`,
  keyHeld: 'its address may hold a key',
  reloadNote: 'Allowed: it can be used once the page is reloaded.',
  reload: 'Reload the page now',
  reloadKept: 'What you have open is kept.',
  reloadAsks: 'Something you have open would be lost: you will be asked first.',
  reloadLoses: 'Reloading the page now would lose:',
  reloadAnyway: 'Reload anyway',
  reloadCancel: 'Cancel',
  forgetAll: 'Forget all permissions',
  forgotAll: 'All permissions are forgotten.',
  none: 'No other site has been allowed.',
  close: 'Close',
  tokenHeading: 'World Historical Gazetteer token',
  tokenHeld: (remembered) => (remembered
    ? 'A token is remembered in this browser, and stays after the tab is closed. It is never shown, and is sent only to the World Historical Gazetteer.'
    : 'A token is held for this tab, and is forgotten when the tab is closed. It is never shown, and is sent only to the World Historical Gazetteer.'),
  tokenRevoke: 'Forgetting it here does not revoke it: only regenerating it in the World Historical Gazetteer does, and then every copy of the old one stops working.',
  tokenNone: 'No token is held.',
  tokenRemember: 'Remember my token in this browser',
  tokenRememberNote: 'Remembered, it stays after the tab is closed, and any page of plato.pelagios.org open on this computer could read it. Not remembered, it is forgotten when the tab is closed.',
  tokenForget: 'Forget the token',
  llmKeysHeading: 'Language-model keys',
  llmKeysNone: 'No key is held.',
  llmKeyHeld: (name, origins) => `${name}: a key is held for this tab. It is never saved, never shown, and is sent only to ${listOf(origins.map((o) => o.replace(/^https:\/\//, '')))}.`,
  llmKeysNote: 'A key is forgotten when the tab is closed or the page reloaded, and when you forget the service’s permission above. Forgetting it here does not revoke it: only its provider can. Use a key with a spending limit.',
  llmKeyForget: 'Forget the key',
  rememberedHeading: 'Remembered in this browser',
  rememberedNone: 'Nothing else is remembered.',
  forget: 'Forget',
  workHeading: 'Your working data',
  keepWork: 'Keep my working data between visits',
  keepWorkNote: 'The map keeps the dataset you opened, your drawings not yet saved, the historical maps you showed, and the file it last wrote, in this browser, so that you can carry on next time. Turned off, they are cleared when you next open the map, and the file it wrote is cleared once you have saved it: save your drawings before you leave. Methodos keeps each workflow you follow (its steps, and references to your files by name, size and SHA-256), a copy of the file you began it with and the files its steps made, so that they are chosen again for the next step after a reload, until you leave the workflow or clear them, and, where the browser allows, a link to the file you began with, and, for a workflow saved to WHG or opened from it, which project it is there (its id and version, never a token). Turned off, these last for the tab only, and what was kept is cleared at once. Krisis keeps your progress in a match review as you make it (the review as “Save the review” would write it: its suggestions, your decisions, flags and notes, and the reviewer’s name where the review records it), for the 20 reviews you last worked on, so that it is put back when you open the review again after a reload or another day; “Clear what is kept”, under the review, clears it. Turned off, it lasts for the tab only, and what was kept is cleared at once. The file you last chose in “Choose your data” (or saved in Chora) is kept too, for as long as you want it: offered there when you come back (“Use it” or “Forget it”). It goes when you choose another, forget it (there, or below), clear a workflow’s files, or turn this off. Turned off, it is not kept, and what was kept is cleared at once.',
  keptFile: (what) => `Kept from your last choice in “Choose your data”: ${what}.`,
  keptNone: 'No file of yours is kept.',
  keptForget: 'Forget it',
  persist: 'Keep large datasets’ working files (ask the browser for persistent storage)',
  persistNote: 'A browser short of space may clear a site’s files, the working copy of a large dataset among them. Ticked, the browser is asked once to keep them; some browsers ask you, some decide for themselves. The answer cannot be undone from here: clearing this site’s data in the browser does that.',
  persistResult: {
    granted: 'The browser agreed: it will not clear these files to make room.',
    refused: 'The browser did not agree: it may still clear these files when it runs short of space.',
    unsupported: 'This browser cannot be asked to keep them.',
  },
  count: (n) => (n ? `${n} allowed` : 'none allowed'),
  notProtected: 'This browser did not show that it enforces the page’s protection, so no other site is asked from this page, whatever is allowed.',
};

/** The line Chora shows for a pasted basemap remembered as the choice, which is never used until asked for in this load. */
export const REMEMBERED_BASEMAP = {
  line: (name) => `${name} is remembered as your choice. A pasted background map is not loaded until you ask, each time this page opens.`,
  use: 'Use it now',
};

/** What is remembered in this browser, besides permissions: each key's description. */
export const REMEMBERED = {
  'plato-tools.reviewer': { label: 'Your name and ORCID, as the reviewer of matches (Krisis)' },
  'chora-contributor': { label: 'Your name and ORCID, as the one drawing on the map' },
  'chora-basemaps': { label: 'The background maps you pasted on the map. Their addresses may hold a key (a password of yours with their provider).' },
};

/**
 * What the page says in the console about the canary, once per load: the browser itself reports the
 * test request it refused ("Connecting to 'data:text/plain,canary' violates … connect-src"), which
 * looks alarming and which no page can silence.
 */
export const CANARY_LOG = {
  enforced: 'PLATO tools: the blocked request to data:text/plain,canary above is a deliberate test that this page’s protection is switched on. It was blocked, as it should be.',
  notEnforced: (why) => `PLATO tools: ${PANEL.notProtected}${why ? ` (${why})` : ''}`,
};

/** What a reload would lose on the main page, said in the panel before it reloads. */
export const RELOAD_LOSES = {
  files: (names) => `The file${names.length === 1 ? '' : 's'} you chose (${names.join(', ')}): you would choose ${names.length === 1 ? 'it' : 'them'} again.`,
  running: 'The check, conversion or comparison running now, and its result.',
  review: (n) => `${n} decision${n === 1 ? '' : 's'} in your match review not yet saved: save the review first.`,
  drawing: 'The line or area you are drawing, not yet finished.',
  pasted: 'The address in the box for pasting a background map, not yet added.',
  saving: 'The save running now.',
  tracing: 'The trace being proposed now, not yet accepted.',
};

/** The one line a feature shows while it waits for a permission. */
export const NEEDS = {
  line: (name) => `Needs permission: ${name}`,
  names: (names) => listOf(names),
  open: 'Permissions…',
  reload: (name) => `${name} is allowed, and can be used once the page is reloaded.`,
};

/** Why a request was not made (PermissionError), in words. Never the address itself: it may hold a key. */
export const REFUSED = {
  address: (site) => `${site || 'That address'} is not a site this permission covers.`,
  undecided: (name) => `${name} has not been allowed: see Permissions.`,
  never: (name) => `${name} is set to Never in Permissions.`,
  reload: (name) => `${name} was allowed after this page loaded: it can be reached once the page is reloaded.`,
  unprotected: () => 'This browser did not show that it enforces the page’s protection, so no other site is asked from this page.',
  insecure: (site) => `${String(site).replace(/^http:\/\//, '')} is reached only over plain http, which these tools do not use: ask for its https address, or its holder for one.`,
  redirect: (site) => `${site} answered by sending the request elsewhere, which is not followed, so its answer was not used.`,
  moved: (site, landed) => `${site} sent the request on to ${landed}, another site, so its answer was not used.`,
  network: (site) => `${site} could not be reached; it may not allow other sites to read it.`,
  noKey: (name) => `No key is held for ${name}: type one in. It is kept for this tab only, and sent only to ${name}.`,
};
