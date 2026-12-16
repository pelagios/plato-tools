// A map named on Wikimedia Commons as the image to georeference: the pure part (slice 3 of
// docs/plans/georeference-a-map.md, 4.2 and 4.7). The SOURCE only: nothing here, or anywhere in the tool,
// writes to Commons or uploads anything.
//
//   parseTitle(typed)            what was typed (a File: title, or the address of a file's page) as { title } or { error }
//   infoAddress(title)           the one address asked about a file (api.php, action=query, prop=imageinfo, origin=*)
//   readInfo(json)               that answer, checked: { kind: 'found', file } | 'missing' | 'invalid' | 'unanswered'
//   licenceFrom(extmetadata)     the licence and author as Commons gives them, never guessed at
//   choiceOf(file, limits)       whether the original can be used, and if not why, and whether a smaller copy is offered
//   sourceFor(file, copy)        what is recorded of the image's origin; sourceOf(v) checks it when it is read back
//   createCommonsClient({fetch}) the requests themselves, by a fetch that is GIVEN (the page gives permissions.fetch):
//                                one at a time, a pause honoured and kept for the tab, the answer about a file kept for
//                                the session, a downloaded file kept only once the caller has checked it
//
// What Wikimedia asks of a client, as read on its policy pages on 16 December 2026 (DEVELOPERS.md): requests one
// after another (here one at a time; three at once is the most allowed), GET only, a Retry-After honoured on a 429,
// the answer about a file kept and not asked for twice, one download of a file. A page can read Retry-After only if
// Commons exposes it to other sites (Access-Control-Expose-Headers), which is NOT verified: when it cannot be read
// the pause is BACK_OFF's, longer each time running (5, 15, 60 seconds). A refusal that comes without the header
// that lets a page read it at all reaches the page as a failure of the network, so a pause follows EVERY failure of
// the network too. The pause is kept for the tab (the `memory` given), so that a reload does not end it.
// A browser cannot set User-Agent, so the tool names itself in Api-User-Agent on the API request alone
// (apiUserAgent; never a person's name or address). That header makes the browser ask Commons first whether it
// may be sent (a CORS preflight). Only the FIRST question ever asked with it, if it fails as the network does, is
// asked once more at once without it; whichever way that goes is remembered for the tab, and no later failure
// sends a second request. Whether Commons agrees to the header in a browser is NOT verified.
//
// Every address used is one of SITES, over https, and comes from imageinfo itself: Special:FilePath is never
// used, since it answers with a redirect, which permissions.fetch refuses.
import { licenceTerms } from '../agora/licence.js';
import { TOOL_NAME } from './author.js';

/** The three sites: the API and the file pages; the original files; the smaller copies Commons makes. */
export const SITES = Object.freeze(['https://commons.wikimedia.org', 'https://upload.wikimedia.org', 'https://thumb.wikimedia.org']);
/** The permission they are asked under (src/lib/permissions-core.js, REGISTRY.iiif.commons). */
export const PERMISSION = Object.freeze(['iiif', 'commons']);
const API = `${SITES[0]}/w/api.php`, PAGES = `${SITES[0]}/wiki/`;
const REPOSITORY = 'https://github.com/pelagios/plato-tools';

/** The width asked of Commons for the smaller copy: the widest it makes (it makes fixed widths only). */
export const COPY_WIDTH = 3840;
/** The largest original fetched, and the largest smaller copy, in bytes: 200 MB and 60 MB. */
export const MAX_BYTES = 200e6, MAX_COPY_BYTES = 60e6;
/**
 * The largest TIFF original fetched, in bytes (600 MB; a TIFF is mostly uncompressed pixels, the median on Commons is 117 MB, and a map of
 * the tool's 100 megapixels is 300 MB as RGB). The reason is memory: the bytes are held whole as the download arrives and are read
 * whole again for the fingerprint (Web Crypto has no incremental hash), and the browser then holds the decoded picture (4 bytes a pixel,
 * up to 400 MB) beside the file, which is also copied into the browser's private storage. Over it only the smaller copy is offered.
 */
export const MAX_TIFF_BYTES = 600e6;
/** The shortest pause after Commons asks for one (a 429), and the longest that is believed, in seconds. */
export const MIN_WAIT = 5, MAX_WAIT = 3600;
/** The pause, in seconds, when Commons names none that a page can read, or the network fails: the first, the second, and every later time running. */
export const BACK_OFF = Object.freeze([MIN_WAIT, 15, 60]);
/** How long a question to Commons may go unanswered before it is given up, in milliseconds. */
export const PATIENCE = 30000;
/** The kinds of image the tool can decode (src/georef/image.js, TYPES), and the one whose smaller copy is offered in its place. */
export const USABLE = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
const TIFF = 'image/tiff';

// ---- What was typed ------------------------------------------------------------------------------

