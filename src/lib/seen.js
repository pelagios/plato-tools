// Which texts have been met before, for any number of them in little memory: a set of 96-bit hashes in
// one typed array, 24 to 48 bytes a text (a Set of the texts themselves takes some 150), so that a
// check can remember every address of a dataset as it streams past. Two different texts are taken for
// one only if all 96 bits agree: for two million texts (DEEP's places and attestations), a chance of
// about one in 10^16. The hash is for accident, not attack.
//
// It grows by doubling up to `limit` texts; past that it takes no more (`full`), and still knows those
// it holds. The limit bounds its memory: 16.7 million texts, 403 MB of array where there are that many.
const START = 1024, LIMIT = 2 ** 24;

export class SeenSet {
  constructor({ limit = LIMIT } = {}) {
    this.limit = limit; this.size = 0; this.full = false;
    this.slots = START; this.table = new Uint32Array(START * 3);
    this.h = new Uint32Array(3);
  }
  /** The three words of a text's hash into this.h (cyrb128, public domain, its first three words); never all zero, which marks an empty slot. */
  _hash(text) {
    let a = 1779033703, b = 3144134277, c = 1013904242, d = 2773480762;
    for (let i = 0; i < text.length; i++) {
      const k = text.charCodeAt(i);
      a = b ^ Math.imul(a ^ k, 597399067);
      b = c ^ Math.imul(b ^ k, 2869860233);
      c = d ^ Math.imul(c ^ k, 951274213);
      d = a ^ Math.imul(d ^ k, 2716044179);
    }
    a = Math.imul(c ^ (a >>> 18), 597399067);
    b = Math.imul(d ^ (b >>> 22), 2869860233);
    c = Math.imul(a ^ (c >>> 17), 951274213);
    d = Math.imul(b ^ (d >>> 19), 2716044179);
    this.h[0] = a ^ b ^ c ^ d; this.h[1] = b ^ a; this.h[2] = c ^ a;
    if (!this.h[0] && !this.h[1] && !this.h[2]) this.h[2] = 1;
  }
  /** Where a hash is in `table`, or the empty slot it would take. */
  static _at(table, slots, x, y, z) {
    let i = (x & (slots - 1)) >>> 0;
    for (;; i = (i + 1) & (slots - 1)) {
      const j = i * 3;
      if (table[j] === x && table[j + 1] === y && table[j + 2] === z) return j;
      if (!table[j] && !table[j + 1] && !table[j + 2]) return j;
    }
  }
  _grow() {
    const slots = this.slots * 2, table = new Uint32Array(slots * 3), old = this.table;
    for (let j = 0; j < old.length; j += 3) {
      if (!old[j] && !old[j + 1] && !old[j + 2]) continue;
      const k = SeenSet._at(table, slots, old[j], old[j + 1], old[j + 2]);
      table[k] = old[j]; table[k + 1] = old[j + 1]; table[k + 2] = old[j + 2];
    }
    this.slots = slots; this.table = table;
  }
  has(text) {
    this._hash(text);
    const [x, y, z] = this.h, j = SeenSet._at(this.table, this.slots, x, y, z);
    return !!(this.table[j] || this.table[j + 1] || this.table[j + 2]);
  }
  /** Remember `text`; true if it is new, false if it was met before (or, once full, cannot be remembered: see `full`). */
  add(text) {
    this._hash(text);
    const [x, y, z] = this.h;
    let j = SeenSet._at(this.table, this.slots, x, y, z);
    if (this.table[j] || this.table[j + 1] || this.table[j + 2]) return false;
    if (this.size >= this.limit) { this.full = true; return true; }
    if (this.size + 1 > this.slots / 2) {
      this._grow();
      j = SeenSet._at(this.table, this.slots, x, y, z);
    }
    this.table[j] = x; this.table[j + 1] = y; this.table[j + 2] = z;
    this.size++;
    return true;
  }
}
