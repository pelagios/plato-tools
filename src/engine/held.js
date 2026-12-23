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
