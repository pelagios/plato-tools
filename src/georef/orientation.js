// The pixels of a map image AS STORED in its file, whatever a camera's orientation note says (EXIF tag 0x0112, 1 to 8).
//
// A browser turns a photograph as its note asks when it decodes it, and (measured in Chromium, Firefox and WebKit, e2e and
// docs/plans/georeference-a-map.md) createImageBitmap's { imageOrientation: 'none' } does NOT stop it: JPEG and PNG come out
// turned in all three, WebP (whose note no browser follows) comes out as stored. Control points, the world file and the tiles
// are counted in the file's own grid, which is what a GIS reads, so this module reads the note itself and, where this browser
// is found to have turned the picture, turns it back (exactly: a quarter turn, a half turn or a flip moves pixels, it changes none).
// Pure parts (the reading, the matrices) are tested in Node; decodeStored needs createImageBitmap and a canvas, in a page or a worker.

const TIFF_CAP = 65536;      // the most of an EXIF block that is read

const ascii = (b, at, s) => b.length >= at + s.length && [...s].every((c, k) => b[at + k] === c.charCodeAt(0));

/** What the first bytes say a file is: 'jpeg', 'png', 'webp', 'tiff' (a TIFF's header, classic or BigTIFF), or null. */
export function kindOf(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 'PNG')) return 'png';
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'webp';
  if ((ascii(b, 0, 'II') && (b[2] === 42 || b[2] === 43) && b[3] === 0) || (ascii(b, 0, 'MM') && b[2] === 0 && (b[3] === 42 || b[3] === 43))) return 'tiff';
  return null;
}

/** The orientation (1 to 8) in a TIFF block b[t..end) (byte order, 42, the first directory), or null. */
function tiffOrientation(b, t, end) {
  end = Math.min(b.length, end);
  const little = b[t] === 0x49 && b[t + 1] === 0x49;
  if (!little && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return null;
  const u16 = (o) => (o >= t && o + 2 <= end ? (little ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]) : NaN);
  const u32 = (o) => (o >= t && o + 4 <= end ? (little ? b[o] + b[o + 1] * 256 + b[o + 2] * 65536 + b[o + 3] * 16777216 : b[o] * 16777216 + b[o + 1] * 65536 + b[o + 2] * 256 + b[o + 3]) : NaN);
  if (u16(t + 2) !== 42) return null;
  const dir = t + u32(t + 4), n = u16(dir);
  if (!Number.isFinite(n)) return null;
  for (let k = 0; k < n; k++) {
    const e = dir + 2 + 12 * k;
    // One SHORT, as EXIF has it: Chromium and Firefox follow no other (measured), so one of another type turns nothing and is no note.
    if (u16(e) === 0x0112) { const v = u16(e + 8); return u16(e + 2) === 3 && u32(e + 4) === 1 && v >= 1 && v <= 8 ? v : null; }
  }
  return null;
}
/** An EXIF block b (PNG's eXIf, WebP's EXIF; a leading "Exif\0\0" is allowed): its orientation or null. */
const blockOrientation = (b) => tiffOrientation(b, ascii(b, 0, 'Exif\0\0') ? 6 : 0, b.length);

/**
 * A JPEG's segments, walked by their lengths to the picture itself: { orientation (of the first APP1 "Exif", or null), width, height (of the
 * frame header: the size as stored; null when there is none) }. However far in the EXIF block lies: a browser finds it after 256 KB of other
 * segments (a long colour profile, say) as well as at the start. `get(at, n)` reads bytes.
 */
