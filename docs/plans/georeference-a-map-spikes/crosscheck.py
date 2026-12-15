# Cross-check: make-relief.py's zxy_to_id + directory serialiser vs the JS writer's output, and the Python pmtiles reader.
import re, gzip, struct, sys, io
src = open('/home/stephen/PycharmProjects/plato-tools/test/fixtures/chora/relief/make-relief.py').read()
ns = {}
exec(re.search(r"def zxy_to_id.*?return acc \+ d\n", src, re.S).group(0), ns)
exec(re.search(r"def varint.*?return bytes\(out\)\n", src, re.S).group(0), ns)
zxy_to_id, varint = ns['zxy_to_id'], ns['varint']
f = sys.argv[1]; b = open(f, 'rb').read()
ro, rl, mo, ml, lo, ll, do, dl, na, ne, nc = struct.unpack('<11Q', b[8:96])
d = gzip.decompress(b[ro:ro+rl])
# rebuild what make-relief would write for this archive: ids in order, run 1, lengths from the JS directory
def rd(buf, i):
    n = s = 0
    while True:
        c = buf[i]; i += 1; n |= (c & 0x7f) << s; s += 7
        if c < 128: return n, i
cnt, i = rd(d, 0); ids = []; last = 0
for _ in range(cnt): v, i = rd(d, i); last += v; ids.append(last)
runs = [];  lens = []
for _ in range(cnt): v, i = rd(d, i); runs.append(v)
for _ in range(cnt): v, i = rd(d, i); lens.append(v)
exp_ids = sorted(zxy_to_id(z, x, y) for z in range(7) for x in range(2**z) for y in range(2**z))
print('tile ids match make-relief zxy_to_id:', ids == exp_ids, len(ids))
mine = bytearray(varint(cnt)); last = 0
for t in ids: mine += varint(t - last); last = t
mine += b''.join(varint(1) for _ in ids) + b''.join(varint(l) for l in lens)
mine += varint(1) + b''.join(varint(0) for _ in ids[1:])  # contiguous: 0 (make-relief's own 1s mean "offset 0 +1" = every entry -> offset 0, only valid for its all-identical tiles)
print('directory bytes identical to python-style serialisation (contiguous variant):', bytes(mine) == d)
from pmtiles.reader import Reader, MmapSource
with open(f, 'rb') as fh:
    r = Reader(MmapSource(fh)); h = r.header()
    print('python pmtiles reader header: version', h['version'], 'tile_type', h['tile_type'], 'compression', h['internal_compression'], 'zooms', h['min_zoom'], h['max_zoom'])
    ok = sum(1 for z in range(7) for x in range(2**z) for y in range(2**z) if r.get(z, x, y) is not None)
    print('python reader found tiles:', ok)