const NOT_IN_A_NAME = /[#<>[\]{}|:/\\\u0000-\u001f\u007f]/;
const COMMONS_HOST = /^commons\.(m\.)?wikimedia\.org$/i;
/**
 * A file on Commons from what was typed: a title ("File:Saxton Hertfordshire.jpg", or the name alone with its
 * ending) or the address of the file's page on commons.wikimedia.org, with or without "https://" in front.
 * { title: 'File:…' }, the spaces as spaces and a "#…" at its end left off, or { error }: 'empty'; 'elsewhere'
 * (an address of another site); 'notFile' (a page that is not a file's); 'bad' (not a name a file could have).
 *
 * The title is made only to ASK with. Its letters are left exactly as typed: MediaWiki itself makes the first
 * one a capital, by its own rules for every script, and what it answers with (the page's title, read by
 * readInfo) is the title that is shown, linked to and recorded. Only "File:" and "Image:" are taken as the
 * prefix: those are the names Commons itself gives the namespace. Whether its API also takes another language's
 * word for it ("Datei:", "Fichier:") is NOT verified, so such a name is 'notFile', and the words say to use "File:".
 */
export function parseTitle(typed) {
  let t = String(typed ?? '').trim();
  if (!t) return { error: 'empty' };
  // An address without its scheme: "commons.wikimedia.org/wiki/File:X.jpg", or "//commons.wikimedia.org/…".
  if (/^(\/\/)?commons\.(m\.)?wikimedia\.org(\/|$)/i.test(t)) t = `https://${t.replace(/^\/\//, '')}`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    let u;
    try { u = new URL(t); } catch { return { error: 'bad' }; }
    if (!/^https?:$/.test(u.protocol) || !COMMONS_HOST.test(u.hostname)) return { error: 'elsewhere' };
    let name = null;
    try {
      const page = /^\/wiki\/(.+)$/.exec(u.pathname), viewer = /^#\/media\/(.+)$/.exec(u.hash);
      if (viewer) name = decodeURIComponent(viewer[1]);
      else if (page) name = decodeURIComponent(page[1]);
      else if (u.pathname === '/w/index.php') name = u.searchParams.get('title');
    } catch { return { error: 'bad' }; }
    if (!name) return { error: 'notFile' };
    t = name;
  } else t = t.replace(/#.*$/, '');       // a place within the page ("#Summary") is no part of the file's name
  t = t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return { error: 'empty' };
  const m = /^(?:file|image) ?: ?(.+)$/i.exec(t);
  // With no "File:" in front it is taken for a file's name only if nothing else is in front and it has an ending.
  if (!m && (t.includes(':') || !/\.[a-z0-9]{2,5}$/i.test(t))) return { error: 'notFile' };
  const name = (m ? m[1] : t).trim();
  if (!name || NOT_IN_A_NAME.test(name) || !/\.[a-z0-9]{2,5}$/i.test(name) || new TextEncoder().encode(name).length > 240) return { error: 'bad' };
  return { title: `File:${name}` };
}

/** The address of a file's page on Commons, for a link the user may follow and for the record. */
export const pageAddress = (title) => PAGES + encodeURIComponent(String(title).replace(/ /g, '_')).replace(/%3A/gi, ':');

/**
 * The one question asked about a file. origin=* is in the address itself, as the API requires of a page of
 * another site that sends no cookies; nothing in it but the file's title.
 */
export function infoAddress(title) {
  const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata|sha1|timestamp',
    iiurlwidth: String(COPY_WIDTH), redirects: '1', titles: title });
  return `${API}?${q}`;
}

