# Makes the three fixtures of this folder (Pillow 13, the AdobeRGB1998 profile of colord): a 64 by 64 picture of four flat blocks,
# (100,100,100) (10,200,30) (250,128,5) (30,60,200), kept as a PNG with gAMA 1.0, as a PNG with an iCCP profile, and as a 4:4:4 JPEG at
# quality 100 with the profile. A browser that applies the colour information in the file shows other numbers; the tool must write the stored ones.
import io, struct, zlib
from PIL import Image
C = [(100, 100, 100), (10, 200, 30), (250, 128, 5), (30, 60, 200)]
im = Image.new('RGB', (64, 64))
for i, c in enumerate(C): im.paste(c, ((i % 2) * 32, (i // 2) * 32, (i % 2) * 32 + 32, (i // 2) * 32 + 32))
icc = open('/usr/share/color/icc/colord/AdobeRGB1998.icc', 'rb').read()
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
b = io.BytesIO(); im.save(b, 'PNG'); p = b.getvalue()
ihdr_end = 8 + 12 + 13
open('gamma.png', 'wb').write(p[:ihdr_end] + chunk(b'gAMA', struct.pack('>I', 100000)) + p[ihdr_end:])
im.save('iccp.png', 'PNG', icc_profile=icc)
im.save('icc.jpg', 'JPEG', quality=100, subsampling=0, icc_profile=icc)
