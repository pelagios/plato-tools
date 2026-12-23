// A file another tab of this browser holds open: how each browser refuses it, and nothing else taken for it.
// createSyncAccessHandle(), asked for a file whose access handle is open elsewhere, throws a NoModificationAllowedError in
// Chromium and Firefox. WebKit (Safari) throws an InvalidStateError ("The object is in an invalid state."), a name it gives
// to other failures too, so that alone is not taken for it: a file no one can hold, made for the asking, is asked for in the
// same way, and only where that is granted was the refusal of a file held. (Until December 2026 WebKit's was not known,
// and a second tab said "Something went wrong: The object is in an invalid state.")
/** Whether the error `e`, met as the pool of working files was taken up, says that another tab holds them. `storage`: navigator.storage, or a test's. */
export async function heldElsewhere(e, storage = navigator.storage) {
  if (e?.name === 'NoModificationAllowedError') return true;
  if (e?.name !== 'InvalidStateError') return false;
  const name = `.held-probe-${crypto.randomUUID()}`;
  let root;
  try {
    root = await storage.getDirectory();
    (await (await root.getFileHandle(name, { create: true })).createSyncAccessHandle()).close();
    return true;
  } catch { return false; } finally { try { await root?.removeEntry(name); } catch { /* not made */ } }
}

/**
 * Ask for each working file of the pool in `directory`, one after another, letting each go again at once; the refusal of one
 * another tab holds is thrown, with nothing left held here. Done before a pool is installed: sqlite-wasm's install asks for all
 * its files at once, and the grants that come after a refusal were kept, out of reach, until the browser collected them, so that
 * a tab refused at its first run was refused again by its own handles after the other tab had let go (16 s and more in Chromium,
 * 3 to 12 in WebKit; December 2026). No pool yet, or any other fault: nothing is said, for the install says it.
 */
export async function askForEach(directory, storage = navigator.storage) {
  try {
    const files = await (await (await storage.getDirectory()).getDirectoryHandle(directory)).getDirectoryHandle('.opaque');
    for await (const h of files.values()) if (h.kind === 'file') (await h.createSyncAccessHandle()).close();
  } catch (e) { if (['NoModificationAllowedError', 'InvalidStateError'].includes(e?.name)) throw e; }
}