async function jpegHead(get) {
  const out = { orientation: null, width: null, height: null };
  let met = false;
  for (let i = 2, guard = 0; guard < 1e5; guard++) {
    const h = await get(i, 4);
    if (h.length < 4 || h[0] !== 0xff) return out;
    const marker = h[1];
    if (marker === 0xff) { i++; continue; }                                    // padding before a marker
    if (marker === 0xda || marker === 0xd9) return out;                         // the picture itself begins
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    const len = (h[2] << 8) | h[3];
    if (len < 2) return out;
    if (marker === 0xe1 && !met && len >= 16) {
      const b = await get(i + 4, len - 2);
      if (ascii(b, 0, 'Exif\0\0')) { met = true; out.orientation = tiffOrientation(b, 6, b.length); }
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && len >= 7) {
      const b = await get(i + 4, 5);
      if (b.length === 5) { out.height = (b[1] << 8) | b[2]; out.width = (b[3] << 8) | b[4]; }
    }
    i += 2 + len;
  }
  return out;
}
const reader = (blob) => async (at, n) => new Uint8Array(await blob.slice(at, at + n).arrayBuffer());

/**
 * The orientation a file's EXIF data asks for (1 to 8; 1 is "as stored") for a JPEG, a PNG (its eXIf chunk) or a WebP (its EXIF
 * chunk; a TIFF's own tag is read by its reader, src/engine/georef/tiff-read.js, and given with its pixels), or null when it says none, is none of those, or is cut short or garbled (never guessed, never thrown).
 * `src`: a Blob or Uint8Array. A PNG's and WebP's chunks are walked by their lengths (the block may follow the picture), reading only their headers.
 */
export async function exifOrientation(src) {
  try {
    const blob = src instanceof Blob ? src : new Blob([src ?? new Uint8Array(0)]);
    const get = reader(blob);
    const head = await get(0, 12), kind = kindOf(head);
    if (kind === 'jpeg') return (await jpegHead(get)).orientation;
    if (kind === 'png') {
      for (let at = 8, guard = 0; at + 8 <= blob.size && guard < 1e6; guard++) {
        const h = await get(at, 8), len = h[0] * 16777216 + h[1] * 65536 + h[2] * 256 + h[3];
        if (ascii(h, 4, 'eXIf')) return len >= 8 && len <= TIFF_CAP && at + 12 + len <= blob.size ? blockOrientation(await get(at + 8, len)) : null;
        if (ascii(h, 4, 'IEND')) return null;
        at += 12 + len;
      }
      return null;
    }
    if (kind === 'webp') {
      for (let at = 12, guard = 0; at + 8 <= blob.size && guard < 1e6; guard++) {
        const h = await get(at, 8), len = h[4] + h[5] * 256 + h[6] * 65536 + h[7] * 16777216;
        if (ascii(h, 0, 'EXIF')) return len >= 8 && len <= TIFF_CAP && at + 8 + len <= blob.size ? blockOrientation(await get(at + 8, len)) : null;
        at += 8 + len + (len & 1);
      }
      return null;
    }
    return null;
  } catch { return null; }
}

/**
 * The matrix [a, b, c, d, e, f] (canvas setTransform) that carries a picture w by h as stored to the picture orientation n asks to
 * be shown: (x, y) goes to (a x + c y + e, b x + d y + f). Orientations 5 to 8 swap the width and the height.
 */
export function showMatrix(n, w, h) {
  switch (n) {
    case 2: return [-1, 0, 0, 1, w, 0];
    case 3: return [-1, 0, 0, -1, w, h];
    case 4: return [1, 0, 0, -1, 0, h];
    case 5: return [0, 1, 1, 0, 0, 0];
    case 6: return [0, 1, -1, 0, h, 0];
    case 7: return [0, -1, -1, 0, h, w];
    case 8: return [0, -1, 1, 0, 0, w];
    default: return [1, 0, 0, 1, 0, 0];
  }
}
/** The inverse of a matrix from showMatrix. */
export function inverse([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
/** The size as stored of a picture shown W by H when orientation n asks for it turned. */
export const storedSize = (n, W, H) => (n >= 5 ? { width: H, height: W } : { width: W, height: H });

// Two pixels by one, each carrying orientation 6 (a quarter turn clockwise): one picture of each kind. A browser that follows the
// note under { imageOrientation: 'none' } decodes it one pixel wide and two high.
const PROBES = {
  jpeg: '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDFoooryz7w/9k=',
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAGmVYSWZNTQAqAAAACAABARIAAwAAAAEABgAAAAAAANZnS2kAAAAPSURBVHicY/zPwMDAwAAABggBActHdnUAAAAASUVORK5CYII=',
  webp: 'UklGRlAAAABXRUJQVlA4WAoAAAAIAAAAAQAAAAAAVlA4TA8AAAAvAQAAAAcQ/Y/+ByKi/wEARVhJRhoAAABNTQAqAAAACAABARIAAwAAAAEABgAAAAAAAA==',
};
const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const asked = new Map();
/** Whether this browser, asked for { imageOrientation: 'none' }, still turns a picture of this kind as its note says. Found once per kind and kept. */
export function followsNote(kind) {
  if (!asked.has(kind)) {
    asked.set(kind, (async () => {
      try {
        const bin = atob(PROBES[kind]), bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: MIME[kind] }), { imageOrientation: 'none', colorSpaceConversion: 'none' });
        const turned = bmp.height > bmp.width; bmp.close();
        return turned;
      } catch { return false; }
    })());
  }
  return asked.get(kind);
}

