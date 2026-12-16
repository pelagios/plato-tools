# Changelog

All notable changes to PLATO tools are recorded here, newest first, in the
manner of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The tools
are experimental: releases are SemVer pre-releases (`0.9.0-alpha.N`, then
`beta.N` once beta testing starts), each a GitHub pre-release archived on
Zenodo under the concept DOI 10.5281/zenodo.23133141.

This file was begun on 6 November 2026; the entries before that date are
reconstructed from the git history and the GitHub releases, grouped by tag.
Issue numbers are this repository's unless marked *PLATO #NN*, which are
issues of the [ontology's repository](https://github.com/pelagios/place-attestation-ontology/issues).
Changes to PLATO itself are in its own
[CHANGELOG](https://github.com/pelagios/place-attestation-ontology/blob/main/CHANGELOG.md);
the commit of PLATO the tools are checked against is pinned in `package.json`.

## [Unreleased]

### Added

- **A map image can be saved as a GeoTIFF written again from its pixels, including a north-up one for a thin plate spline.** Under the web map tiles, "Make a GeoTIFF" writes the picture out in small tiles with Deflate compression (lossless), in the browser, with the image's licence, and reads the file back before offering it. "The image as it is" keeps every pixel (a PNG, a WebP, or a JPEG that cannot be wrapped; a straight fit) and places it by the fit's six numbers, as the wrapped GeoTIFF does; a PNG with see-through parts keeps its see-through band. "North up" draws the image where the fit puts it (Web Mercator, EPSG:3857) at one zoom, see-through outside the map, for any fit: a thin plate spline has no single transform that a GeoTIFF could hold, so this is the way to take a bent map into a GIS. The file is checked before it is offered (opened again, its directory read, every tile read back and unpacked), and what is asked of the browser's storage is the worst case. What a user can see refused is a map with too many tiles at the zoom chosen, or whose tile rectangle is too large, with the zoom to choose instead; a GeoTIFF of the plain kind cannot pass 4 GiB and the tool's limits keep it well under (the guard stays, for a limit that moves); BigTIFF is not written. Pixels are kept as stored in Chromium and Firefox (the tool reads PNG gAMA and iCC profiles and JPEG ICC profiles as not to be applied, where Chromium had applied them), but the colour under nearly see-through pixels is not kept, a 16-bit PNG is cut to 8 bits, and a browser that applies colour profiles whatever it is asked (Safari) would change the pixels. The result says its size in pixels, its projection and its tie-down. On a 33 megapixel scan in Chromium, either takes about 6 seconds and 1.8 GB of memory and makes a file of 40 to 50 MB; GDAL opens both with the right projection and placement and reads the same pixels as the PNG; QGIS and ArcGIS were not tried.

- **A map image's own JPEG can be saved as a GeoTIFF, with sidecar files for GDAL.** In the tool that places a map image on the world map, "GeoTIFF of the image as it is (.tif)" puts the JPEG's own bytes, not resampled and not made larger, into a GeoTIFF that says where they lie (Web Mercator, EPSG:3857; the fit's turn and scale as they are, the corner of the top left pixel as the origin) and carries the image's licence, which is asked once. It is offered for the two straight fits and for a baseline JPEG; a progressive, arithmetic-coded, 12-bit or CMYK JPEG, a PNG or a WebP is refused there in words (they get the sidecars, and the GeoTIFF made again from the pixels, below), and a file that would pass 4 GiB is refused instead of written wrongly. "Sidecar for GDAL" saves `<image name>.aux.xml`, which gives GDAL the projection and the six numbers that a `.prj` beside a JPEG or PNG does not. "GDAL file with the control points (.vrt)" lists the control points for GDAL for any fit, the thin plate spline too, and says that GDAL warps from it only when asked, with its own spline, which approximates this one. GDAL and rasterio read the GeoTIFF with no warning and the same pixels as the JPEG; QGIS and ArcGIS were not tried.

- **A TIFF can be georeferenced, from your computer or from Wikimedia Commons, at its full resolution.** The tool that places a map image on the world map now takes a TIFF as it takes a PNG, JPEG or WebP, through a TIFF reader written for it (no new library: the one that was tried reads big-endian files wrongly). It reads an ordinary TIFF, little or big endian, uncompressed or LZW-compressed (with the horizontal predictor), in strips or in tiles, of 8 bits a colour: grey, RGB, or RGB with a transparency channel (kept as it is); 90% of the 145 TIFFs measured on Commons are of those kinds. It decodes in a worker, a strip at a time, drawing into the picture as it goes, so that the page keeps answering; an uncompressed file is read 8 MB at a time, but an LZW strip is read compressed in one piece, so a file written as a single LZW strip is read whole; reading is shown as a percentage, and choosing another file or forgetting the map ends the reading and frees its memory. The first image of the file is the picture (a thumbnail or mask marked as one is passed over, and later images are never read), and a TIFF is told by its first bytes, not its name. The picture is the file's stored pixels, as every image here is; a TIFF's own orientation tag is read, never applied, and the page says so in words as it does for a photograph. A TIFF is refused, in words that name what is wrong and what to save it as, when it is compressed another way (JPEG, Deflate, PackBits, fax), has 16 or 1 bits a colour, a palette, CMYK, separate colour planes or floating-point numbers, is a BigTIFF, is cut short or damaged (strips that do not add up, an LZW stream that does not decode: its output is bounded by the strip, so a damaged file cannot hang or fill memory), or is over about 100 megapixels or 32,767 pixels on a side. Strip and tile sizes are checked against the file before anything is read, so a damaged file cannot ask for gigabytes. A TIFF the reader refuses is not fetched a second time from Commons in the same page. Memory is said plainly: the picture is 4 bytes a pixel, so 100 megapixels is 400 MB over and above the file. On Wikimedia Commons, a TIFF original within about 100 megapixels and **600 MB** (the limit for other images stays 200 MB: the file is held whole while it arrives and for its fingerprint, beside the picture) is now offered with BOTH choices: "Use this map", the full-resolution original, read by the tool, and the 3,840-pixel copy; a TIFF over either limit is offered only as the copy, and one the reader refuses once it has arrived (a Deflate TIFF, say) is refused in words, is not kept or fetched again, and leaves only the copy. Every Commons rule is as it was: one request at a time, the size and SHA-1 checked, the licence confirmed, the permission asked for. "Make web map tiles" reads a TIFF the same way. Checked by 12 unit tests (TIFFs written by the test's own writer, nine tiny ones made by libtiff through Pillow and by tifffile, a fuzz of 1,200 damaged files) and by the browser checks (a TIFF by the picker gives the same pixel clicks as the same picture as a PNG; TIFFs served by the Commons stand-in, one read and one refused; tiles made from a TIFF). Measured in Chromium: a 60-megapixel RGB TIFF is read in about 0.4 s uncompressed (180 MB) and 1.9 s LZW (98 MB), the browser's memory peaking near 1 GB, and identical to Pillow's decode of the same files byte for byte. Not tried: Safari, iOS, and a real TIFF from Commons itself in a browser.

- **A map image's own JPEG can be saved as a GeoTIFF, with sidecar files for GDAL.** In the tool that places a map image on the world map, "GeoTIFF of the image as it is (.tif)" puts the JPEG's own bytes, not resampled and not made larger, into a GeoTIFF that says where they lie (Web Mercator, EPSG:3857; the fit's turn and scale as they are, the corner of the top left pixel as the origin) and carries the image's licence, which is asked once. It is offered for the two straight fits and for a baseline JPEG; a progressive, arithmetic-coded, 12-bit or CMYK JPEG, a PNG or a WebP is refused in words (the last two get the sidecars only; a re-encoded GeoTIFF is a later step), and a file that would pass 4 GiB is refused instead of written wrongly. "Sidecar for GDAL" saves `<image name>.aux.xml`, which gives GDAL the projection and the six numbers that a `.prj` beside a JPEG or PNG does not. "GDAL file with the control points (.vrt)" lists the control points for GDAL for any fit, the thin plate spline too, and says that GDAL warps from it only when asked, with its own spline, which approximates this one. GDAL and rasterio read the GeoTIFF with no warning and the same pixels as the JPEG; QGIS and ArcGIS were not tried.

- **A map on Wikimedia Commons can be georeferenced without downloading it first.** In the tool that places a map image on the world map, the step that asks for the image now also takes the name of a file on Wikimedia Commons (`File:…`, or the address of its page). "Look it up" asks Commons one question about that file and shows what it says: its size in pixels and megabytes, its licence and its author, with a link to its page. Nothing is downloaded until you choose "Use this map", which fetches the original once, with its progress and a Cancel, and checks what arrived against the fingerprint Commons gave. From there it is a map like one of your own: kept in the browser's private storage with its points, and written in the georeference record and the PLATO dataset as a Commons file (its title, its page, its version, and the licence with a link to its text and the credit). The licence and author Commons gives are shown before the download and are yours to confirm or correct, once, before a record is written; a licence the tools do not know, or none, is flagged and never guessed; a share-alike licence, a licence that asks for credit, and the public domain each say what they ask. A TIFF, or an original over about 100 megapixels or 200 MB, cannot be used in this version: Commons' own copy at 3,840 pixels wide is offered in its place, plainly as a lower-resolution copy on whose pixels the points are placed and to which every output refers. Commons needs a permission ("Wikimedia Commons", under Historical maps: three sites, `commons.wikimedia.org`, `upload.wikimedia.org` and `thumb.wikimedia.org`); nothing is asked of it before that, and the name you typed is kept over the reload that allowing asks for. The credit a file's licensor asks for is shown and offered as the credit; words that a file's page hides are not read from it; a licence that forbids commercial use or derivatives is flagged, since a warped map is a derivative; and the page says that a file may have more licences than the one Commons' answer names. A look-up can be cancelled and is given up after half a minute. When Commons asks for a pause, or cannot be reached, nothing more is asked of it for a while (5, 15, then 60 seconds if it goes on), and a reload does not end the pause. An original that is not the file Commons described is not used or kept, and looking it up again asks afresh. Every request is a GET with no cookies; nothing is written or uploaded to Commons. Not yet tried against Commons itself in a browser: the checks use a stand-in.

- **A map image can be bent to fit (thin plate spline), and saved as web map tiles made in the browser.** The tool that places a map image on the world map has a third fit beside Helmert and Affine: a thin plate spline, which bends the image so that it passes through every control point. The page says plainly what that means: its "Missed by" is nothing for every point, right or wrong, so a point put in the wrong place is hidden by a bend instead of being shown up, and the figure to read is the leave-one-out one; below six points it warns that the spline has little to go on. The image is drawn as small triangles, each corner pushed through the fit, and the triangles are measured against the fit and cut finer wherever they are more than half a pixel from it (two control points close together that disagree bend a map sharply between them, and a fixed grid drew such a map several pixels from the fit while saying it passed through every point); a fit too sharp to be drawn that truly is said to be, and no tiles are made of it. A fit that folds the map over on itself is caught, also when the fold is between two close control points and smaller than any triangle, and when it is over more than half of the image: it is said in words with the place and the nearest control points, marked on the image, and no web map tiles are made from it (the control points, the record and the dataset are still written, and say the fit as it is). The leave-one-out figures of a spline come from one fit, not from fitting again for every point (200 points took 2.7 seconds on every change; now about a fiftieth of a second), and a map may have at most 300 control points, said in words. The world map shows the image bent as the fit bends it, not the image at its four corners. A world file and four corners can say only a straight fit, so they are not offered for the spline, and why is said. **"Make web map tiles"** then draws the image where the fit puts it and writes it as 256-pixel tiles in Web Mercator in one PMTiles file, see-through outside the map: PNG (exact, the default) or WebP (about a tenth of the size on a test sheet, but lossy). It runs in a worker, from the image as given, and sends nothing anywhere. Before it starts it says how many tiles, roughly how large and roughly how long; the most detailed zoom offered first is the one nearest the image's own detail, and none is offered at more than twice that detail; over 12,000 tiles it refuses, and says to choose a lower zoom. Progress is said in words, and Cancel stops it and keeps nothing. When the file is written it is closed, opened again and every tile read back from it and compared with the tile that was drawn, with its bounds and its metadata; a file with anything wrong is removed and not offered. Before it is saved or shown it is opened again and held to a checksum taken then, so that a file changed or removed meanwhile (the map forgotten in another tab, say) is said to be gone and is never offered as if it were there; each run's files have their own name, and what an earlier visit left in the browser's storage is removed when the tool is next opened, and the page says so. A run the browser says it has no room for is not begun. The file carries the licence and credit given for the image, the fit, the number of control points and how far it misses them. It can be saved, and drawn on the tool's own world map in place of the image, read from the file as a web map would read it; a short note says how to put it on a web page with MapLibre and the pmtiles library. Tested in Chromium and Firefox (the browser checks make, save and read a file in both); Safari and iOS have not been tested and nothing is claimed for them. Run once on a real scan of 33 megapixels and on a made sheet of 99, in Chromium: the figures are in DEVELOPERS.md. No GeoTIFF yet (#44; `docs/plans/georeference-a-map.md`, 13.3, slice 2).

- **The world map of the map-image tool has a choice of background map.** The tool that places a map image on the world map drew only this site's own Natural Earth, which is too coarse to find a village on. It now offers the background maps Chora offers (OpenFreeMap, OpenStreetMap, the ancient-world and Roman Empire tiles, CARTO where the site has its key, and any you pasted in Chora), and the choice is the one Chora keeps. Natural Earth is still the default and asks nothing of any other site. Another is used only once you have allowed its site in Permissions: chosen before that, the map stays on Natural Earth, the page says so with the line that allows it, and nothing is sent to that site; allowing it reloads the page, and your image and its points are kept. Under the map the page says which background map it is on, where its detail comes from and how far in it goes, and its credit and licence. Changing it keeps the view, the points and the image drawn, which stays above the background map.

- **The control points of a map image can be saved as a PLATO dataset, and as Linked Places Format.** In the tool that places a map image on the world map, "Save as a PLATO dataset" writes every control point as a place in a place-centric PLATO draft: the name as the map writes it, where the point is in the world (WGS84), and a citation of the image as the evidence (`cito:citesAsEvidence`, PLATO's pattern for a position taken from a map). The image is a file on your computer with no address, so it is cited by the SHA-256 of its bytes (`urn:sha256:…`), with its name and the licence you gave. PLATO has no field for a position on an image, so the citation's locator carries it in one fixed form, `xywh=pixel:X,Y,1,1` (the whole pixel the point falls in, in the manner of a media fragment), written and read by one pair of functions; the exact position, the fit, the point's miss and its leave-one-out figure in metres, and how the point was made (clicked, named, proposed) are in the notes. A gazetteer record you chose for a point is its place's identity link (and is cited for the position when the position is the gazetteer's); a point with none has none. The places' addresses are temporary (the stand-in base, as for a table read with no base address) until a base is given at publishing. The dataset is checked against PLATO's own rules before anything is written, and refused in plain words if it would not be valid. "and as Linked Places Format" writes a second file from the first with the repository's own writer: the same points, links and pixel locators; the notes (so the exact position, the fit and the origin), the reason the image is cited, its licence and what the position depicts have no place there, and the page says so. Neither needs a fit, and the tool's other outputs do not wait on them.
- **When a name finds nothing within the Scope, two wider searches are offered.** In the tool that places a map image on the world map, a name the gazetteer does not know inside your Scope is now said so in words, with two buttons: the same name with no Scope at all, and (with two control points placed) the same name within a disc round where the fit puts the clicked place. Neither runs by itself. A place found this way is ranked by the fit as before, flagged if it is much further than the fit expects, and never chosen for you; the point made from it carries a note, in the CSV (a new last column, `note`), the record and the dataset, that it was found by a search wider than the Scope, with the disc or the Scope that was not used.

- **Names are suggested by the fit so far.** Once two control points are placed, the candidates the gazetteer returns for a name are listed with those nearer to where the fit puts the clicked place higher (the plan's 14.4). It is a re-sort, in your browser, of the answer the gazetteer already gave: nothing more is asked of it, the answers are kept in memory only and never written anywhere, and the count of requests is shown as before. The gazetteer's best match by name is marked wherever it falls and is never dropped; each candidate says how far it is from where the point should fall; one much further than the fit expects is flagged, not hidden; and nothing is chosen for you. A point made from a candidate the fit had moved up is recorded as `proposed` (in the CSV, the record and the dataset), any other as `named`.

- **A place on a map image can be found by its name, and the tool has a workflow.** In the tool that places a map image on the world map, a place clicked on the image can now be given its position by name in place of a click on the world map ("Name it"): the name as the map writes it and, if you know it, its modern name, which is asked first. The World Historical Gazetteer is asked (it needs your permission and your token; the reload that allowing it asks for keeps the image and its points), only within a Scope: with none set, nothing is sent and the page says how to set one (countries, a place in the gazetteer that contains the map, or an area drawn). It asks when you pause or press Enter, never at each letter, one request at a time, and counts the requests it has sent against the 5,000 a day a token allows. Each candidate shows its name, kind, source, identifier and where the gazetteer puts it, with the warning that this may not be where the map draws the place; no score is shown and none is chosen for you. The one you choose makes the control point there, recorded as named, with the gazetteer's identifier (in the CSV and the record too); or you keep it as the point's identity and click the position yourself, which is the only choice on a map under about 20 km across. A name with no candidate adds nothing and says what to try. In Methodos, "A map image" with the new answer "Place a map image on the world map" leads to a workflow of two steps, both done in the tool: place the points, and save the files. The fit-seeded proposals of the plan are not in this yet.

- **What an editor's index of places in a text needed, from a pilot (December 2026).** An index of 27 places with the Latin forms found in the text, the passages naming each and a conventional Greek name was taken through the tools and Pleiades, and four things were missing. (1) **A column for where in the source a statement is found**: *Where in the source (page, passage)*, guessed from a heading of `locator`, `locus`, `passage` or `folio`, the citation's locator; Linked Places Format writes it in the citation's label (it was only possible to put it in the source's title, making each passage a source of its own). (2) **`lookup --sources pl`**: the page's Scope "Only these sources" on the command line; without it WHG's best ten answers can all be from other gazetteers (14 of 27 places had a Pleiades record among them; confined to Pleiades, 27). A code WHG does not have is refused. (3) **`convert --authority-links`** (and *Link matches at their own gazetteer's address* on the page): a match with a record WHG holds from Pleiades, Wikidata, GeoNames or the Getty TGN is written at that gazetteer's own address in Linked Places Format, named in the report. (4) **`plato-tools COMMAND --help`** shows that command's usage and options. Tried and not built: giving another name its row's language (a row named Roma, in Latin, has the other names Rome and Urbs); the `Name@la` form that already exists, now said in the column's words, is the way, or a row of its own. A JSON file in a shape of its own is refused as before, but the message now says what to do: write its rows out as a CSV file, one row for each statement, and read that as a table of places (it only said what the file was not). `test/pilot-gaps.test.js`.

- **A walkthrough of Map your data, to show live and to record** (`e2e/walkthrough.py`; DEVELOPERS.md, "The walkthrough"). The real page is followed from the interview to the spreadsheet downloaded, twice: WHG's twelve-place sample (columns, check, lookup, review, the licence gate, the map, the export) and ten farms within their parishes and counties (the regions path). `--headed --slow` shows it in a window with a caption for each step; without, it records a video and a screenshot of each step (and an mp4 and a GIF where ffmpeg is installed). WHG is answered by the script, never called, and the browser is Playwright's own, never yours. Each step ends on something read from the page or a file it wrote, and the walks also run in the gates, where every step must hold against the build and every step must fail against a page with no tools.

- **A match review no longer loses your decisions when the tab is closed or the page reloaded.** Until now every decision made since "Save the review" (or, in a workflow, since "This step is done") was in the page alone. The review is now kept in this browser a moment after each decision, flag, note or lookup, as "Save the review" would write it, and put back when you open the same review again ("Resume a review", or a workflow's "Open the review"): one line under "Save the review" says that it is kept, or that it has been put back and from when, with "Clear what is kept". If the file you open records later work than what the browser keeps, or you open a review's file while that review is on the page (to go back to it as saved, say), the file is shown and what is kept is offered ("Use what is kept"), never taken unasked. It is kept where a workflow's other working data is and by the same rule: between visits while "Keep my working data between visits" is on (the 20 reviews last worked on), for the tab only when it is off; the Permissions panel says so. It is sent nowhere, the work file's format is unchanged, and nothing about how decisions are written to PLATO has changed. A review begun by a match and never saved has no file to open again, so the browser still asks before you leave with decisions that no file or workflow holds.
- **A review you did not save is offered when you next open the page.** The progress kept in this browser (the entry above) came back only when you opened the review's own file again, and a review begun by Match or by a lookup, never saved, has no file to open. Now, when the page opens with a match review kept here that was begun outside a workflow and holds decisions no file has, a card above step 1 says so: "A review you did not save is kept in this browser", with its name, when you left it and how far it had gone ("2 of 3 places reviewed"), and three ways on. "Open the review kept in this browser" puts it back as it was kept, with no file chosen, and the line under "Save the review" says that no file has it yet; "Not now" leaves it kept, to be offered at the next visit; "Discard it" clears it from the browser. A review saved to a file since its last decision is not offered, nor one a workflow holds (the workflow brings its own back), nor anything while a review or a workflow is on the page. With "Keep my working data between visits" off nothing is kept between visits, so nothing is offered. Each record kept now says whether it holds what no file has, and whether it is a workflow's (`unsaved`, `workflow`; `src/lib/review-progress.js`, `latestOffer`); the work file's format is unchanged.
- **A workflow that looks places up in the World Historical Gazetteer asks for it as you begin, so that the reload comes before any work.** The page's security policy is written as the page loads, from the permissions allowed in this browser, and cannot be widened afterwards; so allowing WHG at the lookup, three or four steps into Map your data, meant allowing and then reloading with a file chosen and steps done. Now, as soon as such a workflow is begun (by Start, or by the two questions), a card above step 1 asks: "Allow the World Historical Gazetteer now?", naming the step that will use it ("Step 4 of this workflow, “Find your places in WHG”"), and saying that nothing is sent by allowing it, what the gazetteer will see when you send your names yourself, and that the choice is in Permissions. "Allow, and load the page again" records the permission, exactly as the Permissions panel does, and loads the page once, at once, with the workflow kept; the policy written at that load holds the gazetteer's two sites, and the card says so ("The World Historical Gazetteer is allowed … Nothing has been sent"). "Decide later" allows nothing, and the question comes at the lookup as before. The policy's design is unchanged: its first script reads only what is recorded, nothing is allowed without that click, and a permission set to Never is not asked about again. Not asked once the lookup is reached (its own panel says what is needed), of a workflow with no lookup, or where the page's protection was not shown to work (`src/methodos/whg-ask.js`).

- **The country hint, measured (18 November 2026, live WHG, 8 places, 10 candidates each, with and without the Country column).** The hint puts a candidate of the right country first in the three places where it was not first without it (Constantinople, Aachen, Samarkand: the unhinted first candidate was in FR, GB and KZ), and changes nothing in the other five. "Right country" is a candidate whose country is the table's; it is not a check that the candidate is the same place, and eight places are a sample, not a rate.
- **A "Get your token" link beside the WHG token field**, saying where the token is (your profile on whgazetteer.org). Allowing WHG in Permissions still takes effect on the next load, by design: the page's security policy cannot be widened once running, and the reload keeps what you have open.
- **Map your data now puts your matched places on the map: their locations are taken from the matches, in one step, into the file the workflow carries on with.** Accepting a match recorded only that the place *is* the gazetteer's record; where the record is was not copied, so a review of eight accepted matches ended with "0 with a location on record", and the file downloaded at the end had no coordinates unless each place was found again by hand on the map (five clicks a place), whose saved file the workflow then did not take. A new step after the decisions are recorded, "Use the locations of the places you matched", first says what it would do, in counts ("Use the locations of 5 of 7 matched places; 1 has no location on record; 1 left out because its licence is not stated."), and does nothing until one press. Each location is the one point the gazetteer answered with when the place was looked up (its representative point for the record, not the record's full shape), kept in the review, so nothing more is asked of the gazetteer; the step says so before anything is taken, and so does the note on each location. It is recorded with where it came from, the record's source and that source's licence, in the name shown beside the button. The step never changes how a place and a record are matched (a close match stays a close match), never adds to a place that has a location already, and never chooses among several possible locations: those are counted and left for you. A source that says it may not be passed on is never copied. A licence counts as stated only when it is one the tools recognise (words such as "All rights reserved" or "unknown" are not). A source whose licence is not stated is left out unless you tick "use it anyway (recorded)" for that batch, beside a plain warning; your name and that choice are then written into the note of each such location, in the dataset itself, and kept with the step in the workflow's record and project file. That choice is recorded only in the name held on the page when the button is pressed, never a name taken from the review: with none, nothing is taken and the name is asked for. A place matched to two records is located only when exactly one of them may be used, and the note then names the other and why it was not; two that may be used are never chosen between. Run without a page (the adapter), the step takes nothing unless it is asked and told to. "Undo" takes the locations out again while it is the last step done. The same step is in Places from an edition (TEI) and Places from Recogito.
- **The workflow now ends on a map.** A step "See your places on a map", before "Write it out", opens the map on the dataset as it then is, and says how many locations there are to see (or that there is none yet). Said done, the dataset goes on as it is; a place put on the map by hand there and saved is carried on with, in the file saved.

- **A table's Country column now helps a gazetteer lookup, as a ranking hint and never as a filter.** A lookup of a table sent bare names (`{"query":"Samarkand","type":"Place","limit":10}`), and WHG answered with hamlets of the same name in other countries ahead of the place meant. A column headed as a country (`Country`, `Nation`, `country_name`) is still read as the widest region the place lies in, and where its value names one present-day country (its English name, a common short form such as UK or USA, England, Scotland and Wales as GB, or a two-letter code in capitals) that country is now carried with the place as a hint. WHG's reconciliation API can only filter by country, not prefer one, so nothing more is sent: the queries, and the preview of them, are unchanged. The hint orders what comes back: a candidate in that country is listed before the others when its name matches about as well as the best (within 0.2 of the best name similarity); with coordinates, distance still comes first. No candidate is dropped or hidden. In the review each candidate says "In the country the table gives (Turkey)", "Not in the country the table gives (Turkey): FR", or that the gazetteer records no country for it; and the bulk accept leaves a candidate in another country to the reviewer, as it already did for a place with country codes of its own. The hint is not written into PLATO as the place's `ccodes` (a Country column often gives the present-day country of a historical place; a column of codes has the `ccodes` role), and a place's own codes come before it. A value that names no one country ("Ottoman Empire", "Congo"), or two country columns that disagree, give no hint and are counted in the conversion's report. The "Only candidates in the place's own countries" filter and its warning are unchanged, and never send the hint.
- **Linked Places Format v2, as the World Historical Gazetteer reads it: `convert --to lpf2` (and `lpf2-seq`), and `check --whg`.** WHG holds an upload to its own schema, which asks of every place a kind (a type or a feature class), a date and a name; PLATO's rules ask for none of these, so a file that Check passed with "No problems found" could be refused whole. The schema is now copied into the tools (`src/vendor/whg-lpf_v2.0.json`, from WHG's `validation/static/lpf_v2.0.jsonld` on 18 November 2026, with a NOTICE of where it came from), and the new target writes what it asks (its context, a citation's year as a string) and holds every feature to it. **Nothing is made up to pass**: a place with no kind or no date is written as the data has it, and the report says so in plain words, as warnings, one for each reason (*has no kind of place; WHG needs one*), counting the places and naming the first five by title and id, then the summary: *2 of 5 places would be accepted by WHG; 3 would be refused*. Places whose ids are temporary web addresses are counted too: WHG's schema accepts them and WHG would keep them, so the report says to give your own address first. `check --whg` gives the same verdict without writing a file, for any input, and holds a Linked Places Format v2 file to the schema as it stands; without it `check` now ends by saying that it applies PLATO's rules only. The rules are one function, `validateForWhg` (`src/formats/whg-lpf-check.js`), for other tools to call. On WHG's own example table of 100 rows, 95 places were accepted by the schema as first copied; the five refused each had a name in `ar-Latn-x-ijmes`, a well-formed language tag whose private part its patterns did not take although its own examples list it (WorldHistoricalGazetteer/place#351). WHG has fixed the patterns and deployed them (whg3 main 06c9a17e2) and the copy here has the fix (see its NOTICE): all 100 are now accepted. The tag was never altered.

- **One flat table of a dataset, one row per place, to open in a spreadsheet: `convert --to table-flat`.** The ten spreadsheet tables hold a place's names, locations and matches in sheets of their own, which a reader must join. The new target writes `NAME.flat.csv`: for each place its id, name, other names and kind; each column of the source table that was kept in the notes, under its own heading again (other notes whole, in `notes`); `start` and `end`; `match_status`, `match_id`, `matches_count`, `match_source` (the gazetteer, from the address) and `match_given_by`; `lat`, `lon`, `geometry_wkt` and `geometry_note`; `source`; and `is_region`. `match_status` says only what the dataset records, in plain words: "same place (exact match)", "much the same place (close match)", "a related place", "a match, its kind not stated" or "no match recorded". A dataset does not record that a place was skipped, or looked up and not found (that is in the review's work file alone), so no cell says so, and the report counts the places with no match recorded and says what they may be. `match_given_by` tells a match the table gave ("the table") from a reviewer's ("the reviewer NAME", "bulk accept by NAME"). `geometry_note` says where the location comes from: "own to the table", "copied from RECORD (licence …) by NAME" or "drawn by NAME". A shape is given as Well-Known Text, with the representative point the dataset records, or one worked out by the rule Chora already uses, and said to be. Only the current state is shown: a withdrawn match, or a statement that two places are not the same, is not a match. With several matches the strongest is first, joined with " ; ". The file is UTF-8 with a byte-order mark (Excel reads accents), its rows end CRLF, and a cell a spreadsheet would run as a formula is written with an apostrophe before it. It is a summary, not a format to read back: what it leaves out (a second location or date, relations, property values, the dataset's description) is reported. Listed in `--help` and in the page's list of formats. A conversion's report now has a "Notes" group, for what is neither a problem nor a loss.

- **Map your data ends with what a scholar asks for: a spreadsheet back, or a file for the World Historical Gazetteer.** At the step that writes the result, the list beside Convert now begins with "A spreadsheet: one row per place (CSV)" (the flat table), which is chosen unless you choose another, then "A file for the World Historical Gazetteer (Linked Places Format v2)", then the formats there were before. The tracker says, before anything is written, what the format chosen cannot hold of your decisions: Linked Places Format and the ten tables keep each match as a link alone, the spreadsheet also its kind, its gazetteer and who decided it; the workflow keeps the full PLATO JSON dataset either way. Every workflow that asks for a format offers the same list (Places from an edition, Places from Recogito, Match two datasets, Trace a historical map, Release a new version), so their recipes have a new version, and a workflow of theirs begun before offers "Start the remaining steps under the new recipe". At a step that makes a named format ("Make a PLATO dataset of it") that format is now chosen in the list when the step is come to, where the list used to open on its first entry.
- **The result of a conversion says first, in plain words, what came of it.** Above the report, for Linked Places Format v2: "11 of 12 places would be accepted by WHG; 1 would be refused:", then each reason with how many places, the first examples by title and id, and what to do about it; that places with working ids would keep them in WHG, in one sentence; and, smaller, what the verdict is (WHG's schema, as copied) and is not (its test of each location's shape). For the flat table: what it is, and how many places have "no match recorded" and what that can and cannot mean. The report below keeps every item in full, as before.

### Fixed

- **The map-image tool: defects found by a UX audit.** Choosing or dropping another image while the map has control points no longer discards them silently: the page asks first, in the page, and offers the points as a CSV file, "Keep this map" and "Replace it". On a phone the page no longer scrolls sideways: the control points are shown as a block each where the table does not fit, and the background map's credit breaks its long address. "Show it on the world map" now brings the world map into view. The keyboard's focus is no longer lost after "Delete", after "Use the gazetteer's position", after "Show it on the world map" or after a file is refused. "… was made; your browser has it" is said by the button pressed as well as at the top of the tool. Text fields are as tall as the buttons beside them. A tip on one of the save buttons no longer lies over the next row of buttons. Once a permission is allowed, the notes no longer say that it is needed; while the gazetteer's is still to be allowed and an image is loaded, its "Needs permission" line says what it is for. The figures said of a GeoTIFF just made are rounded (38.219 m, not 38.21851414258813 m). In every tool: in Permissions, "Reload the page now" stays in sight at the foot of the panel after a site is set to Allowed, and a map's credit, written out in full, no longer lies over its scale.

- **The map-image tool counts pixels in the file as it is stored, for a JPEG, PNG or WebP that carries a camera's orientation note.** The tool meant to ignore EXIF orientation but asked the browser not to apply it with `imageOrientation: 'none'`, which Chromium, Firefox and WebKit do not honour for a JPEG or PNG: a photograph with a note to turn it a quarter turn was read, clicked and tiled sideways, so its control points, world file and tiles were in a grid no GIS program uses. It now reads the note itself (JPEG, PNG `eXIf`, WebP `EXIF`), finds out whether the browser turned the picture, and turns it back exactly; the page says in words when a file carries such a note. Checked in Chromium, Firefox and WebKit with all 8 orientations.

- **The workflow's tracker ran out of its border when a part of it was opened.** With *Save, open or share the project* open, the box was shrunk to the height of the rail while the buttons and the World Historical Gazetteer's section under it, which do not shrink, carried on below the border. The rule that stopped the box shrinking for *What this workflow cannot carry* now covers any part of the tracker that is opened (the project, the Scope, *How the steps are followed*): the box grows and the rail scrolls. Found by looking at the page in a real browser at 1920 x 1080; not in the browser checks, which look at no panel but the one.
- **The last step of Map your data showed no Convert button when the step before was finished from inside the map.** The rubric said "Press Convert below", but the page was still on the map, which hid it: *This step is done* in the map's step moved the tracker on and left the map open. Saying the step done in the map, and going on to a step of one of the page's own tools, now leaves the map first. A save in Chora, which also does a step, does not: its result (the file to download) is to be seen where it was made (a first version of this fix left the map on every step that came next, and twelve browser checks of the saves failed). The check of the map step now says the step done from inside the map.

- **For developers: `npm run dev` starts the page again.** Under the dev server, where the page's modules are served as written, the page stopped as it started ("Cannot access 'methodos' before initialization"): a function called as the page starts read a variable declared further down the file. The built and published page was never affected, as the bundler writes such a declaration so that reading it early gives nothing rather than an error, which is also why no check saw it. The declaration is moved above its first use, and the browser checks now open the page from the dev server too and fail on any error as it starts.

- **A review too big to keep for the tab now says so, as a warning.** With "Keep my working data between visits" off, a review's progress is kept in the tab's own storage, which has room for about five million characters (about 2,180 decisions of the kind a WHG lookup leaves, measured in Chromium). A larger review was kept for the page alone, and the line under "Save the review" said only that the browser "would not keep" it. It now says, in the warning's colour: that the review is too big to be kept for this tab, and how big; that reloading the page or closing the tab loses any decision not saved; and the two ways out, saving the review to a file or turning "Keep my working data between visits" on. Nothing is lost silently, and an earlier, smaller state of the review is never put back as if it were the latest.
- **The limit of twenty kept reviews is now checked at 50,000 decisions, in a real browser.** It had been measured at 1,000 and 10,000 only. With twenty-one reviews of 50,000 decisions kept one after another (`e2e/review_autosave_scale.py --cap-max=50000`, Playwright's Chromium), the browser holds 20: the one changed longest ago is gone, the others read back whole, and no part of the one let go is left behind (2,141 parts kept, as many as the twenty reviews have; 189 MB in use). Nothing needed mending; the script now stops with what is wrong if any of that fails, where it only counted the reviews before.
- **Opening a very large review that this browser kept no longer freezes the page.** When a review's progress kept in the browser was read back (as its work file is opened, and as the page opens and offers a review never saved), the whole of it was parsed and checked in one go: the page answered nothing for about 0.06 s at 10,000 decisions and 0.4 s at 50,000 (measured in Chromium, `e2e/review_autosave_scale.py`, on a busy machine). It is now read in steps, the page answering between them: the longest it is held is about 23 ms at 10,000 decisions and 46 to 57 ms at 50,000. What is read and what is refused are the same: every value is still parsed by `JSON.parse` and checked by the work file's own reader, whose checks are now steps of the same code (`src/lib/json-slowly.js`, `readWorkSlowly()`; DEVELOPERS.md, "A kept review is read back without holding the page").
- **Reviewing a very large match no longer freezes the page each time your progress is kept.** Keeping a review's progress in the browser wrote the whole review out and stored it in one go, and the page answered nothing meanwhile: about 0.1 s for a review of 10,000 decisions and over half a second for 50,000 (measured in Chromium, `e2e/review_autosave_scale.py`), some five seconds after any change. From 2,000 candidates the review is now written out in pieces and stored in parts, the page answering between them: the longest it is held is about 20 ms at 10,000 decisions and about 30 ms at 50,000. A review of ordinary size is kept as before. With "Keep my working data between visits" off, a review is kept for the tab only while it fits the tab's storage (about 2,180 decisions, measured); a larger one is kept for the page alone, as the line under "Save the review" says, and is no longer written out only to be refused.
- **A label no longer parts from its own list in the review's controls, and the step you are at stays in sight in the workflow's list of steps.** At a window about 1280 pixels wide, "How certain" (the regions) and the bulk accept's "as" stood at the end of one line with their lists on the next; each label now moves to the next line together with its list. In the tracker, the list of steps scrolls on its own, and the step at hand could be left above or below what it showed when the step's own words grew (at "Use the locations of the matches", steps 1 to 5 were shown and the seventh, the one at hand, was not): it is now brought back into sight. Both were found by looking at the walkthrough's screenshots, and the walkthrough now reads both off the page.

- **In a workflow, saving “Only my decisions” was counted as the step that saves them, and the workflow went on with a file that has no places in it.** In Map your data (and in the other workflows that add the decisions to the dataset without asking: Make an open map, Trace a historical map, a dataset matched downstream), choosing “Only my decisions, as a file of their own” (“A PLATO file of only the new attestations”) at the end of the review marked the step done, and the steps that follow (the matches' locations, the check, the map, the download) were handed the file of the decisions alone. Such a run is now not counted as the step, as it already was not in Match two datasets: the file of the decisions alone is still written and can be kept, the step waits, and the workflow says why and what to choose (“Add my decisions to my places (the usual choice)”, then “Save your decisions” again). The same holds at the step that saves the decisions with the region each place is in. Outside a workflow nothing is changed.

- **The review's badges were drawn at the top right of the page, on top of one another, and not on their candidates.** "Passes WHG's guard: exact title", "Does not pass WHG's guard: …" and the namesakes' warning took the style of the tool cards' "Planned" badge (`.badge`, placed absolutely), so a reviewer never saw on a candidate why it would or would not be accepted in bulk. They are now small pills on the candidate itself, green for a pass, the warning colour for namesakes; the cards' badge is styled as the cards' own.
- A part of the page put away with `hidden` could stay on the screen where its own style made it a flex row: "Preview the first 10 records" was shown, greyed, for a dataset that has no preview, and step 2's heading could not be put away. Both are hidden when they are hidden.
- Looked at on the screen (Map your data, at 1440 and 390 px, light and dark): the review's two rows of controls are rows, each label beside its own list, in one size of type; at the step that takes the matched places' locations the buttons are under the step's title too at a desk's width (in the rail they came after the counts, the choice and its warning, below what the rail shows at 900 px of height), and the choice's box lines up with its words; a column's heading in the table of columns no longer breaks in the middle of a word ("countr / y"); below the width at which the tools are a rail, the workflow shows each tool by its name alone, as the rail does; and the result of a file for WHG that WHG would refuse in part says "The file was written, and by PLATO's rules nothing is wrong with it" where "No problems found" stood directly above the refusal.
- A name ending with `@` and no language (`Qanawat@`, as WHG's delimited format leaves a name whose language was left empty) was written to Linked Places Format as it stood, which WHG's schema refuses, and a name written `Livorno@it` was written whole as the toponym with no language. Both versions of the format now write the first without the `@` and the second as the name and its language (`Livorno`, `it`), and the report counts each, with the names as they were. An empty language is no longer written. The PLATO record is unchanged.
- The message for a Linked Places Format v2 input said that v2 "is not yet specified". It now says that the tools write v2 and do not yet read it, and that `check --whg` says what WHG would accept of it.

- A table with a column of ids no longer reads a heading that only ends like an address (`title_uri`, `source_url`) as the place's web address. WHG's own LP-TSV template gave 100 rows as 79 places, because 22 rows share the URL of the source where the name was found. Such a column is kept in the notes; a column named exactly `uri` or `url`, or after a gazetteer, is still the address. Rows with different ids that do share a real address are now reported as merged, naming both rows (#42).
- The columns of WHG's LP-TSV template that were read as plain notes, and so left out of Linked Places Format, now have roles of their own (#42). `title_source` is the source of the row. `aat_types` gives each type its Art & Architecture Thesaurus identifier (`300008347` or `aat:300008347`, written `http://vocab.getty.edu/aat/300008347`), going with the term in `types` beside it when the row has as many of each. `fclasses` gives LPF's feature classes (A, H, L, P, R, S, T, and no others), written where the LPF reader puts them. `ccodes` (also `ccode`, `country_code`, `country_codes`, `iso2`) gives the place's two-letter country codes; a country given by name is still a region the place lies in. `matches` links the place to each web address as a close match: a full address, or an id with a prefix of LPF (`wd:`, `gn:`, `tgn:`, `pl:`…), made into the gazetteer's own form. Such a match is the table's statement, not a reviewer's: its source is the file and its row, it has no contributor, and its basis says the table gave it. In LPF it is a `closeMatch` link, and in the ten tables a row of the identities sheet. A heading is read as its role only while its values have that role's form; a value that has not (a class that is none of the seven, a match no address can be made of, a country code of three letters) is kept in the notes and reported with its row, never dropped. Country codes on a row that is evidence about a gazetteer's place, and matches on a row whose place has no id, have nowhere to go: they stay in the notes, and the report counts them. The new roles can be given by name in a mapping (`featureClass`, `aatType`, `matches`, `countryCodes`) and chosen on the page. WHG's example `lp7_100.tsv` now gives its 23 matches as links, its AAT identifier on all 100 places and its one country code, and the notes left out of LPF fall from 100 rows to 44 (those with a `title_uri` or a `description`, which are still notes).
- Two more columns of WHG's LP-TSV template are read as what they are (#42). `description` (which the entry above still counts among the notes) now has a role of its own, `description`: the cell is the place's description, written on the row's attestation as the Linked Places Format reader writes one (a property, `dct:description`), so it arrives in `descriptions` in both versions of Linked Places Format, in the properties sheet of the ten tables, and under `description` in the flat table, which until now reported every property as left out. It is no longer a note, so LPF no longer leaves it out. `variants` written as WHG writes them, `Livorno@it; ليفورنو@ar`, are read as the name and its language, where the whole of `Livorno@it` was the toponym and the language was found again only by the Linked Places Format writers: the PLATO record now holds `Livorno`, in `it`, whatever it is converted to. A tail that is not a language tag stays part of the name (`Q@Q street`); a name left with the `@` alone (`Qanawat@`) is read without it, and the report says so with its row, under the kind the writers used. The same name in two languages is two names; a variant that is the name itself, with no language of its own, is still not a second name. The role can be given by name in a mapping (`description`) and chosen on the page ("Description of the place"); a column headed `description` in any table is now read so, where it was a note.

### Changed

- **The lookup's default choice of places reads "places with no candidates yet"**, not "places without candidates from the other dataset", which made no sense in a workflow with no other dataset.
- **Map your data is said in plain words; the tools keep their names, small, beside the plain ones.** In the list of tools each card is now named by what it does, with its own name beside it and a tooltip that says what that is ("Krisis: the tool that does this", then why it is called so): Guided steps (Methodos), Read my table (Hermes), Check (Elenchos), Convert (Metaphrasis), Count and compare (Arithmos), Find in gazetteers (Krisis), Map (Chora), Publish (Agora), Compare versions (Mneme). The steps of Map your data are named by what you do, with no tool's name in the headline ("Step 4 of 11: Find your places in WHG"): Check your columns; Check the table; Prepare your places; Find your places in WHG; Decide which matches are right; Save your decisions; Use the locations of the matches; Check the result; Compare the result with what you began with; See your places on a map; Download your results. Its recipe has a new version (7). The other workflows say their steps as before.
- **In Map your data, what is not the step's own is folded away under "More options (for experts)".** The Data Cube check, candidate sets, the version check and revision, publishing, matching with another dataset and the map's link were all on the screen at the step that checks the columns; each step now shows its own action and that one fold, closed. Nothing is removed: the fold opens to all of it, and outside the workflow the page is as it was. Once the workflow has written its result, Convert stays, so that the result can be written in another format too.
- **In Map your data, the lookup shows what a scholar chooses, and folds the rest.** At "Find your places in WHG" (and at the regions step) the panel now shows the token, which places, what would be sent in words, and the button. The service, each place's other names and spellings, the dataset's language, the two filters, the distance at which a place's own gazetteer link is flagged, and the first queries exactly as sent (JSON) are in a fold of the panel's own, "More options (for experts)", closed; opened, every one of them works as before, and the preview still says what each changes. Outside the workflow the panel is as it was.
- **In Map your data, the end of the review, the optional steps and the publishing steps are said in plain words.** The review ends with "Save your decisions" (the tools' Finish, which is still its name outside the workflow and in the guide): "Add my decisions to my places (the usual choice)" or "Only my decisions, as a file of their own"; what happens to an answer changed later (kept on record as withdrawn, or removed and replaced) and the candidate set are in a fold there, and the line above the button says "Each decision is saved with its source: …". The candidate set stays in sight at the step that saves the decisions with the region each place is in, which asks for it. The step done on the map by hand says "Open the map" and names the map, not Chora, in every message; the regions and the Wikidata items say what they wait for in a sentence a scholar can follow. At each publishing step the workflow says which entry of the list to choose and what the step does ("In the list below, choose “Give every place and source a permanent web address”, then press Prepare. It gives each place …"), and the list's four entries are named plainly there. No step's id, title or behaviour is changed: the same radio buttons, the same values, the same files written; every other workflow, and the tools used on their own, say what they said.
- **In Map your data, the panels the workflow opens are said in plain words too: the review of regions, the Wikidata items, the gazetteer search on the map, and the list of suggestions at the review's end.** A region's line said "Looked up within Suffolk (gn:2636561) and in GB", "with no constraint", "3 queries in 1 request"; it now says "Looked up inside Suffolk and in GB", "everywhere", "3 searches", and the gazetteer's answers are "suggestions". The Wikidata panel speaks of an item's number and of a match ("Record 3 matches", which “Save your decisions” writes into your data), not of Q-ids and identities, and names Wikidata's own terms beside plain ones ("The kind of place (Wikidata’s “instance of”, P31)"). On the map, the search of a gazetteer for one place names no tool and no id. At the step that saves the decisions with the regions, "export the suggestions first (…), so that each identity records it (promotedFrom)" is now "2 of your decisions do not yet say which suggestion they answer: press “Save the list of suggestions”, under the review, first, and then “Save your decisions” again", and the button is so named there, with what saving it came to in the same words. Outside the workflow, and on the command line, every panel keeps the tools' own words: the plain ones are laid over them by key (`src/engine/plain-panels.js`), so a word with no plain form is the tools' own, and nothing sent, written or reported is changed.
- **A publishing report no longer names a command-line flag on the page.** The w3id rules' refusals said "give a w3id.org base address instead (--base https://w3id.org/<name>/)", "--maintainer NAME", "--repo OWNER/NAME": flags the page does not have. On the page each is now said first by the field it means ("give one of the form https://w3id.org/your-name/ in Options (“Web address for your identifiers”)"), in a workflow or not, with the tools' own words in full below it, as before; the command line's words are unchanged.
- **The map (Chora) is said in plain words throughout, in a workflow or not.** Its panel, the place's card, the gazetteer search, tracing, the save and its failures spoke of attestations, identities, candidates, `@id`, uriSpace, the basemap, Mneme and Chora itself. A save now says "Saved, with 3 new statements about your places; the version check confirms that everything the dataset said before is there as it was" where it said "3 new attestations; the version check (Mneme) confirms that every attestation of the dataset is there as it was"; the gazetteer search says "Use it: this place is that record, and is located there", "The gazetteer found nothing of that name" and "This place has no web address of its own in your data yet" where it said "Adopt: …", "no candidates" and "no address (@id)", and sends you to the review of matches under “Find in gazetteers”, not to Krisis; "Basemap" is "Background map" (in Permissions too), and the box for another says what to paste; a location's shape is "Line" or "Area", not LineString or Polygon; tracing asks for the "Web address for your identifiers", as Options names it, not the base address; the Historical maps panel says what a georeference is ("a record of where it sits on the modern map"), and its box what may be pasted; a map that cannot be drawn "needs the browser’s 3D graphics (WebGL)"; "The map is already open in another tab". The plain words that Map your data laid over the map's own are now the map's own, so the layer keeps only what a search sends (`src/engine/plain-panels.js`). Nothing written, sent or saved is changed: the notes the map writes into a dataset still say "basemap" and "(Chora)", as part of the record, and no id, class or step is altered.
- **Plainer words where the review of Map your data found the worst jargon** (in that workflow; the tools used on their own say what they said): recording your decisions says "Recorded 7 decisions: 8 matches accepted, 0 places said to be different" where it said "Made 7 new attestations: 7 accepting 8 matches, 0 saying that two places are different"; a warning about temporary web addresses says in one sentence that your places have working ids for now and that permanent addresses are only needed if you publish (the full words open with it); the review step waits "for you to decide on each suggested match".
- Everywhere: a column headed as a country says beside its choice that it is also a hint for a gazetteer lookup (candidates in that country first, none left out); in the review, a type is shown by its name where the data has one ("city" for `wikidata:Q515`, "isolated dwelling" for `osm:isolated_dwelling`) and otherwise as "type code" with the code; "Same place means" is now "Record “Same place” as"; and under the buttons of the candidate at hand one line says what "Not this one" and "Different places" each do.
- The recipes of Map your data (version 5), Places from an edition (TEI) and Places from Recogito (version 2) have the two new steps, so a workflow of theirs kept from before offers to start its remaining steps under the new recipe, as for any changed recipe. The question about the map is reworded: "Some places may not be found. Do you want to place them by hand on a map afterwards?". With Yes, the step that draws them takes the dataset with the locations already in it. The declared, never-available operation `adopt` is replaced by `locate`, which is available; Chora's save can be asked for another word than `chora` in the name of the file it writes (`word`).

- **Links to PLATO's guide and specification name https://plato.pelagios.org/**, in the page, the README and
  the developers' notes. Their former address, under pelagios.org, now forwards there page by page.

## [0.9.0-alpha.3] - 2026-11-16

Checked against PLATO 0.9.0-alpha.3 (commit 4b1dffd, DOI 10.5281/zenodo.24272786), and served at
https://plato.pelagios.org/tools/.

### Added

- **Several values for one attribute of a figure.** The figures reader has a new column role, `attribute`, for
  flags and other facts about a figure: the same attribute on several columns, or a `separator` in one cell,
  gives a list; each value is a code the table's description declares, and one that is not is reported and
  left out. Reading PLATO RDF back gives a list for several values of one attribute and a single value for one
  (PLATO's `attributeValue`, from 0cd9af7). Figure addresses are unchanged.

- **Workflows (Methodos).** *Places from an edition (TEI)* and *Places from
  Recogito*; *Match two datasets* (the other dataset chosen at the match and
  checked by its hash, its problems reported without stopping, the decisions
  added to the dataset or kept in a file of their own; measured at 50,000
  places each); *Trace a historical map* (an empty dataset made from a map,
  a new place from each feature traced, or traced into the dataset open under
  its own base address); *Make an open map* (#37: a labelled map of the places
  in Chora's view, as SVG and PNG, over a free background or a georeferenced
  historical map with its rights stated, for Wikimedia Commons, with the
  Methodos workflow from a list of names, a table or a dataset); and *Release
  a new version* (#23, plan #34 item 10), in which Mneme revises a new
  version against its previous release so that nothing published is deleted
  or changed (`revise` on the command line). Each recipe's version bump and
  what it does to a workflow saved under the old version is documented.
- **Wikidata items for the places no gazetteer knows** (#36): which places
  qualify, the search in Wikidata before an item is made, the licence gate
  and the consent bound to a licence, a QuickStatements v1 batch, the Q-ids
  verified and recorded back as identities; the panel under the review, an
  optional step in Map your data, Match two datasets and Trace a historical
  map, and `wikidata search`, `wikidata batch` and `wikidata ids` on the
  command line. The review's fixes: a Q-id verified against what its batch
  wrote, labels compared in NFC, a place with a Q-id recorded takes no second
  one, a year before the common era written as BCE, a warning for two items
  Wikidata would refuse as namesakes, and no batch or consent while the plan
  has no licence gate.
- **The main page in three columns**, with the tracker as a rail of
  checkboxes and one numbering for a workflow; Chora mounted as a module in
  the centre column at `#chora`, sharing the page's files and Permissions
  panel (`chora.html`, the hand-off and the hand-back removed), a save in
  Chora doing the workflow's step; the file the user chose kept for as long
  as they want it, offered on a new visit; Cancel, which stops a run at the
  next record and a publishing part as stopped; `--gzip`, a conversion's
  output gzipped as it is written.
- **Projects.** A whole Methodos workflow saved as a `.platoproj` and opened in
  another browser (format 1.1: a file may be left out as too large);
  projects saved, opened, deleted and shared in WHG's Workbench under a
  `collaborate` permission, a share link opened read-only, `project info` on
  the command line; WHG's version History listed and any earlier version
  restored as a new save, a conflict saying who saved the newer version
  (#38). Gzip uploads to WHG were measured and not built (#38 item 1).
- **Gazetteer lookup.** A Scope for every WHG lookup (where, what kinds of
  place, when, which sources), kept with the workflow; the WHG token field
  shared, with Remember and Forget; a typeahead for the dataset's language,
  and each name's language sent, never `und`, with areas asked for only when
  matching regions (#30, #19); each WHG candidate's kind of place shown and
  the place's own kind preferred, placeholder records left out and counted,
  WHG's daily cap stopped on in plain words; the bulk accept leaves a place
  to the reviewer when another of its name was found where it was looked for,
  and counts namesakes as the review asked (#31); Chora's adopt search scoped
  to the place's nearest identified region and its countries (#32); a place's
  own gazetteer ref kept and flagged when WHG's best candidate is far from
  it; the qualifier rule for names (Great Marlow and Marlow found, Great and
  Little Marlow kept apart), with lists per language and `--qualifiers`.
- **Krisis.** An earlier answer withdrawn when a decision changes, never
  superseded, so that a withdrawn answer cannot come back; each Finish
  recorded; a source cited only by a place left out goes with it (#35); a
  candidate of another dataset whose kind of place conflicts ranked after the
  others, with the reason.
- **Chora.** How well a location is known shown on the map: a mark per
  `spatialPrecision`, a circle of `precisionKm` to scale, and a key (#16);
  the Consortium of Ancient World Mappers' tiles as the basemap *Ancient
  World (CAWM)* under a permission of its own; the Roman Empire (DARE) and
  a shaded relief over Natural Earth as backgrounds of an open map, with a
  finer coast from zoom 7 (#39).
- **Figures.** Agora's site shows a figure with its coordinates, its table
  and its universe, and offers a Data Cube download where the dataset holds
  figures; Arithmos checks a table's figures (Elenchos kinds for a figure's
  table, coordinates, universe and value; the Data Cube check adds P-1 to
  P-4 and IC-19) on the page and the command line (plan #34 item 11, PLATO
  #14); the figures reader, by which a table of figures, long or wide, is
  read as PLATO figures through Hermes's mapping with five more roles and
  the table's description, `--columns` printing the mapping with it.
- **Places from a text**: the engine's pure parts for finding
  place names in a text with a language model, with the prices checked
  against Anthropic's page; a permission category `llm` for language-model
  services; the key of a service held in this tab's memory only, bound to
  its site and forgotten with its permission; the user's agreement to a run
  and a hard cost ceiling ($2 unless changed), nothing sent without both;
  phase 2, in which the model's names are mapped back to the text as given,
  token estimates by script, a reviewer may add a name the model missed,
  the names confirmed are made into a dataset of places, and a work file
  with the text in it is left out of a project.
- **Licences.** A contained licence that may not sit under the dataset's is
  flagged (ND even under the same licence, rights statements, one table for
  the FAIR check and the comparison), a draft site is said to be public once
  uploaded, and the Public Domain Mark goes to Zenodo as `other-pd`.
- **Open map follow-ups** (#39): a historical map under *No Known Copyright*
  is not called free to reuse, and the map is refused until its rights are
  stated; the Commons upload link carries the licence tag in the description
  rather than `wpLicense`, which the upload form did not accept; the map's
  settings are kept in a `data-plato-map` attribute, since Commons refused
  the namespaced element.

### Changed

- **The tools have moved to https://plato.pelagios.org/tools/**, beside PLATO's own guide and specification,
  which are now at the root of the same site. Links to the former address still arrive: with `#chora`,
  `#tool=…`, `#methodos` or a WHG share link they are sent on to the tools. What a browser kept for the tools
  at the former address (permissions, a remembered token, working data, saved datasets) stays there and is
  not carried over. Every address the tools write (a map's credit, the command line's `User-Agent`, the
  citation file) is the new one.

- The example files' README points at Chora on the main page (`#chora`, not the removed
  `chora.html`) and says Chora opens IIIF maps; the zip is built reproducibly from
  `examples/try-files/` by `scripts/build-try-zip.py`. The status line reads "Experimental, under
  development; one workflow, Map your data, is in beta testing", and the README names the browsers
  tested.
- The vendored PLATO is 0.9.0-alpha.3 as tagged (commit 4b1dffd): a figure's
  `attributes` may take a list of values, and PLATO's own site is
  https://plato.pelagios.org/. Before that, 0.9.0-alpha.2 (e10406d): five succession
  relation types (`SucceededBy`, `MergedInto`, `AbsorbedBy`, `SplitInto`,
  `TransferredTo`) accepted by the table definitions, relation types and
  certainty levels also SKOS concepts, free-text ranges `rdfs:Literal`; and
  0.9.0-alpha.1 as tagged (0b23ada).
- **The bulk accept says what it did not take in plain words**: the distance set, some of the
  places by name, and where to find them, as "2 not accepted: the gazetteer's place is more than
  50 km from where your table puts yours (Lancaster, Malpas). Choose 'places still to decide' above
  to settle them yourself." It used to say "2 left out: 2 further from the place than the greatest
  distance." Another country and another kind of place are said the same way.
- The README, DEVELOPERS.md and the smaller docs brought into step with the
  code: the command table lists all fourteen commands, and statements
  overtaken by later branches are corrected.
- The README's Methodos row names all eight workflows, and `preview`'s
  options include `--split` and `--clusters`, as its help does; the page's
  Methodos card no longer says Release a new version is to come. The plan
  `docs/plans/methodos.md` marks each passage its "As built" sections
  supersede (branch counts, "waits on", the Planned card), keeping the
  planning record. DEVELOPERS.md's figures that can be re-measured cheaply
  were, and two corrected: the map chunk is 1.1 MB (the shared chunk of
  12 October is gone), and the finer coast is 0.7 MB gzipped, not 1 MB.

### Fixed

- Chora in a window without WebGL (turned off in the browser, or not to be
  had on the machine) stayed at "loading" for good: the map's making threw
  before the engine was started. It now says that the map needs WebGL, and
  the dataset, its places, their cards and the save work without the map.
- A browser without the storage the engine writes through (GNOME Web and
  other WebKitGTK browsers) is told as the page loads that it cannot run the
  tools, and the run buttons stay off; every Check and Convert used to fail
  there with "Backend does not support this operation".
- When the browser's storage filled while a conversion wrote its result, the
  result was cut short, the run said "No problems found" and a workflow's
  step was ticked. Every write is now checked: the run fails in plain words,
  nothing cut is kept or offered, and the step is not done.
- A step's output the browser would not write left an empty file that the
  tracker counted as kept ("1 file the steps made (0 bytes)").
- Browser checks that failed now and then in CI under load (#41): a repaint
  asked for when a tile fails, so that a map whose basemap tiles all fail
  falls back to Natural Earth on a slow machine; the Shaded relief check
  clicks its box; the Wikidata Finish check reports what the page was doing
  when it fails.
- Release a new version, review fixes R1 to R4: a changed attestation keeps
  a meta-attestation of its own, the release name must be one an address can
  hold, a changed facet is refused against a draft previous release too, and
  a reviewer named by an address with `@` is refused everywhere.
- The seams between Chora and the main page: the file handed over opened at
  once, the way back offered from the start, the dataset chosen again on
  return; a lookup preview made before the dataset's language was refused
  never covers the refusal; a header's problems reported once when the input
  is read through the store; a digest taken two to five times faster.
- Command line: a conversion whose output would replace one of its own
  inputs is refused, with or without `--overwrite` (it emptied the input and
  then removed it); `--out` with a new folder of one character no longer
  runs for ever; `revise --date 2026-10-17`, a plain date, is taken as the
  start of that day instead of failing the schema; the help names
  `--clusters` for `preview` and all five roles of a table of figures.
- A table of figures whose periods are spans (1851-1861), or some of them
  blank, no longer declares `sdmx-dimension:refPeriod` in its structure and
  then fails IC-11: the cube export declares it where every figure has a
  year or a day, as its report says.

## [0.9.0-alpha.2] - 2026-10-04

Map your data runs end to end in Methodos: a table of place names, the
regions they lie in matched against the World Historical Gazetteer level by
level, the places matched, locations adopted or drawn (including over
georeferenced historical maps), checked, compared and written out in PLATO.
Checked against PLATO 0.8.0 (pinned at a6bc022).

### Added

- **Regions.** Hermes reads the regions a table's places lie in (the columns
  read as *within*) and writes them as `ContainedIn` relations to regions
  made from the table itself under a base address, as PLATO's worked example
  has them (PLATO #23, option B); a region's level chosen, a column split into
  levels (`--split COLUMN=SEP[:LEVELS]`), a list of names pasted on the page.
  Krisis reviews a table's regions level by level, each looked up within the
  match of the region above, then the places within them, with a relax to the
  region further up and the reviewer's choice of a match's certainty; each
  region claim points at the candidate it answers. A region matched to a
  gazetteer is written to LPF as `gvp:broaderPartitive`, labelled by its
  toponym.
- **Grid references.** A column of National Grid or Irish Grid references
  read as each row's location, converted to WGS 84; a letters-only reference
  warned of and read as a 100 km square.
- **Grouping similar spellings for lookup**, by OpenRefine's fingerprint and
  n-gram keys and Cologne phonetics: proposed unticked on the page, only
  ticked groups sent, saved with the matching; `cluster` proposes groups as
  JSON and `--clusters FILE` applies saved ones.
- **Krisis with WHG's guards**: an undoable bulk accept, query variants, flags,
  notes and row states; no lookup of a place the reviewer has left out.
- **Candidate sets.** A review's suggestions published as a candidate set,
  each answer pointing at the suggestion it answers (`promotedFrom`);
  candidate ids minted by one function (JCS and SHA-256); candidate sets held
  frozen in the version check and checked together with their dataset;
  `--candidates` for `check`, `convert` (including `--to lpf`) and `apply`; a
  candidate set exported from a review by gazetteer lookup alone.
- **Methodos joined to the tools' runs**: a step is done when its tool's run
  on its file finishes; a workflow may be chosen before any file; the files
  its steps made and a dropped file's handle are kept; Chora's hand-back is
  taken on the main page and is good for thirty minutes; at Finish a dataset
  already in the workflow's format is offered to download, the base address
  is asked where addresses are minted, and a changed one is warned of.

### Changed

- The tools are called *experimental* wherever a user reads their status, and
  the README shows static DOI, status and version badges made from
  `CITATION.cff` by `scripts/badges.mjs`. The version in `package.json`,
  still `0.1.0` at the alpha.1 tag, became `0.9.0-alpha.1` and then
  `0.9.0-alpha.2`.
- The proof that the browser checks can fail runs on every branch again, now
  that it takes thirteen minutes, and in full every night on `main`.

### Fixed

- A historical map's Show and opacity are kept with its tick, so a reload
  brings it back as shown; only a map's own file is read as kept, never the
  swap file of a write still open; a status badge is drawn only from the
  status words' own keys.

## [0.9.0-alpha.1] - 2026-10-04

The first release, after a week of development from the spike of 27
September 2026. The tools, in the browser at https://pelagios.org/plato-tools/
and on the command line, check, convert, compare, match, map and publish
data about places in the formats of PLATO; files stay on the user's computer,
and nothing is sent to any other site unless the user allows it. Checked
against PLATO 0.8.0 (pinned at a6bc022), after pins of 0.5.0, 0.6.0, 0.7.0
and 0.7.1 as each was released.

### Added

- **The engine, the page and the command line.** One engine composes readers
  and writers, run in a worker in the browser and in Node for
  `bin/plato-tools.mjs` (`check`, `convert`, `compare`, `datacube`, and the
  rest as each tool arrived). RDF becomes JSON through an on-disk SQLite
  store, so the tools work at any size (established on DEEP's 24.8 million
  triples); the spreadsheet tables stream through a working database. JSON
  Lines is read and saved as JSON Lines. Nothing is dropped silently: every
  schema key is carried or reported, in words; a denial is never written as
  an assertion; a document cut short is reported, not passed as clean; a
  fault in the tools is reported as one, not as a problem in the file.
- **Elenchos** (check) and **Metaphrasis** (convert), between PLATO JSON,
  RDF, the spreadsheet tables and Linked Places Format, with what each format
  loses said in words; a PLATO candidate set recognised, checked and
  converted.
- **Arithmos**: statistical figures carried as PLATO's design has them, with
  a Data Cube export and its integrity checks (PLATO #14).
- **Mneme**, the version check: a published dataset may only be added to;
  retracting a retraction restores its target; attestation addresses minted
  as `<place>#a-<hash of what it says>`, kept, inherited and checked.
- **Agora**, publishing: one address scheme, and a `publish` command with
  four parts, the report (FAIR checks on a dataset's description and its
  deposit files, `.zenodo.json`, `CITATION.cff` and DataCite JSON), mint,
  the site (a page and a JSON-LD document for every place, for GitHub Pages)
  and the w3id rules; a subset of the places with `--only`; `--overwrite`.
- **Hermes**, the readers: W3C Web Annotations from Recogito v1 and Recogito
  Studio, with georeferenced regions placed through their maps (`--georef`,
  `--manifest`); TEI P5, P4 and TEI with no namespace, with the ISO entity
  sets, Beta Code, variant readings left out, and the reading options
  (`--list-places`, `--key-pattern`, `--same-id`, the editors' own parts and
  header places); any CSV or GeoJSON, a researcher's own workbook one sheet
  at a time, and gazetteer ids as addresses in one form for Pleiades,
  GeoNames, Wikidata and WHG; a preview of the first records (`preview
  [--limit N]`).
- **Krisis**, match review: matches suggested between two datasets' places,
  reviewed one place at a time, and the reviewer's judgements recorded as
  PLATO identity attestations, finished with the version check; places
  looked up in the World Historical Gazetteer or any reconciliation service,
  with the licence of copied data, through the Permissions panel; a review
  that always resumes.
- **Chora**, the map: the dataset's places on a map (Natural Earth served
  from this site), searched by every current name through a trigram index;
  drawing a geometry and saving it with the version check; historical maps
  through the Allmaps renderer, traced from with the map and its georeference
  cited (PLATO #15), with assistance from the map's ink (the ink engine, pure
  and tested in Node); a location adopted from a gazetteer match as two
  attestations, the identity and the copied geometry; a dataset saved in
  Chora handed back to its Methodos workflow.
- **The shared georeference step**: map pixels to the world and back, from a
  IIIF Georeference Annotation, refusing what it would misread.
- **Permissions**: one module for the toolbox, with its panel and the policy
  it writes; only https sites, no redirects followed, `--allow-host` on the
  command line; the WHG allowance shared across tabs, hung requests timed
  out, a token cleared.
- **Methodos**, guided workflows through the tools: the plan, the recipes
  *Map your data* and *Publish a dataset* checked and given a digest, explicit
  transitions that keep waiting, a data problem and a failure apart, a
  record kept at every step boundary and resumed only under the recipe it
  followed, and the page's three-question interview with a tracker that
  chooses each step's tool.
- **The page**: the toolbox with a tooltip explaining each tool's name, a
  hideable introduction, example files to try the tools with, Auto, Light or
  Dark themes, PLATO's logo and a social-media preview card, the
  acknowledgement of ISHI, and the tools made citable (`CITATION.cff`,
  `.zenodo.json`).
- **PLATO's rulings on Trismegistos** (PLATO #18 to #22) followed: a relation
  named by `relatedLabel` alone, several `relativeTo` anchors, an evidence span
  never written as the place's dates in LPF or the tables, and a name known
  only in transliteration shown.
- **Testing**: the browser checks in headless Playwright, with a proof that
  they can fail; the full gates run on GitHub for every branch pushed.

[Unreleased]: https://github.com/pelagios/plato-tools/compare/v0.9.0-alpha.3...HEAD
[0.9.0-alpha.3]: https://github.com/pelagios/plato-tools/compare/v0.9.0-alpha.2...v0.9.0-alpha.3
[0.9.0-alpha.2]: https://github.com/pelagios/plato-tools/compare/v0.9.0-alpha.1...v0.9.0-alpha.2
[0.9.0-alpha.1]: https://github.com/pelagios/plato-tools/releases/tag/v0.9.0-alpha.1
