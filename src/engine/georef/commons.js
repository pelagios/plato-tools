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
//                                one at a time, a pause honoured, the answer about a file kept for the session
//
// What Wikimedia asks of a client, as read on its policy pages on 16 December 2026 (DEVELOPERS.md): requests one
// after another (here one at a time; three at once is the most allowed), GET only, a Retry-After honoured on a 429
// (else a pause of at least MIN_WAIT seconds), the answer about a file kept and not asked for twice, one download
// of a file. A browser cannot set User-Agent, so the tool names itself in Api-User-Agent on the API request alone
// (apiUserAgent; never a person's name or address). That header makes the browser ask Commons first whether it
// may be sent (a CORS preflight): if that request fails, the question is asked once more without the header, and
// the header is not tried again in this session. Whether Commons agrees to it in a browser is NOT verified.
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
/** The shortest pause after Commons asks for one (a 429), and the longest that is believed, in seconds. */
export const MIN_WAIT = 5, MAX_WAIT = 3600;
/** The kinds of image the tool can decode (src/georef/image.js, TYPES), and the one whose smaller copy is offered in its place. */
export const USABLE = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
const TIFF = 'image/tiff';

// ---- What was typed ------------------------------------------------------------------------------

const NOT_IN_A_NAME = /[#<>[\]{}|:/\\\u0000-\u001f\u007f]/;
/**
 * A file on Commons from what was typed: a title ("File:Saxton Hertfordshire.jpg", or the name alone with its
 * ending) or the address of the file's page on commons.wikimedia.org. { title: 'File:…' }, the spaces as
 * spaces, or { error }: 'empty'; 'elsewhere' (an address of another site); 'notFile' (a page that is not a
 * file's); 'bad' (not a name a file could have).
 */
export function parseTitle(typed) {
  let t = String(typed ?? '').trim();
  if (!t) return { error: 'empty' };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    let u;
    try { u = new URL(t); } catch { return { error: 'bad' }; }
    if (!/^https?:$/.test(u.protocol) || !/^commons\.(m\.)?wikimedia\.org$/.test(u.hostname)) return { error: 'elsewhere' };
    let name = null;
    try {
      const page = /^\/wiki\/(.+)$/.exec(u.pathname), viewer = /^#\/media\/(.+)$/.exec(u.hash);
      if (viewer) name = decodeURIComponent(viewer[1]);
      else if (page) name = decodeURIComponent(page[1]);
      else if (u.pathname === '/w/index.php') name = u.searchParams.get('title');
    } catch { return { error: 'bad' }; }
    if (!name) return { error: 'notFile' };
    t = name;
  }
  t = t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(?:file|image) ?: ?(.+)$/i.exec(t);
  // With no "File:" in front it is taken for a file's name only if nothing else is in front and it has an ending.
  if (!m && (t.includes(':') || !/\.[a-z0-9]{2,5}$/i.test(t))) return { error: 'notFile' };
  const name = (m ? m[1] : t).trim();
  if (!name || NOT_IN_A_NAME.test(name) || !/\.[a-z0-9]{2,5}$/i.test(name) || new TextEncoder().encode(name).length > 240) return { error: 'bad' };
  return { title: `File:${name[0].toUpperCase()}${name.slice(1)}` };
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
/**
 * The words of a piece of HTML from a file's page (an author, a credit, a description), as plain text: its tags
 * taken out, a script's or a style's contents with them, its entities read, its spaces made single, cut to `max`
 * characters. What comes back is TEXT and is only ever shown as text (textContent): a "<" still in it is a
 * character, not a tag.
 */
export function textOf(html, max = 300) {
  let s = String(html ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/td)\b[^>]*>/gi, ' ').replace(/<\/?[a-z!][^>]*>/gi, '');
  s = s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    try { return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '; } catch { return ' '; }
  });
  s = s.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** An address of one of the three sites, over https, with no name or password in it: as it is, else null. */
export function siteAddress(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u;
  try { u = new URL(v); } catch { return null; }
  return u.protocol === 'https:' && !u.username && !u.password && SITES.includes(u.origin) ? u.href : null;
}
/** A web address (of a licence's text) as it may be written in a record: https or http, at most 300 characters; else null. */
export function webAddress(v) {
  let t = String(v ?? '').trim();
  if (t.startsWith('//')) t = `https:${t}`;
  if (!t || t.length > 300 || /\s/.test(t)) return null;
  try { const u = new URL(t); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? t : null; } catch { return null; }
}