/**
 * The picture of a file as stored, and the orientation its note asks for (null when it asks none or 1): { bitmap, orientation }.
 * `tiff`, `onProgress`: see above (only a TIFF uses them).
 * `blob`: the file (a Blob or File). Rejects, as createImageBitmap does, when it cannot be decoded. When the browser has turned the
 * picture, it is turned back onto a canvas of the stored size (one bitmap is held while the other is made).
 */
export async function decodeStored(blob, { tiff = null, onProgress = null } = {}) {
  // A TIFF no browser reads: `tiff(blob, { onProgress })` is the page's (a worker, src/georef/tiff-page.js) or a worker's own (src/georef/tiff-bitmap.js),
  // and gives { bitmap, orientation } with the pixels as stored and the file's own orientation tag (never applied here: nothing was turned).
  if (kindOf(new Uint8Array(await blob.slice(0, 12).arrayBuffer())) === 'tiff') {
    if (!tiff) throw new Error('no TIFF reader given');
    const got = await tiff(blob, { onProgress });
    return { bitmap: got.bitmap, orientation: got.orientation && got.orientation > 1 ? got.orientation : null };
  }
  // colorSpaceConversion 'none': the pixel values as STORED. Without it Chromium applies a PNG's gAMA or iCCP and a JPEG's ICC profile
  // (a 3 by 1 PNG with gAMA 1.0 and pixels (100,100,100), (10,200,30), (250,128,5) came out (168,168,168), (56,229,96), (253,188,38)).
  // Firefox keeps the stored values either way; WebKit converts whatever is asked (measured; DEVELOPERS.md, colour profiles).
  let bitmap = await createImageBitmap(blob, { imageOrientation: 'none', colorSpaceConversion: 'none' });
  const n = await exifOrientation(blob), orientation = n && n > 1 ? n : null;
  if (!orientation) return { bitmap, orientation: null };
  const kind = kindOf(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  // For a quarter turn of a JPEG that is not square its own frame header says whether it was turned; else what this browser does with a probe picture
  // (Firefox does not follow a note that comes after another APP1, an XMP block, though it follows the probe's: measured).
  const frame = kind === 'jpeg' && orientation >= 5 ? await jpegHead(reader(blob)) : null;
  const turned = frame?.width && frame.width !== frame.height ? bitmap.width === frame.height && bitmap.height === frame.width : !!kind && await followsNote(kind);
  if (turned) {
    const { width, height } = storedSize(orientation, bitmap.width, bitmap.height);
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const g = c.getContext('2d', { willReadFrequently: true });   // in ordinary memory, as the TIFF's (src/georef/tiff-bitmap.js says why)
    g.imageSmoothingEnabled = false;
    g.setTransform(...inverse(showMatrix(orientation, width, height)));
    g.drawImage(bitmap, 0, 0);
    bitmap.close();
    bitmap = await createImageBitmap(c);
    c.width = c.height = 0;
  }
  return { bitmap, orientation };
}
