<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo/plato-tools-logo-dark.svg">
  <img src="public/logo/plato-tools-logo.svg" alt="PLATO tools" width="480">
</picture>

# PLATO tools

[![DOI: 10.5281/zenodo.23133141](badges/doi.svg)](https://doi.org/10.5281/zenodo.23133141)
[![status: experimental](badges/status.svg)](#status)
[![version](badges/version.svg)](CITATION.cff)

<a id="status"></a>**Status: Experimental, under development; one workflow, Map your data, is in beta testing.**

Tools for data about places in the formats of PLATO, the Place Attestation Ontology: check it,
convert it, compare two versions of it, publish it. They run in your browser at
**https://plato.pelagios.org/tools/**, and [from the command line](#from-the-command-line) for many
files at a time.

Your files stay on your computer, and nothing is sent to any other site unless you allow it, in the
**Permissions** panel at the top of each page, which also shows what this browser remembers for the
tools and lets you forget it.
Everything happens in the browser tab, with the working data on disk, in the browser's private file
storage. A dataset of a million places has been checked and converted in the page;
[how large a dataset your browser can take](https://plato.pelagios.org/guide/tools.html#large-datasets),
and what changes [on the command line](#from-the-command-line), which also takes many files at once,
is in the guide.

**How to use them is in the PLATO guide**:
[Checking, converting and comparing](https://plato.pelagios.org/guide/tools.html) says what each check looks at, what each format keeps
when converting, and what the version check reports. The rest of the [guide](https://plato.pelagios.org/guide/) explains PLATO
itself. How the tools work, and how they are tested, is in [DEVELOPERS.md](DEVELOPERS.md).

No data to hand? [Download example files](https://plato.pelagios.org/tools/try/plato-tools-try-files.zip)
(zip, 337 KB) to try each tool with, and a README in it saying what each should show. The zip is
also in this repository, in [`public/try/`](public/try/).

**Browsers.** Tested: current Chrome (Chromium) and Firefox, in an ordinary window. Not supported: a
private or incognito window in Firefox, where the browser gives pages no private file storage and
Check and Convert fail. <!-- SAFARI-LINE --> Safari: not yet checked. <!-- /SAFARI-LINE -->

## The toolbox

<table>
<tr><th width="290">Tool</th><th>What it does</th><th>How to use it</th></tr>
<tr><td nowrap><img src="public/icons/route.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Methodos</b>: workflows</td><td>Three questions choose a workflow, and a tracker beside the steps follows it through the tools step by step, choosing each step's tool and handing each step's file to the next. <i>Map your data</i> takes a table of place names from its columns to PLATO JSON: checked, converted, its regions (a parish, a county) identified level by level where the table gives them, the places looked up in the World Historical Gazetteer and reviewed, the decisions recorded with the region each place is in, places drawn or adopted in Chora and handed back, checked again and compared, and written out (a dataset already in the format chosen is offered to download as it is); <i>Publish a dataset</i> takes a PLATO dataset through Agora. The other six: <i>Places from an edition (TEI)</i> and <i>Places from Recogito</i> read the file into a PLATO dataset (Hermes) and then take Map your data's steps from the lookup on; <i>Match two datasets</i> finds the places of yours that may be the same as another dataset's, for review, and records the decisions in your dataset (compared with it) or in a file of their own; <i>Trace a historical map</i> begins in Chora, tracing places from a georeferenced map into a new dataset, looked up within the map's outline; <i>Make an open map</i> identifies and locates the places of a list or a dataset and makes a map of them in Chora for Wikipedia or Commons; <i>Release a new version</i> revises a new version against its published release (Mneme) so that nothing published is deleted or changed. Each but Make an open map can end with Agora's parts, if you say you will publish. Where addresses are minted, the interview asks for the base address, the same one as in Options. A workflow's project can also be kept in your World Historical Gazetteer workbench (when you allow it and give your token), opened from there, shared as a read-only link, and its history of saves listed, with any earlier version restored as a new save. Your place is kept in this browser (IndexedDB, and your file and the steps' files in its private storage, until you leave the workflow) and taken up again after a reload or a visit to Chora, with the file chosen again, or only for the tab when "keep working data" is off in Permissions; a step the tools cannot do yet is shown, skipped, and said why. First on the page, under "Guided workflows", and from the line "Not sure where to start?" beside the steps</td><td><a href="https://plato.pelagios.org/guide/tools.html#methodos">Following a workflow</a></td></tr>
<tr><td nowrap><img src="public/icons/search-check.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Elenchos</b>: check</td><td>Finds every problem in a file, names it and says where it is</td><td><a href="https://plato.pelagios.org/guide/tools.html#checking">Checking</a></td></tr>
<tr><td nowrap><img src="public/icons/arrow-right-left.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Metaphrasis</b>: convert</td><td>Writes a file in another format, and reports what that format cannot hold</td><td><a href="https://plato.pelagios.org/guide/tools.html#converting">Converting</a></td></tr>
<tr><td nowrap><img src="public/icons/chart-column.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Arithmos</b>: statistical figures</td><td>Converts the figures a PLATO dataset holds to RDF Data Cube, and checks the result: Data Cube's integrity constraints, and the figures themselves (their universes, coordinates and values, and whether parts add up to their total). Figures can be read out of a census table with a description of its columns (Hermes)</td><td><a href="https://plato.pelagios.org/guide/statistics.html">Statistical tables</a></td></tr>
<tr><td nowrap><img src="public/icons/history.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Mneme</b>: version check</td><td>Shows that a new version of a published dataset deleted and changed nothing</td><td><a href="https://plato.pelagios.org/guide/tools.html#comparing-two-versions">Comparing two versions</a></td></tr>
<tr><td nowrap><img src="public/icons/scale.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Krisis</b>: match review</td><td>Suggests the places two datasets share, for you to accept or reject, and records each judgement as a PLATO attestation. It matches two files of your own, or looks places up in the World Historical Gazetteer and other reconciliation services, if you allow it in Permissions</td><td><a href="DEVELOPERS.md#match-review">Match review</a></td></tr>
<tr><td nowrap><img src="public/icons/file-input.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Hermes</b>: readers</td><td>Brings other formats into PLATO: Recogito's annotations (with the regions marked on a georeferenced map placed as points, when the map's georeference is given), TEI editions, and any CSV or GeoJSON, its columns matched to PLATO; on the command line, a table of figures (a census, a return) described by its columns and read as Data Cube observations ([below](#tables-of-figures-a-census-a-return))</td><td><a href="https://plato.pelagios.org/guide/annotations.html">Annotations from Recogito</a></td></tr>
<tr><td nowrap><img src="public/icons/landmark.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Agora</b>: publish</td><td>Reports what a dataset still needs to be FAIR and writes its deposit files, gives every attestation a permanent address, and makes a website and w3id redirects for it</td><td><a href="https://plato.pelagios.org/guide/tools.html#publishing-your-dataset">Publishing your dataset</a></td></tr>
<tr><td nowrap><img src="public/icons/map-pinned.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Chora</b>: place on the map</td><td>Shows a dataset's places on a map, and adds a point, line or area drawn there, or traced from a georeferenced historical map (IIIF, Allmaps), by hand or with assistance from its ink, citing the map. A map for Wikipedia or Commons can be made from its view (SVG and PNG, with the shaded relief where the site has it); Natural Earth's own modern names on it, if you ask for them, are in English only</td><td><a href="https://plato.pelagios.org/guide/tools.html#chora">Placing on the map</a></td></tr>
<tr><td nowrap><img src="public/icons/locate-fixed.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Georeference a map</b></td><td>Places a scan or photograph of a map (a PNG, JPEG, WebP or TIFF image on your computer, or a map named on Wikimedia Commons, which is fetched from there once you allow it and choose to; up to about 100 megapixels; a TIFF is read by the tool itself, if it has no compression or LZW compression and 8 bits a colour, and one from Commons is offered beside its lower-resolution copy) on the world map, from control points clicked on both, or placed by a place's name found in the World Historical Gazetteer within a Scope (optional; you choose among the candidates), or chosen from the places the gazetteer holds near where the fit so far puts a click (optional, asked once; each click spends one request and sends that position): a Helmert fit (turn, scale and move) from two points, an affine one from three, or a thin plate spline (which bends the image through every point; a control point that makes it fold the map over on itself, or bend it too sharply to be drawn, is left out of the fit, marked as left out and kept in every file, and is used again once it is put right; where leaving a few points out does not cure it, that is said and marked, and no web map tiles are made from it). Each point is listed with how far the fit misses it, in metres, and how far the others miss it when it is left out, and the point to doubt is named; the image is drawn on the map where the fit puts it. Saved as text: the control points (CSV, read back), a georeference record (JSON), a world file with its projection, and the four corners (for the two straight fits); for GDAL, a sidecar (`.aux.xml`, straight fits) and a `.vrt` of the control points (any fit, the spline too, warped by GDAL's own spline on request). Saved as an image: a GeoTIFF of a baseline JPEG's own bytes, not resampled (straight fits; under 4 GiB); or a GeoTIFF written again from the pixels, tiled and compressed without loss, either the image as it is (a PNG, a WebP or any JPEG; straight fits) or a north-up raster in Web Mercator at one zoom, see-through outside the map (any fit, the thin plate spline too, the way to take a bent map into a GIS); read by GDAL, not yet tried in QGIS or ArcGIS. Saved as a web map: the image drawn where the fit puts it, as PNG or WebP tiles in one PMTiles file, made in the browser and every tile read back before it is offered (tested in Chromium and Firefox; Safari is untested). The image and the world map are shown side by side, or one at a time (on a phone, one). The image is read in the browser and sent nowhere; it is kept there with its points until you forget it. Experimental: a first slice</td><td>Its card, under “Identify and locate”; or the workflow “Place a map image on the world map”</td></tr>
</table>

Still to come, with the plan as a whole in [#34](https://github.com/pelagios/plato-tools/issues/34),
and the issue for each where it has one:

<table>
<tr><th width="290">Tool</th><th>What it will do</th><th>Issue</th></tr>
<tr><td nowrap><img src="public/icons/telescope.svg" alt="" width="26" height="26" align="absmiddle">&nbsp;<b>Peripleo</b>: visualisation</td><td>Peripleo, the Pelagios map viewer, for visualisation: planned</td><td></td></tr>
</table>

They read and write PLATO's spreadsheet tables, PLATO JSON and JSON Lines, RDF (N-Triples, N-Quads
and Turtle, written as N-Triples) and Linked Places Format v1, and read the W3C Web Annotations that
Recogito exports, TEI editions (P5; P4, such as Perseus's, its Beta Code Greek reported and not
converted; and TEI with no namespace), and any other CSV or GeoJSON of places: [the formats in full](https://plato.pelagios.org/guide/tools.html#what-it-reads-and-writes).

A CSV, workbook or GeoJSON of places may give its locations as **grid references** of the Ordnance
Survey National Grid (`TQ 33760 80560`, `SU1234`) or the Irish Grid (`O 15 34`): each becomes the
centre of its square in WGS 84, with a precision from the number of digits (a four-figure reference
is a 1 km square), converted by the Ordnance Survey's Helmert transformation (good to about 3.5 m)
or, for the Irish Grid, EPSG 1641's (about 1 m). Irish Transverse Mercator coordinates are not read.

A TEI edition and a table of places have **reading options**, each off until chosen: on the page in
*Reading options*, below the column table, and on the command line as flags (below).

| Format | Reading option | Page | Command line |
|---|---|---|---|
| TEI | Read the `<listPlace>`: each `<place>` with a web address as an attestation, its first name the edition's headword, with its coordinates where the address is on the edition's own site | Read the list of places | `--list-places` |
| TEI | Make a place's address from its `@key` (with no ref), with a pattern for the key's prefix: `tgn,7011179` with `http://vocab.getty.edu/tgn/{id}` | A row for each prefix found, its suggested pattern filled in, unticked until you tick *Use* | `--key-pattern [PREFIX=]PATTERN`, repeatable; no prefix for keys with none |
| TEI | Places in the header (where the object was found or made), and place names in an edition's commentary, translation and notes, as the editors' words, each with the form status `plato:Editorial` | Read the places in the header (found at, made at), as the editors' words; Read place names in the commentary and notes, as the editors' words | `--header-places`, `--commentary-places` |
| CSV, GeoJSON | Rows with the same id are evidence about one place, an attestation each, where a repeated id is otherwise a problem; needs a column read as the place id | Rows with the same id are one place | `--same-id` |
| CSV, GeoJSON | A column of a gazetteer's ids (`pleiades_id: 579885`) made into web addresses with a pattern, suggested for Pleiades, GeoNames and Wikidata, never used until confirmed | In the column table, *Make web addresses* in the column's row | `--columns` with `{"field": "address", "pattern": "https://pleiades.stoa.org/places/{id}"}` for the column |
| CSV, GeoJSON | The regions a place lies in (a parish, a county, a country…), guessed from the headings and numbered widest first (1 the widest). Under a base address of your own each region becomes a place, each contained in the next, and each place is `plato:ContainedIn` its narrowest region, as PLATO's worked example of regions has it; without one they are kept in the notes | *Region it lies in*, with its *Level* beside it | `--columns` with `{"field": "within", "level": 2}` for the column |
| CSV, GeoJSON | A column of several regions in one cell, narrowest first ("Rotherhithe, Surrey, England"), split into levels, its first part the place's name if you say so | *Regions, to split into levels*, with what separates the parts, the levels and *The first part is the place's name* | `--split 'Place=, :name,3,2,1'`, or `--columns` with `{"field": "split", "separator": ", ", "levels": [3, 2, 1], "firstIsName": true}` |
| CSV, GeoJSON | Where in the row's source its statement is found (a page, a folio, a passage such as `7.praef.4`), as the citation's locator; Linked Places Format writes it in the citation's label, after the source's title. With no source column, the file is the source, and the locator follows the row's place in it (`row 2, 7.praef.4`). Another name is given its language with an `@` (`Athenienses@la`): the language column is the name's only, since other names are so often in other languages | The column table: *Where in the source (page, passage)*; guessed from a heading of `locator`, `locus`, `passage` or `folio` | `--columns` with `"locator"` for the column |
| A list of names | Pasted, one name a line, it is read as a table of places of one column, "name" | *Or paste a list of names*, under the drop zone | (none: save the list as a CSV file headed `name`) |
| CSV, GeoJSON | Variant spellings of one name (`Rotherhith`, `ROTHERHITHE.`) grouped, so that the place is looked up by one spelling; each grouped row keeps the source's spelling in PLATO, and gets a note *Grouped for lookup with: … (spelling chosen: …)* ([below](#grouping-similar-spellings)) | *Group similar spellings…*: choose the column and how, then tick the groups to use, each unticked until you do; saved with the matching | `cluster --column NAME` to propose, `--clusters FILE` to apply |

## From the command line

The same engine runs in a terminal, with Node.js 24 or later, and says the same things in the same
words:

```bash
npx github:pelagios/plato-tools check data/*.jsonl tables/             # without installing anything
git clone https://github.com/pelagios/plato-tools && cd plato-tools && npm install
node bin/plato-tools.mjs check my-tables/ places.jsonl.gz export.nt     # or from a clone
node bin/plato-tools.mjs convert --to plato-jsonl --out converted/ export.nt.gz
node bin/plato-tools.mjs check --json data/*.json > report.jsonl        # for scripts
node bin/plato-tools.mjs compare release-1.jsonl.gz release-2.jsonl.gz  # was anything deleted or changed?
node bin/plato-tools.mjs preview --limit 5 my-places.csv                 # the first records, before the rest
```

| Command | What it does |
|---|---|
| `check [--whg] INPUT…` | Reports on each input in turn, then gives a total. It applies PLATO's rules; with `--whg` it also says which places the World Historical Gazetteer would accept, and why it would refuse the others |
| `convert --to TARGET INPUT…` | Also writes each input as `plato-jsonl`, `plato-json`, `ntriples`, `tables`, `table-flat`, `lpf-seq`, `lpf`, `lpf2-seq` or `lpf2`, into `--out` (by default the current directory), named after the input |
| `cluster --column NAME [--method M] INPUT` | Proposes groups of similar spellings in one column of a table of places, as JSON for review, and applies nothing ([below](#grouping-similar-spellings)) |
| `preview [--limit N] [--split …] [--clusters FILE] INPUT` | Shows the first N records (10 unless `--limit` says otherwise) of a table of places, a TEI edition or W3C Web Annotations, as a run reads them, and writes nothing ([below](#previewing-the-first-records)) |
| `compare EARLIER LATER` | Checks that a published dataset was only added to ([what it reports](https://plato.pelagios.org/guide/tools.html#comparing-two-versions)) |
| `revise NEW --previous PUBLISHED --reviewer NAME` | Makes the new version of a published dataset keep the append-only rule against its published release (the copy with addresses): what it deleted is put back and retracted, what it changed is put back and replaced (`plato:Supersedes`); checked with the version check before it is written, as `NEW-revised.json` |
| `publish PART INPUT` | Prepares a dataset for publishing: `report`, `mint`, `site` or `w3id` ([below](#publishing)) |
| `match SUBJECTS --with OTHERS` | Suggests places of SUBJECTS that may be the same as places of OTHERS, for review, in a work file (matching two local files sends nothing anywhere) |
| `apply SUBJECTS --review WORKFILE` | Makes the decisions of a finished review into PLATO attestations, added to SUBJECTS (or on their own) |
| `lookup SUBJECTS [--review WORKFILE]` | Looks the places of SUBJECTS up in a gazetteer (the World Historical Gazetteer by default) and adds what it finds to a work file for review; this sends each place's name to the gazetteer, and nothing else unless asked. `--sources pl` looks only in Pleiades (WHG's short codes: `wd`, `gn`, `tgn`…), as the page's Scope does under *Only these sources*: WHG's best ten answers can otherwise all be from other gazetteers (in a trial of 27 ancient places, 14 had a Pleiades record among them; confined to Pleiades, all 27 did) |
| `wikidata search\|batch\|ids SUBJECTS --review WORKFILE` | Searches Wikidata for the places a review leaves with no match (`--allow-host wikidata` lets it be contacted), writes a QuickStatements batch of items for them to run with your own account (`--consent` under a licence that asks credit or share-alike), and brings the new items' Q-ids back into the work file |
| `candidates WORKFILE` | Publishes a review's suggestions as a PLATO candidate set, for its attestations to point at (`promotedFrom`) |
| `datacube [--codes FILE] FILE…` | Checks a Data Cube export against Data Cube's integrity constraints (IC-1, 2, 11, 12 and 14, and 19 with a code file) and the figures' own checks P-1 to P-4: a universe is a figure of the same table, its parts sum to it (a warning, not a failure), every coordinate is declared, every value is a number. The page's *Check the Data Cube* runs the same ([Statistical tables](https://plato.pelagios.org/guide/statistics.html#checking-and-standard-data-cube)) |
| `project info FILE` | Lists what a PLATO tools project (`.platoproj`, saved by Methodos on the page) holds, and checks the size and SHA-256 of every part; given a project's WHG share link instead, the same for the project it opens ([the format](docs/project-file.md)) |

- **Which files make one input.** Each file is one input, except that the sheets of a set of
  spreadsheet tables (`places.csv`, `names.csv`…) are one input per directory, whether the directory
  is given or its CSV files are named one by one, so `a/*.csv b/*.csv` is two sets. Any other CSV
  file in the directory, or named, is an input of its own, and so is a lone sheet whose header does
  not begin as that sheet's does (a `places.csv` of one's own). A zip of the CSV files is one set, and so
  is a workbook (`.xlsx`, `.ods`) whose sheets are named after the tables' (two or more, or one that
  begins as that sheet does).
- **A workbook of your own** (any other `.xlsx` or `.ods`) is a table of places, read as a CSV file
  is, one sheet at a time: the first sheet that is not hidden and looks like a table of places, unless `--sheet NAME` (or, on the
  page, the sheet chosen above the columns table) names another. The report names the sheets not
  read, any hidden sheet (Excel workbooks only: SheetJS does not read an ODS file's hidden flag), an
  empty sheet, a formula saved without its value, and a cell holding an error (`#DIV/0!`, `#N/A`,
  `#REF!`…), which carries nothing. Each cell is read as its value, not as the workbook displays it: a coordinate formatted `0.00` keeps every digit, and a date is an ISO date
  (`1990-05-06`, or `1990-05-06T10:30:00` with a time). A workbook is read whole into memory, and
  one over 50 MB is warned of; a very large sheet is better saved as CSV (UTF-8).
- **Exit status:** 0 if no input has problems, 1 if any has, 2 if the command is wrong or an input
  cannot be read or written (a missing file, an unrecognised format, an output that already
  exists). Warnings, and what a conversion cannot carry over, do not count as problems. For
  `compare`: 0 if nothing was deleted or changed, 1 if something was, 2 if the two versions could
  not be compared, including when either cannot be read to the end.
- **Outputs are never replaced** unless `--overwrite` is given (and then only once the new one is whole: a run that fails leaves the old one), and an output left incomplete, by a
  file that could not be read to the end or by identity relations that could not be held back for a
  PLATO JSON document, is removed.
- `--json` prints one JSON object per input, one per line, then one for the total: the page's
  report, with the input's format, counts, outputs and status. Its `storeBytes` is the size of the
  working database (the triple store) for RDF or attestation-centric input, or the tables' for
  spreadsheet tables, or null when the input streamed straight through. For a table of places its `columns` is a list of
  `{column, field, reason}`, with `pattern`, `level`, or `separator`, `levels` and `firstIsName` where the field has them, to read; `--columns`
  takes the object printed without `--json` instead. For a workbook's sheet, `sheet` names the
  sheet read and `sheets` lists them all. For a TEI edition, `keyPatterns` holds the
  `--key-pattern` patterns. `--brief` prints one line per input.
- **Reading options** (the table above) are for `check`, `convert` and `preview`. One that applies to none of
  the inputs (`--list-places` with no TEI edition among them), or `--same-id` for a table with no
  id column, is a mistake in the command: exit 2, with the reason, and nothing is read.
- `--base URL` gives the base for the web addresses of spreadsheet identifiers
  ([web addresses for your identifiers](https://plato.pelagios.org/guide/tools.html#converting)). `--no-typing` leaves out the
  node types and typed dates that N-Triples output otherwise has. `--cube` adds what Data Cube
  expects of statistical figures. `--gzip` gzips the output as it is written, adding `.gz` to its
  name; the same data gives the same bytes (not `--to tables`, which is a zip already). On the page,
  the same is *Gzip the converted file*, under Options. `--authority-links` (convert to `lpf`, `lpf-seq`,
  `lpf2` or `lpf2-seq`) links a match with a record the World Historical Gazetteer holds from Pleiades,
  Wikidata, GeoNames or the Getty TGN at that gazetteer's own address (`https://pleiades.stoa.org/places/423025`)
  instead of WHG's (`https://w3id.org/whg/id/place:pl:423025`, which opens WHG's page for the record); the report
  names each, and PLATO JSON keeps WHG's address either way. On the page, *Link matches at their own gazetteer's
  address*, under Options, when the target is Linked Places Format.
- `plato-tools COMMAND --help` (`lookup --help`, `convert --help`) shows that command's usage and the options that name it;
  `--help` alone shows them all.
- **`--georef FILE`** and **`--manifest FILE`** (each repeatable), for a Recogito export: the IIIF
  Georeference Annotation of a map its regions are drawn on (from Allmaps), and the map's IIIF
  manifest if you have it. Each region inside the map becomes a point, citing the map and the
  georeference ([the mapping](test/fixtures/annotations/README.md#the-mapping)). On the page, choose
  the files together. Nothing is fetched.
- **`--to lpf2`** (and `lpf2-seq`) writes Linked Places Format v2 as the World Historical Gazetteer
  (WHG) reads it, and holds every place to WHG's own schema (copied to `src/vendor/whg-lpf_v2.0.json`)
  before you upload anything. WHG needs a kind of place (a type or a feature class), a date and a name
  for every place. A place without one is written as the data has it, with nothing made up, and the
  report counts and names such places in plain words, then says how many WHG would accept (*11 of 12
  places would be accepted by WHG*). Temporary web addresses are said too. **`check --whg`** gives the
  same verdict without writing a file, and holds a Linked Places Format v2 file to the schema as it
  stands; without `--whg`, `check` applies PLATO's rules only, which do not ask for what WHG asks.
- **`--candidates SET`** (repeatable), for `convert --to lpf`, `lpf-seq`, `lpf2` or `lpf2-seq`: a candidate set (PLATO
  JSON or JSON Lines) whose suggestions the dataset's region matches answer. Each region a place is
  contained in is written as one `gvp:broaderPartitive`, pointing at the gazetteer's region, and with
  this the suggestion's score goes in its `whg_match_score`. Without it, no score is written, and
  each one missing is reported. A file that is not a candidate set is a mistake in the command (exit 2).
- **`--work-dir DIR`.** RDF, attestation-centric JSON, spreadsheet tables and comparisons go through
  a working database on disk, as in the browser, so memory stays roughly constant as the input grows. It is
  kept in the system's temporary directory unless `--work-dir` says otherwise, and removed
  afterwards. It needs room for about one and a half times the uncompressed input (twice the text,
  for spreadsheet tables). If the temporary directory is held in
  memory (a `tmpfs`), point `--work-dir` at a real disk.

### One flat table, one row per place

`convert --to table-flat` writes a dataset as one CSV file (`NAME.flat.csv`) to open in Excel,
LibreOffice or any spreadsheet: one row for each place, with what your own table said of it and
what became of it. The ten spreadsheet tables (`--to tables`) are the dataset itself, a place's
names, locations and matches each in a sheet of their own; the flat table is a summary of it to
read, sort and filter, and cannot be read back.

```sh
node bin/plato-tools.mjs convert --to table-flat --out . my-places.json   # my-places.flat.csv
```

| Column | What it holds |
|---|---|
| `place_id`, `label`, `alternative_names`, `kind` | The place's id in your table (its web address where it has no such id), its name, its other names and its types, each list joined with `; ` |
| *your own columns* | Each column of your table that was kept in the notes (as `column: value`), under its own heading again; at most 50 |
| `notes` | Any other note, whole: a reviewer's, a tool's, or one not in that form |
| `start`, `end` | The dates as the dataset writes them |
| `match_status` | `same place (exact match)`, `much the same place (close match)`, `a related place`, `a match, its kind not stated`, or `no match recorded` |
| `match_id`, `matches_count`, `match_source` | The matched record's web address and its gazetteer (from the address). With several matches, the strongest is first and gives `match_status`, the addresses and gazetteers are joined with ` ; `, and `matches_count` says how many |
| `match_given_by` | `the table` (your table gave the match), `the reviewer NAME`, `bulk accept by NAME`, or `the dataset (no reviewer recorded)` |
| `lat`, `lon`, `geometry_wkt` | The place's first location: a point as latitude and longitude; a shape as Well-Known Text, with a representative point |
| `geometry_note` | Where the location comes from: `own to the table`, `copied from RECORD (licence …) by NAME`, or `drawn by NAME`; and, for a shape, whether the point is the dataset's or was worked out |
| `source` | The sources cited for the place |
| `is_region` | `yes` for a place that another place of the dataset lies in (a region made from your table's columns); regions have rows of their own |

A dataset records the matches that were made, and nothing of how a place came to have none: `no
match recorded` covers places never looked up, places a reviewer skipped, and places for which no
candidate was found or accepted. Which is which is in the review's work file, not in the dataset,
and the report says how many such places there are. A match that was withdrawn, or a statement
that two places are *not* the same, is not a match. The report also names what the table leaves
out: a second location or date of one place, relations and property values, and the dataset's own
description.

The file is UTF-8 with a byte-order mark, so that Excel reads accents and other scripts, and a
cell a spreadsheet would run as a formula (one beginning `=` or `@`, or `+` or `-` where it is
not simply a number, as `-1+1`) is written with an apostrophe
before it, and counted in the report.

### Tables of figures (a census, a return)

A CSV file (or a sheet of a workbook) of figures, with one header row, is read as PLATO statistical
figures, each a `PropertyValue` that is also a Data Cube observation, when `--columns` describes it:
the same JSON as for a table of places, with five more roles for a column (`attribute`, `period`, `dimension`,
`value`, `figure`), and the table's own description beside the columns. The tools never guess that
a table is one; only a description given makes it so (there is no page for it yet).

```json
{ "columns": { "County": "name", "Year": "period",
               "Occupation": { "field": "dimension", "dimension": "occupation" },
               "Persons": { "field": "value", "measure": "persons" } },
  "table": { "title": "…", "description": "scope in words", "source": "title or web address",
             "dimensions": { "occupation": { "total": "All" } } } }
```

- **Long**: a row for each cell of the printed table; `dimension` columns give a figure's coordinates and
  a `value` column the figure. **Wide**: a row for each place and period, the categories across; each
  `figure` column carries its own `coordinates` (`{"occupation": "Farmers"}`) and its `measure`.
  Several measures in one table are several data sets. A blank cell of a dimension is that dimension's
  code `unknown`.
- **The place** is the `id` column, else the `address` column, else the name together with every
  `within` column (two parishes called Newport in two counties are two places); with only a name, the
  report says that names are the key. One attestation is written for each source row, the row its
  `locator`, about its place. The regions are kept in the attestation's notes.
- **The period** is the `period` column, or `start` and `end` columns, or the table's `period`, as the
  table gives it: a year stays a year, a day a day, a span (`1851-1861`) a span. Only a year or a day is on
  the Data Cube's time axis (`refPeriod`); the report counts the figures that are not.
- **The cells**: a plain number (thousands separators `,` ` ` `'` are read; a decimal comma is not
  guessed, nor are words or money) is the figure; a printed dash (`-` `–` `—`, and any marks the table's
  `dashes` adds) is a figure with no value and the status "nil or not applicable", never a 0; a blank is
  no figure; anything else is reported and left out. The report adds up every cell: *5 cells of
  figures: 4 figures, 1 printed dash, 0 blank, 0 left out.*
- **Flags and other attributes** are columns with the role `attribute`:
  `{"field": "attribute", "attribute": "status", "separator": ";"}`. A figure takes the values of its row's
  attribute columns. Several values for one attribute are written either way, or both: the same
  `attribute` on several columns (one value in each), or a `separator` in one cell (`E;P`). Each value must
  be a code the table's description declares, `"attributes": {"status": {"iri": "…", "codes": {"E": "https://…"}}}`;
  a value with no code is reported and left out, never made up. One value is written as a single value, several
  as a list in a fixed order, a repeat once; a printed dash adds its own status to the same list when
  the attribute is `obsStatus`. A figure's address does not depend on its attributes.
- **Totals** are linked (`plato:universe`) only where you say so: `totalOf` on a `figure` column ("this
  is the printed total of these columns"), or `"total"` on a dimension's code in the table's description
  ("All" is the total of the others). A name or a sum never makes one; a total the table lacks is
  reported. Parts that do not add up are carried as marked.
- **Addresses** are made under `--base`: `<base>table/<slug>` (`id` in the description fixes the slug),
  `<base>dim/<slug>`, `<base>measure/<slug>`, `<base>code/<dimension>/<slug>`, and each figure
  `<place>#f-<16 hex digits of a hash of table, measure, period and coordinates>`, so a figure keeps its
  address when the rows are reordered or the table is read again. A dimension of a vocabulary of your
  own is `"dimensions": {"sex": {"iri": "…#sex", "codes": {"M": "…#sex-M"}}}`.
- **`--cube`** with `--to ntriples` writes the Data Cube, which `datacube` checks. PLATO JSON has no
  place for the code lists and the declarations of the dimensions and measures, so with `plato-json`,
  `plato-jsonl` or `ntriples` they are written to a second N-Triples file, `NAME.codes.nt`, beside the output.
- Not read: compound cells ("Female / Charity"), a header of more than one row, money (£ s d) and
  words in cells ("About 500"). The table is read twice (first for the codes' addresses and the totals
  that exist), and the reader keeps the address of every figure to find a repeat; how large a table
  that holds has not been measured.

### Previewing the first records

`preview` reads the first records of a table of places (a CSV file, plain GeoJSON, or a sheet of a
workbook), a TEI edition, or W3C Web Annotations (with or without `--georef`: nothing is fetched),
through the same reader `check` and `convert` use, and stops: it checks nothing as a whole and
writes nothing. On the page, *Preview the first 10 records* does the same, once the columns are
read. It takes `--limit N`, `--columns FILE`, `--split COLUMN=SEP[:LEVELS]`, `--clusters FILE`,
`--sheet NAME`, `--base URL` and the reading options.
Any other format is refused, with exit 2: a shortened file of the spreadsheet tables or of PLATO
JSON could be taken for the whole.

```bash
node bin/plato-tools.mjs preview --limit 3 places.csv > first.jsonl    # the records as JSON Lines
node bin/plato-tools.mjs preview --json edition.xml                   # all of it, as one JSON object
```

- The records go to stdout, one JSON object a line: a place for a place-centric table, an
  attestation (saying what it is about) for annotations, TEI and a table of rows about web
  addresses, as the reader gives them before a run gathers them by place. The line saying what the
  preview is, why it may be partial, and the **losses so far**, grouped as the report groups them,
  go to stderr. `--json` prints one object with all of it (`items`, `line`, `complete`, `total`,
  `read`, `why`, `report`, `exitCode`).
- The line says `first N of M records; nothing checked or written` only where the whole input was
  read, so that M is known; otherwise `the first N records read; the rest not read`. A file is never
  read to its end to count it: reading stops at the first record past the limit.
- A partial preview says why its records may not be all there are: the rest was not read; a run
  gathers attestations by place at the end; places made from rows with the same id come at the end;
  a TEI place name pointing to a `<place>` later in the file (`ref="#…"`) waits for it, and a name
  in a part that may be the editors' is held until it is known whether the text has an edition div,
  either of which can need most of the file. The report says so too (`preview-partial`, a warning).
- Exit status: 0 if the records read have no problems, 1 if they have, 2 if no preview could be
  made.

### Grouping similar spellings

Before places are looked up in a gazetteer, variant spellings of one name can be grouped, as
OpenRefine's clustering does, so that `Rotherhith`, `ROTHERHITHE.` and `Rotherhithe` are looked up
by one spelling. Nothing is grouped unless you say so, and the names in the PLATO output always
keep the source's spellings: a grouped row is given a spelling to look it up by, beside its record,
and its attestation a note, *Grouped for lookup with: Rotherhith, ROTHERHITHE. (spelling chosen:
Rotherhithe)*.

```bash
node bin/plato-tools.mjs cluster --column name places.csv                         # propose, as JSON; nothing applied
node bin/plato-tools.mjs cluster --column parish --method phonetic places.csv
node bin/plato-tools.mjs convert --to plato-json --clusters groups.json places.csv  # apply the groups kept
```

- Three ways of grouping (`--method`): `fingerprint` (the default: case, accents, punctuation,
  spacing and word order do not count, so `Newton, Upper` and `upper newton` are one),
  `ngram-fingerprint` (the same pairs of letters: spacing does not count either; it groups more,
  some wrongly) and `phonetic` (Cologne phonetics, word by word: names that sound alike; made for
  German, it serves English and other names in the Latin alphabet passably, and groups the most,
  some wrongly: `Rotherhithe` and `Redruth` sound alike to it). Each group lists its spellings,
  with how many rows have each, and suggests the commonest.
- On the page, *Group similar spellings…* (below the Reading options) proposes the groups for the
  column chosen, each **unticked**, with the spelling to look it up by, which you can change. Only
  ticked groups are used. *Save matching* then saves them beside the columns, as
  `{"columns": {…}, "clusters": {"name": {"method": "fingerprint", "groups": [{"chosen":
  "Rotherhithe", "members": ["Rotherhith", "ROTHERHITHE."]}]}}}`, and *Load* shows them ticked again. A
  ticked group that a later *Find groups* does not find again is kept at the end of the list, still
  ticked, and marked as not found this way.
- `--clusters FILE` takes that file, or the groups alone (`{"name": {"method": …, "groups": […]}}`).
  Given only as `--columns`, such a file's columns are used and its groups are not, and the command
  says so: groups are never applied without being asked for.
  Given with an input that is not a table of places (a TEI edition, a Recogito export), they are not
  used for it, and the command says so on stderr.

### Publishing

`publish` (Agora) takes a checked dataset one step at a time towards being cited and found: each
part reads it through the same check, and writes nothing from a dataset with problems. What each
part reports, and the order to take them in, is in the guide:
[Publishing your dataset](https://plato.pelagios.org/guide/tools.html#publishing-your-dataset).

```bash
node bin/plato-tools.mjs publish report --out deposit/ my-tables/          # what it lacks to be FAIR; .zenodo.json, CITATION.cff, datacite.json
node bin/plato-tools.mjs publish mint --out . my-tables/                   # my-tables-with-ids.jsonl: an @id for every attestation
node bin/plato-tools.mjs publish mint --previous release-1.jsonl --out . my-tables/   # keeping the addresses release 1 published
node bin/plato-tools.mjs publish site --repo owner/name --out build/ my-tables-with-ids.jsonl   # a page and a JSON-LD file for every place
node bin/plato-tools.mjs publish w3id --repo owner/name --maintainer you --out . my-tables-with-ids.jsonl   # the w3id.org folder, with its tests
```

- **Mint once, and commit the result.** The site is made only from a dataset whose attestations
  have addresses, and never makes them itself; the workflow `site` writes for GitHub Actions builds
  the site from the committed copy, so CI never mints.
- **On the command line** a site or a w3id folder is written as a folder; in the browser, as a zip.
  The site's size is estimated first against GitHub Pages' 1 GB: the page refuses a site over it,
  and the command line writes it with a warning, for hosting elsewhere. For Pages, give a list of
  the places to include, a text file of their keys one to a line (`--only`, or on the page *Only
  these places* in Options; the rest are in the site's downloads), or leave out `--turtle`.
- The w3id folder is for a base address on `w3id.org` and a dataset whose `status` is `published`;
  its `STEPS.md` says how to test the rules and open the pull request.
- `--overwrite` replaces a whole output folder (such as `<stem>-site`), not single files in it.

`plato-tools --help` lists everything, and `plato-tools --version` names the PLATO commit the
checks follow.

**Results that must be citable.** `npx github:pelagios/plato-tools` runs whatever the branch holds
when it is fetched (npx may also reuse a copy it has cached), and npm does not use a git
dependency's lockfile: the packages the tools name are those they were tested with (`package.json`
gives each at one version), but the packages those need in turn can be newer. For a
result someone must be able to reproduce, run a named ref from a clone, with that ref's own
lockfile, and record the two commits:

```bash
REF=main                                   # a branch or tag; a clone of a ref that does not exist fails
git clone --depth 1 --branch "$REF" https://github.com/pelagios/plato-tools "plato-tools-$REF"
cd "plato-tools-$REF" && npm ci            # exactly the dependencies in the ref's package-lock.json
git rev-parse HEAD                         # the tools' commit
node bin/plato-tools.mjs --version         # and the PLATO commit they check against
node bin/plato-tools.mjs check my-data.json
```

For a single commit rather than a branch or tag, replace the clone with
`git init plato-tools-C && cd plato-tools-C && git fetch --depth 1 https://github.com/pelagios/plato-tools C && git checkout FETCH_HEAD`,
which also fails if the commit does not exist, then run `npm ci` as above.

## Development

```bash
npm install
npm test                                  # the engine and the command line, in Node
python3 e2e/app_test.py                   # the page itself, in a headless browser
npm run dev                               # a local server
```

[DEVELOPERS.md](DEVELOPERS.md) has the rest: how the tools are built, how they are pinned to PLATO,
every test and what it proves, and the conventions to keep. [CHANGELOG.md](CHANGELOG.md) records
what each release changed.

## Citing

If you use the tools in your work, please cite them: [CITATION.cff](CITATION.cff) gives the
citation (GitHub shows it as "Cite this repository"), and [.zenodo.json](.zenodo.json) the record
each release is archived under. PLATO itself is cited separately, as its own repository says.

## Acknowledgements

Development has been supported by the
[Institute for Spatial History Innovation (ISHI)](https://www.ishi.pitt.edu/) at the University of
Pittsburgh.

## Licence

BSD 3-Clause. PLATO itself is CC BY 4.0.

- **Type:** Alegreya and Alegreya Sans, as in the PLATO guide, under the SIL Open Font Licence 1.1
  (`public/fonts/`). They are bundled from the Fontsource packages rather than loaded from Google
  Fonts, so that opening the page makes no request to a third party.
- **Icons:** from [Lucide](https://lucide.dev), under the ISC Licence (`public/icons/`).
- **The logo and the drawing of Plato** are PLATO's (`docs/_static/` in the PLATO repository).
