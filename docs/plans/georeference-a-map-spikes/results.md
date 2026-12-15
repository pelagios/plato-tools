# Spike results, 15 December 2026 (facts only; every number was measured by a sub-agent, not recalled)

## S6: live WHG, name -> candidate -> control point (Saxton's Hertfordshire sheet, 37 of 73 labels, Saxton's spellings)
Truth = church pins from the BEAT church GIS (OS 6-inch, 1888-1914): independent coordinates, but identity pairing partly derived from volunteers' gazetteer hints (so not wholly independent). Correct = repr_point within 5 km of the pin (all correct ones were within 2.1 km).
| Scope | correct candidate present | top-1 correct | empty | median candidates |
| label only | 70% | 49% | 0 | 20 (cap) |
| contained_in (historic county) | 84% | 81% | 5 of 37 | 6 |
| bounds (sheet rectangle) | 84% | 81% | 3 of 37 | 8 |
| countries only | 84% | 57% | 0 | 20 |
| modern name + bounds (15 labels) | 15/15 | 15/15 | 0 | 14 |
- A correct candidate existed for 33 of 37 across all scopes; 4 never found (Saxton spellings far from modern names).
- Scope never lost a correct candidate that label-only had found; empties are fail-closed (e.g. a place historically in another county; one inexplicable bounds-empty for a point inside the polygon).
- Distance of correct candidate from pin: median 271-346 m, max 2,006 m; 24-29 of 26-31 within 1 km.
- Label-only wrong top-1: 19 of 37; median distance of wrong top-1 about 3,500 km (overseas homonyms); 8 had the right one lower, 11 not in top 20.
- Scores cannot separate right from wrong: top-1 relative score always 100; gap to second is 1 (right) vs 0 (wrong); match:true on only 18 of 37 top-1. Auto-accept impossible.
- Geometry: reconcile gives repr_point only; `extend whg:geometry_geojson` returned a single Point in all 12 tests (even for county records), never a polygon; entity returned Point for osm, 451 for kain_par (not redistributable). So only repr_point is usable. Most correct candidates came from wd, gn, iv (Index Villaris), few with geometry.
- Latency: reconcile 25 queries ~1.6 s median (63 ms/query); extend ~200 ms; entity ~170 ms. No 401/403/429/5xx. 180 reconcile queries and 23 extend/entity requests used.
- Georeferencing simulation (Allmaps transform beta.53; held-out 61-65 points; RMSE metres median (p90)): Helmert 8 pts hand 2,218 vs WHG-point 2,245; 12 pts 2,118 vs 2,151; TPS 8 pts 2,215 vs 2,288; 12 pts 2,065 vs 2,081. WHG points instead of hand pins add ~30-70 m. Sheet's own distortion dominates (~2.1 km RMSE; Digital Saxton published median 1.2-1.6 km, not directly comparable). Blind top-1 from label-only gave catastrophic fits (median RMSE 2,290-5,490 km).
- Not tested: rivers, hills, regions, bridges; other sheets; real user clicks; whg-native polygons; area_only; lang.

## S1: Commons (measured with HEAD/range/API)
- 7 real maps checked (56 MP to 1,000 MP; TIFF, JPEG, PNG; 100 MB to 895 MB). All have LicenseShortName, Artist, Credit, UsageTerms, AttributionRequired in extmetadata (public domain, CC BY-SA 3.0 igo, Attribution-Swisstopo).
- Originals on upload.wikimedia.org: no redirect from the imageinfo URL; HTTP 200/206; `access-control-allow-origin: *`; accept-ranges: bytes; Content-Range exposed; range requests work cross-origin (preflight not tested).
- Special:FilePath: 302 -> Special:Redirect/file -> 301 -> upload.wikimedia.org; the redirect hops showed no ACAO header; browser fetch following them was not tested (permissions.fetch refuses redirects anyway).
- Thumbnails: only fixed widths valid (1280, 1920, 3840 ...); API iiurlwidth above 3840 errors ("between -1 and 3,840") or snaps; direct odd widths return 400 ("Use thumbnail sizes listed ..."). Max useful thumb 3,840 px; TIFF thumbs are served as JPEG; thumbs of 584 MP and 1,000 MP originals worked (2-4 s first render); no 429/5xx. API-reported thumbwidth can differ from the real served size (an upscaled thumb was served for a small original): read the real size from the decoded image.
- api.php needs `origin=*` for CORS (then ACAO *).
- Upload allowlist includes tiff/tif/png/jpg/webp/pdf/svg; NOT pmtiles/geojson/kml; max upload 5 GB.
- Template:Map doc has `warp status` (skip/help/unwarped/warped/external); no `warper` ID parameter found.

