// Chora and the browser's storage: whether there is room, the files a save wrote, and saving one to disk.
import { choraStorageWarning } from '../engine/words.js';
import { sizeRead, loadNeed, saveNeed, storageShort } from '../engine/chora/storage.js';
import { detect } from '../engine/input.js';
import { state, host, chora } from './shared.js';
import { files, dataset } from './dataset.js';

// ---- Storage -------------------------------------------------------------------------------------
// A dataset is read into the browser's storage, and a save writes the whole of it again beside the
// version check's working copy: DEEP (1.4 million attestations) needs 1.4 GB to open and 2.4 GB more to
// save (src/engine/chora/storage.js). The browser is asked how much it allows before either starts, and
// the page says so plainly when that looks too little. The size read is the files' own, or, gzipped
// (known by their first bytes), what their trailers say when it can be believed (sizeRead). How the
// dataset is read (through a triple store or not) is from its format: detected here before it is
// opened, and the one it was opened as when it is saved.
async function readSize(list) {
  let bytes = 0;
  for (const f of list) bytes += await sizeRead(f);
  return bytes;
}
export async function storageCheck(when, el) {
  const bytes = await readSize(files), name = files[0]?.name;
  let input = when === 'save' ? dataset?.input : null;
  if (!input) { try { input = await detect(files); } catch { /* from the name instead */ } }
  const need = when === 'load' ? loadNeed({ name, bytes, input }) : saveNeed({ name, bytes, input });
  let estimate = null;
  try { estimate = await navigator.storage.estimate(); } catch { /* not said: no warning */ }
  const short = storageShort(need, estimate);
  state.storage = { when, bytes, need, quota: estimate?.quota ?? null, usage: estimate?.usage ?? null, short: !!short };
  el.hidden = !short;
  if (short) el.textContent = choraStorageWarning(when, short);
  return bytes;
}

// The same as the main page's save() (src/app.js), kept here rather than shared so that the main page
// is not changed for Chora: the output is on the origin private file system (in chora-outputs/, the
// worker's directory for Chora, apart from the main page's outputs/), and goes to disk
// through the save dialogue where there is one, else as a download. True once saved through the
// dialogue, which returns when the file is written; 'download' for a download, which cannot be seen
// to finish; false if the user cancelled.
export async function save(name) { return saveFile(await outputFile(name), name); }
/**
 * The files handed to the page live apart from the worker's folder (chora-outputs/, which every save
 * clears as it starts, and where a save refused is removed): each in a folder of its own under
 * chora-saved/, so that the page's step 1 still reads the file a save handed it after a later save, which
 * may write a file of the same name, has cleared chora-outputs/ or been refused. A file is moved there
 * (a copy where the browser cannot move one), and removed once neither the page nor Chora has it.
 */
export const SAVED = 'chora-saved';
const savedDirs = new Map();   // File handed -> the name of its folder under chora-saved/
export async function keepSaved(name) {
  const opfs = await navigator.storage.getDirectory();
  const from = await (await opfs.getDirectoryHandle('chora-outputs')).getFileHandle(name);
  const folder = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const to = await (await opfs.getDirectoryHandle(SAVED, { create: true })).getDirectoryHandle(folder, { create: true });
  let h;
  if (typeof from.move === 'function') { await from.move(to, name); h = from; }
  else {
    h = await to.getFileHandle(name, { create: true });
    await (await from.getFile()).stream().pipeTo(await h.createWritable());
    await (await opfs.getDirectoryHandle('chora-outputs')).removeEntry(name);
  }
  const file = await h.getFile();
  savedDirs.set(file, folder);
  return file;
}
export async function forgetSaved(file) {
  const folder = savedDirs.get(file);
  if (!folder) return;
  savedDirs.delete(file);
  try { await (await (await navigator.storage.getDirectory()).getDirectoryHandle(SAVED)).removeEntry(folder, { recursive: true }); } catch { /* gone already */ }
}
/** The files handed before, that neither the page (step 1) nor Chora (its dataset) has now, go. */
export function forgetOtherSaved() {
  const held = new Set([...(host.files?.() || []), ...files, chora.handed]);
  for (const f of [...savedDirs.keys()]) if (!held.has(f)) forgetSaved(f);
}

/** The file the worker wrote for Chora, on the origin private file system: the bytes saved, and handed to the page. */
export async function outputFile(name) {
  const root = await navigator.storage.getDirectory();
  return (await (await root.getDirectoryHandle('chora-outputs')).getFileHandle(name)).getFile();
}
export async function saveFile(file, name) {
  if (window.showSaveFilePicker && !window.__plato_forceDownload) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: name });
      await file.stream().pipeTo(await h.createWritable());
      return true;
    } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return 'download';
}
