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
// Reading: once the user has asked for one reading, `read` is remembered as on (and a checkbox switches it off or on). With it on, a linked box is
// read the moment its height is clicked, and a name is searched for once, from the reading and the point's place. With it off, the Read button does
// the same. In Linked box mode, and with reading on, a click makes no search at all (neither the name's nor the places near): the search follows the reading.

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

/** Whether a click makes any search at all (the places near it): not in Linked box mode, and not while reading is on (the search follows the reading). */
export function searchesAtClick({ mode = 'point', reads = false } = {}) {
  return mode !== 'box' && !reads;
}

/** The setting after a reading is asked for: on, unless the user has chosen (a switch put off stays off). */
export function afterFirstRead(setting) {
  return setting === null || setting === undefined ? true : setting;
}

/** What choosing a record from the list does, from the two options: 'use' (the point is made at its position) or 'keep' (only its name is kept: the position is clicked), and whether the record's modern name is taken. */
export function chooseWith({ takePos = true, takeName = true } = {}) {
  return { primary: takePos ? 'use' : 'keep', fromRecord: takeName !== false };
}