const said = (em, k) => { const v = em && typeof em === 'object' ? em[k]?.value : undefined; return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; };
/**
 * The licence and the author as a file's page gives them (imageinfo's extmetadata), read and never guessed at:
 * { licence (its short name, as Commons writes it, or null), licenceUrl (the address of its text, or null), termsId (the
 * licence in these tools' own table, src/engine/agora/licence.js, when its address is one they know), publicDomain,
 * shareAlike, attributionRequired (true, false, or null when not said), author, credit (plain text, or null),
 * flagged: 'missing' (Commons names no licence), 'unknown' (it names one whose terms these tools do not know), or null }.
 * Public domain is what Commons SAYS is public domain (its licence code or name, or a licence address that is a
 * public-domain one): a file with no such statement is never taken to be.
 */
export function licenceFrom(em) {
  const licence = textOf(said(em, 'LicenseShortName'), 200) || null;
  const licenceUrl = webAddress(said(em, 'LicenseUrl'));
  const code = said(em, 'License').trim().toLowerCase();
  const terms = licenceUrl ? licenceTerms(licenceUrl) : null;
  const publicDomain = !!terms?.pd || /^(pd|cc0|cc-zero)\b/.test(code) || /^(public domain|cc0)\b/i.test(licence || '');
  const shareAlike = !publicDomain && (!!terms?.sa || /(^|-)sa(-|$)/.test(code));
  const required = said(em, 'AttributionRequired').trim().toLowerCase();
  const known = publicDomain || !!terms;
  return {
    licence, licenceUrl, termsId: terms?.id ?? null, publicDomain, shareAlike,
    attributionRequired: required === 'true' ? true : required === 'false' ? false : null,
    author: textOf(said(em, 'Artist')) || null, credit: textOf(said(em, 'Credit')) || null,
    flagged: !licence ? 'missing' : !known ? 'unknown' : null,
  };
}

const whole = (v) => Number.isSafeInteger(v) && v > 0;
const mimeOf = (v) => (typeof v === 'string' && /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
const byEnding = (address) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[/\.([a-z0-9]+)$/i.exec(new URL(address).pathname)?.[1]?.toLowerCase()] ?? null;
/**
 * The API's answer about one file, checked. { kind: 'found', file }: file is { title, page, mime, width, height,
 * bytes, sha1, timestamp, url (the original, on one of the three sites), copy: { url, width, height, mime } or null
 * (the smaller copy Commons offers; its width and height are what the API says, which may not be what is served),
 * description, ...licenceFrom() }. { kind: 'missing' }: no such file. { kind: 'invalid' }: not a title. { kind:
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
  if (!info || typeof info !== 'object') return 'missing' in page || page.ns === 6 ? { kind: 'missing' } : { kind: 'invalid' };
  const title = parseTitle(page.title).title;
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
 * DjVu, PDF), 'tiff', 'pixels' (over `maxPixels`) or 'bytes' (over `maxBytes`); copy says whether the smaller
 * copy Commons makes is offered in its place (only of a TIFF, JPEG, PNG or WebP, and only when it is smaller).
 */
export function choiceOf(file, { maxPixels, maxBytes = MAX_BYTES } = {}) {
  const mime = file?.mime || '';
  if (!mime.startsWith('image/')) return { original: false, why: 'notImage', copy: false };
  if (!USABLE.includes(mime) && mime !== TIFF) return { original: false, why: 'kind', copy: false };
  const copy = !!file.copy && USABLE.includes(file.copy.mime) && file.copy.width < file.width;
  if (mime === TIFF) return { original: false, why: 'tiff', copy };
  if (file.width * file.height > maxPixels) return { original: false, why: 'pixels', copy };
  if (file.bytes > maxBytes) return { original: false, why: 'bytes', copy };
  return { original: true };
}

/** The name the image is kept under: the file's own for the original; for the smaller copy, that name marked as a copy, with the copy's own ending. */
export function fileNameFor(file, copy, type) {
  const name = file.title.replace(/^File:/, '').replace(/[/\\]/g, '-');
  if (!copy) return name;
  const ending = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type] || 'jpg';
  return `${name.replace(/\.[a-z0-9]+$/i, '').slice(0, 200)}-lower-resolution-copy.${ending}`;
}

// ---- What is recorded of where the image came from --------------------------------------------------

