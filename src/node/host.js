// The engine in Node, as src/engine/worker.js is the engine in the browser: the same pipeline,
// given a triple store in a file on disk, outputs written straight to disk, and PLATO's vendored
// files read from public/plato/. Also how command-line arguments become inputs.
import { openAsBlob, mkdirSync, mkdtempSync, openSync, writeSync, closeSync, rmSync, rmdirSync, existsSync, statSync, accessSync, constants, fchmodSync, realpathSync, renameSync, copyFileSync, writeFileSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { loadResources } from '../engine/resources.js';
import { prepare } from '../engine/pipeline.js';
import { tableSheets } from '../engine/input.js';
import { openNodeSqlite } from './sqlite.js';

const PLATO_FILES = new URL('../../public/plato/', import.meta.url);
export async function nodeResources() {
  return prepare(await loadResources((f) => readFile(new URL(f, PLATO_FILES), 'utf8')));
}

/**
 * Which inputs the arguments name, in the order given. Each file is one input, except that the CSV
 * files that are sheets of PLATO's spreadsheet tables (tableSheets in src/engine/input.js) make one
 * set of tables per directory:
 * - a directory is the set of tables made of the sheets in it, and each other CSV file in it is an
 *   input of its own;
 * - CSV files named one by one are grouped the same way, per directory, so `a/*.csv b/*.csv` is
 *   two sets.
 * Returns [{ label, paths, name? }], or { label, failure } for an argument that cannot be read.
 */
export async function gatherInputs(args) {
  const inputs = [], csvSets = new Map();
  for (const arg of args) {
    let st;
    try { st = await stat(arg); } catch (e) { inputs.push({ label: arg, paths: [arg], failure: e.code === 'ENOENT' ? 'There is no such file or directory.' : e.message }); continue; }
    if (st.isDirectory()) {
      const csvs = (await readdir(arg)).filter((f) => /\.csv$/i.test(f)).sort().map((f) => join(arg, f));
      const label = arg.endsWith('/') ? arg : arg + '/';
      if (!csvs.length) inputs.push({ label, paths: [arg], failure: 'A directory is read as its CSV files, but this one holds none.' });
      else inputs.push({ group: csvs, dir: arg, label, name: basename(resolve(arg)) });
    } else if (/\.csv$/i.test(arg)) {
      const dir = dirname(resolve(arg));
      let set = csvSets.get(dir);
      if (!set) { set = { group: [], name: basename(dir) }; csvSets.set(dir, set); inputs.push(set); }
      set.group.push(arg);
    } else inputs.push({ label: arg, paths: [arg] });
  }
  // Each group of CSV files becomes its set of tables, if any, then each other file on its own.
  const out = [];
  for (const item of inputs) {
    if (!item.group) { out.push(item); continue; }
    const files = await openFiles(item.group);
    const sheets = new Set((await tableSheets(files)).map((f) => files.indexOf(f)));
    const paths = item.group.filter((_, i) => sheets.has(i)), rest = item.group.filter((_, i) => !sheets.has(i));
    if (paths.length) {
      // A directory keeps its own name as the label; CSV files named one by one are labelled as before.
      const dir = item.dir !== undefined ? item.label : join(dirname(paths[0]), '/');
      const label = !rest.length && item.dir !== undefined ? dir
        : paths.length === 1 ? paths[0]
        : rest.length ? `${dir} (${paths.length} sheets of tables)` : `${join(dir, '*.csv')} (${paths.length} files)`;
      out.push({ label, paths, name: item.name });
    }
    for (const p of rest) out.push({ label: p, paths: [p] });
  }
  return out;
}

// Every file this process has opened to read, as device and inode: the same file by another path
// (./x.json, a symbolic link, a hard link) is still the same file. An output is never one of them.
const inputs = new Set();
const fileKey = (p) => { const s = statSync(p, { throwIfNoEntry: false }); return s ? `${s.dev}:${s.ino}` : null; };

/** Files as the engine expects them (name, size, slice, stream, text), read from disk lazily. */
export async function openFiles(paths) {
  return Promise.all(paths.map(async (p) => {
    const blob = await openAsBlob(p);
    inputs.add(fileKey(p));
    Object.defineProperty(blob, 'name', { value: basename(p) });
    return blob;
  }));
}

/** A system error (a file that cannot be read or written) rather than a problem in the data. */
export const isSystemError = (e) => !!(e && typeof e.code === 'string' && /^E[A-Z]+$/.test(e.code));

// ---- replacing what is there (--overwrite) ----------------------------------------------------------
// What replaces something is written beside it and takes its place only when the run has succeeded: a run
// that fails, is stopped or loses its power leaves the last good output as it was (until December 2026 it
// was emptied first, and then removed). It needs room for both at once. A run cut off leaves what it wrote
// behind, and the next one removes it: so its name is one nobody else would give anything (never `x.old`
// or `x.partial`, which a person may well have made).
const sideName = (target, what) => join(dirname(target), `.${basename(target)}.plato-tools-${what}`);
const toStderr = (text) => { process.stderr.write(`plato-tools: ${text}\n`); };
const inPlace = (path, e) => `${path} is written in place, since nothing can be made beside it (${e.code}): if this run fails or is stopped, what was there is lost.`;
/** Whether `e` says that no file can be made there, by its folder's permissions or by its name's length: a full disk, say, is not one of them. */
const cannotMake = (e) => ['EACCES', 'EPERM', 'EROFS', 'ENAMETOOLONG'].includes(e?.code);
/** Where to write what is to replace the regular file at `path`: { partial, target, mode }, `target` being the file itself where `path` is a link to it. */
function beside(path) {
  accessSync(path, constants.W_OK);   // a file its owner made read-only is refused, as opening it to write was
  const target = realpathSync(path);
  return { target, partial: sideName(target, 'partial'), mode: statSync(target).mode };
}
/** Put what was written beside `target` in its place: at once, by renaming, so that there is never less than one of the two. */
function takePlace({ partial, target, tree }) {
  if (tree) {
    // A folder cannot be renamed over one with anything in it, so the old one steps aside first.
    const old = sideName(target, 'old');
    rmSync(old, { recursive: true, force: true });
    renameSync(target, old);
    try { renameSync(partial, target); } catch (e) { renameSync(old, target); throw e; }
    rmSync(old, { recursive: true, force: true });
    return;
  }
  try { renameSync(partial, target); }
  catch {
    // Someone else's file in a folder like /tmp may be written to by us, and not renamed over.
    copyFileSync(partial, target); rmSync(partial, { force: true });
  }
}
/**
 * Write a small text output whole, for what no run writes (QuickStatements, a candidate set): never over a
 * file unasked (EEXIST), and with `overwrite` in place of it at once. `say` is told where it could only be written in place.
 */
export function writeWhole(path, text, { overwrite = false, say = toStderr } = {}) {
  mkdirSync(dirname(path), { recursive: true });
  if (!overwrite || !statSync(path, { throwIfNoEntry: false })?.isFile()) { writeFileSync(path, text, { flag: overwrite ? 'w' : 'wx' }); return; }
  const r = beside(path);
  try { rmSync(r.partial, { force: true }); closeSync(openSync(r.partial, 'wx', r.mode)); }
  catch (e) { if (!cannotMake(e)) throw e; say(inPlace(path, e)); writeFileSync(path, text); return; }
  try { writeFileSync(r.partial, text); takePlace(r); } catch (e) { rmSync(r.partial, { force: true }); throw e; }
}

/**
 * Take back what a failed run wrote: its files; the roots of trees it began, whole; then every
 * folder it made that is now empty, deepest first. What was there before the run is as it was: what
 * was to replace it was written beside it (takePlace), and a folder that still holds something is kept.
 */
function undo(run) {
  for (const p of run.created) rmSync(p, { force: true });
  for (const r of run.roots) rmSync(r, { recursive: true, force: true });
  for (const d of [...run.dirs].sort((a, b) => b.length - a.length)) {
    try { rmdirSync(d); } catch { /* gone already, or not empty */ }
  }
}

/** Put in place, one by one, what a run that succeeded wrote beside what it replaces. Were one not to take its place, those before it have, and the rest are taken back. */
function commit(run) {
  while (run.replacing.length) {
    try { takePlace(run.replacing[0]); } catch (e) { for (const r of run.replacing) rmSync(r.partial, { recursive: true, force: true }); throw e; }
    run.replacing.shift();
  }
}

/**
 * One host per invocation. The working databases live in one temporary directory under
 * `workDir`, made when first needed and removed by cleanup(); SQLite's own temporary files (for
 * sorting while it builds indexes) go there too.
 */
export class NodeHost {
  constructor({ workDir = tmpdir(), outDir = '.', overwrite = false, say = toStderr } = {}) {
    this.say = say; this.workDir = workDir; this.outDir = outDir; this.overwrite = overwrite; this.dir = null; this.runs = 0; this.open = new Set(); this.running = null;
  }
  _work() {
    if (!this.dir) {
      mkdirSync(this.workDir, { recursive: true });
      this.dir = mkdtempSync(join(this.workDir, 'plato-tools-'));
      // Read once, when SQLite first starts, so it is set before the first database is opened.
      if (!process.env.SQLITE_TMPDIR) process.env.SQLITE_TMPDIR = this.dir;
    }
    return this.dir;
  }
  /** The environment for one run: its store, its outputs, and what it left behind. */
  env(resources, { progress, xlsx } = {}) {
    const host = this;
    // What this run made, so that a run that fails can take it all back: its files, the folders
    // made to hold them, and the roots of the trees it began (env.folder) where there was none.
    // Every database it opened (the triple store, and any other: identity relations held back for a
    // PLATO JSON document, the version check's ledger), each closed and deleted by finish().
    // And what is to take the place of something, when it has succeeded (takePlace).
    const run = { dbs: [], store: null, created: [], dirs: new Set(), roots: [], replacing: [] };
    this.running = run;
    const env = {
      resources, csvMeta: resources.csvMeta, xlsx, progress,
      // { store: true } marks the triple store, whose size --json reports as storeBytes.
      openDb: async ({ store = false } = {}) => {
        const db = openNodeSqlite(join(host._work(), `run-${++host.runs}.sqlite3`));
        host.open.add(db);
        run.dbs.push(db);
        if (store && !run.store) run.store = db;
        return db;
      },
      output: async (name) => create(join(host.outDir, name), name),
      // A folder of files with paths of their own (Agora's site and w3id folder); in the browser the
      // same tree is one zip (engine/agora/tree.js). Each file is made as output() makes one.
      folder: async (name) => {
        // One name, never a path: the tree's own folder is all that --overwrite may clear.
        if (!name || /[/\\]/.test(name) || name === '.' || name === '..') throw new Error(`not a name for a folder: ${name}`);
        const root = join(host.outDir, name);
        let at = root;   // where the tree is written until the run has succeeded
        if (!existsSync(root)) run.roots.push(root);
        else if (host.overwrite) {
          // Replaced whole, not written over: a file the last run wrote and this one does not (a place
          // since left out) must not stay behind to be served.
          const target = realpathSync(root);
          at = sideName(target, 'partial');
          rmSync(at, { recursive: true, force: true });
          mkdirSync(at);
          run.roots.push(at);
          run.replacing.push({ partial: at, target, tree: true });
        }
        return {
          path: root,
          file: async (rel) => {
            if (rel.split('/').some((p) => p === '..' || p === '.' || p === '')) throw new Error(`not a path inside the folder: ${rel}`);
            return create(join(at, rel), rel, join(root, rel));
          },
        };
      },
    };
    /** A file to write at `path`, which its result calls `shown` where the tree it is in will be moved. */
    function create(path, name, shown = path) {
      // An input is read lazily, so opening it to write would empty it before it was read, and the
      // failure that followed would remove it as a partial output. Refused whatever --overwrite says.
      const key = fileKey(path);
      if (key && inputs.has(key)) throw Object.assign(new Error(`${path} is one of the files being read, and writing the output there would replace it; give --out for somewhere else.`), { code: 'EINPUT', path });
      // mkdirSync gives the first folder it had to make: that one and those below it are this run's.
      // Both made absolute, since a relative path ends at ".", whose parent is "." again, for ever.
      const made = mkdirSync(dirname(path), { recursive: true });
      if (made) for (let d = resolve(dirname(path)), top = resolve(made); d.length >= top.length; d = dirname(d)) {
        run.dirs.add(d);
        if (dirname(d) === d) break;
      }
      // Only a file is written beside: a pipe or a device given a name here is written to as it is.
      const replaces = host.overwrite && statSync(path, { throwIfNoEntry: false })?.isFile() ? beside(path) : null;
      if (replaces && inputs.has(fileKey(replaces.partial))) throw Object.assign(new Error(`${replaces.partial} is one of the files being read, and is where the new ${name} would be written until it is whole; give --out for somewhere else.`), { code: 'EINPUT', path });
      let to = path, fd;
      if (replaces) {
        try { rmSync(replaces.partial, { force: true }); fd = openSync(replaces.partial, 'wx'); to = replaces.partial; }
        catch (e) { if (!cannotMake(e)) throw e; host.say(inPlace(shown, e)); }   // a folder of someone else's may hold a file that is ours to write
      }
      const aside = fd !== undefined;
      if (!aside) fd = openSync(path, host.overwrite ? 'w' : 'wx');   // wx: never replace a file unasked
      run.created.push(to);
      if (aside) { run.replacing.push(replaces); try { fchmodSync(fd, replaces.mode); } catch { /* a file system with no modes */ } }
      let size = 0;
      const put = (buf) => { let at = 0; while (at < buf.length) at += writeSync(fd, buf, at, buf.length - at); size += buf.length; };
      return {
        write: (s) => put(Buffer.from(s, 'utf8')),
        writeBytes: (b) => put(b),
        close: async () => { closeSync(fd); return { name, size, path: shown }; },
      };
    }
    return {
      env,
      /** After the run: close and delete its databases; put what replaces something in its place; on failure, delete its partial outputs, and leave what was there. */
      finish(failed) {
        host.running = null;
        for (const db of run.dbs) { try { db.close(); } catch { /* closed already */ } host.open.delete(db); }
        // The triple store's size; null where the input streamed straight through, with no store.
        const storeBytes = run.store ? run.store.bytes : null;
        if (failed) undo(run);
        else commit(run);
        return { storeBytes, removed: failed ? run.created : [] };
      },
    };
  }
  /** Stopped part-way (interrupted): the output being written is incomplete, so remove it. */
  abandon() {
    const removed = this.running ? this.running.created : [];
    if (this.running) undo(this.running);
    this.running = null;
    this.cleanup();
    return removed;
  }
  cleanup() {
    for (const db of this.open) { try { db.close(); } catch {} }
    this.open.clear();
    if (this.dir) { rmSync(this.dir, { recursive: true, force: true }); this.dir = null; }
  }
}