## S1: IIIF Georeference extension and Allmaps (read)
- Spec targets: a IIIF Canvas or Image Service only (or a region of one); non-IIIF images not covered. `helmert`, `projective`, `straight` do not appear in the spec at all: Allmaps-only extensions (spec lists polynomial and thinPlateSpline "typical values include but are not limited to"). GCPs are WGS84; no target-projection property.
- Allmaps Editor (source read): has a geocoder button (WHG provider calling /api/index/?name=, and Geocode Earth) but it ONLY pans/zooms the map; it never creates a GCP; button shown only when a Geocode Earth key is set. Image input: IIIF only (no local file or plain image path; file upload is for GCP/mask JSON). Annotation generator: only ImageService1-3 and Canvas. Allmaps has no PMTiles/XYZ export (TODO comments only; CLI offers a bash script calling GDAL, then gdal2tiles by hand).
- Wikimaps Warper: live; exports KML, WMS, XYZ tiles URL, GCP CSV, GeoTIFF (source says; anonymous page did not show it); place search (Nominatim) only finds maps; no place-name-to-GCP; no PMTiles. Georeferencer.com: could not be read (403). No existing tool found that turns a gazetteer candidate into a GCP (a research paper does automatic OCR-label matching; MapLocate unverified).
- No evidence Allmaps defines or plans a non-IIIF Image type (shallow clone; no full history).

## S3: browsers (Chromium 147, Firefox 148, Playwright WebKit 26.4 on Linux; NOT real Safari/iOS; headless software rendering; 31 GB desktop; noise+gradient test images)
- Decode never failed at 25/50/100/150 MP (JPEG or PNG) in any engine, main thread or worker. Whole createImageBitmap(blob): 150 MP JPEG 0.8 s, 1.1-1.4 GB peak; 150 MP PNG 1.7-3.6 s, 1.7-2.1 GB peak.
- A cropped createImageBitmap costs the SAME as a whole-image decode on every call (16 crops of 150 MP PNG: 28 s Chromium, 42 s Firefox, 52-57 s WebKit). Decode once and draw tiles from the held bitmap: 0.07-0.1 ms per 256 px tile (Chromium/Firefox), 1.2-5.9 ms in WebKit; held bitmap ~ w*h*4 bytes (0.6 GB at 150 MP).
- Canvas: Chromium and WebKit allow up to 16384x16384 (268 M px); above that getContext succeeds but draws nothing (silent failure, readback zeros). Firefox allowed 20000x20000; max side 32767.
- Tile encode per 256 px tile: PNG 1.9 ms (Chromium), 3.7 (Firefox), 15.5 (WebKit); WebP q0.8 ~6.5-7 ms everywhere; real image/webp returned in all three. WebP tiles ~12.5 KB vs PNG 70-83 KB (5.5-6.5x smaller) on a noisy generated scan; JPEG q0.8 ~15 KB.
- Workers (OffscreenCanvas, createImageBitmap, convertToBlob) all worked; Firefox worker canvases hold more memory (2.5 GB vs 1.8 GB at 150 MP).
- Not tested: real Safari/iOS, phones, GPU canvas, several tabs, >150 MP decode, real scanned-map JPEGs.

## S4/S5: file writers (Node 24; verified externally)
- PMTiles v3 raster writer in JS: 79 lines, no Node APIs (Uint8Array, fflate gzip, pmtiles' zxyToTileId). Verified: all 5,461 tiles read back byte-identical with pmtiles JS 4.3.0 (PNG and WebP archives); Go `pmtiles verify` 1.31.2 passes; Python reader finds all tiles; leaf directories (22,869 tiles) verified; run-length and dedup verified. `pmtiles verify` is the Go CLI (not on PATH; not fetched by scripts/relief/build.sh, which only reads $PMTILES; the release's checksums file 404'd, tarball sha256 recorded). The verifier can fail (root corruption, truncation), but it does NOT catch a flipped byte inside a leaf directory, and JS read-back missed a bit flip near a leaf's start: keep a byte-compare read-back test. Traps found: offset column 0 means "after previous entry" else offset+1 (make-relief.py writes 1 for every entry, valid only because its tiles are identical); leaf pointers use run_length 0; header+gzipped root must fit 16,384 bytes (test gzipped size, not entry count); numeric Hilbert order; header compression enums; "type":"module".
- GeoTIFF: geotiff.js 3.0.5 writeArrayBuffer writes valid georeferenced GeoTIFFs (gdalinfo confirms EPSG:3857 and 4326, extent, pixel size) but: ONE strip, no tiling, no compression, no BigTIFF, 32-bit offsets, whole raster in one typed array plus a second copy (peak RSS 645 MB at 100 MP, 932 MB at 150 MP in Node), slow (124 s at 100 MP, 191 s at 150 MP). A 37-line streaming tiled GeoTIFF writer (256 px tiles, none or deflate) was prototyped: 58-88 MB peak at 100-150 MP, 0.3-11 s, gdalinfo and `-checksum` identical to geotiff.js, handles non-multiple-of-256 edges; limits: classic TIFF caps at 4 GiB (uncompressed 150 MP = 453 MB fine), no BigTIFF, GeoKeys for 3857/4326 only, header patched after the fact (browser use of FileSystemWritableFileStream position write untested). Nothing was run in a browser.
- Prototypes live in /tmp/claude-1000/s/916555523436/scratchpad/spike-s45 (pmtiles-writer.js, tiff-stream-writer.js).