const text = (v, max = 300) => (typeof v === 'string' && v.trim() && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : null);
/**
 * What is kept, and written in the record, of an image fetched from Commons: { kind: 'commons', title, page, sha1
 * and timestamp (of the file's version as Commons described it), copy: 'original' | 'thumbnail', original: { width,
 * height, bytes, mime } (the ORIGINAL's, as Commons says; the size of what was fetched is the image's own, read
 * from it once decoded), stated: { licence, url, author, credit, attributionRequired, publicDomain, shareAlike,
 * flagged } (what Commons gave, for the user to confirm or correct) }.
 */
export function sourceFor(file, copy) {
  return sourceOf({ kind: 'commons', title: file.title, sha1: file.sha1, timestamp: file.timestamp, copy: copy ? 'thumbnail' : 'original',
    original: { width: file.width, height: file.height, bytes: file.bytes, mime: file.mime },
    stated: { licence: file.licence, url: file.licenceUrl ?? null, author: file.author, credit: file.credit, attributionRequired: file.attributionRequired,
      publicDomain: file.publicDomain, shareAlike: file.shareAlike, flagged: file.flagged } });
}
/** That, checked as it is read back from storage (which any page of the site can write): made again from its parts, or null. The page's address is made from the title, never read. */
export function sourceOf(v) {
  if (!v || typeof v !== 'object' || v.kind !== 'commons') return null;
  const title = parseTitle(v.title).title, o = v.original, s = v.stated && typeof v.stated === 'object' ? v.stated : {};
  if (!title || title !== v.title || (v.copy !== 'original' && v.copy !== 'thumbnail')) return null;
  if (!o || typeof o !== 'object' || !whole(o.width) || !whole(o.height) || !whole(o.bytes) || !mimeOf(o.mime)) return null;
  const flagged = s.flagged === 'missing' || s.flagged === 'unknown' ? s.flagged : null;
  return {
    kind: 'commons', title, page: pageAddress(title),
    sha1: typeof v.sha1 === 'string' && /^[0-9a-f]{40}$/.test(v.sha1) ? v.sha1 : null,
    timestamp: typeof v.timestamp === 'string' && v.timestamp.length <= 40 && !Number.isNaN(Date.parse(v.timestamp)) ? v.timestamp : null,
    copy: v.copy, original: { width: o.width, height: o.height, bytes: o.bytes, mime: mimeOf(o.mime) },
    stated: { licence: text(s.licence, 200), url: webAddress(s.url), author: text(s.author), credit: text(s.credit),
      attributionRequired: typeof s.attributionRequired === 'boolean' ? s.attributionRequired : null, publicDomain: s.publicDomain === true, shareAlike: s.shareAlike === true, flagged },
  };
}

/**
 * The licence form as it opens for an image from Commons: what Commons gave, for the user to confirm or correct
 * ({ licence, attribution }, either of which may be empty: nothing is filled in that Commons did not say).
 */
