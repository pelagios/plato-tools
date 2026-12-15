// The web map tiles the tool has just written, shown on its world map (slice 2 of docs/plans/georeference-a-map.md,
// 4.6): the PMTiles file in this browser's private storage, read a tile at a time by the pmtiles library, and given
// to MapLibre through a protocol of the page's own (plato-georef://z/x/y). What is drawn is then the file itself, as
// a web map would draw it, not the image. Nothing is asked of any site: the file is the page's own (the
// permissions' transformRequest lets this protocol through for that reason, a tile address of it only).
//
// Chora's relief protocol (plato-relief://, src/chora/relief.js) is not reused: it reads one fixed file of this site
// and tones every tile.
import { addProtocol } from 'maplibre-gl';
import { PMTiles, FileSource } from 'pmtiles';

export const PROTOCOL = 'plato-georef';
export const SOURCE = 'georef-tiles', LAYER = 'georef-tiles';
/** A tile address of the protocol, and nothing else. */
export const TILE_ADDRESS = /^plato-georef:\/\/(\d+)\/(\d+)\/(\d+)$/;

// A tile the file does not have: transparent.
const EMPTY = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
let archive = null, registered = false, served = 0;
/** How many tiles of the file have been given to the map since it was opened (for the browser checks). */
export const servedCount = () => served;

/** The tile z/x/y of the file open now: its bytes, or null where it has none (or no file is open). */
export async function tile(z, x, y, signal) {
  if (!archive) return null;
  const t = await archive.getZxy(z, x, y, signal);
  return t?.data ? new Uint8Array(t.data) : null;
}
function register() {
  if (registered) return;
  registered = true;
  addProtocol(PROTOCOL, async (params, abort) => {
    const m = TILE_ADDRESS.exec(params.url);
    if (!m) throw new Error(`Not a tile of the map image: ${params.url}`);
    const t = await tile(+m[1], +m[2], +m[3], abort?.signal);
    if (t) served++;
    return { data: (t || EMPTY).buffer };
  });
}
/**
 * Open `file` (the PMTiles archive, a File or Blob) and read its header: { minZoom, maxZoom, bounds, tileType,
 * tiles }. It becomes the file the protocol serves, in place of any before it.
 */
export async function open(file) {
  register();
  const pm = new PMTiles(new FileSource(file));
  const h = await pm.getHeader();
  archive = pm; served = 0;
  return { minZoom: h.minZoom, maxZoom: h.maxZoom, bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat], tileType: h.tileType, tiles: h.numAddressedTiles, metadata: await pm.getMetadata() };
}
/** Let the file go: the protocol then answers with nothing but transparent tiles. */
export function close() { archive = null; }

/** The tiles on the map `map`, above everything: its source and layer, from what open() gave. Put in place of any there. */
export function add(map, header, opacity = 1) {
  remove(map);
  map.addSource(SOURCE, { type: 'raster', tiles: [`${PROTOCOL}://{z}/{x}/{y}`], tileSize: 256, minzoom: header.minZoom, maxzoom: header.maxZoom, bounds: header.bounds });
  map.addLayer({ id: LAYER, type: 'raster', source: SOURCE, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } });
}
export function remove(map) {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
