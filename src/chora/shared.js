// What Chora's modules share: the element it is mounted in, what the page gave it, its published state, the map and
// the adoption (each set once, by mountChora in app.js); and what several of them change (`chora`, below). A variable that
// one module alone changes is that module's, exported, and read by the others through their import of it (which cannot
// change it). The modules use one another's functions both ways round (a dataset opened draws the tracing's panel, and
// tracing opens a dataset), so none calls another's as it is loaded: all begins with mountChora.

export let root = null;                // the element Chora is mounted in (mountChora)
export let host = {};                  // what the page gives it (mountChora)
export let state = null;               // window.__chora
export let mapApi = null, adopt = null;
/** Those five, set as Chora is mounted (mountChora, app.js), and by nothing else. */
export function setOnce(given) { ({ root = root, host = host, state = state, mapApi = mapApi, adopt = adopt } = given); }
export const $ = (id) => root.querySelector(`#chora-${id}`);

/** What more than one module changes. */
export const chora = {
  drafts: [], view: null, query: '',   // the drawings not yet saved; the place chosen, as the engine gives it; the query of the list
  exporter: null,        // "Make a map" (export-ui.js)
  offered: null,         // the button that saves the file last written, while the drawings are those it holds
  handed: null,          // the file the last save wrote, as handed to the page (host.saved): chosen there, and not to be removed while it is
  drawError: null,       // why the last drawing was not kept, shown in the card
  consultArmed: null,    // { placeId, record, name, … }: the next drawing of that place cites the record as consulted
  // Tracing a map into a new dataset (traced.js): what is kept of the tracings; the map the dataset open is traced
  // from (its key), or null; the page of the list of what is traced.
  tracings: null, traceKey: null, tracedAt: 0,
};

export const n = (x) => (x || 0).toLocaleString('en-GB');
export function boxOf(geoms) {
  let w = Infinity, s = Infinity, e = -Infinity, nn = -Infinity;
  const walk = (c) => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); nn = Math.max(nn, c[1]); } else c.forEach(walk); };
  for (const g of geoms) walk(g.coordinates);
  return w === Infinity ? null : [w, s, e, nn];
}
