// What a click on the map image does, and when a name is read from it: the logic of the linked box and the reader (src/georef/read-ui.js, app.js),
// kept in pure functions so that it can be tested without a browser. Nothing here reads the page.
//
// THE STATE TABLE. A point (its pixel) is clicked on the image; what belongs to it is, in turn:
//
//   state          the reader                                   a click on the image          Backspace / Delete         Escape
//   -------------  -------------------------------------------  ----------------------------  -------------------------  ---------------------------------------
//   none           nothing drawn, no point                      'new': makes the point        -                          -
//   marking        a linked box being drawn (start, end,        'reader': marks the next      undoes the last click;     stops the drawing, the point stays
//                  height), no search made, none asked for      place of the box              with none left, the point
//   drawn          a box fixed, not read (reading is off, or    'reader': no new point        undoes the height          puts the box away, the point stays
//                  an upright box)
//   reading        the box sent to the model                    'reader'                      -                          puts the box away, the reading let go
//   held           the box and its link line stay in view,      'move': the point moves, its  undoes the height (only    closes the name form, then cancels the
//                  not to be dragged, for as long as the        box, name, reading and list   with no name kept)         point (which takes the box with it)
//                  point exists
//   kept           a record's name kept for the point, its      'move' (the name is kept)     nothing                    cancels the point
//                  position still to be clicked on the world
//                  map; the box, if there is one, is held
//
// The box goes only with its point: when the point is made into a control point, cancelled, undone, or the image is replaced, or when
// the user draws another box for it. A click on the image never starts a second point while one waits, nor a second search: to start over, cancel the point.
//
// THE TWO MODES (plato-tools#44, as the owner corrected it on 18 December 2026). The drawing mode decides what a NEW point brings with it:
//
//   Point mode       a click makes the point and nothing else: NO box is drawn and NOTHING is read. The places near the click are looked up as they
//                    always were (nearAfterClick in src/georef/app.js): with the answer about nearby places remembered as "yes", the gazetteer usable
//                    (allowed, a token) and three control points or more, they are asked for a moment after the click and listed in the name panel;
//                    with two, "Show places near here" asks; with fewer, a note says why; with no answer yet, the one question. A box is drawn only
//                    when the user asks for one in the name panel ("Underline it", "Upright box"), and read only by its Read button.
//   Linked box mode  a click makes the point and starts its box (the next three clicks: the start of the underline, its end, the height). No search of
//                    either kind is made before the box is complete: not the places near (the button that asks for them is not offered in this mode),
//                    not a name. With reading on, the box is read the moment its height is clicked and the name read is searched for ONCE, with the
//                    point (the name's own search, ranked by the fit); with reading off, its Read button does the same. That one list is the only one.
//
// Reading by itself (`read`): null until chosen; the first reading the user asks for turns it on, and the checkbox (shown in Linked box mode only, as it
// applies to nothing else) switches it off or on. It never applies in Point mode. A kept name and a held box are the same in both modes (the table above).
// Choosing a record from the one list takes its position and its modern name by default (two checkboxes over the list change that: chooseWith).

/** What a click on the image does: 'reader' (a box is open: it marks a place of it), 'move' (a point waits, with a box held or a name kept: only the pixel moves), or 'new' (a new point). */
export function clickAction({ open = false, point = false, held = false, kept = false } = {}) {
  if (open) return 'reader';
  if (point && (held || kept)) return 'move';
  return 'new';
}

/** Whether a name is read from the image by itself: the user's setting is on, the gazetteer's tools are usable (a token), and the model has not failed to load in this tab. */
export function readsByItself({ setting = null, gated = false, failed = false, image = true } = {}) {
  return setting === true && !gated && !failed && !!image;
}

/** Whether a click on the image may look anything up (the places near it): in Point mode only. Reading has no say in it: it belongs to Linked box mode. */
export function searchesAtClick({ mode = 'point' } = {}) {
  return mode !== 'box';
}

/** What a click that makes a NEW point opens: in Linked box mode the drawing of its box ('linked'); in Point mode nothing (null), whatever the reading setting. */
export function opensAtClick({ mode = 'point' } = {}) {
  return mode === 'box' ? 'linked' : null;
}

/**
 * Why "Show places near here" can ask nothing now, or null when it can: 'mode' (Linked box mode: the one search follows the box), 'needs' (the gazetteer
 * not allowed, or no token), 'no' (the user said no to places near a click), 'few' (fewer than `min` control points: no fit to say where the click falls),
 * 'busy' (a name's own search is in flight or listed). The button is shown only when this is null, and pressing it says the reason if that has changed since.
 */
export function nearRefusal({ mode = 'point', ready = true, pref = 'yes', points = 0, min = 2, busy = false } = {}) {
  if (mode === 'box') return 'mode';
  if (!ready) return 'needs';
  if (pref === 'no') return 'no';
  if (points < min) return 'few';
  if (busy) return 'busy';
  return null;
}

/** The setting after a reading is asked for: on, unless the user has chosen (a switch put off stays off). */
export function afterFirstRead(setting) {
  return setting === null || setting === undefined ? true : setting;
}

/** What choosing a record from the list does, from the two options: 'use' (the point is made at its position) or 'keep' (only its name is kept: the position is clicked), and whether the record's modern name is taken. */
export function chooseWith({ takePos = true, takeName = true } = {}) {
  return { primary: takePos ? 'use' : 'keep', fromRecord: takeName !== false };
}
