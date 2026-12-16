# TIFF fixtures for the map-image tool's reader

Nine tiny TIFFs (24 by 16 pixels, under 1.5 KB each) made by writers that are not this repository's, so that
`src/engine/georef/tiff-read.js` is held to files it did not help to make (`test/georef-tiff.test.js`). Every
one holds the same picture: the sample of colour channel `c` at column `x`, row `y` is `floor((7x + 3y + 50c) / 2) mod 256`
(grey is channel 0; RGBA's fourth channel is channel 3, unassociated alpha).

| File | Made by | What it exercises |
| --- | --- | --- |
| `pillow-rgb-raw.tif` | Pillow 13 (libtiff), `compression='raw'` | little endian, uncompressed, one strip |
| `pillow-rgb-lzw-predictor.tif` | Pillow (libtiff), `tiff_lzw`, tag 317 = 2 | LZW with the horizontal predictor |
| `pillow-grey-lzw.tif` | Pillow (libtiff), `tiff_lzw`, mode L | one grey sample, LZW |
| `pillow-rgba-lzw.tif` | Pillow (libtiff), `tiff_lzw`, mode RGBA | four samples, ExtraSamples = unassociated alpha |
| `tifffile-rgb-be-raw.tif` | tifffile 2026.3.3, `byteorder='>'`, 5 rows a strip | big endian, several strips |
| `tifffile-rgb-be-lzw-predictor.tif` | tifffile (imagecodecs), big endian, `lzw`, predictor 2 | big endian LZW with the predictor |
| `tifffile-rgb-le-tiled-lzw.tif` | tifffile, `tile=(16, 16)`, `lzw`, predictor 2 | tiles, the right and bottom ones cut by the image's edge |
| `tifffile-grey-be-tiled-raw.tif` | tifffile, big endian, tiles, uncompressed | tiles, one sample |
| `tifffile-grey-whiteiszero.tif` | tifffile, `photometric='miniswhite'` | WhiteIsZero: read back inverted |

A one-off cross-check, not kept: Pillow's libtiff wrote 600 by 500 pixel RGB pictures of noise (the LZW table
filling and clearing many times) in strips of 37 and 101 rows, with and without the predictor, and in strips of 50 rows
uncompressed; each was read to the byte.