/** How the tool names itself to Commons: its name, its version and where its source is. Nothing of the person using it. */
export function apiUserAgent(version) {
  const safe = (s) => String(s ?? '').replace(/[^A-Za-z0-9.+-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${safe(TOOL_NAME)}/${safe(version) || '0'} (${REPOSITORY})`;
}

// ---- What Commons says -----------------------------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const entities = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  try { return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '; } catch { return ' '; }
});
const NO_CONTENT = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'area', 'base', 'col', 'embed', 'source', 'track', 'param']);
const NEVER_SHOWN = new Set(['script', 'style', 'template', 'noscript', 'head', 'title', 'textarea', 'select', 'option', 'iframe', 'object', 'svg', 'math']);
const BREAKS = new Set(['br', 'p', 'div', 'li', 'tr', 'td', 'th', 'table', 'ul', 'ol', 'dd', 'dt', 'hr', 'blockquote']);
/**
 * Whether an element's own tag says it is not shown on the file's page: the `hidden` attribute, aria-hidden="true",
 * or a style of display:none or visibility:hidden/collapse. Commons' templates write a second, machine-readable
 * form of an author that way (a sort key "Saxton, Christopher"; "creator QS:P170,Q…" for QuickStatements), which
 * is no part of what a person reads there. Nothing is told from a class: what a class shows or hides is the
 * site's stylesheet's to say, which this tool does not read, and no class is guessed at.
 */
function notShown(attrs) {
  for (const m of attrs.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const name = m[1].toLowerCase(), value = entities(m[2] ?? m[3] ?? m[4] ?? '').toLowerCase();
    if (name === 'hidden') return true;
    if (name === 'aria-hidden' && value.trim() === 'true') return true;
    if (name === 'style' && /(^|;)(display:none|visibility:(hidden|collapse))/.test(value.replace(/\s+/g, '').replace(/!important/g, ''))) return true;
  }
  return false;
}
/**
 * The words of a piece of HTML from a file's page (an author, a credit, a description), as plain text: its tags
 * taken out; a script's or a style's contents with them, and the contents of every element its tag says is not
 * shown (notShown); its entities read, its spaces made single, cut to `max` characters. An element left open
 * hides what follows it, so what is doubtful is left out, never shown. What comes back is TEXT and is only ever
 * shown as text (textContent): a "<" still in it is a character, not a tag.
 */
export function textOf(html, max = 300) {
  const src = String(html ?? '').replace(/<!--[\s\S]*?(-->|$)/g, ' ');
  const tag = /<(\/?)([a-z][a-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)(>|$)/gi;
  const open = [];                                   // the elements open here: { name, hidden }
  let out = '', at = 0, hidden = 0;
  for (const m of src.matchAll(tag)) {
    if (!hidden) out += src.slice(at, m.index);
    at = m.index + m[0].length;
    const name = m[2].toLowerCase();
    if (BREAKS.has(name) && !hidden) out += ' ';
    if (m[1]) {                                      // a closing tag: closes the nearest element of its name, and all opened within it
      const i = open.map((e) => e.name).lastIndexOf(name);
      if (i >= 0) for (const e of open.splice(i)) if (e.hidden) hidden -= 1;
    } else if (!NO_CONTENT.has(name) && !/\/\s*$/.test(m[3])) {
      const h = NEVER_SHOWN.has(name) || notShown(m[3]);
      open.push({ name, hidden: h }); if (h) hidden += 1;
    }
  }
  if (!hidden) out += src.slice(at);
  const s = entities(out).replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** An address of one of the three sites, over https, with no name or password in it: as it is, else null. */
export function siteAddress(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u;
  try { u = new URL(v); } catch { return null; }
  return u.protocol === 'https:' && !u.username && !u.password && SITES.includes(u.origin) ? u.href : null;
}
/**
 * A web address (of a licence's text) as it may be written in a record: https or http, at most 300 characters,
 * and written as the address the browser itself reads from it (URL's href, in which a quote, a "<" or a ">" is
 * escaped), never as the characters that were given; else null.
 */
export function webAddress(v) {
  let t = String(v ?? '').trim();
  if (t.startsWith('//')) t = `https:${t}`;
  if (!t || t.length > 300 || /\s/.test(t)) return null;
  try { const u = new URL(t); return /^https?:$/.test(u.protocol) && !u.username && !u.password && u.href.length <= 300 ? u.href : null; } catch { return null; }
}

const said = (em, k) => { const v = em && typeof em === 'object' ? em[k]?.value : undefined; return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; };
/**
 * The licence and the author as a file's page gives them (imageinfo's extmetadata), read and never guessed at:
 * { licence (its short name, as Commons writes it, or null), licenceUrl (the address of its text, or null), termsId (the
 * licence in these tools' own table, src/engine/agora/licence.js, when its address is one they know), publicDomain,
 * shareAlike, restricted ('nc', 'nd', 'nc-nd' or 'reserved' when the licence named forbids commercial use or
 * anything made from the image, or reserves all rights; else null), attributionRequired (true, false, or null
 * when not said), author, credit, attribution (the line of credit the licensor asks for, extmetadata's
 * Attribution, when the page gives one: it is then the credit to give) (each plain text, or null),
 * flagged: 'missing' (Commons names no licence), 'restricted' (see above), 'unknown' (it names one whose terms
 * these tools do not know), or null }.
 *
 * Public domain is only what Commons SAYS is public domain, by one of its own exact marks: the licence code
 * "pd" or one beginning "pd-" (its public-domain templates), "cc0" or "cc-zero"; the short name "Public domain"
 * or "CC0" (with or without its version), and nothing merely beginning so; or a licence address that is CC0's or
 * the Public Domain Mark's. A file with no such mark is never taken to be. Commons gives no address for "Public
 * domain", and none is made up for it here (licenceUrl stays null). The Public Domain Mark's address is written
 * in a dataset only from what the USER then states in the licence form (dataset.js, as for an image of their
 * own): the mark says a work is free of known copyright, which is theirs to say once they have read the page.
 *
 * A file's page may give several licences to choose from. This answer names ONE (no field of it that this tool
 * knows lists the others), so the words shown always say that there may be more on the page.
 */
export function licenceFrom(em) {
  const licence = textOf(said(em, 'LicenseShortName'), 200) || null;
  const licenceUrl = webAddress(said(em, 'LicenseUrl'));
  const code = said(em, 'License').trim().toLowerCase();
  const terms = licenceUrl ? licenceTerms(licenceUrl) : null;
  const publicDomain = !!terms?.pd || /^(pd(-[a-z0-9-]+)?|cc0|cc-zero)$/.test(code) || /^(public domain|cc0( 1\.0)?)$/i.test(licence || '');
  const shareAlike = !publicDomain && (!!terms?.sa || /(^|-)sa(-|$)/.test(code));
  const nc = !!terms?.nc || /(^|-)nc(-|$)/.test(code) || /\bnoncommercial\b|(^|[ -])NC([ -]|$)/i.test(licence || '');
  const nd = !!terms?.nd || /(^|-)nd(-|$)/.test(code) || /\bno ?derivs?\b|\bno ?derivatives\b|(^|[ -])ND([ -]|$)/i.test(licence || '');
  const reserved = /\ball rights reserved\b/i.test(licence || '') || code === 'arr' || code === 'all-rights-reserved';
  const restricted = publicDomain ? null : reserved ? 'reserved' : nc && nd ? 'nc-nd' : nc ? 'nc' : nd ? 'nd' : null;
  const required = said(em, 'AttributionRequired').trim().toLowerCase();
  const known = publicDomain || !!terms;
  return {
    licence, licenceUrl, termsId: terms?.id ?? null, publicDomain, shareAlike, restricted,
    attributionRequired: required === 'true' ? true : required === 'false' ? false : null,
    author: textOf(said(em, 'Artist')) || null, credit: textOf(said(em, 'Credit')) || null, attribution: textOf(said(em, 'Attribution')) || null,
    flagged: !licence ? 'missing' : restricted ? 'restricted' : !known ? 'unknown' : null,
  };
}

const whole = (v) => Number.isSafeInteger(v) && v > 0;
const mimeOf = (v) => (typeof v === 'string' && /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
const byEnding = (address) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[/\.([a-z0-9]+)$/i.exec(new URL(address).pathname)?.[1]?.toLowerCase()] ?? null;
/**
 * The API's answer about one file, checked. { kind: 'found', file }: file is { title, page, mime, width, height,
 * bytes, sha1, timestamp, url (the original, on one of the three sites), copy: { url, width, height, mime } or null
 * (the smaller copy Commons offers; its width and height are what the API says, which may not be what is served),
 * description, ...licenceFrom() }; the title is the one Commons answers with (its own spelling of what was asked),
 * which is what is shown, linked to and recorded. { kind: 'missing', title? }: no such file. { kind: 'invalid' }: not a title. { kind:
 * 'unanswered', why }: anything else (an error from the API, an answer of another shape, an address of the
 * original that is not on those sites), which is never taken for "no such file".
 */
export function readInfo(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { kind: 'unanswered', why: 'shape' };
  if (json.error) return { kind: 'unanswered', why: typeof json.error.code === 'string' ? json.error.code.slice(0, 60) : 'error' };
  let pages = json.query?.pages;
  if (pages && typeof pages === 'object' && !Array.isArray(pages)) pages = Object.values(pages);
  const page = Array.isArray(pages) ? pages[0] : null;
  if (!page || typeof page !== 'object') return { kind: 'unanswered', why: 'shape' };
  if ('invalid' in page) return { kind: 'invalid' };
  const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
  const title = page.ns === 6 || page.ns === undefined ? parseTitle(page.title).title : undefined;
  if (!info || typeof info !== 'object') return 'missing' in page || page.ns === 6 ? { kind: 'missing', ...(title ? { title } : {}) } : { kind: 'invalid' };
  const url = siteAddress(info.url), mime = mimeOf(info.mime);
  if (!title || !url || !mime || !whole(info.size)) return { kind: 'unanswered', why: 'shape' };
  const image = mime.startsWith('image/');
  // A file that is no picture (a sound, a document) has no size in pixels: it is refused for what it is (choiceOf).
  if (image && (!whole(info.width) || !whole(info.height))) return { kind: 'unanswered', why: 'shape' };
  const copyUrl = info.thumberror ? null : siteAddress(info.thumburl);
  const copyMime = copyUrl ? mimeOf(info.thumbmime) ?? byEnding(copyUrl) : null;
  const copy = copyUrl && copyUrl !== url && copyMime && whole(info.thumbwidth) && whole(info.thumbheight) ? { url: copyUrl, width: info.thumbwidth, height: info.thumbheight, mime: copyMime } : null;
  const em = info.extmetadata;
  return { kind: 'found', file: {
    title, page: pageAddress(title), mime, width: image ? info.width : null, height: image ? info.height : null, bytes: info.size,
    sha1: typeof info.sha1 === 'string' && /^[0-9a-f]{40}$/.test(info.sha1) ? info.sha1 : null,
    timestamp: typeof info.timestamp === 'string' && info.timestamp.length <= 40 && !Number.isNaN(Date.parse(info.timestamp)) ? info.timestamp : null,
    url, copy, description: textOf(said(em, 'ImageDescription'), 400) || null, ...licenceFrom(em),
  } };
}

/**
 * What can be fetched of a file (readInfo's), decided from what Commons says of it, before anything is
 * downloaded. { original: true }, or { original: false, why, copy }: why is 'notImage' (not a picture at all),
 * 'kind' (a picture the tool cannot read, and whose smaller copy would be a drawing of it, not a copy: SVG, GIF,
 * DjVu, PDF), 'pixels' (over `maxPixels`) or 'bytes' (over `maxBytes`, or of a TIFF over `maxTiffBytes`, which comes with `most`);
 * copy says whether the copy Commons makes is offered in its place: only of a TIFF, JPEG, PNG or WebP; only when it is itself within
 * `maxPixels` (by the width and height Commons gives for it, checked here, before it is downloaded); and only
 * when it is smaller than the original, or, of a TIFF, no larger (a TIFF of 3,000 pixels has a JPEG copy of its
 * full 3,000: sameSize() tells that copy apart).
 * A TIFF within both bounds is { original: true, tiff: true, copy }: the tool reads it itself (src/engine/georef/tiff-read.js), which
 * can still refuse it once it has arrived (a compression it does not read), so its copy is offered beside it, and is the way left then.
 */
export function choiceOf(file, { maxPixels, maxBytes = MAX_BYTES, maxTiffBytes = MAX_TIFF_BYTES } = {}) {
  const mime = file?.mime || '';
  if (!mime.startsWith('image/')) return { original: false, why: 'notImage', copy: false };
  if (!USABLE.includes(mime) && mime !== TIFF) return { original: false, why: 'kind', copy: false };
  const c = file.copy;
  const copy = !!c && USABLE.includes(c.mime) && (mime === TIFF ? c.width <= file.width : c.width < file.width) && c.width * c.height <= maxPixels;
  if (file.width * file.height > maxPixels) return { original: false, why: 'pixels', copy };
  if (mime === TIFF) return file.bytes > maxTiffBytes ? { original: false, why: 'bytes', copy, most: maxTiffBytes } : { original: true, tiff: true, copy };
  if (file.bytes > maxBytes) return { original: false, why: 'bytes', copy };
  return { original: true };
}
/** Whether a copy of this size has every pixel of the original (`of`: { width, height }): a TIFF's copy at its full size, not a lower-resolution one. */
export const sameSize = (copy, of) => !!copy && !!of && copy.width === of.width && copy.height === of.height;

/** The name the image is kept under: the file's own for the original; for the copy, that name marked as a copy (a lower-resolution one, unless it is the original's size), with the copy's own ending. */
export function fileNameFor(file, copy, type) {
  const name = file.title.replace(/^File:/, '').replace(/[/\\]/g, '-');
  if (!copy) return name;
  const ending = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg';
  return `${name.replace(/\.[a-z0-9]+$/i, '').slice(0, 200)}-${sameSize(file.copy, file) ? 'copy' : 'lower-resolution-copy'}.${ending}`;
}

// ---- What is recorded of where the image came from --------------------------------------------------

const text = (v, max = 300) => (typeof v === 'string' && v.trim() && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : null);
/**
 * What is kept, and written in the record, of an image fetched from Commons: { kind: 'commons', title, page, sha1
 * and timestamp (of the file's version as Commons described it), copy: 'original' | 'thumbnail', original: { width,
 * height, bytes, mime } (the ORIGINAL's, as Commons says; the size of what was fetched is the image's own, read
 * from it once decoded), stated: { licence, url, author, credit, attribution, attributionRequired, publicDomain,
 * shareAlike, restricted, flagged } (what Commons gave, for the user to confirm or correct) }.
 */
export function sourceFor(file, copy) {
  return sourceOf({ kind: 'commons', title: file.title, sha1: file.sha1, timestamp: file.timestamp, copy: copy ? 'thumbnail' : 'original',
    original: { width: file.width, height: file.height, bytes: file.bytes, mime: file.mime },
    stated: { licence: file.licence, url: file.licenceUrl ?? null, author: file.author, credit: file.credit, attribution: file.attribution ?? null, attributionRequired: file.attributionRequired,
      publicDomain: file.publicDomain, shareAlike: file.shareAlike, restricted: file.restricted ?? null, flagged: file.flagged } });
}
/** That, checked as it is read back from storage (which any page of the site can write): made again from its parts, or null. The page's address is made from the title, never read. */
export function sourceOf(v) {
  if (!v || typeof v !== 'object' || v.kind !== 'commons') return null;
  const title = parseTitle(v.title).title, o = v.original, s = v.stated && typeof v.stated === 'object' ? v.stated : {};
  if (!title || title !== v.title || (v.copy !== 'original' && v.copy !== 'thumbnail')) return null;
  if (!o || typeof o !== 'object' || !whole(o.width) || !whole(o.height) || !whole(o.bytes) || !mimeOf(o.mime)) return null;
  const restricted = ['nc', 'nd', 'nc-nd', 'reserved'].includes(s.restricted) ? s.restricted : null;
  // A licence that restricts is flagged as one whatever else is written there: the flag is what keeps it out of the form.
  const flagged = s.flagged === 'missing' ? 'missing' : restricted ? 'restricted' : s.flagged === 'unknown' ? 'unknown' : null;
  return {
    kind: 'commons', title, page: pageAddress(title),
    sha1: typeof v.sha1 === 'string' && /^[0-9a-f]{40}$/.test(v.sha1) ? v.sha1 : null,
    timestamp: typeof v.timestamp === 'string' && v.timestamp.length <= 40 && !Number.isNaN(Date.parse(v.timestamp)) ? v.timestamp : null,
    copy: v.copy, original: { width: o.width, height: o.height, bytes: o.bytes, mime: mimeOf(o.mime) },
    stated: { licence: text(s.licence, 200), url: webAddress(s.url), author: text(s.author), credit: text(s.credit), attribution: text(s.attribution),
      attributionRequired: typeof s.attributionRequired === 'boolean' ? s.attributionRequired : null, publicDomain: s.publicDomain === true && !restricted, shareAlike: s.shareAlike === true, restricted, flagged },
  };
}

/**
 * The licence form as it opens for an image from Commons: what Commons gave, for the user to confirm or correct
 * ({ licence, attribution }, either of which may be empty: nothing is filled in that Commons did not say). The
 * credit is the line the licensor asks for (stated.attribution) when the page gives one, else the author, else
 * the source. A licence that is flagged (none, one that restricts, one not known) is never put in the field.
 */
export function licenceOffered(source) {
  const s = source?.stated;
  return s ? { licence: s.flagged ? '' : s.licence || '', attribution: s.attribution || s.author || s.credit || '' } : null;
}
/**
 * The licence the user gave ({ licence, attribution? }), with the address of its text when it is still the one
 * Commons named (the user confirmed it, and did not change its name): only then is that address theirs to state.
 */
export function licenceConfirmed(given, source) {
  const s = source?.stated;
  return given && !given.error && s && s.url && s.licence && given.licence === s.licence ? { ...given, url: s.url } : given;
}

// ---- Asking ------------------------------------------------------------------------------------------

/** Why a request to Commons came to nothing: `kind`, with `wait` (seconds), `status` or `message` where there is one. */
export class CommonsProblem extends Error {
  constructor(kind, extra = {}) { super(extra.message || kind); this.name = 'CommonsProblem'; this.kind = kind; Object.assign(this, extra); }
}

/**
 * How long to wait after a 429 whose Retry-After can be read, in seconds (it gives seconds, or a date): at least
 * MIN_WAIT, at most MAX_WAIT. Null when there is none to read, or it is not one: the pause is then BACK_OFF's.
 */
export function waitSeconds(retryAfter, now = Date.now()) {
  const t = String(retryAfter ?? '').trim();
  let s = NaN;
  if (/^\d{1,9}$/.test(t)) s = Number(t);
  else if (t) { const at = Date.parse(t); if (!Number.isNaN(at)) s = Math.ceil((at - now) / 1000); }
  return Number.isFinite(s) ? Math.min(MAX_WAIT, Math.max(MIN_WAIT, s)) : null;
}

// What permissions.fetch refuses with (PermissionError's kind), as a problem's kind: its own words go with it.
const REFUSALS = { undecided: 'permission', never: 'never', reload: 'reload', unprotected: 'unprotected', moved: 'moved', address: 'address', insecure: 'address' };
const HEADER_STATES = ['sent', 'dropped', 'unsure'];

/**
 * The requests. `fetch(url, init)` is given (the page gives permissions.fetch under PERMISSION, which sends no
 * cookies, follows no redirect and asks only the three sites); `agent` is the Api-User-Agent to send with the
 * API question, or null for none; `now()` is the clock; `memory` ({ read(), write(v) }, the page gives the tab's
 * sessionStorage) keeps the pause, how many failures have run together and what became of the header, so that a
 * reload neither ends a pause nor tries the header afresh; `patience` is how long a question may go unanswered
 * (milliseconds). Returns:
 *   info(title, { signal })     readInfo()'s answer, asked once for a title in a session (an 'unanswered' one is not kept).
 *                               Given up after `patience`, or when `signal` is aborted, whatever the fetch itself does:
 *                               a question that hangs never holds up the next one;
 *   download(url, { signal, onProgress(received, total), maxBytes, expected })
 *                               the bytes at an address as a Blob, read as they arrive. `expected` is the size Commons
 *                               gave for the file, in bytes, when it is the original: anything else that arrives
 *                               (cut short, with or without a Content-Length, or longer) is 'changed', and is not returned.
 *                               NOTHING is kept by download itself;
 *   keep(url, blob)             the caller's to call, once it has CHECKED what arrived (its size and fingerprint): that
 *                               blob then answers the next download of the same address, so a checked file is not fetched twice;
 *   forget(url)                 what is kept of that address is dropped, and every answer that gave it: called here on
 *                               'gone' and 'changed', and by the caller when its own check fails, so that the next look-up asks again;
 *   clear()                     every answer and the kept blob are dropped (the map was forgotten). The pause is not;
 *   counts()                    { info, downloads, agent: 'sent' | 'dropped' | 'unsure' | null }: the requests handed to `fetch` (which may refuse one unsent), and what became of the header.
 * One request at a time. After a 429, or a 503 that names a pause, nothing is sent until the pause is over: its
 * Retry-After when a page can read it, else BACK_OFF's (5, 15, then 60 seconds, for refusals running together; a
 * request that succeeds starts the count again). A failure of the network, or a question given up, is followed by
 * the same pause, since a refusal a page is not let read looks exactly like one. A request made sooner is refused
 * here ('wait', with the seconds left), not sent.
 * The header: the first question ever asked goes with it, and only if THAT fails as the network does is it asked
 * once more, at once, without it. If that answers, the header is 'dropped' for the tab. If it fails too, nothing
 * was learnt ('unsure'): the next question goes with the header again, with no second request, and a failure then
 * drops it. Once a question with the header has been answered ('sent') no failure sends a second request.
 * Every failure is a CommonsProblem: 'permission' | 'never' | 'reload' | 'unprotected' | 'moved' | 'address' (the
 * permission's own refusals), 'network' and 'timeout' (with `wait`), 'rate' and 'wait' (with `wait`), 'refused'
 * (403), 'gone' (404), 'server' (any other status, with `status`), 'tooLarge', 'changed', 'cancelled'.
 */
export function createCommonsClient({ fetch, agent = null, now = () => Date.now(), memory = null, patience = PATIENCE } = {}) {
  let queue = Promise.resolve(), notBefore = 0, strikes = 0, header = null, kept = null;
  const answers = new Map(), sent = { info: 0, downloads: 0 };
  // What the tab kept, believed only as far as it can be true: a pause no longer than the longest there is.
  try {
    const m = memory?.read?.();
    if (m && typeof m === 'object') {
      if (Number.isFinite(m.notBefore) && m.notBefore > 0) notBefore = Math.min(m.notBefore, now() + MAX_WAIT * 1000);
      if (Number.isSafeInteger(m.strikes) && m.strikes > 0) strikes = Math.min(m.strikes, BACK_OFF.length);
      if (HEADER_STATES.includes(m.header)) header = m.header;
    }
  } catch { /* nothing kept, or not readable: as at first */ }
  const save = () => { try { memory?.write?.({ notBefore, strikes, header }); } catch { /* not kept: the pause lasts as long as the page */ } };
  const serial = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };
  const pause = () => { const left = Math.ceil((notBefore - now()) / 1000); if (left > 0) throw new CommonsProblem('wait', { wait: left }); };
  /** A pause begins: the one Commons named, or the next of BACK_OFF. Returns its seconds. */
  const hold = (named = null) => {
    const wait = named ?? BACK_OFF[Math.min(strikes, BACK_OFF.length - 1)];
    strikes = Math.min(strikes + 1, BACK_OFF.length); notBefore = now() + wait * 1000; save();
    return wait;
  };
  const answered = () => { if (strikes) { strikes = 0; save(); } };
  const problemOf = (e, signal) => {
    if (e instanceof CommonsProblem) return e;
    if (signal?.aborted) return new CommonsProblem('cancelled');
    if (e?.name === 'PermissionError' && REFUSALS[e.kind]) return new CommonsProblem(REFUSALS[e.kind], { message: e.message });
    return new CommonsProblem('network', { wait: hold() });      // the request went, or may have: whatever stopped it, nothing more is sent for a while
  };
  const lost = (e) => e?.name === 'PermissionError' ? e.kind === 'network' : !(e instanceof CommonsProblem);
  const read = (r) => {
    const retry = r.headers?.get?.('retry-after');
    if (r.status === 429 || (r.status === 503 && retry)) throw new CommonsProblem('rate', { wait: hold(waitSeconds(retry, now())), status: r.status });
    if (r.status === 404) throw new CommonsProblem('gone', { status: 404 });
    if (r.status === 403) throw new CommonsProblem('refused', { status: 403 });
    if (!(r.status >= 200 && r.status < 300)) throw new CommonsProblem('server', { status: r.status });
    answered();
    return r;
  };
  const turnedDown = new Set();
  const forget = (url) => {
    if (kept?.url === url) kept = null;
    for (const [k, a] of answers) if (a.kind === 'found' && (a.file.url === url || a.file.copy?.url === url)) answers.delete(k);
  };
  return {
    info(title, { signal } = {}) {
      if (answers.has(title)) return Promise.resolve(answers.get(title));
      return serial(async () => {
        if (answers.has(title)) return answers.get(title);
        if (signal?.aborted) throw new CommonsProblem('cancelled');
        pause();
        const url = infoAddress(title);
        // Given up when the caller says so or when it has taken too long: the fetch is told to stop, and whether or not it does, the wait for it ends.
        const stop = new AbortController();
        let late = false, giveUp;
        const ended = new Promise((_, no) => { giveUp = () => no(new Error('given up')); });
        ended.catch(() => {});
        const cancelled = () => { stop.abort(); giveUp(); };
        signal?.addEventListener?.('abort', cancelled, { once: true });
        const timer = setTimeout(() => { late = true; stop.abort(); giveUp(); }, patience);
        const ask = (named) => { sent.info += 1; return Promise.race([fetch(url, { method: 'GET', signal: stop.signal, ...(named ? { headers: { 'Api-User-Agent': agent } } : {}) }), ended]); };
        let gaveUp = null;                               // made once: the pause it begins is one pause
        const stopped = () => (gaveUp ??= late ? new CommonsProblem('timeout', { wait: hold() }) : signal?.aborted ? new CommonsProblem('cancelled') : null);
        try {
          let r;
          try {
            if (agent && header !== 'dropped') {
              const first = header === null, was = header;
              try { r = await ask(true); if (header !== 'sent') { header = 'sent'; save(); } } catch (e) {
                if (stopped() || !lost(e)) throw e;
                if (!first) { if (was === 'unsure') { header = 'dropped'; save(); } throw e; }
                // The first question ever asked with the header failed as the network does: the browser may not have been let send it. Once more, without it.
                try { r = await ask(false); header = 'dropped'; save(); } catch (e2) { if (!stopped() && lost(e2)) { header = 'unsure'; save(); } throw e2; }
              }
            } else r = await ask(false);
          } catch (e) { throw stopped() || problemOf(e, signal); }
          read(r);
          let json;
          try { json = await Promise.race([r.json(), ended]); } catch { throw stopped() || new CommonsProblem('server', { status: r.status }); }
          const answer = readInfo(json);
          if (answer.kind !== 'unanswered') { answers.set(title, answer); if (answer.kind === 'found') answers.set(answer.file.title, answer); }
          return answer;
        } finally { clearTimeout(timer); signal?.removeEventListener?.('abort', cancelled); }
      });
    },
    download(url, { signal, onProgress, maxBytes = MAX_BYTES, expected = 0 } = {}) {
      return serial(async () => {
        if (kept?.url === url) return kept.blob;
        if (!siteAddress(url)) throw new CommonsProblem('address');
        if (signal?.aborted) throw new CommonsProblem('cancelled');
        pause();
        sent.downloads += 1;
        let r;
        try { r = await fetch(url, { method: 'GET', signal }); } catch (e) { throw problemOf(e, signal); }
        try { read(r); } catch (e) { if (e.kind === 'gone') forget(url); throw e; }
        const declared = Number(r.headers?.get?.('content-length')) || 0, total = declared || expected || 0;
        const type = mimeOf(String(r.headers?.get?.('content-type') || '').split(';')[0]) || '';
        const parts = [];
        let got = 0;
        try {
          if (declared > maxBytes) throw new CommonsProblem('tooLarge', { bytes: declared });
          if (r.body?.getReader) {
            const reader = r.body.getReader();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              got += value.byteLength;
              if (got > maxBytes) { reader.cancel().catch(() => {}); throw new CommonsProblem('tooLarge', { bytes: got }); }
              parts.push(value);
              onProgress?.(got, Math.max(total, got));
            }
          } else {
            const b = await r.blob();
            got = b.size;
            if (got > maxBytes) throw new CommonsProblem('tooLarge', { bytes: got });
            parts.push(b); onProgress?.(got, Math.max(total, got));
          }
        } catch (e) { r.body?.cancel?.().catch(() => {}); throw problemOf(e, signal); }
        // Not what it said of itself: cut short on the way. Not the size Commons gave for the file: not that file. Neither is returned, and the answer that led here is asked for again.
        if (declared && got !== declared) { forget(url); throw new CommonsProblem('network', { wait: hold() }); }
        if (expected && got !== expected) { forget(url); throw new CommonsProblem('changed', { bytes: got }); }
        return new Blob(parts, { type });
      });
    },
    keep(url, blob) { if (siteAddress(url) && blob) kept = { url, blob }; },
    /** The blob kept for this address is let go (a TIFF the tool could not read: it is not read again, and need not be held). The answer is kept. */
    release(url) { if (kept?.url === url) kept = null; },
    /** `refused(file)`: whether the tool's reader has refused this version of this original (its address and fingerprint) in this page; `refused(file, true)`: it has. It outlives `clear()` ("Look up another file" clears, and the same file looked up again must not be fetched again to be refused again). */
    refused(file, set = false) { const key = `${file?.url}\n${file?.sha1}`; if (set) { turnedDown.add(key); return true; } return turnedDown.has(key); },
    forget,
    clear() { answers.clear(); kept = null; },
    counts: () => ({ ...sent, agent: header }),
  };
}

/** SHA-1 of a file's bytes, in hexadecimal (Web Crypto): Commons describes each file's version by it, so what arrived can be told from what was described. */
export async function sha1Hex(blob) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', await blob.arrayBuffer()));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