export function licenceOffered(source) {
  const s = source?.stated;
  return s ? { licence: s.flagged ? '' : s.licence || '', attribution: s.author || s.credit || '' } : null;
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

/** How long to wait after a 429, in seconds, from its Retry-After (seconds, or a date): at least MIN_WAIT, which is also the pause when it says nothing a page can read. */
export function waitSeconds(retryAfter, now = Date.now()) {
  const t = String(retryAfter ?? '').trim();
  let s = NaN;
  if (/^\d{1,9}$/.test(t)) s = Number(t);
  else if (t) { const at = Date.parse(t); if (!Number.isNaN(at)) s = Math.ceil((at - now) / 1000); }
  return Math.min(MAX_WAIT, Math.max(MIN_WAIT, Number.isFinite(s) ? s : MIN_WAIT));
}

// What permissions.fetch refuses with (PermissionError's kind), as a problem's kind: its own words go with it.
const REFUSALS = { undecided: 'permission', never: 'never', reload: 'reload', unprotected: 'unprotected', moved: 'moved', address: 'address', insecure: 'address' };

/**
 * The requests. `fetch(url, init)` is given (the page gives permissions.fetch under PERMISSION, which sends no
 * cookies, follows no redirect and asks only the three sites); `agent` is the Api-User-Agent to send with the
 * API question, or null for none; `now()` is the clock. Returns:
 *   info(title, { signal })     readInfo()'s answer, asked once for a title in a session (an 'unanswered' one is not kept);
 *   download(url, { signal, onProgress(received, total), maxBytes, expected })
 *                               the bytes at an address as a Blob, read as they arrive; the last one fetched is kept,
 *                               so the same file is not downloaded twice running;
 *   counts()                    { info, downloads, agent: 'sent' | 'dropped' | null }: the requests handed to `fetch` (which may refuse one unsent), and whether the header went.
 * One request at a time. After a 429 nothing is sent until its pause is over: a request made sooner is refused here
 * ('wait', with the seconds left), not sent. Every failure is a CommonsProblem: 'permission' | 'never' | 'reload' |
 * 'unprotected' | 'moved' | 'address' (the permission's own refusals), 'network', 'rate' and 'wait' (with `wait`),
 * 'refused' (403), 'gone' (404), 'server' (any other status, with `status`), 'tooLarge', 'cancelled'.
 */
export function createCommonsClient({ fetch, agent = null, now = () => Date.now() } = {}) {
  let queue = Promise.resolve(), notBefore = 0, header = null, kept = null;
  const answers = new Map(), sent = { info: 0, downloads: 0 };
  const serial = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };
  const pause = () => { const left = Math.ceil((notBefore - now()) / 1000); if (left > 0) throw new CommonsProblem('wait', { wait: left }); };
  const problemOf = (e, signal) => {
    if (e instanceof CommonsProblem) return e;
    if (signal?.aborted) return new CommonsProblem('cancelled');
    if (e?.name === 'PermissionError' && REFUSALS[e.kind]) return new CommonsProblem(REFUSALS[e.kind], { message: e.message });
    return new CommonsProblem('network');
  };
  const read = (r) => {
    if (r.status === 429 || (r.status === 503 && r.headers?.get?.('retry-after'))) {
      const wait = waitSeconds(r.headers?.get?.('retry-after'), now());
      notBefore = now() + wait * 1000;
      throw new CommonsProblem('rate', { wait, status: r.status });
    }
    if (r.status === 404) throw new CommonsProblem('gone', { status: 404 });
    if (r.status === 403) throw new CommonsProblem('refused', { status: 403 });
    if (!(r.status >= 200 && r.status < 300)) throw new CommonsProblem('server', { status: r.status });
    return r;
  };
  return {
    info(title, { signal } = {}) {
      if (answers.has(title)) return Promise.resolve(answers.get(title));
      return serial(async () => {
        if (answers.has(title)) return answers.get(title);
        pause();
        const url = infoAddress(title);
        const ask = (named) => { sent.info += 1; return fetch(url, { method: 'GET', signal, ...(named ? { headers: { 'Api-User-Agent': agent } } : {}) }); };
        let r;
        try {
          if (agent && header !== 'dropped') {
            try { r = await ask(true); header = 'sent'; } catch (e) {
              // The browser may not send the header (its question to Commons failed): asked once more without it, and not named again.
              if (header === 'sent' || signal?.aborted || e?.name !== 'PermissionError' || e.kind !== 'network') throw e;
              r = await ask(false); header = 'dropped';
            }
          } else r = await ask(false);
        } catch (e) { throw problemOf(e, signal); }
        read(r);
        let json;
        try { json = await r.json(); } catch (e) { throw signal?.aborted ? new CommonsProblem('cancelled') : new CommonsProblem('server', { status: r.status }); }
        const answer = readInfo(json);
        if (answer.kind !== 'unanswered') answers.set(title, answer);
        return answer;
      });
    },
    download(url, { signal, onProgress, maxBytes = MAX_BYTES, expected = 0 } = {}) {
      return serial(async () => {
        if (kept?.url === url) return kept.blob;
        if (!siteAddress(url)) throw new CommonsProblem('address');
        pause();
        sent.downloads += 1;
        let r;
        try { r = await fetch(url, { method: 'GET', signal }); } catch (e) { throw problemOf(e, signal); }
        read(r);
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
        if (declared && got !== declared) throw new CommonsProblem('network');
        const blob = new Blob(parts, { type });
        kept = { url, blob };
        return blob;
      });
    },
    counts: () => ({ ...sent, agent: header }),
  };
}

/** SHA-1 of a file's bytes, in hexadecimal (Web Crypto): Commons describes each file's version by it, so what arrived can be told from what was described. */
export async function sha1Hex(blob) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', await blob.arrayBuffer()));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
