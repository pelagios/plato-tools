# PLATO tools, for developers

How the tools are built, what they do beyond what the
[PLATO guide](https://plato.pelagios.org/guide/tools.html) says of them, how
they are tested, and the conventions to keep. For what the tools are and how to run them, see the
[README](README.md); for what each release changed, [CHANGELOG.md](CHANGELOG.md).

## How it works

- **One engine, two front ends.** `src/engine/pipeline.js` composes readers and writers, and
  `src/engine/compare.js` reads two versions through it. `src/engine/worker.js` runs them in the
  browser, and `src/node/host.js` in Node for `bin/plato-tools.mjs`. What the tools say about a run
  is worded once, in `src/engine/words.js` and `src/engine/report.js`, for both.
- **The mapping.** `src/lib/context.js` compiles PLATO's JSON-LD context into an explicit mapping
  used in both directions. JSON becomes RDF one record at a time (`src/formats/json2rdf.js`), so
  it streams.
- **The store.** RDF becomes JSON through an on-disk SQLite store (`src/lib/store.js`,
  `src/formats/rdf2json.js`), because an entity's triples can be anywhere in an RDF file. In the
  browser SQLite runs as WebAssembly on the origin private file system, through the pool-based
  VFS, which needs none of the cross-origin isolation headers GitHub Pages cannot send. In Node it
  is a file opened with Node's built-in SQLite (`src/node/sqlite.js`, which gives it the few calls
  the store makes of SQLite in the browser). [spike/](spike/README.md) records how the any-size
  claim was established, on DEEP's 24.8 million triples.
- **The spreadsheet tables stream** (`tablesSource` in `pipeline.js`). Each sheet is read a row at a
  time (`csvRecords` in `src/formats/csv.js`, shared with Hermes) into a working database
  (`TableStore` in `src/lib/store.js`): one row of cells to a row, with the key it is looked up by.
  The validator (`validateTables`, unchanged) scans it, and keeps the keys it has seen in it
  (`INSERT OR IGNORE … RETURNING 1`); then each place is read back with its attestations and
  identities in one join, in the places sheet's order, which SQLite gives without sorting. A zip is
  read from its central directory, entry by entry (`zipEntries`, `zipEntryText` in `input.js`),
  never by scanning for where an entry ends. Each row is still the object `Papa.parse(text,
  { header: true })` made of it when the sheets were read whole (`papaRow`, `papaFirstRow`: a
  repeated heading renamed `b_1`, a cell past the header under `__parsed_extra`), so streaming
  changed nothing a conversion writes. A sheet whose text stops it (not UTF-8, a quotation mark out
  of place, a damaged entry) is an error naming that sheet and the line of the file it stopped at;
  the other sheets are still checked, and the run is incomplete. A table issue's "row N" is a row of
  the sheet, the header being row 1 and blank rows not counted; a "line N" is a line of the file.
  The working database is about twice the size of the tables' text, and its join needs no
  temporary space. At scale (`SCALE=1 node --test test/tables-stream.test.js`, 512 MB of heap):
  1 million places, 6 million rows, 296 MB of CSV became 2.0 GB of PLATO JSON Lines in 6 min 38 s
  on the command line, with a peak RSS of 367 MB and a working database of 589 MB.
- **Language tags and datatypes, RDF to JSON.** PLATO JSON has no place for a literal's language
  tag or for a datatype other than the one it writes for the key; `_literalLoss` in `rdf2json.js`
  reports each as `literal-language` or `literal-datatype`, except where nothing is lost (the
  maintainer's decision of 2026-10-01). A tag on a name's toponym or `sourceLabel` fills the
  name's empty `language` key when PLATO's `languageTag` pattern admits it (`grc-Latn` does; the
  pattern is read from the schema, not written here); a tag on a name's text that equals its
  `language` key, ignoring case, is silent. A tag that differs from the key, cannot be one, or is
  on other text (labels, notes, titles) is reported. A number written back in another numeric
  datatype is silent when it is exactly the same number: `exactValue` expands the literal (as
  written for `xsd:decimal` and the integers, as the nearest double or single for `xsd:double` and
  `xsd:float`) and what is written back to every digit, and compares the strings, never `==`. So
  `"1.0"^^xsd:decimal` (back as `"1"^^xsd:integer`) and `"0.5"^^xsd:decimal` are silent, and
  `"0.1"^^xsd:decimal` and `"0.93"^^xsd:float` are reported. `test/literals.test.js` holds the
  cases, PLATO's own Turtle examples among them.
- **Candidate sets** (PLATO 53c5a40: `schemas/candidate-set.schema.json`, loaded as
  `profiles['candidate-set']`). The matches one run of matching software suggested for a dataset's
  places, published apart from the dataset. `runCandidateSet` in `pipeline.js` checks one against its
  profile and writes it as PLATO JSON, JSON Lines (the header, then a candidate a line) or N-Triples;
  the tables and Linked Places Format refuse it in words (`candidate-set-target`), as do the tools that
  read a dataset's records through `options.sink` (`candidate-set-not-a-dataset`), unless the sink
  has a `candidate` method (the version check's), which is given the set's header and candidates. From RDF, a graph
  with a candidate set and no dataset (no gazetteer with anything said of it beyond its type, no
  attestation and no identity relation: typed N-Triples type a candidate's dataset and places, and a
  place described a little more is still one the candidates name) is written as the candidate set; a graph with both is written as the dataset, and the candidate set is
  reported as not written (`candidate-set-not-written`), to RDF as well as to JSON. Krisis's apply
  refuses a candidate set given as its dataset. A dataset's `gazetteer.candidateSets` is the
  reverse of `plato:candidates_for`, written and read back as such (`test/candidates.test.js` checks
  the triples against jsonld.js's); the tables and LPF leave it out and report it
  (`dropped:gazetteer.candidateSets`). Where the tools stand: a candidate set is read, checked against
  its profile and by the rules no schema can make (see Candidate sets, checked together, below), and
  converted. Krisis exports one and writes `promotedFrom` (see Match review), and the version check
  holds a candidate set frozen (see the version check, below). An edge case to keep: a candidate's score records what the software
  said when it first suggested the pair. A candidate is frozen once issued, and a later set leaves out
  any pair already published, so if the places' names change and the same algorithm with the same
  settings would now score the pair differently, the first score stands. A different
  `algorithmVersion` or different `matchParameters` make a different candidate, with its own address.
- **Regions matched to a gazetteer, in LPF** (PLATO 1d2cf6e, #23). A dataset says a place is
  `ContainedIn` a region minted from its own data; a reviewer's attestation about that region bundles
  an identity (closeMatch or exactMatch) to the gazetteer's region, with `certaintyLevel` on the
  attestation and `promotedFrom` naming the Candidate, in a candidate set published apart, that holds
  the score. The LPF writer writes each `ContainedIn` as one relation of type `gvp:broaderPartitive`,
  as WHG does: `relationTo` is the identity's object, `certainty` the reviewer's level in LPF's words
  (`certain`, `less-certain`, `uncertain`), `whg_match_score` the Candidate's `similarityScore`, and
  `label` the relation's `relationLabel`, else the toponym of the region's current name attestation
  (not denied, retracted or superseded), else the region's `label`, which is a display form (*Surrey
  (England)*) where WHG wants the name (*Surrey*). Its `when`
  and citations are the containment attestation's, as for any relation. `RegionIndex` in `lpf.js`
  gathers what the document says of the regions before any feature is written: in the JSON pre-pass
  that already finds withdrawals; for spreadsheet tables, by the tables' reader from its working
  database once the sheets are loaded and checked, before its first place (`hooks.beforeRecords`, which
  `indexRegions` in `pipeline.js` fills by the same `gatherRegion` and `settleRegions` as the JSON
  pre-pass, so the sheets are not read twice); or, for RDF and attestation-centric input, from the store
  (the regions some place is `ContainedIn` that are places of the dataset, read once more through a
  quiet `Rdf2Json`). Only current matches count, by the same `currentAttestations` every
  writer uses, with denials left out. The cases: a `ContainedIn` straight at the gazetteer, or at a
  region with no current match, is written as it stands, with the containment's own certainty and no
  score (a region assigned by hand). Several current matches to different places: no guess, the
  region's own address, reported (`region-match-several`). A score is written only from a Candidate
  found in the sets given whose pair is the identity's (either way round); otherwise none, reported
  with the suggestion's address (`region-match-no-score`; `region-match-unscored` for a Candidate found
  with no score, `region-match-score-conflict` for one in two sets with different scores). A set whose
  `candidatesFor` names another dataset is warned of (`candidates-other-dataset`), the pair check
  still deciding. The reviewer's certainty level, written in the relation, is not reported as dropped
  from the reviewer's attestation (`RegionIndex.carries`). Reading LPF back, `gvp:broaderPartitive`
  (prefixed or in full) becomes `plato:ContainedIn`, and a `whg_match_score` is reported as lost
  (`lpf-match-score`). The candidate sets come as
  `options.candidates` (inputs detected as a candidate set; `--candidates SET` on the command line,
  repeatable, for `convert --to lpf`, `lpf-seq`, `lpf2` or `lpf2-seq` only); a set is read for its scores alone, its own
  faults left to checking it on its own. The page gives none yet, so its LPF has no scores, each
  reported. Names are kept only for the regions some place is `ContainedIn`, matched or not, so that the index
  stays small; a region whose record comes before every place in it is named on a second reading of the
  file (for tables, of the places from the working database), made only when some target was not named
  on the first. `test/lpf-regions.test.js` has each case on PLATO's `place-centric-regions.json` and
  `candidate-set-regions.json`, and that example exported as tables, compared with the same tables read
  as PLATO JSON first.
- **Candidate sets, checked together** (Elenchos; the candidate set specification's section 13.3).
  `src/engine/candidates.js` holds the rules no schema can make, ported rule for rule from the
  specification's prototype (`elenchos.py`, tested by `neg.py`); `candidateCheck` in `pipeline.js`
  feeds them, and `CANDIDATE_CHECK_TEXT` in `report.js` words each kind. The sets are given with
  `options.candidates` (detected inputs, one per set): `plato-tools check --candidates SET`, once for
  each set, with a dataset or a candidate set as the input, or with no input, when the first set is
  checked with the others; on the page, *Check with candidate sets…* asks for the files. The sets
  given are read before the input and checked against their profile, each problem said to be in that
  set; only their candidates are held. A candidate's `@id` is `<set IRI>#c-` and a prefix of the
  SHA-256 of the JCS text (json2rdf's `jcs`) of `[subject, object, algorithmVersion, matchParameters ?? '']`.
  Within a set: `duplicate-id` and `same-candidate-twice` (the same four inputs under two ids) are
  errors, as is `id-not-under-set` (which refuses the withdrawn `<subject IRI>#c-` form); an id whose
  hex is not its hash's beginning is `id-not-minted` and a place matched with itself
  `subject-is-object`, both warnings. An id not in the `#c-` form at all is the schema's refusal, worded
  by `explainSchema` (as is a status other than `suggested`), and the id rules leave it alone, so that
  one fault is not two problems. Across the sets, earliest `issued` first (ties: the order given, the
  input first): `already-published` (a later set lists a candidate an earlier one published) and
  `described-differently` (two copies of one set disagree; identical copies are not reported) are
  errors; `not-distinct` (an id not lengthened past another hash in its set or an earlier set) is a
  warning, and compares only sets under the same base (the set IRI up to its last `/`), since only
  the minter knew what it was given. So not-distinct compares only sets whose IRIs share a folder,
  while Krisis, minting, lengthens against every set it is given; the rule is advisory (a warning),
  and a set it flags is not wrong. With a dataset, each answer (`promotedFrom`, wherever it is, with
  the subject its relation, attestation or place gives) is checked as it streams past:
  `promoted-from-unresolved` and `promoted-from-other-pair` are warnings; `ends-disagree` (a listed set
  made for another dataset) is an error and `set-not-listed` a warning. From RDF, the same is read from
  the records as they are read back from the graph. With no set given, a dataset that answers
  candidates or lists candidate sets gets one note (`candidates-not-given`, a report severity of its
  own, shown under *Notes* by a check only), naming the sets it lists; nothing is fetched.
  `test/elenchos-candidates.test.js` gives each rule a case that must raise it and a control that must
  not, on PLATO's examples and schema-valid copies of them.
- **The about sheet's authors.** Each item of `creator` is `Name <address>`, an address alone, or a
  name alone (PLATO 8385472; `creatorOf` in `tables.js`). An item alone is an address only with a
  scheme and `//`, or a `urn:`, `tag:`, `mailto:`, `doi:` or `info:` scheme, so that `Re:Place` is a
  name (PLATO's own pattern would take it as an address); `creator_name`, deprecated, is still read
  and warned of. The writer puts every author in `creator` and leaves `creator_name` empty.
- **The other formats** are in `src/formats/`: `tables.js`, `lpf.js`, `annotations.js`, `cube.js`,
  and `shared.js` for the rules the lossy writers share (denials, the current state, computed
  values, figures, bundled identities).
- **Dates in the lossy formats** say as much as the data does and never more. PLATO's `startEarliest`
  alone (the tables' `from`) means "no earlier than", so LPF gets `{ earliest }`, not `{ in }`
  (`timespanToLpf` in `lpf.js`); `in` is written only where a bound's two dates are one, or the
  earliest start and latest end are (a single year is put in both `from` and `to`). LPF reads a
  missing end as the start's own interval, so an end not known is written as no earlier than the
  start, and it requires a start, so a start not known is written as no later than the end. A start
  with only its latest date, or an end with only its earliest, and nothing else, has no true LPF form
  and is reported (`lpf-date-open`). `test/lpf-dates.test.js` sends every combination of the four
  through LPF and back. The reader takes a start with no end as the end too only where it is `in` or has
  both its dates (LPF: the start's own interval), and
  does not store a date that only follows from the others. A feature's one `when` has a certainty only where all its dates agree on it
  (`lpf-when-certainty`). The flat table leaves such a half-known start or end empty
  (`flat-date-open`); the ten tables report a bound whose exactness `from` and `to` cannot say
  (`tables-date-exact`). `undated` alone in a table's `date` column is the tables' word for no date,
  and is read as none.
- **Dates are strict ISO 8601** (decided 29 December 2026, reversing #43's decision of 22 December that PLATO's
  years were historical; `src/lib/years.js`). Two parts:

  1. **Years are astronomical.** `0000` is 1 BCE, `-0001` is 2 BCE and `-0499` is 500 BCE. The year 0 is a year
     like any other: no check warns of it, it is typed `xsd:gYear`, it has a `refPeriod`, and LPF has it.
  2. **Days are in the Gregorian calendar, carried back before 1582** (proleptic). The tools do not convert a
     day, and cannot tell which calendar a file's days are in: see "29 February" below.

  Linked Places Format, XSD, EDTF, schema.org and IIIF count the same way, so **no boundary converts a date**.
  `toAstronomical`, `toHistorical`, `inYearZero`, `dateOf` and `wasUnconverted` are gone, and nothing replaces
  them; a new boundary must pass a date on as it is.

  | Boundary | What crosses |
  |---|---|
  | Linked Places Format, in and out: a `when`'s dates, a citation's `year` (`lpf.js`) | the date as it is; a year as a number (`-499`, `0`) is the same year as a string |
  | RDF: a bound typed `xsd:gYear`, `date` or `dateTime` by its shape (`typedDate`, `boundDatatype`), or a plain string (`--no-typing`, JSON-LD through the context, a month); `dcat:startDate` and `endDate` | the same value either way |
  | The Data Cube's `sdmx-dimension:refPeriod` (`refPeriod` in `cube.js`) | the same value |
  | A gazetteer's record adopted in Chora (an LPF `when`), and shown before it is (`chora/adopt.js`, `adopt-ui.js`) | the same value |
  | A IIIF manifest's `navDate`, as the date of a map traced (`navDateWords` in `chora/seed.js`) | the same value |
  | `temporalCoverage` (schema.org), and DataCite's and Zenodo's coverage (`coverage` in `agora/fair.js`) | the same value |
  | The spreadsheet tables, the flat table, a table of figures, a table of places, plain GeoJSON's properties | the same value: **a year a person types is read as ISO 8601**, and the page's words say so with an example ("-0499 for 500 BCE"). Nothing typed is ever shifted |
  | The LP-TSV template, read as a table of places | the same value. Its documentation (`tsv_0.5.md`, in the Linked Places Format repository) calls `start` and `end` ISO 8601 and yet gives "-320 for 320 BCE", which ISO 8601 writes `-0319`. The tools follow the first and do not shift: `-320` is kept as `-0320` (`test/hermes-lptsv-roles.test.js`). Not settled with the format's maintainers |
  | A third party's file read as a table or as TEI (Pleiades' `minDate`, an EpiDoc `notBefore-custom`) | the same value, whatever numbering its maker used: the tools cannot know it |
  | WHG's search (a Scope's years) | typed and shown as ISO 8601 (`-499` is "500 BCE"), and sent as typed. #43 reported that WHG counts historically (not verified here): if so, a Scope's bound before the common era is a year out at WHG. Not settled |
  | Wikidata: an item's description (`500 BCE`), from the stored years by `displayDates`; no date is read from it, and no dated statement written but the day it was looked at | words |

  **As a person reads it**, a stored year BCE is in words, one more than the stored year's size, by `displayDate`,
  `displayDates` (a range), `displayEnds`, `displayLabel` and `displayEdtf` in the same file: `-0499` is "500 BCE",
  `0000` is "1 BCE", `-0043-03-15` is "15 March 44 BCE", and ranges are "500–200 BCE", "50 BCE–70 CE". On a
  published site's pages (`agora/site/html.js`), Chora's card, timeline and adopt panel, a place's own row in the
  review (`krisis/evidence.js`), a Scope's years and a Wikidata description. A date of the common era and deep
  time (a year of `-100000` or earlier, a round figure) are written as stored; so is every date in a file, in an
  attribute a program reads, and in a box it is typed into. A label in the source's words stays; one that only
  repeats the stored years ("-499") is written as they are.

  **29 February.** `daysIn` in `engine/impossible.js` accepts 29 February in every fourth year up to 1923,
  which is wherever the Julian calendar has it, and so more than the Gregorian (which lacks it in 1700, 1500 and
  -100). That is deliberate: files written before this rule hold Julian days (`1700-02-29` is a good English
  date), and nothing in a file says which calendar its days are in, so the check cannot call one impossible.
  Before the common era the leap years are 0 (1 BCE), -4 (5 BCE), -8 and so on.

  **Files written before this rule.** Nothing in a file says how its years were counted, so no reader shifts a
  year. What a user has, and what to do:

  | The file | Its years BCE, read now | What to do |
  |---|---|---|
  | PLATO JSON, the spreadsheet tables, a flat table, untyped RDF, written at any time before this change with `-0500` meaning 500 BCE | one year too early | in a copy, add one to each year before the common era: `-0500` becomes `-0499`, `-0001` becomes `0000` |
  | Typed RDF (a published site's `.nt.gz` among it) or LPF that the tools wrote before 23 December 2026 | one year too early (they had the same years as the JSON) | the same; or write them again from the corrected JSON |
  | Typed RDF or LPF that the tools wrote between 23 and 29 December 2026 (commits c69212ed to this change) | right: they were converted to ISO 8601 as they were written | nothing. Reading one with these tools and writing PLATO JSON gives a corrected file |
  | Any file whose years BCE were written as ISO 8601 has them (and warned of for its year 0 in that week) | right | nothing |
  | A day before 1582, or an English day before 14 September 1752, in the source's Julian calendar | not ISO 8601's day | convert the day (PLATO's `scripts/gregorian_days.py`), and keep the source's wording in `sourceLabel` |

  The version check says when one version looks like the first two rows, and a revision refuses it (see The
  version check, below). `test/years.test.js` has each boundary both ways, with 1 BCE, 2 BCE, 500 BCE and a day.
- **What the LPF reader does not read** is reported by name (`lpf-member`; `READS` in `lpf.js` lists
  what it does, so a member read from now on is added there). A prefixed identifier goes through
  `canonicalAddress`, so `wd:Q84` and `gn:2643743` become the addresses every other reader gives them;
  an address written in full is kept; an unknown prefix is kept and reported (`lpf-prefix-unknown`).
- **Errors.** A file whose content stops a reader is a `DataError`, thrown by the readers in
  `src/engine/input.js`; `run()` turns it into a problem in the report, marked incomplete. A new
  reader must throw `DataError` for bad input, or a fault in the data will look like a fault in
  the tools, which is the only thing shown as one.
- **Stopping a run.** `options.signal`, an `AbortSignal`, stops `run()` at the next record: checked
  (`halt`, throwing `Aborted`) at the top of every loop over the records, as they stream, as they are
  loaded into the store and read back from it, the rows of a spreadsheet's sheets as they are loaded
  and checked, the passes made first (withdrawals, regions, the regions' candidates), the identity
  relations held for LPF, and the candidate sets given with a check (`candidateCheck`) and a candidate
  set's candidates. Its outputs are closed and none recorded, its store closed (in a `finally`, however
  the reading ends), and it returns `incomplete` and `aborted`, the report saying it was stopped
  (`RUN_TEXT` in `words.js`); a host then removes what it had begun, as for a file cut short. An
  `Aborted` thrown by an augment or a writer stops it too, and is not a record that failed.
  `compare()` passes the signal to both its readings and says it was stopped, not that a version could
  not be read. The tools that read through `run()` and write outputs of their own end the same way,
  through `stoppable()` in `pipeline.js`: publishing (`publish()`: any reading of the dataset, the site's
  downloads, minting's comparison with the previous release and the lines of its copy, each throwing
  `Aborted` when stopped, so that no site is made with a download missing, and no copy is kept cut
  short), and Krisis's match, gathering and applying (`readSide`, `writeDataset`; `stopped` is among
  `NOT_READ_KINDS`, never a dataset that could not be read). Methodos's adapters give each engine call
  the step's signal, so cancelling a step (`runStep(state, host, { signal })`) stops its run at the next
  record and keeps nothing it wrote (`test/methodos.test.js`, a conversion and a site among them). A
  long SQLite step (indexing the store) is not interrupted: the stop comes when it ends. The page's
  Cancel still ends the worker, which stops at once even there (a worker busy in a run takes no message
  until it yields, so a signal from the page would wait for the step). The browser lets go of an ended
  worker's files only some time after (1.6 s in a measured case, 12 October 2026), and a run begun
  before then was refused its working files, as if another tab held them; so the new worker removes
  the half-written output from the outputs folder in OPFS (tried again every 100 ms), and takes up the
  pool of working files and lets it go (tried again 1.2 s after each refusal, as `sqlitePool()` does:
  sqlite-wasm keeps the grants that come after a refusal, and a try made sooner could be refused by
  this worker's own), for up to 15 s (`afterCancel` in `worker.js`), before it says it is ready. Until
  then the page is busy (`busy`, which every way to the worker checks, the gazetteer lookup's included),
  and `whenReady` is a fresh promise for the new worker. If the files were still held when it gave up,
  'ready' says so (`releasing`), and the page says, beside the buttons, "The cancelled run's files are
  still being released; try again in a moment." (`CANCEL_RELEASING`), as it does for a run refused its
  files then, in place of the words for another tab, until a run finishes. The page offers nothing of
  the run. Tested in `test/abort.test.js`, and on the page by `cancel_case` and Methodos's `cancelled`
  in `e2e/app_test.py`.
- **Gzipped output.** `options.gzip` (`--gzip`, the page's *Gzip the converted file*) gzips each text
  output as it is written and adds `.gz` to its name (`textOutput` in `pipeline.js`), a candidate set's
  too; the tables, a zip already, are not, with a warning (`gzip-zip`). The gzip is `src/lib/gzip.js`,
  shared with Agora's copy with ids (`mint.js`) and the site's downloads (`site/downloads.js`): level 6
  and no time in the header, so that the same data gives the same bytes, and one member whose trailer
  gives the text's size, which is what the storage estimate reads of a gzip (`uncompressedSize` in
  `src/engine/chora/storage.js`). What fflate makes depends on where its pieces end, so each caller
  keeps the pieces it had (64 KB of text, or each write as it comes for the downloads), and
  `test/gzip.test.js` holds both to the bytes they made before they shared it. A gzipped run stopped
  part-way leaves a gzip with no trailer, which is removed with the rest.
- **Text is UTF-8, strictly.** Every text input is decoded by `textStream` (or, for a sheet in a
  zip, `zipEntryText`) with a fatal decoder: a byte that is not UTF-8 is a `DataError` naming the file,
  the line and the byte, and saying how to save it as UTF-8, never a replacement character. A
  byte-order mark is dropped. Detection alone (`head`) decodes leniently, so that such a file is
  still recognised and its reader can say what is wrong.

## What it checks against

PLATO's normative files (the ontology, the JSON Schemas, the JSON-LD context and the table
definitions) are vendored into `public/plato/` from a pinned commit of
[pelagios/place-attestation-ontology](https://github.com/pelagios/place-attestation-ontology),
recorded in `package.json` and `public/plato/VERSION.json`, shown at the foot of the page and by
`--version`. The build checks that the vendored ontology is byte-identical to the pinned commit's.

- `npm run vendor` re-pins to the head of PLATO's main branch. Do this, and run the tests, whenever
  PLATO's schemas, context or table definitions change. It fetches from GitHub, so a PLATO commit
  must be pushed before the tools can be pinned to it.
- `node scripts/vendor-plato.mjs --ref v0.9.0-beta.1` pins to a release of PLATO by its tag.
- `node scripts/vendor-plato.mjs --ref NAME` pins to a PLATO branch or commit, for testing a design
  before it reaches main. Such a pin is a draft, and `VERSION.json`, the page footer and
  `--version` all say so, so that it cannot pass for a release.
- Whether the pinned commit is a tagged release of PLATO is kept with the pin (`tag` in both files, null
  for none) and said by `--version`. It is asked of GitHub when the pin is made; where the tag comes
  after the pin, `node scripts/vendor-plato.mjs --tag` asks again. The build never asks.
- `--version` also gives the tools' own commit (`src/node/build-info.js`), unless it is run from a clone
  at the tag of its version.

The JSON Schemas give PLATO's identifiers the format `iri`, so that an address with a non-ASCII
letter is valid as written. The JSON Schema library's formats package does not define `iri`, and
would accept any string at all; `src/lib/formats.js` defines it (an absolute IRI, by RFC 3987), and
the tools refuse to start on any format they do not know rather than leave it unchecked.

## Conversions, in detail

The guide gives the two rules a conversion follows, and what each format keeps. Here is how they
are held to.

- **Nothing is dropped silently.** Each writer names the keys of each PLATO object it holds; every
  other key present is reported by name, in words (`src/engine/report.js`), including a key PLATO
  adds after the tools were written. `test/keys.test.js` takes every key the JSON Schema allows, at
  every level, from the schema itself, and fails for any that a writer (LPF, LPF sequence, the
  tables, N-Triples, or PLATO JSON made from RDF) neither carries nor reports.
- **The base address** for the places and sources of a set of tables is the one given for the
  conversion (`--base`, or the page's field), else the about sheet's `base_uri`, else
  `https://temporary.invalid/my-dataset/` (`DEFAULT_TABLE_BASE` in `pipeline.js`). A base given that
  differs from `base_uri` is used, with a warning. Writing tables, a place's or source's address
  survives only if reading the tables back would mint the same one.
- **`--overwrite` replaces with something whole** (`takePlace` in `src/node/host.js`). What replaces a
  file or a tree is written beside it, as `.<name>.plato-tools-partial` (a name nobody else would give
  anything: `<name>.old` may be someone's backup), and renamed into its place when the run has
  succeeded, so a run that fails, is stopped or is killed leaves the last good output. It needs room for
  both. A tree cannot be renamed over another, so the old one is first renamed to
  `.<name>.plato-tools-old`: a
  computer that stops between those two renames leaves both, and no tree under the name. Where
  no file can be made beside it (a file that may be written to in a folder that may not), a file is written
  in place and stderr says so; a tree is refused, untouched. An output
  that replaces nothing is written under its own name, and removed if the run fails.
- **Names where RDF needs addresses.** PLATO's context reads a gazetteer's `contributor` or an
  identity match's `assertedBy` as an IRI, and the schema allows a name. A name there cannot be
  written in RDF, and is reported as lost whenever the output is RDF or is made through it. An address
  with a character RDF's grammar keeps out of one (a space, `<>"{}|^` and the backslash and backtick:
  `isAbsoluteIri` in `src/lib/context.js`) goes the same way, in words of its own (`relative-iri`);
  `jsonld.js` writes such an address, and no reader, ours included, takes the file.
- **Numbers.** JSON-LD writes a number with a fractional part as a canonical `xsd:double` of 16
  significant digits, and the tools write exactly what `jsonld.js` writes. A JavaScript number can
  need 17 digits to be told from its neighbour, and such a number comes back from RDF one unit in
  its last place away: `106.82041100000001` becomes `"1.06820411E2"^^xsd:double` and is read back
  as `106.820411`. Numbers of 16 significant digits or fewer, and whole numbers below 10²¹, come
  back exactly. `test/roundtrip.test.js` pins this. One departure from `jsonld.js` is deliberate:
  it tells a double by a `.` in the number's text, so it writes `1e-7` (JavaScript's form for a
  number below 10⁻⁶ with one significant digit) as `"0"^^xsd:integer`, and the value is lost. Here
  a whole number below 10²¹ is an `xsd:integer` and any other number an `xsd:double`, so `1e-7` is
  `"1.0E-7"^^xsd:double` and comes back exactly. The tests of equivalence with `jsonld.js` check
  that their data holds no such number, and `test/json2rdf.test.js` shows the difference. A whole
  number past 2⁵³ cannot be held exactly. Read from RDF, one that JSON would write as another number
  is kept as its text, and the datatype reported lost (`literal-datatype`); read from JSON it has been
  rounded before the tools see it, so it is warned of (`number-rounded`). `test/rdf-exactness.test.js`.
- **A source is described once.** JSON gives a source in full at every citation. Written to RDF, a
  source with an address is described once in the file (`_describe` in `json2rdf.js`), and a second
  time only where a citation describes it otherwise. `jsonld.js` writes each description, which for
  everything with no address in it (the source's timespan) is a new blank node: the same information
  many times over, and more after each round trip. So where a source with a date is cited twice the
  two graphs are equal only once such copies are counted as one (`test/one-each.js`).
- **A place with no label.** PLATO JSON requires one, so a place read from a graph without one is
  given its address (`no-label`). That is a stand-in, not a statement: RDF is given no label for a
  place whose label is its own address (`label-is-address`, a note, when it came from JSON), and the
  version check does not compare it.
- **A workbook's cells** (.xlsx and .ods, both read by SheetJS) are read as stored, not as their
  number formats show them (`workbookSheetCsv` in `pipeline.js`), and each sheet is then read as
  CSV text, as a CSV file is. A number is written in JavaScript's shortest round-trip form
  (`String(n)`), never as an exponent, which a CSVW decimal does not allow (`1e-7` is `0.0000001`):
  a coordinate formatted `0.00` keeps all its digits, a General number all 15 or more (SheetJS's
  formatted text has 11), a whole number formatted `0.00` is `42`, and a percentage or an amount of
  money is the number (`0.95`, not `95%`). A date is ISO 8601: `YYYY-MM-DD` at midnight, the form
  `from` and `to` take; otherwise `YYYY-MM-DDThh:mm:ss`, with no zone, as the workbook gives none;
  a cell whose format shows no day nor year is a time, `hh:mm:ss`. In a column that takes a date
  alone (`from`, `to`, `temporal_from`, `temporal_to`: any whose format in the table definitions
  takes a date and refuses a time, `dateOnlyColumns`), a date with a time of day keeps the date,
  drops the time, and is warned of by sheet, row and column (`workbook-date-time`, words in
  `report.js`), so that the user checks it: a time of day can mean that a time zone moved the date. The workbook is read with `UTC: true`, so a
  Date's UTC fields are the date as stored: SheetJS 0.20.3 gives UTC Dates from `read` whatever
  the option, but its `sheet_to_json` turns them to local time, and `toISOString` on a local
  midnight in London in summer is the day before. A text cell is its text, so `007` stays `007`.
  `test/workbook-values.test.js` builds an .xlsx and an .ods with each of these and runs in London's
  time zone.
- **A structured value** (a property value whose `value` is a JSON object) goes to RDF as
  `plato:value_json`, in canonical form (RFC 8785), and comes back as the object. This departs from
  `jsonld.js`, which would make the object a node and drop its keys.
- **Several values where PLATO JSON holds one**, reading RDF, keep the first and report the rest,
  once per distinct value (a source cited in thousands of records is counted once).

### Statistical figures

The guide's [Statistical tables](https://plato.pelagios.org/guide/statistics.html)
gives the design and the two commands.

- **PLATO JSON to RDF.** Under `dimensions` and `attributes`, a key that is an IRI becomes a
  predicate on the figure, as in JSON-LD. The graph is exactly the one `jsonld.js` gives.
- **RDF to PLATO JSON.** A statement on a figure that no PLATO key names goes back under
  `attributes` or `dimensions` by this rule, in order: the table's structure, where the graph has
  it (`qb:attribute`, `qb:dimension`); else the property's own type in the graph; else its
  namespace (SDMX's attribute or dimension namespace); else `dimensions`, with a warning naming it.
  Both keys give the same graph, so the round trip is lossless either way. A value whose datatype
  JSON cannot carry (a year typed `xsd:gYear`) keeps its text, and the loss is reported.
- **`--cube`** (`src/formats/cube.js`) adds the types `qb:Observation`, `qb:DataSet` and
  `qb:DataStructureDefinition`, the measure as a direct statement, `sdmx-dimension:refArea` (the
  attestation's place) and `sdmx-dimension:refPeriod` (an `xsd:gYear` or `xsd:date` when the date
  is one year or one day), declared in each table's structure. Reading an export back leaves out
  only these derived statements.
- **Figures on Agora's site** (`site/html.js` `figure()`; `test/agora-figures.test.js`). A place's page never
  prints a figure as `label: value`, which would say that the county has the number: it shows the value with its
  coordinates (`dimensions`) under its table's title (the document's `dataSets`), the universe as a link, the
  attributes, and, for a figure with no coordinates, says so and that it is not a statement about the place; one
  that lacks a dimension its table's structure lists says which. A figure whose `@id` is a fragment of its place's
  address is an element of the page with that id, as an attestation is, so its address leads to it. The site's
  downloads add the Data Cube (`download/<name>-cube.nt.gz`, the N-Triples made with `--cube`) only for a dataset
  that holds figures. Not done: pages for tables and code lists (the
  addresses of a table and of its concepts are not ones the site serves).
- **Elenchos on a table's figures** (`src/engine/figurecheck.js`, given each record's attestations as the
  run reads them, and reporting when every figure is known) finds what PLATO's schema allows and the cube
  cannot bear. Each is an error, which stops a workflow (Stephen's decision of 30 October 2026, Q9):
  `figure-table-undeclared` (a `dataSet` the header's `dataSets` does not describe), `figure-coordinate-undeclared`
  (a key of `dimensions` that the table's structure does not list, unless the structure is only an address, or
  the key is `refArea` or `refPeriod`, which the cube export declares), `figure-universe-missing`,
  `figure-universe-other-table` and `figure-universe-cycle` (a universe that is no figure of the document, is a
  figure of another table, or comes round to the figure itself), and `figure-value-not-number` (a value that is
  a string, a boolean or an object; a printed dash has no value and is not asked for one). A universe is never
  inferred: only the source's own is checked.
- **`datacube`** (`src/lib/datacube.js`) checks integrity constraints IC-1, IC-2, IC-11, IC-12 and
  IC-14, IC-12 by grouping rather than by pairs, and says beside each verdict how many
  things it evaluated; a constraint with nothing to evaluate is not tested, never passed. IC-14
  exempts only a declared absence, a figure with an `obsStatus` and no value, since `obsStatus` is
  a general attribute. On PLATO's example and six planted defects it gives the verdicts of the
  specification's own SPARQL queries, run after its normalisation. With a code file (`--codes FILE`; the
  N-Triples of the code lists, `qb:codeList` on a coordinate and its codes `skos:inScheme` the list) it adds
  IC-19, every value of such a coordinate being in its list; without one there is no IC-19 line. Then the
  figures' own checks, named P-1 to P-4 so that they are not taken for the W3C's numbering: **P-1** every
  `plato:universe` is a figure of the same table and not the figure itself; **P-2** a universe's parts sum to
  it; **P-3** every coordinate and measure a figure has is declared in its table's structure (SDMX's own
  attributes, `obsStatus`, are not asked for: PLATO's example does not declare it); **P-4** every measure is
  a number. A failure of any but P-2 stops a workflow (the result's `blocks`); **P-2 only warns**, since a sum
  that fails is sometimes the source's own arithmetic (PLATO's Issue #14 found it in Vision of Ireland's). Its parts are
  the figures that name a universe and differ from it in one coordinate only; a lone part ("of which": PLATO's
  example lists one occupation beside its 1000), a part with no number (a dash) and parts that differ in two
  coordinates are not summed, and are counted as `skipped` beside the verdict, so the number it evaluated
  travels with it. P-1 to P-4 over nothing (a table with no totals) are shown as not tested, and, unlike the
  five, do not make the command exit 1. Measured on PLATO's statistics example with one planted fault each,
  four of the seven passed the five constraints alone (a universe that points nowhere, a value written as the
  string "280", parts that do not sum, a coordinate the table does not declare); `test/figures-checks.test.js`
  holds the seven, each caught as above. The file is read as a stream,
  but the cube's graph is held in memory to be checked, so the size it can check is bounded by
  memory (see Limits).
- **"Check the Data Cube"** is the action `datacube` of `run()` (`src/engine/cubecheck.js`), so the page, Methodos and
  the tests call the one thing: a cube export (N-Triples) is read as it is; anything else the converter reads (a
  PLATO dataset) is converted to its cube export in memory first, its own errors and warnings in the report
  (the figure kinds above are left out of it, as P-1 to P-4 say the same in their own words). Each constraint
  is a note with its count, a failure an error (P-2 a warning), a constraint with nothing to evaluate a
  warning; `report.counts.checks` lists them for a host to read. The Methodos operation `check.cube` takes the cube or
  the dataset, and a code file if one is handed on (none is made yet), and gives nothing; on the page the card
  Arithmos has the button *Check the Data Cube*.

#### Reading a table of figures (plan #34, item 11; branch `figures-reader`)

`src/engine/hermes/figures.js` reads a census or return table as PLATO figures, so that Arithmos's cube
export has something to export from a CSV. The user-facing description is in the README ("Tables of
figures"); the decisions of 30 October 2026 (interview: long and wide, one header row; the mapping
extended, not a second panel; one attestation to a source row; place key; period as given; code lists in
a second file; totals only where marked; plain numbers only) are the design.

- **The mapping** is Hermes's (`columns.js`) with five more fields (`FIGURE_FIELDS`: `period`, `dimension`,
  `value`, `figure`, `attribute`), their entries (`dimension`, `measure`, `coordinates`, `totalOf`, `attribute`, `separator`, checked by
  `figureEntryProblem`, a bad one keeping the column in the notes as everywhere) and `{ columns, table }`
  for the description (`figuresSpec`; the `table` may be left out; a column headed "columns" or "table"
  is still a column when its entry is a field). `resolveColumns` unwraps it and gives `figures` (the
  entries) and `table` (as given). The reader's routing is `readsFigures(options.columns)` in
  `sourceFor` (`pipeline.js`): a table is one only when its mapping has a figure role, never from a guess.
- **Events.** A header with `dataSets` (a data set for each measure: `<base>table/<slug>[-<measure>]`,
  its structure `refArea`, the dimensions, the measure; never `refPeriod`, which the cube export declares
  where every figure has a year or a day, since a period column may hold spans or blanks); an
  `attestation` for each row, about its place; a `record` (`newEntity`) for each place that is not a
  web address the row gave; last, a `codes` event the pipeline keeps and writes as `NAME.codes.nt`
  (`codesToNTriples`) for `plato-json`, `plato-jsonl` and `ntriples` conversions. The attestation-centric
  shape was the design's "not known": `test/figures-attestation-centric.test.js` settled it (the cube
  export and the checks give the same for one attestation to a figure as for PLATO's one attestation to
  a county), so no grouping by place is done in the reader.
- **Two readings.** The first reads every row quietly, to give each code its address (a label's slug; two
  labels of one slug both take the hash of their label, so no address depends on which row came first) and,
  where a dimension's total is marked, to know which figures exist (a universe is written only to a figure
  that is there). It keeps a map of the figures' addresses in that case, and the second reading keeps one
  to find repeats: memory grows with the figures, not measured. The preview therefore reads the whole file
  once before its first record.
- **Figure addresses** are `<place>#f-<16 hex of SHA-256 of [table slug, measure slug, period, coordinates]>`,
  with the coordinates as the table's labels (not addresses), so a re-read, a reordering of the rows or a
  change of base address does not change which figure is which. A repeat is left out, reported, and counted.
- **Attributes.** An `attribute` column's cell (split on its `separator`, if it has one) gives codes looked up
  in the description's `attributes.<name>.codes`; a value with no code is `figures-attribute-value` (a loss) and
  left out. All of a row's attribute columns apply to every figure of that row, and values collect per
  attribute IRI (the description's `iri`, else `<base>attr/<slug>`), so one `obsStatus` list holds a dash's
  code and the flags'. They are not in the figure's address hash and not counted as cells. An IRI outside
  SDMX's attribute namespace is declared as an `attribute` component of each data set's structure: without it
  the RDF-to-JSON reader would class it as a dimension (rdf2json.js `_figure`). The output is a scalar for one
  value and a list, sorted by IRI, for several (PLATO's `attributeValue`, pinned from 0cd9af7).
- **Universes.** A wide column's `totalOf` links its parts to it (a part in one total only, of one measure,
  no loops: refused with `figures-mapping`). A dimension's `total` links a figure to the figure with
  that code in place of its own in the last marked dimension where it is not the total (so
  male agricultural labourers to all agricultural labourers, not to all male labourers: the order of
  PLATO's example), and not when its coordinate there is "unknown". A missing total is
  `figures-total-missing`; nothing is put in its place.
- **Conservation.** `counts['figure cells']` = `figures` + `declared absences` + `blank cells` + `cells left out`,
  asserted in `test/figures-reader.test.js` on every fixture that reads cells, and said in the summary line
  (`conservation()` in `figures-text.js`, used by `summary()` in `words.js`).
- **Kinds and words** are in `figures-text.js` (`FIGURES_KINDS` for severity, `FIGURES_TEXT` for the words,
  merged into `LOSS_TEXT`), so that the report module need not load the reader.
- **Not done here** (later branches of the plan): the page's panel, Methodos's recipe, and the measured size
  (the Elenchos kinds, `check.cube` for P-1 to P-4 and IC-19, and Agora's rendering of figures are above).

### Web annotations

`src/formats/annotations.js` reads Recogito's exports and says why at each choice. The mapping key
by key, and the fixtures (most of them real exports), are in
[test/fixtures/annotations](test/fixtures/annotations/README.md#the-mapping).

**Georeferenced regions** (`src/formats/regions.js`, Hermes #5). A Recogito export chosen together
with IIIF Georeference Annotations, and optionally the maps' IIIF manifests, is one input:
`detect()` gives the export's input with `georefs` and `manifests` (Files) beside `files`
(`detectGroup` in `input.js`; any other mix of several files is refused with a reason). On the command
line they are `--georef FILE` and `--manifest FILE`, both repeatable, for a Recogito export only.
Nothing is fetched. `annotationSource` (`pipeline.js`) then calls `AnnotationReader.useGeoreferences`,
which reads each georeference file once (every map of an AnnotationPage; a map given twice, by its
annotation's id, is used once, the later modified of two versions), pairing each map with the
manifest whose id is the one its annotation names if it shows the map's image (else a warning, and
the map is used without it), failing that with a manifest given that shows the image (a warning
naming both ids), and `place(annotation, attestations)` after each
`annotation()`, which stays synchronous. Without georeferences neither is called, nothing of
`src/engine/georef/` is loaded (the test counts Allmaps imports in a process of its own), and the
output is byte for byte what it was (the test holds the digests).

- **Which map.** The georeferences whose image or canvas the target's source is (`matchTarget`; a
  IIIF picture address only whole, unrotated and full size, with a warning), in image pixels (as
  Recogito Studio's regions are); of those, the one whose mask holds the region's centre. None, or
  more than one, and the region is not placed, and is reported. The centre must also lie inside the
  convex hull of that map's control points in image pixels (`withinControlPoints`, with a tolerance
  of `HULL_TOLERANCE`, 1% of the hull's bounding-box diagonal), or it is not placed
  (`annotation-region-beyond-control-points`): beyond them a thin plate spline extrapolates wildly
  (the fixture's "45" in the border would go to about -127.8, 57.4). Not through a Helmert or
  straight transformation, though: a similarity, fixed by any two points, extrapolates safely, and
  the hull of two points is a segment that would place nothing; the mask still applies. A region
  whose centre is inside both but which reaches beyond the mask is placed, with a warning.
- **What is written.** One `Point`: the centre, worked out in pixels (the area centroid; the
  midpoint by length of a line) and then transformed; `precisionKm` (an array, as the schema has
  it) the greatest haversine distance from it to the transformed outline's vertices, plus the
  record's `controlPointMisfitKm` for a transformation fitted by least squares (null, so nothing,
  for a thin plate spline), rounded up to 0.01 km (`radiusKm`). The outline is reported, not
  carried. The image's citation is replaced by `georefCitation(record, { region })` (the exact
  pixel box, unpadded, but at least 1 pixel each way, so that a straight horizontal or vertical
  line has a box) and followed by `georefAnnotationCitation(record)`; the notes get
  `georefNote(record, { misfit: true })` (no `fetched`: "retrieval date not recorded"; the misfit
  sentence says what the georeference's error is, or that a spline's is not estimated), and a
  rectangle's pixels in words where the map's locator does not give the same box.
- **Roles, by evidence only.** `plato:LabelAnchor` for a transcription, a quote, or a tag `label`;
  otherwise no role, a note and a warning. The tag conventions (`label`, `symbol`, or `map label`,
  `map symbol`, singular or plural, any case, free or from a vocabulary) are the only evidence
  Recogito Studio's own editor can write for an image: it has no transcription, and Annotorious
  writes no quote for an image. A region tagged `symbol` is `plato:RepresentativePoint` with
  `spatialPrecision: ["approximate"]` and the note "The position is the centre of the region drawn
  round the map's symbol, not the symbol itself." (the maintainer's decision, 2026-10-01), and is
  not given the `annotation-region-no-label-evidence` warning. A region with both label evidence and
  a tag `symbol` is a symbol: the tag wins (`roleOf`).
- **Reporting.** Every region is reported by exactly one of the `annotation-region-*` kinds, and a
  placed one also by `annotation-region-shape`; with georeferences an SVG shape is not also
  reported as `annotation-selector` (it still is when its annotation is not converted at all, and
  when it is nested in `refinedBy`, which is never placed). A georeference or manifest that cannot
  be read is an error, and the run goes on without it; one that placed nothing, or a manifest no
  map uses, is a warning. Any error other than a `DataError` while placing a region is a fault in
  the tools: it costs that region its point (`annotation-region-unplaced`, "an unexpected error"),
  never the run, and is recorded in `unexpectedRegionErrors`, which the tests assert empty.
- **The fixtures.** `test/fixtures/annotations/recogito-studio-regions-generated.json` was written
  by Recogito Studio's own exporter code (run with its database client stubbed, not exported from a
  running instance), and is the authority on what Studio writes: where it and the constructed
  `recogito-studio-regions-constructed.json` differ, the generated file is right. The constructed
  one (written by `make-recogito-studio-regions.mjs`) is kept for the paths Studio's editor cannot
  reach. How each was made, and what each shows:
  [test/fixtures/annotations/README.md](test/fixtures/annotations/README.md#generated-by-recogito-studios-own-exporter).

### Hermes: TEI, and tables of places (CSV and GeoJSON)

The readers are in `src/engine/hermes/`. Each one's mapping, row by row, is in its fixture folder's
README, under **The mapping**: [test/fixtures/tei](test/fixtures/tei/README.md#the-mapping) and
[test/fixtures/generic](test/fixtures/generic/README.md#the-mapping). The guide's pages for these
readers link to those headings, so keep them.

- **TEI** (`tei.js`). Each place name in `<text>` (`placeName`, `settlement`, `region`, `country`,
  `bloc`, `district`, `geogName`, and `rs` or `name` with `type="place"`) becomes one
  attestation-centric attestation about the place its `@ref` resolves to (its words leave out a
  `<geo>`, `<location>`, `<idno>` or `<note>` inside it, `ASIDE`; a `<geo>` there is `tei-place-geo`): a web address as it is,
  a prefixed pointer through the header's `<prefixDef>` (the pattern anchored to the whole of what
  follows the prefix), and `#x` through the web-address `<idno>`s (or `<linkGrp>/<link type="normal">` targets, as
  EHRI writes them: `placeUri`) of `<place xml:id="x">` in the same file. Several addresses, from a ref, a `#x` or a listed place,
  are one place, about the preferred one with identity relations to the others, unless two are from one gazetteer
  ("Preferred authorities", below). A place name in an `<rdg>`, or in the part of a
  `<choice>` not taken, is a variant (`tei-variant`): one in a part of a `<choice>` waits until the
  `<choice>` closes. In a `<text>` with a top-level `div type="edition"`, every other top-level div,
  of whatever type (an introduction as much as a commentary), before the edition div as after it,
  and every `<note>` is the editors' (`tei-place-editorial`). A place name in a top-level div that
  is not the edition, or in a note, read before any edition div is held (only it, in `held`) until
  the edition div opens (it is the editors'), a place name is read outside every top-level div and
  note, or the `<text>` ends (no edition div, then: it is the source's words). At most `HOLD_CAP`
  (10,000) names are held: the next decides the `<text>` as having no edition div, the held names
  are emitted as ordinary, and `tei-editorial-undecided` (a warning) is reported once for each `<text>`, so a
  translation-only or commentary-only file holds no more than that; an edition div found after
  that makes only the names after it the editors', and is reported as a definite loss
  (`tei-editorial-late-edition`, its example the edition div's line, the count of names already
  converted as the source's words in the editors' parts, and those parts' div types, counted in `late`).
  Everything else is emitted at once, so a held name comes out after the names read after it. The reading
  options that convert the editors' words (`commentaryPlaces`, `headerPlaces`) give each place name
  they convert the form status `EDITORIAL_IRI`, `plato:Editorial`'s full IRI exactly as the vendored
  `public/plato/ontology.ttl` writes it (`test/tei-editorial-iri.test.js` reads it from there and
  compares). They are refused should it ever be unset (`teiReadingRefusal`), since a record with no
  `formStatus` would be read as Attested; tests unset it with `setEditorialIriForTests(null)`. In any
  file, edition div or not, a `<note>` marked as the editors' (`noteMark`: `@type` editorial,
  commentary or translator, or a `@resp` that is not the work's author's) is the editors' at once,
  never held, its example naming the mark (`note (resp="editor")`). A `@resp` is the author's when
  each of its pointers is `#x` for an `xml:id` on the titleStmt's `<author>` (or inside it) or on a
  titleStmt or editionStmt `<respStmt>` (or inside it) whose `<resp>` is "author" or "aut", or the
  whole `@resp` is such an author's or respStmt name's text, case ignored (`authorField`,
  `isAuthor`); anything else (an editor's id, an id not in the header, a URI) is the editors'.
  Unmarked notes in a file with no edition div stay the source's. With `listPlaces`, a `<place>` gives a Headword
  attestation (`listPlace()`), from its own names (a name that is the `<place>`'s child) and its own `<location>`s (not one whose type says it is another place's, `OTHER_PLACE_LOCATION`, such as Schnitzler's `located_in_place`: `tei-listplace-geo-other-place`), its `<geo>` read by `parseGeo`; one in the teiHeader goes on the header's `queue`, run at
  `</teiHeader>` after `header()`, so that the source, the own host and the `geoDecl` are read from
  the whole header. With `headerPlaces`, a findspot (a `provenance type="found"` with no subtype, or one meaning found, `FOUND_SUBTYPE`; another subtype, such as I.Sicily's `first-seen`, is a plain attestation with a note, `tei-provenance-other`) or place of origin in the header (a `<geo>` there is reported, `tei-header-geo`, with the option or without)
  goes on the same queue (`headerMention`, `headerPlace`), so its prefixes are those in force at
  `</teiHeader>`; it is then placed as a name in the text is (`place()`), so one whose ref points to
  a `<place>` not yet read (in `<back>`) waits in `pending`. A place name with no ref and a `@key` is converted with `keyPatterns`
  (`fromKey`, through `addressFromPattern` in `addresses.js`); keys with no pattern are counted by
  prefix and reported at `close()`. `teiKeyPrefixes(input)` streams the file through a `TeiReader`
  with an `onKey` hook, for the page's prefill. Entities declared with their text in the file's own DOCTYPE are given to
  saxes' `ENTITIES`; an external entity is never read. They may add at most `ENTITY_TEXT_MAX` characters
  to the file, or 8 times what has been read of it if that is more (`entityLimit()`): one entity written
  out in `doctype()`, and all uses together, beyond the length of the reference; the DOCTYPE's entities
  together, four times that. Past it the file is refused, naming the entity that adds most. The file is parsed as a stream with saxes, with
  no DOM (a Web Worker has none); the only thing held to the end is a place name waiting for a
  `<place>` later in the file, indexed by the id it waits for. The edition, from its `teiHeader`, is the source; a place name's
  `xml:id` is never the attestation's `@id`. A file that declares an encoding other than UTF-8 is
  refused. Any other XML (KML, TEI in a namespace not TEI's, anything else) is refused by
  `detect()` with a reason (`XML_REASONS`), never sniffed as N-Triples.
- **TEI P4, and TEI with no namespace** (`tei.js`, "TEI P4, and TEI with no namespace"). `detect()`
  gives `{format: 'tei', variant: 'p4'}` for `<TEI.2>` or `<teiCorpus.2>` in no namespace, and
  `variant: 'no-namespace'` for `<TEI>` or `<teiCorpus>` in none (a TEI root in another namespace is
  refused as XML). The reader decides for itself, from the root: the root fixes the namespace
  (`this.ns`), and an element is TEI's when its namespace is the root's. P4 semantics apply only to
  P4 (`teiVariant === 'p4'`, `tei-p4`, a warning): `P4Attributes` renames `id` and `lang` to
  `xml:id` and `xml:lang` before anything reads them; `lang` is an IDREF into the header's
  `<language id>`, resolved by `languageTag` to the `<language>`'s `ident` where that is a tag,
  else to the id where that is one (`<language id="la">`), else `tei-lang-not-tag` naming the
  `<language>` (once for each value, `langNotTag`, in P4 and P5 alike); the `<language>`s are kept on each scope's header (`hdr.languages`, pushed and
  popped with `this.scopes`) and looked up innermost first (`language()`), so in a `teiCorpus.2`
  each `<TEI.2>` has its own, and the corpus header's hold for every text in it; a place name's `@reg` (the editors' regularised form) is `tei-reg`, a loss, and the
  name is the text's (in P5 it is an attribute not read, `tei-attribute`, beside a ref or, on a name
  with a key and no ref, alone); a name whose language is Greek (`isGreek`: its tag `grc`/`el`, or its
  `<language>`'s words or id naming Greek; its language is its own `lang`, else the nearest
  enclosing one, so a note's own `lang` overrides its div's) and whose text is ASCII with a letter
  and one of Beta Code's signs (`BETA_SIGNATURE`: `*`, `(`, `)`, `/`, `\`, `=`, `|`, `+` or a digit) is
  Beta Code: `tei-p4-beta-code`, a loss naming the string, and the attestation carries no `names`
  (and so no `formStatus`), with a note (decided 2026-10-01: reported, not converted; a later opt-in
  only with exact round trips). ASCII with a letter and none of the signs ("Rwmh", or an English
  "Athens" in a note with no `lang` of its own, in a Greek div) cannot be told from Latin letters:
  the conservative reading (decided 2026-10-01, in the review fixes) carries it as written, not
  converted, with no `language`, and a note, and reports it as `tei-p4-maybe-beta-code`, a warning. P4's numbered divs (`div1`…`div7`) are read as `div` is (`DIVS`); Perseus's
  top-level divs are books and chapters, never `type="edition"`, so the edition rule does not fire
  for such a file and its notes are the source's unless marked as the editors' (`noteMark`, as
  `resp="ed"`). Keys (`key="tgn,7011179"`) take the key path, with TGN's pattern suggested. A
  namespace-less TEI is P5 without its xmlns (`tei-no-namespace`, a warning): `xml:id` and
  `xml:lang` are read, `id` and `lang` are not (reported as attributes).
- **The ISO entity sets.** A DOCTYPE naming an outside DTD (`namesOutsideDtd`: an external subset,
  `SYSTEM` or `PUBLIC` after the root's name, or a parameter entity declared `SYSTEM`/`PUBLIC` and
  used, `%ISOgrk1;`, in the internal subset) means the file relies on that DTD's entities, which are
  never fetched. For such a file only (decided 2026-10-01), `installIso()` gives saxes' `ENTITIES`
  each name of `src/vendor/iso-entities.json` as a getter that counts its use (`useIso`), in
  `doctype()` before its early return for a DOCTYPE with no internal subset; the file's own
  declarations are made after it and replace it (`declared`, not `Object.hasOwn`, decides which
  declaration is first), and an in-file entity whose text uses a table name counts it each time it
  is used. At `close()`, each set used is reported once (`tei-entity-iso`, a warning: "isogrk1: agr
  (3), bgr (1)"), since some names were remapped over the years (the 2007 sets have `phiv` U+03D5,
  `epsiv` U+03F5 and no `phis`). A `Proxy` on `ENTITIES` remembers the last name looked up, so that
  an error can name it. **A name in neither the file nor the table** (decided 2026-10-02) is, in such
  a file only, left out with nothing in its place, and reported once with each name and its count
  (`tei-entity-unknown`, a warning, saying the DTD was never read). saxes 6 has no hook for an
  unresolved entity (`parseEntity` reads `this.ENTITIES[name]` and fails on `undefined`), so the
  same `Proxy` answers such a name with a marker, U+FDD0 name U+FDD1 (noncharacters, which no XML
  name can hold), which saxes puts into the text or attribute value as the entity's text. `open()`
  strips markers from attribute values, keeping which attribute held which names
  (`t.unknownAttrs`); text keeps them until it is read, where `norm()` strips them, so a capture's
  raw `pref`/`printed` still shows them (`unknownIn`). A place name whose words (taken or printed),
  `ref` or `key` held one is not converted (`tei-place-entity-unknown`, a loss, with the entity and
  the words as read without it); so is a listed `<place>` whose `idno` or link target held one (and
  every name pointing to it), or whose headword did, with `listPlaces`; and a header place name with
  `headerPlaces`. An `n` holding one on a `div`/`div1`…, `milestone`, `pb`, `lb` or `l` is left out
  of the locator, rather than giving an incomplete one ("book 1, section "), and reported by element
  and line (`tei-locator-entity-unknown`, a loss); a lost `lb` or milestone number also ends the one
  before it. The source's title (`mainTitle`'s) or the edition's address (the `idno` `source()`
  uses: type URI or URL, else a DOI) holding one stops the file (`checkSourceEntities`, at the end of
  each `teiHeader`), naming it, since every citation would be incomplete. A file naming no outside
  DTD refuses any undeclared entity, as before. Markers are looked for and stripped only where the
  table is installed (the reader's `norm`, `unknownIn` and `stripUnknown` methods; the module-level
  `norm` only collapses whitespace): in any other file U+FDD0 and U+FDD1 are characters of the text,
  read as written. So that a marker cannot collide with real text, an outside-DTD file whose input
  already holds either is refused with a `DataError` (`markerRefusal`): a raw chunk holding one, in
  `write()` before the parser sees it (a chunk read before the DOCTYPE is remembered, `markerSeen`,
  and refused when `installIso()` runs), a character reference to one (`&#xFDD0;`, by wrapping
  saxes' `parseEntity`), or an entity the file declares with one in its text. `teiSource` and `teiKeyPrefixes` read
  the file's first 64 KB (`headed`) and load the table (`loadIsoEntities`, a dynamic JSON import,
  cached) only when a DOCTYPE there has `SYSTEM` or `PUBLIC`; `teiToDocument` takes it as the option
  `entities`, or uses the cached one. The table is built by `node scripts/make-entities.mjs`
  (`--from DIR` for local copies) from the W3C's *XML Entity Definitions for Characters*
  (https://www.w3.org/2003/entities/2007/, the 22 `iso*.ent` files: not the WHATWG's entities.json,
  which lacks ISOgrk1's transliterations, and not ISO 8879's own files, licensed only for SGML
  systems); it writes `src/vendor/iso-entities.NOTICE`, with the W3C Software Notice and License and
  the ISO 1986 and 1991 notices verbatim, and puts the same text in the JSON's `licence`, so the
  notice travels into the built site. Real Perseus P4 files also use their own DTD's entities in the
  header (`&responsibility;`, `&fund.NEH;`, `&Perseus.publish;`), which are not ISO's: they are left
  out and reported, as above (`test/fixtures/tei/p4-boilerplate-constructed.xml`). `scripts/check-perseus-p4.mjs` checks the reading against a
  local Perseus file (opt-in, `PERSEUS_P4_FILE`; Perseus's texts are CC BY-SA and none is committed).
- **Tables of places** (`columns.js`, `generic.js`). `input.js`'s `detect()` sends a lone CSV (or
  `.tsv`/`.tab`) that is not one of the tables' sheets, and a FeatureCollection or Feature whose
  structure is not LPF's (`isLpf`, on the head read as structure by `jsonHead`), here. A GeoJSON
  sequence is LPF only by the same test, of its collection line or its first feature; a sequence of
  plain features is refused (`GEOJSON_SEQ_REASON`), asking for one FeatureCollection. A workbook
  (`.xlsx`, `.ods`) comes here too unless it is the tables: `workbookSheets(file)` reads its list of
  sheets (`XLSX.read(data, { sheets: [] })` for xlsx, which gives `Workbook.Sheets[i].Hidden` without
  parsing a sheet; `bookSheets: true` for ODS, whose hidden flag SheetJS 0.20.3 does not read, so
  `generic-sheet-hidden` is xlsx-only), and `workbookKind` applies `tableSheets`' rule with the one
  header test they share (`isSheetHeader`): two or more sheets named after PLATO's (any case, as the
  tables reader takes them), or exactly one whose first cell (`sheetRows: 1`) is that sheet's first
  column. Otherwise it is `{ format: 'csv', container: 'workbook', sheets: [{ name, hidden }], sheet }`,
  `sheet` the first not hidden that looks most like a table of places (`likeliestSheet` in
  `heading-row.js`, on the first rows of each; ties keep the first), so `isTable`, `genericProfile`, Krisis and the page treat it as a CSV
  file. SheetJS is imported lazily (`useXlsx(lib)` injects one). `generic.js`'s `openSheet` reads the
  sheet with `XLSX.read(data, { cellDates: true, UTC: true, sheets: [name], dense: true })` and
  `sheet_to_json(ws, { header: 1, raw: true, UTC: true, defval: '', blankrows: true })`, each cell made
  text by `sheetCellText` (a number by `String`, so full precision, never the displayed `0.00`; a
  date `YYYY-MM-DD` at midnight, else `YYYY-MM-DDTHH:MM:SS`; it is `sheet_to_json`'s `UTC` that keeps
  a date from shifting by the local time zone, which the TZ test catches), the header the row
  `headingRow` says (below), rows numbered as the workbook numbers them. A formula saved with no cached value
  is found on the dense cells and reported (`generic-sheet-formula-no-value`) in either of the two
  forms SheetJS 0.20.3 reads it as: `{ t: 'e', f }` with no `v`, as SheetJS's own writer saves it
  (`test/workbooks.js` `formulaCell`), and `{ t: 'z', f, v: 0 }`, as Excel, openpyxl and pandas save
  it (`<f>B2*2</f>` alone, or with an empty `<v></v>`), which is seen only because an xlsx sheet is
  read with `sheetStubs: true`; without it SheetJS drops such a cell as empty, with nothing to report.
  A stub is empty to `sheet_to_json`, so the rows are unchanged. The test of the second form edits
  an xlsx file's sheet XML (fflate), not a workbook SheetJS writes. An ODS sheet is read without
  `sheetStubs` (SheetJS would make a stub of every repeated empty cell, as in a styled row repeated
  to the end of the sheet), so an ODS formula saved with no value is untested and may be read as
  empty unreported: LibreOffice always saves a formula's value. A cell holding an error (`{ t: 'e', v: <code>, w: '#DIV/0!' }`),
  which `sheet_to_json` gives as empty, is found on the same dense cells and reported as a loss
  (`generic-sheet-error-cell`) naming its row, column, cell and error text, and carries nothing; a
  row whose only value is an error is still yielded (so its loss is reported), and an error in the
  heading row or past the last column is reported from `headProblems`. The sheet is `options.sheet` (a run's options, `sheetIn`), else
  `input.sheet`; `withSheet(input, name)` sets it, refusing a name the workbook lacks with a
  DataError listing its sheets (the worker's `columns`, `match` and `apply` commands, and the command
  line's `--sheet`, a usage error there). The other sheets (`generic-sheets-not-read`), hidden ones,
  an empty sheet (`generic-sheet-empty`, an error) and a workbook over 50 MB (`workbook-whole`, as the
  tables reader warns) are reported from the sheet's `headProblems`. SheetJS holds the whole
  workbook, so the sheet is read once for its columns and once more for its rows, and nothing
  between. The tables reader's own workbook path (`pipeline.js`, `tableSheetsOf`) is unchanged. A IIIF
  Georeference Annotation (Allmaps) is detected first, as `georef` with a `reason`, and refused
  like an unrecognised file (`readable()`); opened on Chora as a dataset, it is refused with Chora's
  own advice instead, to paste it under Historical maps (`words.js` `choraLoadFailure`). `guessColumns` maps each column to one `FIELDS` key, `note` or `skip`
  from its normalised heading and the first 50 rows; `resolveColumns` checks a saved mapping
  instead. The mapping is the same JSON on the page (the column-matching step in `src/page/columns.js`, via
  `columnsOf`/`mappingOf` in `worker.js`, worded in `words.js`: `COLUMN_CHOICES`, `COLUMN_WORDS`,
  `columnWarnings`, which warns of a column named for a gazetteer when no column is the address,
  and points at the pattern suggested for a column of a gazetteer's ids until it is confirmed) and on
  the command line (printed with each input, taken back with
  `--columns FILE`). A mapping value may also be `{"field": "address", "pattern": "…{id}…"}`, a
  column of a gazetteer's ids made into addresses (`addresses.js`, shared with TEI's keys:
  `addressFromPattern(value, pattern, { shape })` returns `placeAddress`'s result, `{ lost: 'shape',
  value }` for an id of the wrong shape or any `whg:` code, or `{ error }` for a pattern that cannot
  be used; `patternFault(pattern)` gives `'placeholder'`, `'not-web'` or `'whg'` (TEI words these
  itself) and `patternProblem(pattern)` the same verdict in words, refusing a pattern without `{id}`
  (or `{key}`) once, one that makes no web address, and any World Historical Gazetteer one;
  `GAZETTEER_PATTERNS` has Pleiades', GeoNames' and Wikidata's patterns and id shapes, and
  `patternShape` the shape a pattern takes; Pleiades' has `idPrefix`, so that its pattern takes
  `/places/579885`, as Pleiades' own `pid` columns write an id, as `579885`: `patternId`). GeoNames'
  own heading `geonameid` names GeoNames, and `pid` of such paths is suggested Pleiades' pattern. A
  GeoJSON file (any JSON document) that is not well formed is refused with where and why in plain
  words (`jsonFaultWords` in `input.js`: a NaN or Infinity, a single quote), not the parser's message. `guessColumns`/`resolveColumns` return `{ mapping, patterns,
  suggested, reasons, problems, gazetteer }`: `mapping` is fields as strings, `patterns` is
  `{ column: pattern }` (only from a saved mapping; the guess never makes one), and
  `suggested[column]` is `{ field: 'address', pattern, gazetteer, fit, sampled }` for a column named
  for Pleiades, GeoNames or Wikidata of which at least half the sampled values have that gazetteer's
  shape, when no other column is the address; the column stays `note`, and its reason names the
  pattern, until the user confirms it. `mappingToSave(mapping, patterns, levels, splits)` gives the one JSON object
  to save (the object form for a pattern column). `mappingOf` (the worker's `columns` reply) passes
  `patterns` and `suggested` through; the page shows a *Make web addresses* box in a suggested
  column's row (`patternControl`), and sends, and saves, `mappingToSave(mapping, patterns)`; the
  command line prints the object form, and `--json` gives `pattern` beside `field`.
  An address column makes the rows attestation-centric (converted to place-centric output, each
  place is labelled by the name its rows agree on, in `pipeline.js`, as a place-centric row is by its
  name; rows that disagree leave the address as the label, with `no-label`); otherwise each row is a
  place whose `@id` is minted by `tableIds` from its id under the base address, with the id kept as
  `entityIdentifier`. No id column means no addresses and one `generic-no-ids` warning; a repeated
  id is a `DataError`, whose message names `--same-id`. With `options.sameId` (and an id column)
  `genericProfile` and `genericSource` are attestation-centric: each row is an attestation about
  the place minted from its id, and after the last row each id is one
  `{ type: 'record', newEntity: true, value: { '@id', label, entityIdentifier, attestations: [] } }`,
  which the store path (`needsStore`, then `listedThenOthers`/`r2j.entity`) regroups with its
  attestations. The reader holds only `Map(id → { names: Set })` (about 300 bytes an id, measured
  in `test/hermes-generic-same-id-large.test.js`), never a row. Names that agree are the label;
  names that differ make the id the label (`generic-same-id-label`); a row with no id is a loss
  (`generic-same-id-empty`). The page's Reading options and the command line's `--same-id`
  set `options.sameId: true`, and both refuse it in plain words when no column is the id. An unrecognised column goes to `notes`, never `properties`. The mapping, reasons
  and rows have no prototype, so a column called `__proto__` is kept. A CSV streams through Papa's
  chunk parser (`csvRecords`): the columns and guess read its header and first 50 rows, and the rows
  are read again, never kept. A FeatureCollection streams too, read twice (columns, then rows).
- **Reading the user's own table** (`heading-row.js`, `columns.js`, `generic.js`, `plain-columns.js`; audit of December
  2026). `headingRow(rows)` finds headings that stand under a title: where the first row fills one cell and is no known
  heading, the first later row of several different words with rows under it is taken if it has a heading that is hardly
  ever a value (`plainHeading`), or two known ones over rows of another kind; else it is only offered (`seems`), and not
  even that where one of its words comes again under it ("Whalley, town" is a place). The caller's own answer is `options.headingRow` (from 1, the file's row), put
  on the input by `withReading`, as the first row's being a place is; the command line has `--heading-row`. CSV rows are
  read with their blank ones (`keepBlank`), so a row's number in the report is the spreadsheet's. German, French, Spanish
  and Italian headings are in `HEADINGS`; "Breite" and "Länge" (breadth, length) are coordinates only as a pair
  (`PAIRED`). A decimal comma is read as a point and reported (`generic-decimal-comma`); three digits after it are read
  so only where the latitudes and longitudes say what the comma is (`commaIs`), or, with a warning, where the user has
  chosen the column. Columns headed as coordinates and not read as them are reported (`keptCoordinates`). The reader counts `locations given` and `locations lost`, and `summary()`
  then never says "No problems found." (`warn`). `datedColumns` suggests, and never assumes, a column of years as the
  date. `tableCounts` counts places and empty rows in a second message (`columns-count`), after the columns are shown,
  and not for a large file.
- **The columns step in plain words** (`plain-columns.js`, drawn by `src/page/columns.js`, tested in `test/myd-table.test.js` and
  `myd_columns_checks`). A region column is offered as a way to tell places apart: Yes calls `methodos.answer`, which
  makes the plan again with `has-regions` while the workflow is still at its first step. How the table is read is kept
  with the columns when it was not simply the first row (`{ columns, reading }`, `splitMatching`), and the adapters
  give both to later steps. The spreadsheet a workflow ends in is given the user's table as `options.ownTable`
  (`methodos.ownTable`, `generic.js` `ownTable`): `FlatTable.ownLayout` puts their columns first, as they were, joined by
  the place's id, only in a workflow in plain words. The columns must be the very ones matched and each joined row of the
  place's name, or a table read otherwise since would give a place another's cells: else the layout is the tools' own.
- **Rows made one place** (`columns.js`, `generic.js`; #42). A heading that only ends in `uri`, `url` or
  `iri`, or is `link`, is weak evidence of the place's address (`weakAddress`): it is a note when the
  table has a column of ids (`link` excepted), when it names something else's address (`source_url`,
  `image_url`: `otherThing`, also left out of `gazetteerColumns`), when two sampled rows give one value
  that is not a known gazetteer's (`isGazetteerAddress`), or when another column is taken: a plain one
  (`uri`, `wikidata`), unless it names an address on fewer sampled rows and on fewer than half, or a
  fuller weak one; a page or a region (`county_uri`: `weakest`) gives way to any. Rows that do share an
  address are always reported (`sayMerged`), except two with one id and one name: a warning for different
  ids (`generic-address-merges-ids`), and for different names where the column is a weak guess
  (`generic-address-merges-names`; `guessedAddress`, which also knows the guess given back unchanged, as
  the page always gives it), else a note (`generic-address-shared`). `Map(address → its first row, id and name)` is held, never a row.
- **Years and ids as other programs write them** (`columns.js`, `generic.js`). `1300.0` is the year 1300
  (pandas writes a column of years with a gap so). A start after its end is carried and reported
  (`generic-dates-reversed`). An id a workbook shows otherwise than it stores it (7 as `007`) makes its
  address from what is stored, as before, so that published addresses do not move, and is reported
  (`generic-id-shown-otherwise`; `openSheet`'s `cellShown`). The tables reader does not report it.
- **A description, and names with their languages** (`columns.js`, `applyColumns`; #42). A column read as
  `description` (headed `description` or `descriptions`, as WHG's LP-TSV template has one) is the one
  exception to "never `properties`": each cell is a property of the row's attestation,
  `{ property: DCT_DESCRIPTION, label: 'description', value }`, exactly as the LPF reader writes a
  feature's `descriptions` (`DCT_DESCRIPTION` is exported by `src/formats/lpf.js`), so the LPF writers
  put it back there, `tables.js` gives it a row of the properties sheet, and `flat.js` a column
  `description` (through the same headings as the notes' columns; any other property is still
  `flat-facet-not-carried`). The cell is one description, never split on `;`. An `alternativeNames`
  value is passed through `nameAndLanguage` (`lpf.js`, the function the LPF writers use on a toponym):
  `Livorno@it` is `{ toponym: 'Livorno', language: 'it' }`, a tail that is no language tag stays in the
  name, and `Qanawat@` is `Qanawat`, reported as `lpf-name-at-no-language` (a warning in
  `GENERIC_KINDS`, its example the row, the column and the value as written). A language read where it
  was written is not reported. Names are told apart by toponym and language together; a variant equal
  to the name is left out unless it gives a language the name has not.
- **The regions a place lies in** (`within.js`, `columns.js`, `generic.js`; Methodos stage 1,
  `docs/plans/methodos.md` 5.3). A column read as `within` is a region the row's place lies in, at a
  level; levels are **positional per mapping**: the `within` columns are numbered widest first, 1 to
  n, with no gaps, and two columns cannot share one. `guessColumns` reads a heading (normalised:
  case, spaces and punctuation aside) as a region's kind and orders the guess by World Historical
  Gazetteer's own ranks (whg3 `reconciliation.js`, `ADMIN_RANK`): country 0 (`country`, `nation`),
  region 10 (`region`, `state`, `province`, `land`), county 20 (`county`, `shire`, `department`,
  `oblast`), district 30 (`district`, `arrondissement`), hundred 40 (`hundred`, `wapentake`), diocese
  42, deanery 43, parish 45 (`parish`, `civilparish`, `township`, `commune`, `municipality`…), each
  also with `name` or `label` after it; `admin0`…`admin4` and `adm0`…`adm4` at 0, 10, 20, 30, 40; and
  `contained in`, `within`, `part of`, `parent`… (no named kind) at 50, the narrowest. Two of one rank
  keep the file's order. A column of numbers under such a heading (`admin1` = 12) is codes, kept as a
  note. The ranks only order the guess: the page's level selector and the saved mapping reorder
  them. **A country column is the widest region**, an ordinary `within` level here; WHG takes
  countries as `ccodes`, a hard filter, on the lookup side, and whether to send it so is Krisis's to
  decide (Hermes never maps it to `ccodes`). The saved mapping is `{"Parish": {"field": "within",
  "level": 3}}` (`resolveColumns` returns `levels`, `{ column: level }`, beside `patterns`;
  `mappingToSave(mapping, patterns, levels, splits)` writes it back); a level that is not a whole
  number of 1 or more is `generic-mapping`, a second column at one level is
  `generic-within-same-level` (a warning, the column kept as a note), and a `within` column given no
  level takes the next free one. On the page, a level's selector offers 1 to the highest level in
  use or one for each, whichever is more (`levelChoices(level, used)`), so a loaded mapping with gaps
  ({1, 3, 6}) reaches 6 from any column. **Split into levels**: `{"Place": {"field": "split", "separator":
  ", ", "levels": [3, 2, 1], "firstIsName": true}}` (`splits`, `{ column: { separator, levels,
  firstIsName } }`; levels guessed from the sampled values' most parts when not given, and left out of
  the saved form when no sampled value has a part, since `--columns` refuses `"levels": []`), a transform
  made before `applyColumns`: `expandSplits(mapping, levels, splits)` once gives a mapping in which
  each part is a column of its own (`<column>\u0000<level>`, a `within` at its level, and
  `<column>\u0000name` the name, or an other name when a column is already the name), and
  `splitRow(row, splits, { report, where })` fills them per row (`splitCell` splits one cell: on the
  separator with the spaces around it not counting, parts trimmed, given narrowest first to the
  levels; a row with fewer parts leaves its widest levels empty). Parts beyond the levels are
  `generic-split-extra-parts`, a loss naming them. `applyColumns` gathers the row's chain, and
  `genericSource` puts it on every record and attestation event of the row as `event.within`:
  `[{ level, value, column }]`, widest first, empty cells skipped, values trimmed (a split's parts
  name the split column), and no `within` key when the chain is empty. **It is never a key of PLATO
  JSON**: the writers write `ev.value` only, and the event passes intact through `runChecked` to a
  writer or `options.sink` (`augmented` copies the event); read through the store (attestation-centric
  rows), the store path keeps by place the first `within` (and `region`, below) each place's events
  give and puts them back on its record's event (`withinByPlace`, `pipeline.js`), so Krisis's
  `readSide`/`gather` and `match`, and the version check, see `within` on every **record** event.
  **The first `within` for a place's address wins**: attestation-centric rows about one address that
  give different chains (row 2 "Newton < Lancashire", row 9 "Newton < Cheshire", both about one
  Wikidata place) give that place's record event one chain, the first row's, and the others' are not
  carried on the event (their ContainedIn attestations, under a base address, are all still written).
  That is enough for Methodos's stage 1, which reads one chain a place; a later stage that weighs
  conflicting chains must read them from the attestations, not from `event.within`.
  **What PLATO is told**, as PLATO's worked example has it (`schemas/examples/place-centric-regions.json`
  and the guide's "Regions matched to a gazetteer", PLATO 1d2cf6e, a6bc022): with a base address of the user's
  own (`options.base`: the page's Options, `--base`), each distinct container, the same value under
  the same parents, is minted once as a place-centric record (a `newEntity` record, its attestations
  given on their own about it, when the rows are attestation-centric) `{ '@id': <base>place/region-<the
  first 16 hex of the SHA-256 of its containerKey> (regionId, src/lib/sha256.js), label: "Surrey
  (England)" (its value, then its parents narrowest first), entityIdentifier: containerKey,
  attestations }`, with a name attestation (`toponym` the value) and, but for the widest, one
  `plato:ContainedIn` its parent region; each row's place gets one attestation `{ relations: [{
  relationType: 'https://w3id.org/plato#ContainedIn', relatesTo: <its narrowest region> }] }`
  and nothing more (PLATO a6bc022: no `relatedLabel`, which is for a target outside the dataset or
  standing alone, and no `relationLabel`, which is a source's own wording; a region's name is only in
  its own name attestation), the chain above following from the regions. Every one cites what
  the row's attestation cites (the file and the row where the region was first met). No `sequence`
  (it orders a route's members). Two "Newton"
  parishes under different chains are two regions, never merged; only the keys of the regions made
  are held (`regionsMade`), bounded by the distinct containers. Each region made is counted (`rep.count('regions')`), and the summary says them among the places: "Read 3 rows, 8 places (5 of them regions), 15 attestations." (`summary`, `words.js`). A region's events are tagged
  `event.region = { level, key }` and carry their parents as `within`. Linking a region to WHG is
  Krisis's (an identity relation after review), not Hermes's. **Without a base address**, nothing is
  minted (no address could be made: the no-id rule) and no relation written: each attestation gets
  the note `Within (as the source gives it): England > Surrey > Rotherhithe` (widest first, then the
  place's name; `withinNote`), and `generic-within-no-base` (a warning) says so once.
  `test/hermes-within.test.js` reads `plato:ContainedIn` from the vendored ontology, skipping visibly
  should a pin lack it. Krisis's work file takes both object forms (`isColumns` in `krisis/work.js`).
  **`src/engine/hermes/within.js`, for Krisis and Methodos**: `withinOf(event, regions?)` is the
  event's chain, or, with no `within` on it and `regions` given (`regionIndex(events)`: Map(address ->
  a region's record), from the events or a sink's), the chain its PLATO gives, read back by following
  its ContainedIn up through the regions, each region's level and value its entityIdentifier's,
  `{ level, value, iri }` (so the two agree on levels and values; only the event knows the column);
  `[]` for none. `containerKey(level, value,
  parentValues)` is `JSON.stringify([level, ...parentValues, value])`, parents widest first (labels
  may hold "/" or ","), the one definition every grouping and the minting use. `withinChains(events)`
  is `[{ name, chain, n, iri? }]`, one for each row's record or attestation event (not a region's
  own). `withinLevels(events)` is `Map(level -> Map(containerKey -> { level, value, parents, rows }))`,
  levels ascending, `rows` each `{ n, iri?, name? }`. `CONTAINED_IN` is the relation type's IRI.
  **The page**: the column table offers *Region it lies in* with a *Level* selector beside it
  (`extraControls`; choosing a level another column has swaps the two; a column that stops being a
  region gives its level up and the rest close up, unless a split's typed levels are in play), and
  *Regions, to split into levels* with its separator, its levels (narrowest first) and *The first
  part is the place's name*; `columnWarnings(…, levels, splits)` warns of two regions at one level.
  **The pasted list**: `<details id="paste">` under the drop zone (`PASTE_WORDS`): the lines that are
  not blank, trimmed, become `pastedListCsv(text)`, a CSV headed `id` and `name` with every cell quoted (so a
  `;`, `,` or tab is never taken for the separator), each id made from its name (`seed.js` `slugOf`, as a traced
  place's is; unique by a number after it; Greek, polytonic included, and Cyrillic put into Latin letters first,
  diacritics stripped, for the id alone, `latinForId`: Ἀθῆναι gives `athenai`, Москва `moskva`, Zürich `zurich`,
  the name kept as written; `place` for a name with nothing an id can be made of: 14 and 15 October 2026, so
  that a pasted list's places have addresses under the base address, without which the lookup cannot match them;
  a table of the user's own with no id column still gives none, decision D2), handed to `choose()` as `pasted-list.csv`
  (`pastedListFile`, `src/engine/hermes/pasted.js`), through the usual detection and matching. The
  command line reads files, and has none (its `--help` says so). **The command line**: `--split
  COLUMN=SEP[:LEVELS]` (repeatable; LEVELS after the last `:`, narrowest first, `name` first for
  `firstIsName`) puts a split into `--columns`, or into the guess saved as a mapping, for that column
  only; the printed mapping and `--json`'s `columns` give `level`, or `separator`, `levels` and
  `firstIsName`. Out of scope: spelling clustering (grid references are read: below).
- **Grid references** (`gridref.js`, the column field `gridref`). `parseGridRef(text)` reads two
  letters (Ordnance Survey National Grid) or one (Irish Grid) and an even number of digits, with or
  without spaces (two groups must be of one length), as `{ grid, letters, digits, sizeM, easting,
  northing }` (the square's south-west corner) or `{ error }` in words: no letter I, letters naming a
  100 km square of the National Grid (eastings below 700 km, northings below 1300 km from the false
  origin's square S; any of the Irish Grid's 25), at most ten digits. n digits per axis are a square of
  10^(5-n) m: letters alone 100 km, two figures 10 km, four 1 km, up to ten, 1 m. `gridRefToWgs84`
  takes the square's **centre**, converts it with `gridToLatLon` (the inverse Transverse Mercator of
  the OS's *A Guide to Coordinate Systems in Great Britain*, v3.6, annex C, on Airy 1830 or Airy
  modified, with its table A.2's projections) and `datumToWgs84` (Cartesian, a 7-parameter Helmert in
  the position vector convention, back to GRS80): for OSGB36 the guide's table 4 with every sign
  changed (its section 6.2), whose error the guide gives as up to 3.5 m (95%); for TM65, EPSG 1641
  (Ordnance Survey Ireland's parameters), 1 m. `precisionKm` is the larger of the square's half
  diagonal (the farthest a point of the square is from its centre) and that accuracy, so 70.71 km for
  letters alone, 0.7071 km for four figures, 3.5 m (OSGB) or 1 m (Irish) for ten; `spatialPrecision`
  is `approximate` for a square of 1 km or more, and absent below. The geometry keeps the reference as
  written in `sourceLabel`, and the attestation's notes say which transformation was used and its
  accuracy. OSTN15, the OS's definitive transformation (about 0.1 m, Open Government Licence), is
  not used: its grid is about 15 MB. A column is guessed `gridref` from its heading (`grid ref`,
  `NGR`, `OSGB`, `OS grid`, `irish grid`… in `HEADINGS`) when at least half its sampled values are
  references, and from its values alone, when its heading says nothing, if at least half are
  references of a 1 km square or finer, four digits or more (`looksLikeGridRef`: letters alone, such
  as a state code, are not enough, and neither are UK postcode districts such as E14, SW11 or NW10,
  which have at most two digits and would otherwise be read as 10 km and 100 km squares).
  Irish Transverse Mercator (ITM) coordinates, which are numbers with no letters, are not read. A
  missing value's marker in the column (R's `NA`, `N/A`, `NULL`, `NIL`, `NONE`, `NaN`, a dash, `?`:
  `isMissingMarker`) is an empty cell, with no location and nothing reported, since `NA` is otherwise
  the National Grid's 100 km square NA, in the Atlantic; other fields are unaffected. An
  invalid reference is `generic-gridref-invalid` (a loss, with the value), and every reference of
  letters only is `generic-gridref-square-only` (a warning, "read as a 100 km square"), so a column of
  them, which may be codes rather than references, is seen. A row with a latitude and
  longitude too takes its location from those; the reference is kept in the notes, and
  `generic-gridref-disagrees` (a warning) is given when the two are farther apart than the
  reference's `precisionKm` plus half the last decimal place of the latitude and longitude. A POINT in
  the row's `wkt` or `geometry` column, when there is no latitude and longitude, is treated the same
  way (`cellPoint`): it is the location, the reference goes to the notes, and the same warning is
  given, with the point's own decimals. A `wkt` or `geometry` that is not a point (a polygon, a line)
  is kept beside the reference's point, so that row has two geometries and nothing is compared. The tests
  (`test/hermes-gridref.test.js`) check the guide's worked examples (annex C to 0.0001", annex D's
  Helmert) and the OS's OSTN15 test points (`OSTN15-OSGM15-DevelopersPack.zip`) and its Northern
  Ireland Irish Grid ones, which come from OSTN15 and OSNI's transformation, not this Helmert: six
  GB points within 3.5 m, and TP31 (North Uist), 4.9 m, out of it, as the guide's 95% allows at the
  grid's edges (4 of its 40 points, at Scilly and the Western Isles, are 4.1 to 4.9 m out); the
  Northern Ireland points are within 0.44 m.
- **Reading options** (the page and the command line). The page has one `<fieldset id="reading">`
  after `#columns`, filled by `src/page/reading.js` (`renderReading`) in `words.js`'s `READING_WORDS`, shown
  only for TEI or a table of places, every control off: TEI's `listPlaces`, and a table of the keys'
  prefixes from the worker's `tei-keys` command (`teiKeyPrefixes`; its reply carries the page's
  `columnsAsked` id, as `columns` does, and a stale one is dropped), each with its suggested pattern
  filled in and unticked; a table's `sameId`. The worker's `ready` says whether the options for the
  editors' words may be shown (`reading.editorial`, `EDITORIAL_IRI !== null`, as it is); were it null,
  `headerPlaces` and `commentaryPlaces` would not be shown. `readingOptions()` adds only the options that
  are on to the run's `options` (`keyPatterns` as `{ prefix: pattern }`, `''` for keys with no
  prefix). No `title` attributes and no explanatory prose: hints await the shared tooltip module (a
  TODO in `app.js`), and the report says what each option does. The command line's `--list-places`,
  `--key-pattern [PREFIX=]PATTERN` (repeatable; a prefix has no `:`, `,` or `/`, so a pattern with an
  `=` of its own is read whole), `--header-places`, `--commentary-places` (both giving `plato:Editorial`) and `--same-id` are for `check` and `convert`. Each input is
  detected first when one is given, and a flag that applies to none of them, or `--same-id` for a
  table with no id column, is a usage error (exit 2). TEI options go only to TEI inputs and `sameId`
  only to tables; `--json` gives a TEI input's `keyPatterns`. `test/cli-reading.test.js` and the
  Reading options checks in `e2e/app_test.py` cover both.
- **Addresses** (`addresses.js`). `placeAddress(value)` returns `{ iri }`; `{ iri, from, rules }`
  when it rewrote the address by the rules below (`from` is what the source wrote); `{ iri, part }`
  for part of a Pleiades place's record, carried as given and reported (`address-pleiades-part`, a
  warning in all three readers); `{ iri, page: true }` for a page of a site that is not a gazetteer
  (Wikipedia, `goo.gl` and `maps.app.goo.gl` short links, Google Maps), carried as given and reported
  (`address-web-page`, a warning); or `{ lost, value }` for an address on Pleiades' or GeoNames' host
  that is not a place's record once the canonical rules have run (Pleiades: anything but
  `/places/<digits>` and its parts, such as `/places/` alone or a doubled
  `/places/http://pleiades.stoa.org/places/687966/`; GeoNames: no numeric id as the path's first
  step, such as `/maps/…`, `/search…`, `/advanced-search…`), refused in every reader as
  `address-not-a-place` (a loss), a WHG portal address below whg_id 12,345,678
  (`whg-portal-record`) or one on dev.whgazetteer.org (`whg-staging`). It applies the canonical rules
  (`canonicalAddress`) first, then that check (`notAPlace`), then WHG's; no address matches two, so
  the order cannot change a result. The check rewrites nothing, so it is not a rule of the table
  below and does not change its version. The Recogito, TEI and CSV/GeoJSON readers all pass every place address
  through it, and a rewritten address gets the note `addressNote` words: "Place address given as X
  (rule <name>, hermes-addresses 1)".
- **Loss kinds.** Each reader lists its kinds with their severity (`TEI_KINDS` in `tei.js`,
  `GENERIC_KINDS` in `columns.js`: `loss`, `warning` or `error`), and their words are in
  `src/engine/report.js`'s `LOSS_TEXT` under the same `tei-*` and `generic-*` names, with
  `address-pleiades-part` shared by all three readers that take place addresses. The tests
  require a text for every kind.
- **The pipeline hook** (`pipeline.js`, `sourceFor`, which `runChecked` and the preview share):
  `tei` goes to `teiSource`, `csv` and `geojson` to `genericSource`. TEI is attestation-centric, so it goes through the store like
  annotations; for a table of places `genericProfile` reads the mapping first to decide the profile,
  and so whether the store is needed, and its records are schema-checked like the tables'.

- **The preview** (`src/engine/hermes/preview.js`, `preview({ input, options, limit }, env)`):
  the first `limit` record and attestation events of a table of places, a TEI edition or W3C
  annotations (`PREVIEWED`; anything else is a `DataError` in `PREVIEW_WORDS.refused`'s words), read
  through `sourceFor`, so that they are exactly the first events a run's reader gives (the tests
  deep-equal them for a CSV, a GeoJSON, a TEI and an annotations fixture). Equality is with the
  reader's event stream, not with what a run writes: attestation-centric input is regrouped by
  place through the store at the end of a run, which the preview never reaches. It reads one
  record past the limit, to know whether there is more, then breaks out of the reader, whose
  generators close in turn; each lets go of its stream in a `finally` (`textChunks`, `lineChunks`,
  `jsonDocument`, `annotationItems` and the TEI reader's `chunks` cancel it, `csvRecords` and the
  TEI head buffer close the chunks they took by hand), which the tests check on a file that counts
  its streams, for each format made larger than a few 64 KB pieces. Each event is schema-checked as
  a run checks it; env is given only `resources` and `xlsx`, so it never calls `env.output` or
  opens a database. It returns `{ header, profile, items, report, complete, read, total, why }`:
  `report` as it stood at the last record shown (so the record read past the limit, and its losses,
  are not shown), `read` the reader's counts including that record, `total` only when the whole
  input was read (the input is never read to its end to count it; `previewLine` words the line
  "first N of M records" or "the first N records read; the rest not read", with "nothing checked or
  written"), and `why`, when partial, built from `PREVIEW_WORDS`: stopped, regrouped (attestation-
  centric), places made at the end (`sameId`), and, from the TEI reader's `watch` hook (the 4th
  argument of `teiSource`), the names still waiting for a `<place>` (`pending`) or held until the
  edition div is known (`held`) when reading stopped. The report then carries `preview-partial`, a
  warning, as the report has no notice severity. The worker's `preview` command (no database, the
  page's `id` in its reply), the page's button (shown for those formats, enabled once the columns
  are answered or the TEI keys looked for, cleared when the matching, sheet, reading options or base
  change; its result in `state.preview`), and `plato-tools preview [--limit N]` (records as JSON
  Lines to stdout, the rest to stderr, or one object with `--json`; exit 0, 1 with problems in what
  was read, 2 when none could be made) all call it.

#### Grouping similar spellings for lookup, and lookupName on events (Methodos #28, stage 1)

`src/engine/hermes/cluster.js` is OpenRefine-style key-collision clustering, written here with no
dependency. `clusterValues(values, { method })` takes any iterable of strings (a column's cells, a
level of containing regions once the 'within' role lands, a pasted list) and gives
`[{ key, members: [{ value, count }], suggested }]`: only keys shared by two or more distinct values,
members most frequent first (a tie: first met), `suggested` the first member, clusters by rows then
member count then key, so the output depends only on the values. `clusterCounter` is the same,
streamed (`add(value)`, `clusters()`, `distinct`): a Map of distinct values and their counts, which
is all that is held (100,000 values in well under a second, `test/hermes-cluster.test.js`). Blank
values are not counted, and a value whose key is empty (punctuation only) is not clustered.

| Method | Key |
|---|---|
| `fingerprint` (default) | OpenRefine's fingerprint keyer: trim, lower-case, NFKD with combining marks dropped and ß æ œ ø ł đ ð þ ı ŋ ħ spelt out, Unicode punctuation, symbols and control characters (not whitespace) removed, split on whitespace, words de-duplicated, sorted, joined with a space |
| `ngram-fingerprint` | OpenRefine's n-gram keyer, n = 2: as above with whitespace removed too, every 2-letter run, de-duplicated, sorted, joined with nothing; a value shorter than 2 is its own key |
| `phonetic` | Cologne phonetics (Postel 1969), written from the published rules (no code ported; the tools' own licence), on each word of the fingerprint, the codes kept whole (not cut to 4), de-duplicated and sorted; a digit is kept as itself, a word with no Latin letter is kept as it is. German rules: coarse for English (`Rotherhithe` = `Redruth` = 7272), finer than Soundex (`Bradford` and `Bradfield`, both B631 there, stay apart) |

Applying is never silent and never touches the source's spellings. The confirmed groups are
`{ "<column>": { method, groups: [{ chosen, members }] } }`, checked by `checkClusters` (a member in
two groups of one column, an empty `chosen`, an unknown method: a `DataError`), and given to a run
as `options.clusters`. `genericSource` (generic.js) applies them with `lookupSpellings(clusters)`:
for each row whose cell in a grouped column, trimmed as `cellText` trims it, is a member, the
row's attestation gets a note of its own line, `Grouped for lookup with: <the group's other
spellings> (spelling chosen: <chosen>)` (for a column other than the name, `The column "<c>"
grouped for lookup with: …`), and the event gets:

- **`lookupName` on events**: the chosen spelling, when the grouped column is the one mapped to
  `name`. It is on the event (`{ type: 'record' | 'attestation', value, n, lookupName,
  lookupValues }`), beside `value`, never in it: `value.label` and `value.attestations[].names` keep
  the source's spelling, and nothing is written for it but the note. A lookup that reads the
  reader's events (Krisis, Methodos's region levels) sends `ev.lookupName` where there is one, else the name it would have sent. A
  lookup that reads a saved PLATO file instead has the note, and the groups file:
  `lookupSpellings(clustersInFile(json)).apply(row, null, nameColumn)` gives the same answer for a row, and the
  members of each group map to its `chosen`. Krisis's code is unchanged; it does not yet read
  either.
- `lookupValues`: `{ "<column>": chosen }` for every grouped column of the row, the name's
  included: the per-level lookup value a 'within' level will use.

A group for a column the file lacks is a warning, `generic-clusters-unknown-column`, and nothing
else. Rows read with `sameId` carry it on each attestation, not on the place made at the end.

Saving: inside the mapping no key is safe, since any text can be a column's heading (a
`__clusters` column included). So the page's *Save matching* writes the mapping alone while no
group is ticked, as before, and otherwise the envelope `{ "columns": {mapping}, "clusters": {…} }`
(`matchingToSave`), which `savedColumns` already reads as options and `splitMatching` splits; a
mapping whose columns are called `columns` and `clusters` is still told apart (`isMatchingEnvelope`:
`columns` must be an object that is not a `{ field }`). `--clusters FILE` reads the envelope,
`{ clusters }` or the groups alone (`clustersInFile`); `--columns` given an envelope uses its mapping
and says on stderr that its groups need `--clusters`. `plato-tools cluster --column NAME [--method
M] [--sheet NAME] INPUT` streams the column (`columnValues` in generic.js) and prints `{ input,
column, method, values, distinct, clusters }`, applying nothing.

On the page, `src/hermes-spellings.js` (`spellingsPanel`) owns `#spellings`, below the Reading
options, for a table of places; `src/page/reading.js` only calls it (reset on a new file or sheet, the
columns when answered, `options()` into the run's and the preview's options, `confirmed()` into the
saved matching, `load()` from a loaded one, `problem()` into `readingProblem`). The worker's
`cluster` command answers `{ column, method, values, distinct, clusters }` for the page's `id`.
Groups are shown unticked; `confirmedGroups(column, method, shown)` keeps only ticked ones with a
spelling, and any tick or edit of a ticked spelling clears the preview. A group found again with
the same members keeps its tick and spelling. Its state is `window.__plato.spellings`.

#### Address rules, hermes-addresses 1 (2026-10-01)

| Rule | Written as | Carried as |
| --- | --- | --- |
| `pleiades-https` | `http://pleiades.stoa.org/places/<n>` | `https://pleiades.stoa.org/places/<n>` |
| `pleiades-slash` | `https://pleiades.stoa.org/places/<n>/` | `https://pleiades.stoa.org/places/<n>` |
| `geonames-page` | a GeoNames page: `http(s)://(www.)geonames.org/<n>`, with or without a closing `/` and a name (`/<n>/siracusa.html`) | `https://sws.geonames.org/<n>/` |
| `geonames-https` | `https://sws.geonames.org/<n>`, without its closing slash | `https://sws.geonames.org/<n>/` |
| `geonames-sws-https` | `http://sws.geonames.org/<n>`, with or without its closing slash | `https://sws.geonames.org/<n>/` |
| `wikidata-page` | `http(s)://(www.)wikidata.org/wiki/Q<n>` | `http://www.wikidata.org/entity/Q<n>` |
| `wikidata-https` | `https://www.wikidata.org/entity/Q<n>`, or `http(s)://wikidata.org/entity/Q<n>` (without `www.`) | `http://www.wikidata.org/entity/Q<n>` |
| `whg-record-id` | `place:<ns>:<id>` (with no `prefixDef` for `place`, in TEI) | `https://w3id.org/whg/id/place:<ns>:<id>` |
| `whg-entity-page` | `http(s)://(www.)whgazetteer.org/entity/place:<ns>:<id>[/api][/]` | `https://w3id.org/whg/id/place:<ns>:<id>` |

Both Pleiades rules can apply to one address (`http://…/places/<n>/`); its note names both. Each
gazetteer's canonical form is the one it gives as its place's address: Pleiades' https address, and
GeoNames' and Wikidata's RDF addresses (GeoNames' `https://sws.geonames.org/<n>/`, slash included;
Wikidata's `http://www.wikidata.org/entity/Q<n>`, http included). Anything else is carried as
written. A Pleiades address that names part of a place's record (`/places/<n>/<slug>`, a location or
a name; `/places/<n>/json`) or the place in Pleiades' own data (`/places/<n>#this`) is carried as
given and reported as `address-pleiades-part`, never rewritten to the place's address.

Any change to a rule, or a new one, is a new version: change `ADDRESS_RULES` and this heading
together (`test/hermes-addresses.test.js` fails when they differ, or when the table and the tests'
rules differ), since every note names the version. **The version check** will show attestations an
earlier version converted, and this one rewrites, as changed (their `about` and their notes differ),
and the version in the notes says why. Agora mints addresses only for attestations about places under the
dataset's own base address (an attestation about a Pleiades, GeoNames or Wikidata place is left
without one, `place-outside-base`), so releases already published are mostly untouched.

#### Preferred authorities, hermes-preferred 1 (2026-10-01)

A place given several addresses (a TEI `<place>`'s idnos or links, a ref's addresses, or a `#x`
ref's place's) is one place. After the address rules above, `preferredAddress` (`addresses.js`)
groups the addresses by authority (`authorityOf`: the rows below; any other address by its host,
without a leading `www.`). Two different addresses from one authority name two records of one
gazetteer: the place is ambiguous, refused and reported (`tei-listplace-ambiguous` for a listed
place, `tei-ref-ambiguous` for a ref, each listing the two). Otherwise the attestation is about the
address of the first authority in this order, and carries `identities`, one for each other address
(in the same order): `{ subject: <preferred>, object: <other>, identityType: "unspecified" }` (the
edition links them without saying how strongly; the relations bundled by an attestation share its
provenance, so the attestation's citation of the edition is theirs, and they carry no `source` of
their own). Its note names the addresses and this version, and each place is reported once
(`tei-several-ids`, a warning: carried, worth a look). A listed place's coordinates are compared
with the preferred address's host only.

| Order | Authority | Addresses |
| --- | --- | --- |
| 1 | `pleiades` | Pleiades: `pleiades.stoa.org` |
| 2 | `whg` | World Historical Gazetteer: `w3id.org/whg/…`, `whgazetteer.org` |
| 3 | `geonames` | GeoNames: `sws.geonames.org`, `(www.)geonames.org` |
| 4 | `tgn` | Getty TGN: `vocab.getty.edu/tgn/…` |
| 5 | `wikidata` | Wikidata: `(www.)wikidata.org` |
| 6 | `gnd` | GND: `d-nb.info/gnd/…` |
| 7 | `viaf` | VIAF: `(www.)viaf.org` |
| 8 | `pmb` | PMB (a project's own): `pmb.acdh.oeaw.ac.at` |

Gazetteers of places come first, then authority files, then a project's own; any other host comes
after them all, in alphabetical order of its host.

An address that is a web page rather than a gazetteer record (the ones `placeAddress` marks `page`
and the readers report as `address-web-page`: Wikipedia pages, `goo.gl` and `maps.app.goo.gl` short
links, `google.com/maps`) is never the preferred address nor the object of an identity relation. It
is left out of the grouping, still reported as `address-web-page`, and the attestation's note names
it as given but not used as an identifier (`pagesNote`). Only where a place's addresses are all web
pages does one count: a lone web page is carried as given, with its warning, as before; several are
ambiguous, refused and reported (`tei-listplace-ambiguous`, `tei-ref-ambiguous`, listing them). A change to the order, or a new authority, is a new version:
change `PREFERRED_RULES` and this heading together (`test/tei-ids-and-notes.test.js` fails when the
heading, the rows and `AUTHORITIES` differ), since every such note names the version and an earlier
conversion's attestation may be about a different address.

**Georeferencing** (`src/engine/georef/`, on branch `hermes-georef`, shared with Chora). Positions
on a map image to positions in the world and back, through a IIIF Georeference Annotation as
Allmaps makes them. `readGeoreference(annotation, { manifest, canvasId, index })`, `toWorld(g,
geometry, { space, … })` and `toPixels(g, geojson, { space, … })` are async; `space` (`'canvas'` or
`'image'`) is required. `matchesTarget`, `containsRegion`, `georefNote` and `georefCitation` are
synchronous. The Allmaps libraries are loaded by dynamic `import()` on first use, so a page that
never meets a georeference never downloads them (`test/georef-lazy.test.js` checks this in a fresh
process). Nothing in the module fetches: the caller supplies the annotation and the manifest. The
transformation is fitted in Web Mercator, as Allmaps renders it, and results are WGS 84; an
annotation with its own `resourceCrs` is refused. Where the inverse is undefined or several
positions fit, it is a `DataError`, never a wrong position. The annotation's transformation,
including a polynomial's order, is authoritative: Allmaps' renderer takes only the type and would
draw an order-2 or order-3 map at order 1, so Chora passes `allmapsTransformationName(g)` to
`setMapTransformationType`. Records carry the annotation's version and `modified` (which
`georefNote` states in a sentence of its own) and, for least-squares transformations, how far the
fit misses its own control points (`controlPointMisfitKm`, `controlPointMisfitMaxKm`; null for a
thin plate spline), stated in the note only with `{ misfit: true }`. `georefCitation(record, {
region, pad })` pads a region by `pad` canvas pixels, none by default. `metresPerPixel(g, px, { space, transformation })` (async) gives the ground scale at
a pixel as `{ x, y, mean }` metres per pixel of `space`, by a ±0.5 px symmetric difference through
the same transformation and canvas scaling as `toWorld`, and refuses as it does. The IIIF helpers
`normaliseId`, `manifestCanvases`, `partOfCanvases`, `labelText` and `parseImageRequest` are public,
re-exported from `iiif.js` by `index.js` (`test/georef-exports.test.js`). The fixtures, real Allmaps annotations
and IIIF manifests with reference values from Allmaps' own code, are described in
`test/fixtures/georef/README.md`.

#### Place names in a text, the engine's phase 2 (Issue #27; plan #34 item 12; branch `text-phase2`)

Stephen's decisions of 30 October 2026 for Places from a text, built in `src/engine/hermes/text/`; nothing on
the page uses them yet (no page, no CLI, `text.find` and `text.review` still declared `available: <reason>`).
- **`text.dataset`** (`dataset.js`, `datasetFrom(work, text, { base })`; Q1 A, Q2 A). `attestationsFrom` writes
  an attestation only for a name the reviewer also linked to a place ("evidence about nothing" otherwise),
  and stays as it was. A text's names arrive with no address, as a table's do, so every confirmed name is
  evidence that the text names a place called so and gets a place, for the standard tail (batched WHG
  lookup, review, Chora, publishing) to identify: one place for each spelling (NFC, case-sensitive), one
  attestation for each mention, citing `characters N to M`; a decision's `separate: true` gives that
  occurrence a place of its own; an address the reviewer pasted is what its attestation is about, not made
  a new place. Addresses are `<base>place/text-<16 hex>`, a hash of the text and the spelling (not of a
  position or a name alone); the base address is required. The output is an attestation-centric document
  (`newSpatialEntities` and the attestations on their own), or a `DataError` saying that nothing is
  confirmed. The operation `text.dataset` is declared in `operations.js`, not available until the page.
- **Offsets and the text as given** (`normalise.js`, `decode.js`; Q7 B). A model is sent the composed (NFC)
  text with line feeds, and what it finds is mapped back by segments (a character and its marks, a CR LF)
  to the characters of the text as given: an NFD or CRLF file keeps offsets true to itself, and the
  attestation's toponym is the file's form. A name that begins or ends inside a character that has no
  composed form is `text-mention-invalid`. If the segments do not put together to NFC of the whole, the
  chunk is one segment (`coarse`) and no inner span maps: wrong offsets are never recorded. NFKC is never
  used. A UTF-8 byte order mark is not a character and not counted (`text.bom` records it); UTF-16 and
  other encodings are refused in words, never decoded leniently.
- **Token estimates by script** (`prices.js`; Q8 A). `SCRIPT_RATIOS` (Latin 3.5 characters to a token, as
  before; Greek, polytonic Greek, Cyrillic, Arabic, Chinese/Japanese/Korean, other) are guesses rounded towards
  too many tokens, each labelled `estimate: true`; **none is measured**, and they belong to a tokenizer. A mixed
  text is counted run by run. `calibrate(chunks, { chunk, usage })` replaces them with the first part's real
  count and says whether the corrected run crosses the second confirmation where the first estimate did not.
  A provider's count endpoint is never used.
- **A reviewer adds a name the model missed** (`addMention`, Q9 A): a result of provider `reviewer`, one name,
  the reviewer's name in it, no usage; `suggestions()` marks it `added` and always lists it; its attestation's
  note says it was added by the contributor and not suggested by a model; `reviewProgress` counts `added`.
- **The text is kept in the work file** (`text.content`, checked against `text.sha256`; `source.rights`, the
  text's rights statement). A copy for sharing (`withoutText`) leaves it out and carries, in `context`, the 60
  code points either side of each name, quoted, with the rights statement (or a plain saying that none was
  given). A project never holds a work file with the text: `writeProject` and `fitProject` (WHG) move a
  `work.hermes-text` file to `left` (`left-out`) and refuse a review that has the text in it. **Decided here, not by Stephen:** a work file of a text is therefore not in a project at all until the
  page's branch gives it a role carrying the copy for sharing (a project minor, which also reaches WHG's Workbench).
- Tests: `test/hermes-text-normalise.test.js`, `-tokens`, `-work`, `-dataset`, `-project`
  (`test/hermes-text-helpers.js` is their scripted provider).

## Addresses given twice, and values that cannot be true

`RecordCheck` (`src/engine/impossible.js`) looks at each record as it is read, in every check and
conversion, for what the JSON Schema cannot say. Its words are in `CHECK_TEXT` (`report.js`).

- **An address given to two things** is an error: two attestations with one `@id`
  (`duplicate-attestation-id`), or two places (`duplicate-place-id`; Stephen, 22 December 2026), as it is in the
  tables. A conversion still writes its output and reports the error. RDF makes one node of them, so it is looked for
  while the records are apart; in RDF input they are merged already, and nothing can be said. One
  address for a place and an attestation is not judged. The spreadsheet tables' own check says of a
  repeated `place_id`. Publishing (`src/engine/agora/index.js`) is stopped by either only in a draft: a published
  dataset's addresses cannot change, so there it is a warning. A place given twice that the site has a page for it
  says in its own words (`duplicate-place`), an error in a draft, not said twice (`ctx.repeatsSaid`). The check in
  the workflows that publish such a dataset again warns too (`repeatsAt` in `methodos/operations.js`, `run()`'s
  `options.repeats`): in *Publish a dataset* where the dataset says it is published; in *Release a new version*
  whatever it says, a new version being a draft until it is revised, and in that workflow's writing out. The Check
  tool and the `check` command say error. A revision (`revise.js`) lets
  through only the repeats the previous release had: a place in more records than it was published in, or a new one in two, is
  refused (`place-repeated-anew`), by a reading of the new version made first, which counts the records in the working
  database. The records of a repeated place are then taken together, each written back with its own attestations (a tombstone's
  too), so that none is taken for deleted. Each record is digested by itself, and an address it uses twice by each use, since
  one address is one node in RDF; a record keeps as many copies of an attestation as were published in one. Two attestations
  published under one address stay exactly as they were, or the revision is refused (`shared-address-changed`): which of
  them is withdrawn could not be said. What takes a
  dataset further does not answer for its faults: Krisis's Finish, a revision and the version check say once that
  it has problems of its own, and Chora's save (`save.js`), whose drawings go to the first of the two, makes this
  one a warning, or its file would be refused by the locating of places and by the workflow's step.
- **The rest are warnings**: a date no calendar has (29 February is allowed in a Julian leap year up
  to 1923, though PLATO's days are Gregorian, since a file's calendar cannot be told: see Dates are strict ISO 8601, above), a start after its end (1300 is not after
  1300-05-01) or bounds out of order (only a start's latest and an end's earliest may cross), a position off the earth, one that would be on it the other way round, a `reprPoint`
  far from its shape that would be in it the other way round, a ring not closed, a place matched with
  itself or `ContainedIn` itself, and one source's address with two titles (not in LPF, whose
  citation labels name the page too). Two numbers swapped that
  are both still on the earth, with no shape to compare, cannot be told. WKT is judged only where it is in
  longitude and latitude: not under a `sourceCrs` other than CRS84, EPSG:4326 being written both ways round. `test/impossible.test.js` has each beside what must pass in silence.

## The version check

What it reports, and why, is in the guide:
[Comparing two versions](https://plato.pelagios.org/guide/tools.html#comparing-two-versions).
`src/engine/compare.js` holds it.

- **Each version is read by `run()`** with `options.sink`, so every input reaches the check as
  place-centric records, whatever format it came in. Each record goes through `Json2Rdf`, and each
  attestation's statements are written out with every node that has no IRI in place and every
  node that has one by its IRI, sorted, so that blank node labels, key order and form never
  matter.
- **Only digests are kept**: 128 bits of SHA-256 per attestation and per statement about a named
  thing, in a SQLite ledger (`src/lib/sha256.js`, synchronous because the pipeline's sink is). The
  digest encodes into one buffer it keeps, reuses its message schedule and keeps its state in locals:
  on 200,000 lines of DEEP's N-Triples (98 characters on average) it takes 1.86 µs a line where it
  took 9.45, and 18.0 µs where it took 41.0 at 2,000 characters (Node 24, the median of seven
  processes, 12 October 2026). It takes only a string, and says so: the browser's encoder would make
  a string of anything else. `test/sha256.test.js` holds it to Node's digests at every block boundary,
  beyond ASCII, and after a longer text, whose bytes a padding not zeroed would keep.
- **A licence changed** between the two versions, given or taken away, is a warning
  (`licence-changed`), where the earlier is published, and not for another spelling of the same address
  (http, a last slash): the one change to a dataset's description of itself that changes what a reader
  may do with it.
- **Years BCE a year out.** A file written while PLATO's years were historical (`-0500` for 500 BCE; see Dates
  are strict ISO 8601, above, for which files those are) reads each year BCE one too early. It may be either
  version, in any format, so every version is also digested with its years BCE a year later (`aYearLater` in
  `lib/years.js`: `-0500` to `-0499`, `-0001` to `0000`; the ledger's table `m`), and what the other version says
  exactly so is reported as `years-one-out`, a warning beside the changes it accounts for, naming the version
  with the earlier years. The message says what to do: in a copy of that file, add one to each year BCE.
  `revise.js` looks for the same, place by place, before it replaces anything, and refuses
  (`years-one-out`, an error): otherwise every date BCE in the release would be superseded. It looks in
  every record of a place given twice, and takes the attestations of one address together as well as each
  alone, since in RDF they are one node. **A date really corrected by exactly one year, before the common era,
  cannot be told from this**: the version check warns of it too (and still reports the change), and a revision
  refuses it. Until 29 December 2026 only RDF and LPF were suspected, and the same difference between two JSON
  files was taken as a correction; that way out is gone, because JSON is now the likeliest file to be a year
  out. A correction by more than a year, or in the common era, is taken as before.
- **Facets by address.** A named node that an earlier attestation points to by `attests_*` (other
  than `attests_about`) or `has_citation` is part of what it says (PLATO's `plato:Gazetteer`), so a
  lost statement about it is a breach, and an added one a warning. A facet no longer described that
  no later attestation points to went with the attestations that did, whose deletion is reported
  already, so it is not reported again (DEEP's names have addresses, and a deleted attestation
  would otherwise count twice). Any other named node (a place, a
  source) may be corrected: a lost statement is a warning, an added one nothing.
- **A published release with no addresses at all** is refused rather than compared
  (`earlier-unaddressed-release`, Stephen, 17 October 2026: it is the working copy before minting, and
  nothing in a later version can retract or replace what it holds); one with some attestations
  unaddressed is compared by what they say and warned of (`earlier-unidentified`).
- **An address used twice** in the later version, once unchanged and once saying something else,
  is one node in RDF, so it is a changed attestation. **An address lost**, where the later version
  says the same without it or under another, is a breach of its own (`attestation-readdressed`),
  since its remedy is the address, not the content.
- **A stand-in label is not compared.** Reading RDF or attestation-centric JSON, the pipeline gives
  a place with no label its address as a label; that statement is not the data's, so the check
  leaves it out, or every such place would read as relabelled. (A table of places' rows about an
  address label their place by the name they agree on, which is the data's, and is compared.)
- **What changed.** When anything changed, both versions are read a second time, keeping the
  statements of the first five changed things of each kind only (as many as the report shows), and
  each example is given the statements one version makes and the other does not.
- **The queries** (`QUERIES`) each look up, for every row of one version, its counterpart in the
  other, so every inner lookup must go by an index on more than the version. SQLite once chose the
  wrong index and the comparison became quadratic; the queries now say `INDEXED BY`, and a test
  reads SQLite's plan for each.
- **Candidate sets** (PLATO 05cf78a). Two copies of one candidate set (the same `@id`) are compared
  candidate by candidate, as attestations are: a candidate is a node with `plato:candidate_source`,
  kind 2 in the ledger. A published candidate set is frozen as a whole (the candidate set
  specification, 13.4): its address is minted from a hash of its candidates' texts (13.5), and new
  suggestions go in a new set, which leaves out those already published. So a candidate removed or
  changed in any field (its places, score, software, settings, time or status) is an error, named by
  its address with what changed (`candidate-removed`, `candidate-changed`, `candidate-readdressed`),
  whatever became of it: that is read from the attestations that answer it, never from its status. A
  candidate added is an error too (`candidate-added`, named by its address, saying that new
  suggestions belong in a new candidate set); one given a new address is readdressed, not added as
  well. The counts say `counts.of` is `'candidates'`. A set has no `status`; it binds from issue. A
  changed `issued` or `candidatesFor` is an error (`candidate-set-issued-changed`,
  `candidate-set-for-changed`). A corrected title, description, creator or licence is reported and
  allowed, as 13.4 says (`candidate-set-described-changed`, a warning naming the fields), since a
  description may be corrected as an Authority's may. A dataset against a candidate set (`different-kinds`), and two sets under
  different addresses (`different-candidate-set`: a later run is a new set, not a version, and the refusal points to
  `plato-tools check --candidates <earlier> <later>` for Elenchos's `already-published`), are
  refused in words and marked incomplete. On the dataset side, `promotedFrom` is part of what an
  attestation says (its identity relation is written out in it, or, with an address, is a facet of
  it), so changing, adding or removing one is a breach already. A dataset's `candidateSets` is the
  reverse of `plato:candidates_for`, a statement of the set's naming the version's own address, so it
  is left out of the comparison of named things (it would change with every version), and the two
  headers' lists are compared instead: a set gone from the list is a warning
  (`candidate-set-unlisted`), as a place no longer described is, since the list is the dataset's
  description of itself, not an attestation; a set added is reported and allowed, as 13.4 says
  (`candidate-set-listed`, a warning, as a corrected description is). `test/compare-candidates.test.js`
  has a failing case and a control for each.
- **Answered both ways** (`answered-both-ways`, `answeredBothWays()`; the candidate set specification,
  2.3). Until October 2026 the check only said, in the words of `attestation-changed`, how a correction
  should be made; nothing checked that a changed answer withdrew the one it changed, and Krisis finishing
  twice wrote "yes" beside "no". Now each version's answers (attestations bundling identity relations
  that say who made them: their address, yes or no, the contributor, by ORCID, else address, else name,
  and each pair of places) are kept in memory, the only thing the check keeps there besides the
  withdrawals, and resolved against the version's withdrawals as the current state is: a pair one
  contributor answers both ways in the later version, and did not in the earlier, is a breach (an error
  against a published version, a warning against a draft), named `<contributor>: <place> and <place>`.
  Two contributors may disagree (not reported), and a version already both ways is not this one's
  doing. Only an exact match counts against a denial (a negated exactMatch, the one form PLATO gives a
  denial): "not the same" beside "closely matches" is coherent (the Fable review of 12 October 2026). It
  cannot see a match replaced by another left unwithdrawn (A then B), which PLATO does not forbid (a
  place may be the same as two records); Krisis's own count (above) covers that for its output.
  `test/krisis-withdraw.test.js` finds it, and passes the same with the retraction.
- **At scale**: DEEP's export against itself, 1.4 million attestations a side, took under six
  minutes on the command line, 520 MB of memory and a working database of 860 MB.
  `e2e/compare_scale.mjs` deletes, changes and adds one attestation in a hundred of a published
  export and requires exactly those counts back: on DEEP, 14,144 deleted, 14,143 changed and 14,143
  added were all found, with nothing else but a warning for each of the 32 sources only the deleted
  attestations cited, in under ten minutes (the second reading included) and 490 MB of memory.

## Releasing a new version (Mneme)

The version check (above) says, in words, what a new version of a published dataset must withdraw
instead of deleting or changing; `src/engine/revise.js` writes those withdrawals (plan #34, item 10;
Issue #23; Stephen's decisions of 17 October 2026, all eight the design's recommendations). It is
Mneme's second act: `revise({ earlier, later, options }, env)` takes the previous release (`earlier`,
the copy with addresses that the site was made from, `<name>-with-ids.jsonl`) and the new version
(`later`, edited freely since, in any format the tools read), and writes `<name>-revised.json`,
place-centric PLATO JSON, which keeps the append-only rule against the previous release. On the
page it is Mneme's "Revise against the earlier version…" (the new version chosen in step 1, the
previous release asked for); on the command line `plato-tools revise NEW --previous PUBLISHED
--reviewer NAME [--release NAME] [--base B] [--date D] [--out DIR]`; in Methodos the recipe "Release
a new version" (below).

- **The rules, per attestation of the new version**, set against the previous release's attestations
  of the same place (by address, and by the digest of what each says: `digestsOf`, the same digest
  minting inherits by and the version check compares by, so "unchanged" means the same thing in all
  three): one with its address and the same digest is **kept**; one without an address whose digest
  matches an untaken attestation of the place is **inherited** (the tables case, minted afresh each
  release: twins in file order, as minting's rule 2); one with its address and another digest is
  **changed**: the old form is put back as it was and the new form written beside it with `meta`
  `plato:Supersedes` pointing at it (D1); one whose digest matches under another address, or with
  none, is **readdressed**: the address is given back; anything else is **added**, under an address of
  its own and with a `created` of this revision if it has none (`created-stamped`). An attestation of
  the previous release met by none of these is **removed**: put back as it was, and retracted by an
  attestation of its own (`meta` `plato:Retracts`, the reviewer as contributor, dated, with a note),
  unless the release had withdrawn it already (`already-withdrawn`: put back only) or the new version
  withdraws it by hand (`withdrawn-by-you`: the user's withdrawal stands). A place of the previous
  release with no record in the new version is a **tombstone** (D3): the record as it was, every
  attestation that claims something retracted, its description kept, so that its address keeps
  resolving. An address used twice in the new version (`address-twice`): the one saying what was
  published under it keeps it and the other replaces it; neither, the first replaces it and the second
  is added. An address the previous release gave an attestation of another place is refused
  (`address-moved`): an address is never moved.
- **Pairing in the tables case** (D2): only where the new version has no addresses at all for the
  place (the tables, minted afresh each release; a version that carries addresses says what it deleted
  and what it added, and nothing is guessed there), and the place has exactly one attestation removed
  and exactly one added of the same kind (the same facets present: names, geometries, timespans,
  types, properties, relations, identities) citing the same sources, the added one supersedes the
  removed one (`paired`, each named; an added attestation with a meta of its own, such as Contradicts, is not
  paired: an attestation's meta is one object, and Supersedes would overwrite it). Anything else is retracted, and added. A row the previous
  release had withdrawn is never inherited by a row put back with the same content (the Fable review
  of 17 October 2026): the dead twin is put back as it was, and the row is a new attestation under an
  address of its own, told from the twin by Agora's counter.
- **The chain** (D1; `resolveWithdrawn` in `src/formats/shared.js`, PLATO 5e7901c): a withdrawal takes
  effect only while the withdrawing attestation holds, so A superseded by B, then B superseded by C in
  the next release, would leave A current again (`test/withdrawal.test.js` shows it). When an
  attestation withdrawn here is itself a superseder, its target is retracted too, down the chain
  (`chain-closed`, each named), unless something that still holds withdraws it (the new form of a
  changed superseder keeps the `meta` it was copied with, since an attestation's `meta` is one object,
  and so still replaces the same target: then the old form is retracted beside it and nothing more is
  needed; the version check then counts that change as one retracted and one added, not one
  superseded, since the new form points at the original target, not at the form it replaces). A chain
  that crosses places is closed under the other place when it is written; one whose other place was
  written already is refused (`cannot-close-chain`), a limit said in words. A retraction the new
  version deleted or changed is put back and left holding (`withdrawal-kept`): a withdrawal is never
  undone by deleting it; PLATO's way is to retract the retraction, which the new version may do by hand:
  the read-back then finds the target current again with every withdrawal of it withdrawn by something
  the new version adds, and says `restored` (named) rather than `revived`. A deletion whose only
  withdrawal by hand no longer holds (a retraction itself retracted) is a deletion, and is retracted.
- **Addresses**: every attestation written under the base address gets one by `mintAddress` (Agora's
  rule, as Krisis's answers do): the place's digests all known first, new forms minted before the
  retractions (each holds its target). Agora's minting of the output against the previous release then
  keeps every address (`test/revise.test.js` mints it and finds nothing minted afresh). A place
  outside the base cannot have a retraction minted: refused (`cannot-withdraw-outside-base`).
- **The header** (D5): `status` published (`later-not-published` says so when the new version said
  otherwise); with a release name, `@id` `<base>release/<name>`, `version`, `previousVersion` (the
  previous release's `@id`) and `isVersionOf` (the base), said as `release-written`, and the user told
  to put them in the dataset; a base given for the run becomes `uriSpace` (`base-written`, as minting);
  the two versions' `candidateSets` merged. Without a release name the header stays the new version's,
  and one that still names the previous release (its `@id` or its `version`: the `-with-ids` copy
  edited, its header untouched) is refused as the same release name is (`same-release-header`). The
  base is the one given, else the header's `uriSpace`,
  else its `isVersionOf` (a release's own `@id` is `<base>release/<name>`, whose folder is not the base:
  DEEP's shape), else the folder of its `@id` (`baseOf`). The same release name as the previous
  release's `version` is refused (`same-release`); two versions under different bases are refused
  (`base-differs`, the two named) rather than every place written as dropped and new; no base at all
  is refused (`no-base`).
- **Who signs** (D6; Stephen, 17 October 2026; PLATO ee84f9d, which defines `plato:Retracts` at the
  Gazetteer's level): a Gazetteer retracts the attestations it made, and a maintainer signs for it,
  recorded as the retraction's contributor; it is not a claim about the person who first wrote the
  attestation (disputing another Gazetteer's attestation is `plato:Contradicts`, not this). Here the
  maintainer is the reviewer (the name and ORCID the page remembers under Krisis's review, or
  `--reviewer`), whoever made the attestation withdrawn, and the retractions' notes say so. The
  release report names the maintainer. Without one, nothing is written (`no-reviewer`).
- **Every attestation of a release carries an address** (Stephen, 17 October 2026): the revision gives
  one to everything it writes under the base, and refuses to write a release with any attestation it
  cannot address (`attestations-unaddressed`, `cannot-withdraw-outside-base`: a place outside the
  base). The version check refuses, in plain words, a published release none of whose attestations has
  an address (`earlier-unaddressed-release`: the working copy before minting, not the release; the
  copy to give is named); a published version with some unaddressed is still compared and warned of
  (`earlier-unidentified`), as before, since Krisis's answers and Chora's drawings are added to such
  datasets, and `test/compare.test.js` holds both beside each other.
- **The release report** (Stephen, 17 October 2026): beside the dataset, `<stem>.release.json`, a small
  machine-readable account for a cross-check (the report in words stays): `format`
  `plato-tools-release` 1; the revised file and its SHA-256; the previous release's `@id` and
  `version`; the release's `@id`, `version`, `previousVersion` and `isVersionOf`; the maintainer and the
  date; the counts by category (`unchanged`, `new`, `superseded`, `retracted`, `tombstones`,
  `chainsClosed`, with the places and attestations counted); the address of every chain closed and
  every tombstone; and the version check's counts. Written only once the checks have passed, as the
  dataset is; the command line writes it too (`<stem>.release.json`, beside `<stem>-revised.json`); in
  Methodos it stays beside the dataset, which alone is the step's result (the adapter and the page
  leave it out of the hand-off).
- **A changed attestation with a meta of its own** (R1, review of 30 October 2026): the new form is written as it
  is and the old form is retracted beside it (`meta-kept`), where a meta-less one is written with Supersedes.
- **Refused in words, nothing written**: no reviewer (`no-reviewer`), or one named by an address with @ in it
  (`bad-reviewer`: `checkReviewer` refuses it everywhere, since a name is written into every retraction and the
  release report); a release name an address cannot hold (`bad-release`, Agora's `releaseProblem`); a previous release whose
  attestations have no addresses (`previous-unaddressed`, naming the `-with-ids.jsonl` copy to give); a facet with an address of its own changed or no longer
  described (`facet-changed`, D4, version 1: the attestation pointing to it was kept as it was, so the
  version check of the output finds the facet changed, and the words say to put it back and record the
  correction under a new address in a superseding attestation; refused against a draft previous release too, whatever the
  version check's severity there, since what is written is a published release); an answer changed without withdrawing
  the earlier one (`answered-both-ways`, passed through as the error it is: a changed decision is
  Krisis's to withdraw).
- **Checked before it is handed on**, as Krisis's finishing checks its output: the whole output is
  held as Blob parts (`teeing`) until it has been read back for its withdrawals and addresses (nothing
  the previous release withdrew current again, `revived`, unless restored by hand; every withdrawal
  planned present, `not-all-withdrawn`; exactly the attestations counted, `not-all-added`; every
  attestation with an address, `not-all-addressed`) and then compared with the previous release by
  the version check itself: nothing missing or changed (`not-append-only`), and its counts of what is
  retracted, replaced and added the revision's own. A failure there is a fault in the tools, and the
  page and the command line keep nothing. The tests break the writer on purpose (`options.tamper`, for
  the tests only: a retraction dropped, a tombstone's attestation lost or altered, the chain retraction
  dropped) and each is caught.
- **At any size**: the previous release goes into a working database (each record's JSON, to put it
  back; each attestation's address and digest), read once; the new version's header is read first by a
  reading stopped as soon as it has it (the writer's output is batched, so the base could not be read
  off it before the first place), then the new version is read once by `run()` convert to PLATO JSON
  with `options.augment` revising each place as it streams and `options.extraRecords` (now also a
  function, called once every record has been read) adding the tombstones; then the output is read
  back twice (its withdrawals; the version check, which reads both versions, and once more for the
  examples when something is reported). Memory holds the places streamed (their addresses), the
  withdrawals and the counts. Measured on DEEP: see "Limits".
- **In Methodos**: the operation `revise` (Mneme; `takes` `later` and `earlier`, `gives` `dataset`),
  the adapter over `revise()` (the reviewer from the host, `host.reviewer`, the page's remembered name,
  unless the step's options name one), and the recipe `release-a-new-version` (version 1): check the
  new version; revise; check again; compare with the previous release; write out; and, under
  `will-publish`, Publish a dataset's four steps with `previous` given to minting and the report. The
  previous release is a late file (`previous`, chosen at the revise step, D7): on the page,
  `began({ op: 'revise', files, earlier })` records it from the run's `earlier` slot, as the match's
  other dataset is recorded, and the tracker names it from the start ("…chosen at the step …, with
  Mneme's “Revise against the earlier version…”"). The steps that take it again are checked against
  it by the same slot: the version check's run hands its `earlier`, and a publishing run the
  "Previous release" chosen under Options (`previous`), so a compare against another file, or a
  minting without the previous release, is not counted as the step, and said so. The interview's route: a dataset in a PLATO format
  and "A new version of a published dataset, checked" (`have: 'plato', want: 'version'`), once a dead
  end, asking publishing and, when publishing, the base address, optional; a table wanting a new
  version is sent to bring it into PLATO first. No other recipe changed, so no version was raised and a
  workflow saved under any of them resumes as it was.
- **Tests**: `test/revise.test.js` (one case per rule and per edge, each failing case beside its
  control; the tables case through a CSV read under a base and minted; the chain, both ways; the
  writer broken on purpose), `test/methodos-release.test.js` (the recipe, the route, the late file, the
  Antonine example minted as a release and edited three ways, walked to the w3id rules in Node),
  `test/revise-cli.test.js`, the chain case in `test/withdrawal.test.js`, and
  `release_workflow_checks` in `e2e/app_test.py` (the interview to the download, with the unrevised
  version shown breaking the rule where the revised one keeps it). `e2e/revise_scale.mjs` plants one
  edit in a hundred of DEEP's export and requires exactly those counts back.
- **Not in version 1**, by design: repairing a changed facet with an address of its own (refused in
  words; a follow-up issue); a withdrawal written under a place other than its target's; a changed
  decision about a match (Krisis's Finish withdraws it); merging two places (an identity relation).
  The rules of the revision (Supersedes for a change, Retracts for a deletion, tombstones, the chain
  closed) are to be agreed with WHG for its revised-upload diff (D8; place#308), handled elsewhere.

## Publishing (Agora)

What each part reports, and the order to take them in, is in the guide:
[Publishing your dataset](https://plato.pelagios.org/guide/tools.html#publishing-your-dataset).
`src/engine/agora/` holds it: `index.js` runs one part, reading the dataset through `run()` as the
version check does, and each part is a module of its own, with its wording in its own `TEXT`.

- **The four parts.** `report` (`fair.js`) grades the dataset's description against FAIR and writes
  the deposit files (`.zenodo.json`, `CITATION.cff`, DataCite 4.7 JSON, which agree with each
  other); `mint` (`mint.js`) writes a copy in which every attestation has an address,
  `<place>#a-<hash>` from the digest the version check uses, inherited from a previous release
  where it has one and never changed once given (the address itself is made by `mintAddress`, which
  Krisis uses too for the answers it writes, and Agora keeps the addresses Krisis gives); `site` (`site.js`, `site/`) writes a page and a
  JSON-LD document for every place and source, for GitHub Pages, with the workflow that builds it;
  `w3id` (`w3id.js`, `w3id/`) writes the `.htaccess` for a w3id.org namespace and the addresses to
  test it with. A part that writes something to publish writes nothing from a dataset the check
  finds problems in; the report writes no deposit files while it finds errors of its own either.
- **One address scheme.** `address.js` is the only place that says where things live: the address
  of a place, a source, an attestation, a release and a download, and the file the site holds for
  each. The report, minting, the site and the rules all ask it, so the data, the files and the
  redirects cannot drift apart. Change an address there or nowhere.
- **Folder or zip.** `tree.js` writes a set of files as a folder on the command line and as one
  zip, streamed into a single output, in the browser, which cannot write a folder without asking
  for each file. A part asks for a tree and does not know which it has.
- **Which tools made the site.** The site's workflow runs the same commit of PLATO tools that made
  the site locally. `src/node/build-info.js` finds it: from git in a clone of the tools, else from
  the lockfile of the project they are installed in (npx's cache is one), else from
  `src/build-info.json`, which `scripts/build-info.mjs` writes before the page is built.
- **The site's size** is estimated while the dataset is checked, from each record's size and
  factors measured on PLATO's examples (`FACTORS` in `site.js`; `test/agora-site.test.js` fails if
  the estimate ever falls short of what is written), against GitHub Pages' 1 GB. Over it, the page
  refuses, and the command line writes the site with a warning. DEEP cannot fit whole. A subset of
  the places (`options.only`) keeps a site within it: a text file of place keys, one to a line,
  given as `--only FILE` or as *Only these places* on the page, and read the same way by both
  (lines trimmed, blank ones skipped) in `bin/plato-tools.mjs` and `src/page/run.js`.
- **Licences that travel with a contribution** (Issue #24, WHG place#158). The report reads each
  attestation's licence, which is that of a source it cites (`licence` on a source in `sources`, or on
  a citation's source; not a source it was `derivedFrom`, whose licence is the original's, and not a
  citation `cito:citesForInformation`, which copied nothing), against the dataset's own, and warns of
  each that may not sit under it, counted, with up to five examples (`<attestation>: <SPDX id>, <source
  title>`): `licence-nc` (non-commercial only, in a dataset that allows commercial use), `licence-nd`
  (no adaptations), `licence-sa` (share-alike, in a dataset under another licence or an earlier version),
  `licence-attribution` (credit asked, in a public-domain dataset), and `licence-unknown` (a licence the
  table does not know, or a geometry cited as evidence from a dataset with no licence given, which is
  what Chora's adoption writes when WHG names none). A rights statement (rightsstatements.org, such as
  In Copyright) is not a licence and not an unknown one: it is `rights-statement`, whose words say the
  holder's permission may be needed and do not ask for an SPDX address. With the dataset's own licence
  given but not known here, one `licences-not-compared`; with none at all, nothing more than `no-licence`
  (or, once published, the PLATO check), and the summary says "the dataset has no licence yet, so none
  was compared". An attestation without an `@id` is named by its place (`<place>, an attestation without
  an address`), and in an attestation-centric dataset by what it is `about`. Each says what to do
  (relicense, remove those attestations, or ask the source) and that it reads the licences' terms and
  is not legal advice; all are warnings, since only the user knows whether an attestation copied from
  its source or only cites it for a fact. `counts.licences` is `{ licensed, flagged }`, and a line of the
  summary says the same. The table (`licence.js`) is small and over SPDX ids, and is the ONE table: the
  FAIR check's "licence recognised" and the deposit files (`recogniseLicence` in `fair.js`) are derived
  from it, with the same address normaliser (`licenceKey`: scheme, `www.`, a closing `/`, `legalcode`,
  `deed.<locale>` with `_` or `-`, as in `deed.pt_BR`). `.zenodo.json` names each by Zenodo's id, the
  SPDX id in lower case, every one checked against Zenodo's vocabulary (`/api/vocabularies/licenses/<id>`)
  on 12 October 2026 and pinned by a test; Zenodo has no entry for the Public Domain Mark (`cc-pdm-1.0` is
  404), so it is given as `other-pd`, "Other (Public Domain)", which is what the Mark states. With one table, one report has one meaning of "a licence these
  tools know". `licenceTerms` reads an address (spdx.org; Creative Commons 2.0 to 4.0, CC0 and the Public
  Domain Mark; Open Data Commons ODbL, ODC-By and PDDL, with or without `1-0`; the Open Government
  Licence v3.0 at the National Archives) or a bare id into the four terms that decide it (BY, NC, ND, SA
  with its family and version, or public domain). A Creative Commons port to one country (`by/3.0/de`) is
  compared as the licence it ports (`port: 'de'`), but has an SPDX id of its own the table does not
  hold, so the deposit files do not name it and `licence-unrecognised` says why. `licenceReasons(contained,
  dataset)` gives the reasons; under the same licence only ND is one (a copy under the same ND licence may
  still have been changed). A licence not in the table is unknown, never guessed. Chora's traced maps write
  their licence on the map's citation, so a geometry traced from a CC BY-NC-SA 3.0 map is flagged (NC and
  SA) in a CC BY dataset; the test traces one with Chora's own `traceFor` and `tracedParts`.
  `test/agora-licence.test.js` adopts with Chora's own engine from WHG fixtures, and holds
  `test/fixtures/agora/licences.json`, which the browser checks report on, to what Chora makes today. It
  also reports on every place- and attestation-centric example of PLATO at the pin and fails if any is
  flagged, so "PLATO's examples raise none of these warnings" is held, not only measured once.
- **A draft is public once uploaded** (Issue #26, WHG place#310). The report and the site say so, for
  any dataset whose status is not `published` (`draft-is-public` in `index.js`, the last line of the
  summary): anyone with the address can read the pages and download the data, `noindex` and the banner
  notwithstanding, and GitHub Pages serves a site from a private repository to everyone too (only an
  Enterprise organisation can restrict it). WHG has no statement yet of what it keeps from a
  reconciliation query; link it there when it does.
- **The w3id rules in Apache.** `test/agora-w3id.test.js` serves the folder with Apache's own
  `httpd:2.4` image in Docker and asks for every row of `tests.tsv`, as curl would, then shows a
  copy without the `text/html` rule failing. It is skipped, visibly, when Docker or the image is
  not there (a test does not download 60 MB): `docker pull httpd:2.4` to run it.

Traps found on the way:

- **CI must never mint.** Addresses minted in the site's workflow would be minted afresh on every
  push, and an address that changes is none. The user mints once and commits the copy with ids; the
  site refuses a dataset whose attestations have no addresses, and never makes them itself.
- **Duplicate places.** Two records whose addresses are the same, or differ only after `#` (which a
  server never sees), would write the same files; only the first gets them, and the rest is a
  `duplicate-place` problem, not a page silently overwritten.
- **The browser checks' port.** Another session's preview server on the port `e2e/app_test.py`
  uses would be tested instead of this build, and pass. Set `E2E_PORT` to a free port (`ss -ltn`);
  the run stops if the port is taken. The preview server is started in a session of its own and
  stopped as a group: stopping `npx` alone left `vite` holding the port.

## Match review

Krisis suggests places of one dataset (the subjects) that may be the same as places of another (the
others), and records the reviewer's judgements as PLATO attestations. `src/engine/krisis/` holds it;
`README-api.md` there lists what the page calls. Matching two local files sends nothing anywhere.

- **Each dataset is read by `run()`** with `options.sink`, as the version check reads, so every input
  format is matched alike (the tests match the same places as JSON, Linked Places Format and
  spreadsheet tables). Of each place only its address, label, names (label, every toponym and
  romanised form, from attestations that are not denials), one point (from attestations that are
  neither denials nor withdrawn: PLATO's judgements example retracts a bad import that put
  Littleworth at 0°, 0°, and that point is not Littleworth's; withdrawals are resolved over the whole
  dataset, so a retraction that is itself retracted elsewhere restores the point), country codes and types, and
  the identity relations either dataset states are kept, in memory. A place without an `@id` cannot
  be matched, and is reported as a problem.
- **Scoring** (`names.js`, algorithm `krisis-names 7`). Names are normalised: NFKD, combining marks
  removed, ß æ œ ø ł đ ð þ ı spelt out, lower-cased, everything but letters and digits a space. Two
  names score their Jaro-Winkler similarity (prefix scale 0.1, up to four letters) or, if higher, that
  of their words sorted, so that "Upper Newton" and "Newton Upper" agree. Two places score the best
  pair of their names. The work file's `match_parameters.scoring` says the same, so that a review can
  be read without this file.
- **Names alike only in a word they share** (`distinctive()`, new in `krisis-names 2`). Jaro-Winkler
  rewards a shared beginning, so "Saint Martin" and "Saint Maurice" scored 0.921 and "East Ham" and
  "West Ham" 0.917 on letters alone. Now the words both names have are set aside (a word also counts
  as shared with its known short form, `SHORT_FORMS`, and only these: St and Saint, Ste and Sainte, Mt
  and Mount, Ft and Fort, Pt and Port, on and upon), and what is left of each is compared. If the rest is alike (at least 0.85, `DISTINCT_GATE`, or one letter added,
  dropped, changed or two swapped), the pair scores the shared words' share of the weight plus the
  rest's score over the remaining weight; if not, the shared words' share alone (Saint Martin and
  Saint Maurice now 0.333 with equal weights). Each word weighs its inverse document frequency in the
  names of both datasets, ln(1 + N / df), so a common word such as Kafr or Tell counts for little.
  This only ever lowers the name score, and names that share no word, or where every word of one is
  shared ("Newton", "Upper Newton"), keep it. Respellings and reorderings stay over the threshold
  (Tell Brak and Tell Barak, Stratford upon Avon and Stratford-on-Avon: the tests hold both lists).
  **Words of three letters:** one letter changed scores 0.78 to 0.82 on the letters, so the pair
  reaches 0.85 only when the words it shares weigh a sixth to a third of all its words. Kafr Cal and
  Kafr Cel score 0.87 with every word weighed alike, but once Kafr is common in the datasets it weighs
  little, and they score 0.836 and are not suggested (the tests hold both, with weights as a gazetteer
  gives them). So for a distinctive word of three letters one letter is already the limit, and a
  common shared word takes the pair under it; and letters alone cannot tell "East" from "West", so a
  short distinctive word that differs by more than one letter is never suggested. The limits are
  deliberate. (Until `krisis-names 3` this file said Kafr Cal and Kafr Cel were suggested; with the
  weights of a real gazetteer they are not.)
- **Abbreviations** (`expandedScore()`, new in `krisis-names 3`). Counting St as shared with Saint
  set the pair's distinctive score aside, but the name score still counted the letters of "st" against
  "saint": Mount Pleasant and Mt Pleasant scored 0.813 and Saint Zan and St Zan 0.775, not suggested,
  while Saint Martin and St Martin (0.950) were, so whether St and Saint passed depended on the length
  of the other word. Now two names whose words are all shared, some only as a known short form, are
  scored again with each short form written out in full, and the higher score is kept: such pairs
  score 1. This is the one case where a score is raised; a pair with a word not shared is still lowered
  as above (Saint Martin and St Maurice 0.333). **The short forms are a list** (new in `krisis-names
  4`). Until then any contraction counted (a word of at most three letters whose letters are in order
  in the other, ending alike, two letters shorter), and a trial on real data (DEEP, 539,372 places)
  found it wrong in principle: it scored Danebury Hill and Dry Hill, Great Baddow and Great Bow, Tan
  Hill and Tapton Hill, Cornbury Park and By Park at 1, 85 of the 89 pairs at 1 that were not the same
  name. Salt Ives and St Ives, Foot Lee and Ft Lee, Lake Mans and Le Mans were 1 too. Rd for Road is no
  longer written out, and on the scale test three planted pairs a doubled letter apart after a common
  word (Ain Bo and Ain BBo, 0.710) are no longer suggested: only the contraction rule found them.
- **Names that differ by a qualifier** (`qualifierScore()`, new in `krisis-names 6`; the lists per
  language, `qualifiers.js`, new in `krisis-names 7`; `match_parameters.qualifiers`). Chipping Ongar
  and Ongar scored 0.514, so they were never suggested, while Abingdon and Abingdon-on-Thames (0.889)
  were, only because the qualifier trails. A qualifier is a word or phrase on one of the **lists
  chosen** (see the table below; by default only the measured English, Welsh and Latin list):
  Chipping and Market in front; Regis behind; or at the end a phrase of
  on, upon, under, next, juxta or super and at most three words after it ("on Thames", "next the
  Sea", "under Wychwood"). The rest is the name's core, which keeps a word not on the lists. When one
  name has every qualifier the other has and more, and their cores are the same (scoring 1: the same
  words, but for their order or a short form), the pair scores **0.88** (`QUALIFIER_CAP`): over the
  threshold, so it is suggested, but under any respelling, because a qualifier is still a
  difference. **The rule only ever raises a score**: a pair letters already score over 0.88 keeps
  that score (Abingdon-on-Thames 0.889, Market Harborough 0.918 with its words sorted), so a pair
  letters would find at a threshold over 0.88 is still found with qualifiers on (until the Fable
  review of 1 October 2026 the cap lowered them to 0.88). **When each name has a
  qualifier the other has not** (Chipping Ongar and Market Ongar) the
  rule does not apply, and they score as before, low. **A core respelt is not raised**: the first
  version scored 0.88 times the cores' score, and in the trial below every pair it added that way was
  wrong (Bradfield and Great Bardfield, 0.851). **A common core is not a place**: when a qualifier
  word added (a phrase counted by its joining word) weighs more by inverse document frequency than the
  core, the rule does not raise the pair, which keeps the score letters give it, and matching keeps it
  only if it would compare the pair with no lists at all (where Farm is in more names than Market,
  blocking reaches Farm from Market Farm only through the core, so the pair is let go, as with no
  lists; `NameIndex.best()`, `candidates(…, plain)`); it never lowers one
  (until the held-out check of 10 October 2026 such a pair scored the core's share of the weight if
  lower, and lost real pairs that letters find: Newton and Newton Regis, 0.9, 0.2 km apart); a core in no more names than
  the larger of 5 and 0.1% of the distinct names of both datasets (`rareNames(N)`, `QUALIFIER_RARE`,
  `QUALIFIER_RARE_SHARE`) is never common, as in a small dataset the qualifiers are rare too (0.1% is 57
  on the held-out pair below; a fixed 50, until 10 October 2026, made every core rare in a small dataset,
  and Market Farm was raised to Farm with Farm in 31 of 120 names). **Only words
  that rarely mark a separate place** are qualifiers (the maintainer's ruling of 1 October 2026,
  `krisis-names 7`): `krisis-names 6` had sixty (Great, Little, Long, Old, New, North and the other
  points, Upper, Lower, Nether, High, Much, Steeple, King's, Bishop's, St, Hen, and the joining words
  by, in, le and en among them), and of the 10 suggestions they added on market towns matched with
  CAMPOP's places (1,048 market places with a CAMPOP place within 1.5 km; 956 suggested before, 961
  with them) five were the same place (Great Marlow, Chipping Ongar, Market Warsop, Weldon and Great
  Weldon) and five not (Old Windsor and Windsor, Sutton and Long Sutton 44 km apart, High Ongar and
  Ongar, two parishes 1.45 km apart, and West Horsley and Hornsey). Great and Little are a real
  difference as often as not (Great and Little Marlow are two places), so Great Marlow and Marlow are
  no longer found by the rule; the price is that recall, against the precision of a suggestion at
  0.88 the reviewer can trust. **A suggestion that only the rule took over the threshold is marked**
  in the work file (`rule: 'qualifier'`, `qualifier: 'Chipping'`, or a phrase as the name writes it,
  "next Ridley"), and the review says "qualifier rule: Chipping" beside its score; one its letters
  reached anyway (Abingdon-on-Thames) is not marked. A work file made before has no marks, and reads
  as it did. On the scale test (5,000 with 5,000, the synthetic names half beginning with a common
  word, Great, Upper and East among them) the comparisons are back to 137,742, from 168,440 with the
  sixty, and the planted pairs found the same (497 of 500). On the held-out pair at small size (the 92
  market places within the bounds of DEEP's Gloucestershire volumes, 25,404 places, at 293 MB) the
  rule added nothing: both name their towns in full (Chipping Campden, Chipping Sodbury, Upton on Severn).
  **Magna, Parva, Fawr and Bach were dropped** too (the maintainer's ruling of 1 October 2026,
  `krisis-qualifiers 2`): they mean or work like Great and Little, and often mark separate places
  (Aston Magna and Aston, Llanfair Fawr and Llanfair are no longer raised). Any of them may be
  re-admitted only if the held-out Index Villaris check measures it separately and it does well;
  Mawr and Fach would go back with Fawr and Bach.
  **Measured on 10 October 2026** (the measurements, the harness and every judgement are in the
  maintainers' notes, `krisis-archive/qualifier-measurements-2026-10-10/`):
  - *Recall*, on the DEEP perturbed sets (data-2026-09-28, the 1 October trial's sets rebuilt from its
    seeds): with the true match located, 23,064 of 23,448 originals suggested (98.4%), and with it
    unlocated 10,415 of 11,682 (89.2%), with the rule on and off alike, none gained and none lost per
    subject. Those copies keep any qualifier on both sides, so this shows only that the rule costs
    nothing elsewhere.
  - *Precision*, on a pair not used to choose the list (`e2e/qualifier_precision.mjs`): Index Villaris
    1680 (24,000 places; its names cited only by Wikidata and its links left out) against Wikidata's
    settlements in England and Wales (32,585). The pairs the rule marks, judged by hand: 5 of 9 the same
    place, all 5 within 5 km and none of the 4 beyond. The same score band (0.85–0.89) without the rule,
    a random sample judged by hand: 10 of 15 within 5 km, 0 of 15 beyond. As everywhere in matching,
    distance is the real signal. Besides its marks, the rule's comparisons through the core found 4 or 5
    more true pairs within 5 km (Clifton upon Dunsmore, Horton in Ribblesdale), and crowded one out of a
    place's five (Chapel Ascote, behind Ascott-under-Wychwood, 40 km off, at 0.88).
  - This check found the common-core guard lowering scores (above), and the fixed floor of 50 names
    (rareNames()); both are fixed, and measured again.
- **The lists of qualifiers** (`src/engine/krisis/qualifiers.js`, `QUALIFIER_LISTS`, version
  `QUALIFIER_TABLE_VERSION`, recorded with the ids of the lists used and their words in
  `match_parameters.qualifiers`). The tools have an international audience, and what is a qualifier
  is a fact of a language's place names, so the lists are data, one per language or group of
  languages, and the reviewer chooses them: a checkbox each in the page's options (with its
  language, "unmeasured" where it is, and a line saying what it holds), or `--qualifiers
  en-cy-la,fr` on the command line (`--qualifiers none` for none; an id that is not a list's is
  refused, by `qualifierIds()`, the rule both use). Seeded: `en-cy-la` (English, Welsh and Latin,
  **measured**, on by default); `fr` (French: "sur" and a river, "en" and a district at the end:
  Châtillon-sur-Seine, Châlons-en-Champagne; "en" only before one word that is not an article, so
  not Chapel-en-le-Frith) and `de` (German: "Bad" in front, "am" or "an der" and
  a river at the end: Bad Ems, Frankfurt am Main), each **unmeasured** and off unless chosen. Names
  are compared lowercased, so neither can tell a river from an ordinary word, and both read some
  ordinary phrases as qualifiers ("Haus am See" and "Haus" score 0.88 with `de` on); their
  `evidence` says so. A list
  is seeded only where the usage is well established and the risk low: Dutch "Nieuw-" (Nieuw-Vennep
  is not Vennep) and the like are left out, and other languages are left to contributors. Note that
  a trailing phrase often scores over the threshold on its letters alone (Châtillon-sur-Seine and
  Châtillon 0.895: Jaro-Winkler rewards the shared beginning), so for such names a list does not
  decide the suggestion (and never lowers the score); it decides it for short cores (Bar-sur-Aube and
  Bar 0.825 without it) and for words in front (Bad Ems and Ems 0).

  **To add a language's list**, add an entry to `QUALIFIER_LISTS`:
  `{ id, language: [BCP 47 tags], label, description, status: 'unmeasured', on: false, front: [],
  behind: [], phrases: [], same: {}, evidence }`. `front` and `behind` are words as people write them
  (they are matched normalised: lower case, no accents, punctuation as spaces, so "Saint-" is
  `saint`); each phrase is the source of a regular expression matched against the rest of the
  normalised name, whole, with three named groups: `core` (the rest of the name), `join` (the joining
  word or words, which weigh for the phrase: `an der`) and `tail` (at most three words after it;
  reuse the `TAIL` pattern); `same` maps a joining word to the spelling it counts as (`upon` to `on`).
  List only qualifiers that **rarely** mark a separate place: a word that as often names a different
  place (a direction, Old, New, Great, Little, and their equivalents) does more harm than good, since
  every pair it finds is suggested at 0.88. `evidence` says why each is there: the usage, with
  examples, and, for a list to be 'measured', a trial on real data (how many suggestions the list
  added, and how many of them were the same place, judged by hand, as `e2e/qualifier_precision.mjs`
  prints them). A new list starts `unmeasured` and `on: false`; it becomes measured, and on by
  default, only with that evidence and the maintainer's agreement. Change `QUALIFIER_TABLE_VERSION`
  whenever a list's words change, and `ALGORITHM` in `match.js` when the default lists do. Tests to
  add, in `test/krisis.test.js` beside "qualifiers per language": pairs the list finds when switched
  on and not when off (choose names whose letters alone stay under the threshold, or the test proves
  nothing), a pair each with its own qualifier not suggested beside each found for its core, a name
  that only looks like it has a qualifier left alone, and the list's line in the table test.
- **Blocking** (`blocking.js`, `match_parameters.blocking`). The rule until September 2026 (compare
  names sharing 30% of their padded trigrams) let every "Saint …", "San …", "Kafr …" or "Tell …" pass
  against each other, and a short name against every name with its first letter: a review measured
  11 s for 5,000 names with 5,000, and 20,000 with 20,000 did not finish in two minutes. Now the other dataset's names
  are indexed by trigram, and a trigram is **common** when more than 1% of those names have it, and more
  than 50 (so a small dataset has none). A name is looked up only by its trigrams that are not common,
  or, with fewer than four of those, by its four rarest; the lists of common trigrams are not read.
  **The keys are spread over the name** (`BLOCKING.spread`, new in `krisis-names 3`): one letter
  changed, added or dropped, or two swapped, breaks the trigrams beginning at no more than four places
  in a row, and the rarest trigrams of a name often all fall in its one unusual stretch ("great
  shunia" was looked up by uni, hun, nia and shu, and "Great Shnuia", 0.963, has none of them). So when
  the keys all begin within four places of each other, the rarest trigram beginning further off is
  added ("t s"), **unless more than ten times as many names as make a trigram common have it**
  (`BLOCKING.far`, new in `krisis-names 4`): in "San Xyz" or "Kafr Cal" the only trigram far enough off
  may be the common word's last ("an ", in every such name), and reading it compared every such name
  with all of them. Measured on 20,000 names "San" and three letters with 20,000 more: 44 s before the
  keys were spread, over ten minutes (not finished) with them, 40 to 53 s with the bound (16.6 million
  comparisons, 4% of the pairs: each name beginning "San x" shares 40% of the trigrams, and is
  compared). At five times, not ten, Granabad loses Grnaabad, whose far keys are in 6 to 7 times as
  many names. A name found so is compared when the two share at least 40% of the trigrams of the one
  with fewer, **or begin with the same three letters and share at least three trigrams** (new in
  `krisis-names 3`: Bruxelles and Brussels, 0.864, share 3 of 9, where 40% asks 4; Jaro-Winkler
  rewards a shared beginning; it costs up to about 2.5 times more comparisons on names that share a
  prefix: 20,000 names "Sai" and five letters with 20,000 more, 2.06 million before, 5.13 million
  with it), and when their lengths let them reach the threshold at all
  (`canReach()`: a name of two letters cannot reach 0.85 with one of more than four; names of the same
  number of words are let through, as abbreviations can raise them past what letters and lengths
  bound); a name exactly the same is always compared. **Qualifiers** (new in `krisis-names 6`): a
  subject Warsop finds Market Warsop through its keys as they are, since Market Warsop has every trigram
  of "warsop" but the padded first one ("  m", common, and a key only of a name of four trigrams, then
  one of four). The other way round it may not: Chipping Ongar's keys can all fall in "chipping" and
  "g o" when the trigrams of "ongar" are common (the suite builds that case), so a subject name with
  qualifiers is looked up by its core too; and names of which either has qualifiers are let through
  `canReach()` when their cores' lengths can reach the threshold over 0.88 (Ay and Ay-sur-Moselle,
  with the French list, which letters bound at 0.771). So a name is compared with at most 1% of the
  other dataset for each trigram it is looked up by. `e2e/match_scale.mjs [N]` matches two synthetic
  datasets of N places (half the names beginning with a common word, one in ten of the others a planted
  variant) with `plato-tools match` and requires it to finish in time and suggest 97% of the planted
  pairs: on its data, 20,000 with 20,000 took 50.6 s (about 11 million comparisons of names) before,
  and takes about 12 s (2.2 million) now: about a fifth longer than before the keys were spread and
  names beginning alike compared (1.5 million; measured in turn on one busy machine, 11.5 to 15.9 s
  against 9.6 to 13.3 s), suggesting 1,979 of the 2,000 planted pairs (1,978 before; 1,982 while any
  contraction counted, see short forms above). It then runs the same with a fifth of each dataset
  "San" or "Kafr" and three letters, and requires fewer comparisons than 1% of the pairs too: 2.3
  million, where without the bound on the far key it made 19.6 million. **Of the 18 not suggested
  before the short forms were a list, 17 score under the threshold and one is lost by blocking**: 8
  pairs whose distinctive word has two or three letters, one changed, after a common word (Nahr Nem
  and Nahr Nam, Fort Wu and Fort We: see words of three letters above), 6 whole names of two or three
  letters (Wum and Wem, Ra and Re), and 3 names of six letters with the second changed (Giveia and
  Geveia, 0.840); blocking loses Chapu and Chpau (0.947), which share only their first two padded
  trigrams, 2 of 6, where 40% asks 3. (Before, this file put the four planted pairs blocking lost down
  to the 40% share: all four were lost because every key fell in the one stretch that one mistake
  broke, so they were never read, and the rule before loses the same four at 30%. Now three are found
  through the key spread over the name, and Chapu is read but shares too little: at 30% it would be
  compared, 1,983 found, for 56% more comparisons.)
  The suite runs 4,000 with 4,000 and requires fewer comparisons than 1% of the pairs, where the rule
  before made more than 2%, and the same with a fifth "San" or "Kafr" and three letters (0.7%, where
  without the bound it was 5%).
- **Filters**, in order, after the threshold (0.85): a pair either dataset already links by an
  identity relation (nested, top-level, or bundled in an attestation not since withdrawn) is not
  suggested, and is counted; so is one either says are different places (a negated identity); a pair
  whose points (the first Point, else the centre of the first bounding box or shape, of attestations
  neither negated nor withdrawn) are further apart than the greatest distance (50 km) is dropped and
  counted; a pair without two points is kept, with no distance. Each subject place keeps its best
  five, and **when it has a point, the places within the greatest distance (by score, then distance)
  and those with no point (by score) take turns**, the group whose best scores higher first (the
  places with a point on a tie), and when one runs out the other fills the rest (new in
  `krisis-names 5`; a subject with no point keeps the best scores). Neither group can crowd the other
  out. Before `krisis-names 4`, namesakes with no point, at 1, crowded out a variant near by: in the
  DEEP trial Broomfield lost Bromfield, 4 km away, to five Broomfields with no coordinates.
  `krisis-names 4` put every near place first, which turned the fault round: an exact match with no
  point lost its place to five near places that only resembled it, and that is the common case, as
  95.7% of DEEP's places have no point (in the trial, 28% of the subjects with a point had five near
  candidates already). Measured on 23,448 perturbed copies of DEEP's located places, matched with
  DEEP (the true match located): 99.1% of the originals suggested by `krisis-names 4`, 98.4% now (the
  166 lost had ranked third to fifth among the near places, behind a better place with no point). On
  half of them, 11,682, with the true match's point removed from DEEP (the true match unlocated, the
  case that dominates real use): 82.8% before, 89.2% now. A dataset matched with itself suggests
  each pair once.
- **The work file** (`work.js`) is the tools' own, not PLATO: PLATO holds what people say, and a
  suggestion is software's. Its candidate fields are named after `plato:Candidate`'s
  (`candidate_source`, `candidate_candidate`, `similarity_score`, `candidate_status`, …), and a
  candidate describes the place it suggests itself (`other`), so that a suggestion from a gazetteer's
  reconciliation service fits the same record. It records each dataset's files by name, size and
  SHA-256 (streamed, `digest.js`), so a resumed or finished review can say when the files have
  changed. It records where each dataset's title came from (`titleFrom`: `gazetteer`, `given`, or
  `file-name` when the dataset gives none; a title the engine's reader makes up for a dataset without
  one, such as the file's name an LPF FeatureCollection with no title is given, counts as none), because the other dataset's title is the source every
  attestation of the review cites, and a published attestation is never changed: a title that is only
  a file's name is warned of at matching and again at finishing, and the page's option "the other
  dataset's title" (`--others-title` on the command line) gives the real one, kept in the work file, or
  given again when finishing. `readWork` refuses a file no review could have written: a decision that disagrees with its
  candidate's status, a candidate for a place it does not list, a denial without a basis, and what
  would only fail later, as a fault in the tools, when the attestations are made: a decision time that
  is not an ISO date-time, a place or a suggestion whose address is not an IRI, the same suggestion
  twice for one place, a candidate for a place listed only by inheritance (`constructor`: the file's
  objects are looked in with `Object.hasOwn`). The page checks the reviewer's ORCID by the same rule (`checkReviewer`) before
  it saves or finishes, so it never writes one a resumed review would refuse. The base address given
  for spreadsheet tables is kept in `match_parameters.base`; finishing tables with another warns
  (`base-differs`), as their places' addresses are made from it. A table of places (CSV, plain
  GeoJSON) to match is read by the matching of its columns chosen on the page, or given with
  `--columns` (Hermes), which is kept in `match_parameters.columns`; finishing reads the table by it
  again, unless another is given, which warns (`columns-differ`). The other dataset's columns are
  guessed.
- **Decisions.** "Same place" confirms a candidate; "Not this one" rejects it and writes nothing;
  "Different places" rejects it and writes a negated attestation bundling exactly one exactMatch,
  with the reviewer's basis. The matches accepted for one place are ONE attestation bundling a
  relation to each (`identity.js`, `recordIdentity`, whose signature is shared with Chora), so they
  share provenance and are withdrawn together; a consumer chains exactMatch only within one
  attestation. Each is dated by its last decision, cites the other dataset as its source
  (`authorityType: dataset`), names the reviewer as its contributor, and is given its `@id` when it
  is written (below: a changed decision). **Withdrawn:** the statement here until October 2026 that
  an answer "has no `@id` (the saver mints one)": `recordIdentity` still makes none (its signature is
  Chora's too), and `apply` gives each answer one, in Agora's form. **Withdrawn:** the earlier statement here that an attestation has "no `promotedFrom`
  (the candidate is not published)", and Krisis's first decision that its output carries none, no
  longer hold since PLATO 05cf78a gave candidates a published form (the candidate set): once the
  suggestions are exported as one (below), each answer points at the candidate it answers. A review
  never exported still writes no `promotedFrom`, since there is nothing published to point at.
- **The candidate set** (`candidates.js`, `exportCandidates`; the candidate set specification,
  sections 5 and 13.5). The suggestions of a work file, published as a PLATO candidate set
  (`<subjects>.candidates.json`): `candidate_source`, `candidate_candidate`, `similarity_score` become
  `subject`, `object`, `similarityScore`; `algorithm_version`, `match_parameters` (as JCS text) and
  `generated_at` the candidate's own, else the work file's; `status` is always `suggested`, whatever
  was decided (the decisions become attestations). The distance, the other place's description, the
  decisions and the cursor stay in the work file, which the report says once. The header's
  `candidatesFor` is the subjects' gazetteer `@id` (refused in words when there is none), `issued` the
  day of export, and the title and description name the two datasets. The set's IRI comes first,
  since every candidate's is minted under it: `<base>candidates/<issued>-<first 8 hex of the SHA-256
  of the JCS array of the candidates' hash texts, sorted by code point>`, where the base defaults to
  the folder of the subjects' dataset address, and the whole IRI can be given instead. Each
  candidate's IRI is `<set IRI>#c-<hash>`, the hash SHA-256 of the JCS text of `[subject, object,
  algorithmVersion, matchParameters or ""]` (it gives PLATO's example ids, which the tests check),
  8 hex digits, lengthened by 4 until it differs from the hash of every other candidate in the set and
  in the earlier sets given (both of a colliding pair lengthen; against an earlier set, only the
  newcomer). A candidate whose four inputs are those of one an earlier set published is left out and
  counted ("N candidates were already published in an earlier candidate set and are left out of this
  one; answers to them point at their earlier IRIs"); when every candidate is, no set is written and
  the report says so. The score and the time are not hashed, so a rerun that scores an old pair again
  leaves it out all the same: the first score stands. Each export stores every candidate's IRI in the
  work file (`iri`: the new set's, or the earlier set's for one left out), overwriting what an earlier
  export stored, and records the set in `candidate_sets` (`{ @id, issued, previous }`, the latest
  last). A later export refuses, in words, when the earlier sets the latest export was made against
  are not given again (as Agora refuses without its previous release), and warns when the latest
  exported set itself is not given: if it was published, its candidates would be published twice.
  The command line has `plato-tools candidates WORKFILE [--base] [--set-iri] [--previous-candidates
  SET…] [--out]`, a command of its own rather than an option of `match`, because it runs on a work
  file alone, after the review, and reads no dataset; its `--base` is the set's, not the tables'. The
  page has "Export the suggestions as a candidate set" on the review screen (and "Earlier candidate
  sets…" to give those already published); it makes the set in the page, from the work object, which
  "Save the review" then saves with the addresses. The command line checks the set it writes against
  the vendored candidate-set schema before writing it; the page does not (the validators are in the
  worker, and the export is made in the page), so a set saved from the page is checked only when it
  is given to Finish or to `check`.
- **promotedFrom and candidateSets.** When finishing, each answered candidate's stored IRI must be
  under the set last exported from the review (`candidate_sets`) or under a candidate set given
  (`--candidates SET…`, or the page's exported and earlier sets); otherwise nothing is written
  (`candidate-not-under-set`), and so when a given set does not hold the candidate for the same
  places (`candidate-not-in-set`), is not a valid candidate set, or is for another dataset. Then
  `promotedFrom` is written on every identity relation of an accepting attestation and on the one
  exactMatch of a negated ("different places") attestation; "not this one" still writes nothing.
  Both outputs list in their gazetteer's `candidateSets` every set a written answer points into
  (merged with those the dataset lists already): the pipeline hands a caller each record, not the
  header, so `apply.js` adds them to the header text as it is written (`headerWithSets`), and the
  version check, reading the original as the earlier version, still finds only the new attestations
  added. The report says to publish each of those sets wherever the dataset is published
  (`publish-candidate-sets`). **Withdrawn:** "Not done yet: a decision changed after its answer was
  published should retract or supersede the earlier answer in the same run": it is done (below).
- **A changed decision** (`withdraw.js`; plan #34, item A4; #6's leftover, part of #23). Finishing a
  review twice with a decision changed published the pair "answered both ways" (the candidate set
  specification, 2.3): attestations are never edited, so the earlier answer stayed current beside the
  new one. Now `apply` reads the dataset it is given first (`earlierCollector`, one more reading of
  it, keeping only the attestations of the review's places and every withdrawal), and `reconcile()`
  sets the new answers against **this review's earlier answers**: current attestations (not retracted
  or superseded anywhere in the dataset, as `resolveWithdrawn` decides) about a place of the review
  (not one the reviewer leaves out of the dataset), bundling identity relations from that place only,
  by the same contributor (by ORCID when both give one, else by name: `plato:Retracts` is for "a claim
  its maker takes back", so another reviewer's answer is never withdrawn), to at least one place the
  review suggested for it. Then, per place:
  - an earlier answer saying what the review now says (the same places, types, bases and certainties,
    the attestation's own certainty or level among them, yes or no; not its date, notes or source) is
    kept, and the new one **not written again** (`already-answered`, counted; with nothing else to
    write, `nothing-new`, and no output). The candidate it answers (`promotedFrom`) is not part of
    that: an export of the suggestions after the answer gives the new one a `promotedFrom` without any
    change of decision, and were that a change, every Finish after an export would withdraw every
    answer. Nothing new is written for it, and it is said (`answers-not-relinked`, counted).
  - any other earlier answer the review now contradicts or replaces (accepted then "different places",
    "different places" then accepted, A then B, A then A and B, a basis corrected, either then "not
    this one") is **retracted** by an attestation of its own: `meta` with `plato:Retracts`, the
    reviewer as contributor, dated by the changed decision (or the date given; never without a date),
    citing the source of the decision that changed it, as PLATO's Act 2 cites the second review
    (identity-judgements.ttl; the bad import in place-centric-judgements.json is written the same way).
    The new answer, if any, is written beside it.
  - **Krisis never writes `plato:Supersedes`, and never withdraws a retraction.** A supersession takes
    effect only while it holds (PLATO 5e7901c; `resolveWithdrawn`), so had a new answer superseded the
    old, a later retraction of the new answer would have brought the old one back: accept A, then B,
    then "different places" from B, and A read as current again (the Fable review of 12 October 2026;
    until then `apply` superseded A with B). A retraction nothing ever withdraws brings nothing back.
    `test/krisis-withdraw.test.js` finishes three times (A, B, not B; and A, B, A) and requires a claim
    once withdrawn never to resurface.
  - A candidate with no decision (never made, or taken back with `decide(…, null)`) says nothing: an
    answer about it alone is kept, and one withdrawn for another place's change is withdrawn whole,
    with a warning naming it (`withdrawn-with-undecided`). An answer that also names places the review
    did not suggest is not withdrawn, and nothing is written (`answer-bundles-others`).
  - An answer recognised as the reviewer's by name alone (one of the two gives no ORCID) is said
    (`answers-withdrawn-by-name`, counted), and its retraction is made in the name the answer was made
    in (its own `contributor`), since only its maker retracts. A reviewer other than the one the work
    file was saved with, or that its last Finish recorded, is said too (`reviewer-differs`).
  **Drafts** (Stephen's decision of 13 October 2026). PLATO binds from publication (`plato:Gazetteer`),
  so for a dataset whose `status` is not `published` the reviewer chooses, in the Finish area ("If you
  have changed a decision since you last finished, and your dataset is not yet published"; `--draft-answers`
  on the command line): **withdraw** the earlier answer and keep it (the default, keeping the history), or
  **replace** it: take it out, and write the new one (`answers-replaced`, counted). The choice is kept in
  the work file (`draft_answers`). A published dataset's answers are never replaced, whatever was chosen
  (`replace-not-for-published`), and the attestations-only file cannot take anything out of the dataset
  (`replace-needs-dataset`, nothing written). An answer taken out is named to the version check by its
  own digest (`attestationDigest`, `options.expectRemoved`), which sets exactly those aside (one row for
  each; one not found, or any against a published version, is an error) and counts them (`replaced`),
  so the old answer is gone and `answered-both-ways` cannot fire.
  **The version check verifies it:** `checkAppendOnly` requires the version check's own counts of
  answers retracted (`counts.retracted`, and `superseded` 0) and taken out (`counts.replaced`) to be
  exactly those the review made (`not-all-withdrawn` otherwise), as it requires the attestations added,
  and treats the version check's `answered-both-ways` (below) as a fault in the tools.
  **Finish is recorded in the work file** (`finished`: the file written, its SHA-256, the dataset's
  address, the reviewer, when; the page keeps it in the review and asks for the review to be saved again,
  and the command line rewrites `--review` in place). A review is finished again on **the dataset
  written** (or the published version), not on the original: on the original there is nothing to
  withdraw, and its output would simply replace the first. So a Finish that finds none of the reviewer's
  answers in the dataset given, when the work file records an earlier Finish, says so (`finished-before`),
  and the dataset this review's last Finish wrote (its SHA-256 recorded) is not said to differ from the
  files the review was made of (`subjects-differ`), which by design it does.
- **Addresses** (`withdraw.js`, `mintAddress` in `agora/mint.js`; Stephen's decision of 13 October 2026,
  mint every answer's address). A withdrawal points at its target's `@id`, so every attestation `apply`
  writes (each answer, each retraction) is given one, by Agora's own rule and digest: `<place>#a-<8 hex>`
  of the SHA-256 of what it says (the version check's lines), lengthened against the digests of the
  place's other attestations, those being written included, so that two beginning alike are each given
  12 digits, as Agora gives them (only a retraction's own digest is not known when its target's address
  is made, since it holds it), and counted on while taken. Agora keeps the addresses Krisis gives (its
  rule 1: an address an attestation has is never changed; the tests mint a review's output with Agora and
  compare). One function, `mintAddress`, makes the address for both. Only a place under the
  dataset's base address is given one (the base given for tables, else `uriSpace`, else the folder of the
  dataset's own address, as a candidate set's base is found): a place under another's address (Pleiades',
  say) is not ours to mint in, as Agora refuses it too; such attestations are written without, counted
  (`attestations-unaddressed`). **A dataset whose answers have no addresses** (finished before October
  2026, or never minted): an earlier answer that must be withdrawn is given, in the dataset written,
  the address Agora would give it (`answers-addressed`; nothing else in it changes, and the version
  check counts its withdrawal through `QUERIES.withAddress`, which accepts an address the later version
  gives an attestation the earlier one had without one). The attestations-only output cannot add an
  address to the dataset, and refuses (`answer-unaddressed`), and without the dataset given it cannot
  read the earlier answers at all, and says so (`earlier-answers-not-read`). The same addresses answer
  the "Krisis id-minting question" Chora's adoption bundle waits on: an adoption's two attestations can
  be given their addresses by `mintAddress` and the same digest, and so be bundled by a `plato:Bundles`
  meta-attestation, as Chora's hand-off asks. Not done: a region review's claims (`regionClaims`) pass
  through the same rule only while the region is matched (a claim the region's record in the dataset
  already holds, the same, is not written again; a changed match is retracted, as an acceptance is, but
  no test holds that yet), and a region settled with no match since is not examined, so its earlier
  claim stays current. A source with an address of its own (or a contributor, or anything else with
  one) cited only by a place the reviewer leaves out goes with that place, since PLATO JSON describes
  it inside the citing attestation: the version check, told which places are left out
  (`expectMissing`), says so (`description-left-out`, a warning naming the address, passed on in the
  Finish report) rather than counting it as a description removed, and Finish succeeds (#35). The test
  is of the thing, not of each statement: one the later version still describes is compared as usual.
- **The output**, by default, is the subject dataset with the new attestations appended to their
  places (`apply.js`, `writeDataset`). The dataset is converted to a PLATO JSON document by `run()`
  with `options.augment`, whatever format it came in (tables, LPF, RDF: the report says the output is
  PLATO JSON, and passes on what the conversion could not carry over). Its own schema problems are
  counted as one warning, not listed: the review adds to the dataset, it does not mend it. A place the
  decisions are about that no record of the dataset has is an error (`not-in-dataset`): its
  attestations would have nowhere to go. Then the version check (`compare()`) reads the original as the
  earlier version and the new file as the later: anything deleted or changed, or fewer attestations
  added than were made, is an error, a fault in the tools, and its counts are carried into the report
  ("the version check found nothing deleted or changed"). Any error means nothing is offered for saving
  (`incomplete`), and the command line removes the file. Before anything is converted, each new
  attestation is checked against the place-centric schema, under a place of its own (the profile has
  no schema for an attestation alone), as the attestations-only output checks its own. The file is `<name>.krisis-dataset.json`, so
  it never takes the work file's name. The tests prove the check can fail: an augment that drops an
  attestation of the original is caught as not append-only, one that adds nothing as not all added.
- **The other output** is a PLATO document of only the new attestations, in the attestation-centric
  profile, PLATO's profile for attesting about places that exist already: each attestation names its
  place in `about`, and nothing of the places is copied. Each attestation is checked against the schema
  before it is written, and the tests run the checker on the file.
- **The review in a scholar-facing workflow** (Map your data; `src/page/review-place.js` from "The review in a
  scholar-facing workflow", words in `src/engine/plain-review.js`, laid over the tools' own as
  `plain-panels.js` lays the others'). Outside one the review is as it was, but for a place's own row
  and a map, shown when asked for. What a decision records is the same in both.
  - **The place's own row** (`src/engine/krisis/evidence.js`, `givenOf`): the regions it lies in, its
    dates, each column kept in a note as "Heading: value", its description, free notes and source, read
    from the record as `gather()` reads it, so that it is there whether the dataset is the table or the
    PLATO document made from it. At most 8 facts of 240 characters, the source never crowded out. Kept
    in the work file as `places[iri].given` (optional: a file without it is read as before). No
    gazetteer is sent it and no dataset written has it, but it travels with the review: in the file
    downloaded, and in any project that holds the review, one saved to WHG or shared by a link included. A place's working id is said as "row 3 of your table" or its own
    id; the address, the coordinates and the row state are in the fold "More about this place".
  - **The map** (`src/krisis/review-map.js`, loaded when first shown, with `src/chora/map.js`): made
    once, its element put back into its place at each drawing of the review. Numbered markers are the
    suggestions'; the basemap is the one served here. Without WebGL the reason is said in its place, and
    the list is used as it is.
  - **One answer goes on.** "Same place" answers for the place and goes to the next still to decide,
    round to the first; "None of these" records `not-this` on each suggestion not yet decided, as
    pressing each would. What was decided is said above the next place, with Undo. A place is open
    while a suggestion waits and none is a match (`krisis/tally.js`, from each
    place's latest lookup that answered), which
    is what the count says: decided, to decide, with no suggestion.
  - **Undo** puts back the decision there before (`decisionOf`, `decideAgain`), its reason with it. What the last
    button says and does goes by the next step's operation, as Methodos gives it (`step().next`).
  - **Keys**: a held key decides nothing; nor does one pressed within 0.7 s of the page going on by itself
    (it was meant for the place before), nor one on a place that has its answer.
  - **Nothing found**: named above the review when it is some places, and in place of the review when it
    is all, with a search again under every form of the names (`variants` and `allNames`), whose cost is
    on the button, and "Go on without matches".
  - **One button** (`saveAndGoOn`): at the review step `#finish`, put under the step's title as every step's
    button is once there is a decision to save (`finishWords`; until then it is at the review's end), says the review done in the workflow, which saves the decisions by itself
    ("Map your data: how it flows"), once: the review presses nothing of its own. Places still open are
    asked about first. Where the next step is another (the regions, Wikidata), it only goes on. The
    tracker offers no "This step is done" of its own there. A review a reload put away is opened again by itself, once, through the
    tracker's own "Open the review" (`reopenReview`), as the page opens and not later: a project
    opened brings its own review.
  - Unit tests: `test/krisis-evidence.test.js`, `test/plain-review.test.js`; in the browser,
    `myd_review_checks` in `e2e/app_test.py`, one of them in Firefox with WebGL turned off.
- **A review's progress is kept in the browser as it is made** (`src/lib/review-progress.js`, used by
  `src/page/review-kept.js`), so that a reload or a closed tab before "Save the review" loses no decision. What is
  kept is the review as "Save the review" would write it (`serialiseWork()`: the work file's format is
  unchanged, and nothing of it is written to a dataset), under a key of the review itself
  (`reviewKey()`: when its suggestions were made and the SHA-256 of the files they were made from, so
  a review has the same key however far it has gone), with when it was last changed. It is kept a
  moment after each change (every `render()` asks whether the review has changed; changes close
  together are kept once, and a large review waits ten times as long as its last keeping took), and at
  once when the page is hidden or going. Where: IndexedDB `plato-tools-krisis-progress`, store
  `reviews`, the 20 reviews last changed; with "keep working data" off, sessionStorage for the tab
  alone (`plato-tools.krisis-progress.<key>`), and what IndexedDB held is let go, as for a workflow's
  record. Opening a work file (`resume()`: "Resume a review", a workflow's "Open the review", a
  project) asks `onOpen()`: what is kept and was changed after everything the file records
  (`latestIn()`: its decisions, lookups, batches and Finishes) is put back, and the line under "Save
  the review" says so; where the file records something later, or the review is open on the page as
  its file is chosen (the file chosen over the page's own state: to go back to it as saved, say), the
  file is shown and what is kept is offered ("Use what is kept"), never taken unasked, and is
  replaced at the next change; "Clear what is kept" lets it go (the page's review stays), and a
  workflow's "Clear them" lets every review's go. A record read back is checked by `readWork()` and
  must be of the review it is kept under (the origin is shared). Nothing is sent anywhere. The
  questions asked before leaving or reloading are unchanged: they are about decisions that no file and
  no workflow holds, and a review begun by a match and never saved has no file to open again.
- **A large review is kept without holding the page** (19 November 2026). Measured in the browser
  (`e2e/review_autosave_scale.py`: the module itself in Playwright's Chromium, with the browser's own
  IndexedDB and sessionStorage, on reviews of one candidate a place, each decided, in the shape a WHG
  lookup and a bulk accept leave; two runs of each side, one after the other, on this machine), the
  keeping as it first landed held the page, at every keeping, for as long as the whole review took to
  write out and then to put: 7 to 11 ms and 8 to 10 ms for 1,000 decisions (2.1 MB of text), 59 to
  89 ms and 44 to 48 ms for 10,000 (21.5 MB), and 333 to 347 ms and 191 to 220 ms for 50,000
  (108 MB): over half a second in which no key or click was answered, some five seconds after any
  change (1.1 s and 0.4 s on the same machine under other sessions' load). So from 2,000 candidates
  (`SLOWLY_FROM`) the record is written out in pieces (`recordSlowly()`, over `jsonPieces()`: the work
  file as JSON without the indentation, 69 MB where the indented text was 108 MB; 8 ms of writing at a
  time, then a turn of the page), and a record longer than a million characters (`PART`) is kept as
  rows of its own in a second store, `parts`, keyed `[key, n]` (the database is now version 2: a
  version 1 database is upgraded as it is), each row put when the one before it is in, all in the one
  transaction, so that the record is replaced whole or not at all. The longest the page was then held
  was 18 to 20 ms in the writing and 7 to 9 ms in the putting for 10,000 decisions, and 31 to 32 ms and
  8 to 9 ms for 50,000 (the time in all is about what it was: 324 to 339 ms and 161 to 184 ms). A
  review of 1,000 is kept at once as before (7 to 10 ms, then 4 to 5 ms). What is written in pieces
  must be of one state of the review: `changed` is asked at every turn, and if the review has changed
  (the page's own test of that, `progressSig()`), the writing is given up and begun again a moment
  later; a review changed faster than it can be written for 30 seconds (`STALE`) is written at once,
  held page and all, rather than left unkept longer. When the page is hidden or going, the review is
  written at once and its parts are all put at once (`put(record, { atOnce: true })`: 157 to 204 ms
  held for 50,000), since nothing later would be done. Unit tests: `test/review-progress.test.js`
  (the pieces joined are `JSON.stringify`'s text and none is long; the record reads back as the
  review; given up at the turn the review changed in; parts replaced, cleared and let go with their
  review; the cap counts reviews; a version 1 database). In the browser: `review_progress_checks` in
  `e2e/app_test.py` (a review of 4,000 places written in pieces, kept in parts, put back after a
  reload, beside a review of three kept at once in its one row).
  **A kept review is read back without holding the page** (19 November 2026). Reading one back
  (`get()`, and `latestOffer()` as the page opens: the text parsed, then every place, candidate and
  query checked by `readWork()`) held the page for as long as it took, once, when its work file was
  opened or the page offered it: 59 to 66 ms at 10,000 decisions and 407 to 457 ms at 50,000 (the same
  record read by `readRecord()`, in the same two runs as what follows, on this machine under other
  sessions' load; 335 ms on a quieter run). The store now reads with `readRecordSlowly()`: the text is
  parsed in steps by `src/lib/json-slowly.js` (`parseSteps()`: a value of at most 65,536 characters,
  `WHOLE`, is given to `JSON.parse` as it is, and only what is longer, the work file, its candidates,
  its places, a lookup's queries, is taken apart member by member, so every value is still parsed by
  `JSON.parse` and the punctuation between them is read strictly; a member named `__proto__` is a
  member, as `JSON.parse` has it), and checked in steps by `readWorkSlowly()` in
  `src/engine/krisis/work.js`, which is `readWork()`'s own code: the reader's checks are a generator
  (`workSteps()`, yielding every 256 places, candidates or queries) that `readWork()` runs to its end
  and `readWorkSlowly()` runs 8 ms at a time with a turn of the page between. The longest the page is
  then held is 23 ms at 10,000 decisions and 46 to 57 ms at 50,000 (the time in all is about double:
  133 to 142 ms and 782 to 836 ms). What is left of that at 50,000 is the 69 million characters of the
  parts made one string (about 30 ms, in one go: the browser's own work), and two lists of the
  places' and the queries' entries. `sameWork()` and `decidedOtherwise()`, which `onOpen()` runs when
  a work file is opened over progress kept, still write both reviews out at once: not measured here.
  Unit tests: `test/json-slowly.test.js` (what is read is what `JSON.parse` reads, at every size of
  piece; what it refuses is refused, over every cut and every one-character change of a text; the
  turns given), and in `test/review-progress.test.js` the same record and the same refusals as at
  once, the turns counted, and the reader in steps refusing in the reader's own words.
  **The cap, at 50,000 decisions** (19 November 2026). The store filled to its cap was first
  measured at 1,000 and 10,000 decisions only. It holds at 50,000 too, and the measuring script now
  checks it and does not only count (`--cap-max=50000`; the run stops with what is wrong otherwise):
  with a review of 50,000 kept, twenty more of that size kept after it, each 108 MB as text and in
  109 parts, and then the first kept again, the database holds 20 reviews and no more; the one
  changed longest ago is gone and reads back as nothing; the next oldest and the one just kept each
  read back whole, 50,000 places decided; and the `parts` store holds 2,141 rows, exactly as many as
  the 20 reviews kept say they have (19 of 109 and one of 70), so nothing of a review let go is left
  behind. The same at 1,000 (60 parts) and 10,000 (432). The browser reported 189 MB in use for the
  twenty at 50,000 (of the 1.7 GB it allowed that profile), 37 MB at 10,000 and 4 MB at 1,000, and
  the keeping at the cap held the page 6 ms (139 ms in all). Nothing needed mending.
  **What is not mended, and what was not measured.** **The tab's storage** (with "keep working data" off) held a review of at most 2,183
  such decisions (5,242,159 characters; 2,184 was refused, measured again on 19 November 2026): a
  larger one is kept for the page alone. That is now said for what it is. The store answers
  `'too-big'` (the record is longer than `TAB_MOST`, or the tab's storage refused it for want of
  room, a `QuotaExceededError`), where `'page'` is left for a browser that refuses the tab's storage
  altogether, and the line under "Save the review" becomes a warning, in the warning's colour
  (`REVIEW_KEPT.tooBig` in `src/engine/words.js`): how big the review is against the room a tab has,
  that reloading the page or closing the tab loses what is not saved, and the two ways out (save the
  review; turn on "Keep my working data between visits", where IndexedDB kept twenty reviews of
  50,000 decisions in 189 MB). What the tab kept of the review while it still fitted is let go at the
  same keeping, so an earlier state is never put back as the latest. Making it fit was considered
  and not done: gzip would need the page to wait on a stream at the moment it is leaving, when
  nothing later is done, and the choice not to keep working data is the user's own; a plain notice
  is the simpler thing that is true. Unit tests in `test/review-progress.test.js`; in the browser,
  `too_big_for_the_tab` in `review_progress_checks` (a small review kept in the same tab beside it,
  the warning read off the page, and the reload losing the decision as it said). A
  record longer than any sessionStorage holds (`TAB_MOST`, 11 million characters) is no longer written
  out to be refused, which held the page 56 to 58 ms at 10,000 decisions and 0.3 s at 50,000; one that
  fits is written there at once (18 to 29 ms held at 1,000).

## Chora, the map

What it does is in the guide:
[Placing on the map](https://plato.pelagios.org/guide/tools.html#chora).
It is a module mounted in the main page's centre column (Stephen, 13 October 2026; it was a page of its
own, `chora.html`, until then, "the odd one out and unintegrated"): `mountChora(root, host)` in
`src/chora/app.js`, into `#chora-root` in `section#chora`, at the address `#chora`. Its card (a link to
`#chora`), step 2's "Show on the map (Chora)", a workflow's "Open Chora" and the address itself open it
(`openChora` in `src/page/chora-panel.js`, from the `hashchange` and at load); "Leave the map", the browser's Back, or
choosing a tool, Methodos's interview or another `#tool=` gives the steps back (`leaveChora`). The
module, and with it MapLibre GL JS, Terra Draw and Allmaps, is loaded with `import()` the first time
Chora is opened, and only then; it is mounted once, and shown and hidden after that, so that what it
has open stays as it was (`show()` fits the map to its room again and opens the files chosen
meanwhile; `hide()` stops a drawing or a trace under way). Every id it makes starts with `chora-`
(the adoption panel's with `adopt-`), and none is the page's (`test/chora-ids.test.js` reads the
sources on both sides). The module is `src/chora/` (`app.js`, which mounts it and joins its parts:
`shared.js`, what they share; `markup.js`; `engine.js`, the requests to the worker; `dataset.js`, opening
one, and `lookOnly()`; `places.js` and `place-card.js`, the list and the place chosen; `drawing.js`,
`citing.js` and `ink-tools.js`, the drawings and what they are traced from; `tracing.js` and `naming.js`,
tracing into a new dataset; `saving.js` and `storage.js`; `basemap-chooser.js`; `maps-panel.js`, the
historical maps; `map-key.js`; `problems.js`. A variable one part alone changes is that part's, exported;
one that several change is in `shared.js`'s `chora`; and as the parts import one another both ways round,
none calls another's functions as it is loaded. Then `map.js`, the map, the guard and drawing;
`card.js`, what the place card writes, pure so that it is tested without a page; `vague.js`, how well a
location is known, drawn and written (below); `basemaps.js`; `overlays.js` and `remote.js`, the
historical maps; `ink.js`, `ink.worker.js` and `inkfetch.js`, tracing with assistance;
`contributor.js`; `drafts.js`; `resume.js`, what is kept across the page's reload for a permission,
below), and its engine `src/engine/chora/` (`store.js`, `view.js`, `draw.js`, `save.js`, `geo.js`,
`trace.js`, and `ink/`, the pixel work of tracing with assistance). It publishes its state on
`window.__chora` for tests.

**Chora in the page.** What the host gives it (`mountChora`'s `host`), and what it shares:

- **Its data is the page's.** Chora shows the files chosen in step 1 (`host.files()`, and the page's
  `choose()` tells it, `chosen(files)`, each time they change): opened at once, with no reload and no
  offer to click; while it is hidden they are opened when it is next shown, so that no dataset is read
  for a map no one is looking at. Step 1 stays above the map, folded to its line once a file is
  recognised (`#chosen-line`, with "Change"); with none chosen, its drop zone, and the kept file's
  offer, are there. Chora has no "Choose your data" of its own. A reload for a permission keeps
  the page's files (below), and Chora opens them again.
- **Its save is the page's.** A save that passes the version check hands the file it wrote to the
  page (`host.saved(file, base)`, `choraSaved` in `src/page/chora-panel.js`): chosen in step 1 as if just dropped,
  and kept as the user's own choice is (the kept file, below); and, in a workflow at its step `place`,
  Methodos completes the step with it (`placed()` in `src/methodos/by-hand.js`), by reference, the file
  kept as a run's output is, when `base`, the dataset Chora had open, is the one that went to the step
  (by size and SHA-256). Saved from another dataset (chosen in step 1 while Chora was shown), the step
  is not done, and the tracker and the save say why. The file handed over is first moved out of the
  worker's `chora-outputs/` (which every save clears as it starts, and where a refused save is
  removed) into a folder of its own under `chora-saved/` (`keepSaved`), so that step 1 still reads it
  after a later save, refused or not, even of the same name; it is removed once neither the page nor
  Chora has it (`forgetOtherSaved`), and with working data not kept, at Chora's next start. Chora says so under the save (`CHORA_HANDOVER` in
  `words.js`, and Methodos's words: "… is chosen in “Choose your data”, for the other tools. The
  workflow's step “Draw or trace the places still without a location” is done with it, and the workflow
  goes on to “…”: leave the map to carry on."), and while the file is read through for its SHA-256 it
  says "Choosing it in “Choose your data”…" (`state.handedOver` after). Until the file is saved to disk
  and its drawings let go, Chora keeps the dataset it has open, with its drawings (choosing the file
  handed over again in step 1 opens nothing); once they are let go, and the page still has the file
  chosen, Chora opens it as its dataset (`rebase`: the place and the view kept, drawings made since the
  save carried over, `state.rebased`), so that the next save builds on it and holds both saves'
  drawings.
- **The page's Permissions panel, theme, tooltips and Methodos tracker** are Chora's: it registers its
  reload hooks with the page's module (keeping its files, place and view, and saying what a reload
  would lose, only while it is shown), takes the canary's answer from `permissions.enforced()`, asks
  WHG through the page's one lookup (`host.lookup`, and `host.onRefused`, so that a refusal stops the
  adoption's request as it stops Krisis's), and adopts within the workflow's Scope (`host.scope()`,
  Methodos's own, read through `normaliseScope`). The workflow's title and step are the tracker's, in
  the rail beside the map, and the centre's title above it; at the step `place` both offer "Open Chora"
  (the tracker's `#methodos-chora`, not shown while the map is).
- **Its worker is its own**, as before (`init` with `pool: 'chora'`), so that its working copy and the
  page's runs are apart: Chora's working database and the page's are both open at once, in one tab.
- **The layout** while Chora is shown is in "The page's layout", below.
- **What went with its own page** (Stephen, 13 October 2026: "At this prototyping stage I don't want to
  start accruing sticking plasters"): `chora.html`, its entry in `vite.config.js`, its masthead and its
  Permissions panel; the hand-off of the files chosen on the main page (`src/chora/handoff.js`, through
  IndexedDB) and the hand-back of a saved dataset to a workflow (`src/chora/handback.js`, with "Back to
  the workflow" and the tracker's "Take the dataset back from Chora"); "Back to PLATO tools"; the
  address `#workflow=<id>` that took a workflow up on the way back; the main page's way of knowing it was
  back from Chora (the `plato-tools.to-chora` mark in sessionStorage, the referrer, the kind of
  navigation, and the back-forward cache's `pageshow`), and with it the kept file chosen again by itself
  on a return; and Chora's own few words of the workflow (`trackOf`). Records the page split left in
  this browser's IndexedDB (`plato-tools-chora`, `kv`: `chora-handoff`, `chora-handback` and
  `chora-handoff-alive`) are let go when Chora next starts, with what was kept for a reload
  (`takeResume`). A project saved before with a hand-back in it still opens (the format is
  unchanged: docs/project-file.md): at Chora's step the tracker names the file Chora had saved, to be
  chosen in step 1, and the step is done by hand.
- **Kept across a reload for a permission** (`src/chora/resume.js`; the policy is written at load, so a
  site allowed is reachable only from the next one): while Chora is shown, the page's files (step 1's,
  which after a save are the file saved, not the dataset it was saved from), the place chosen, where the
  map was and the historical map waiting, in IndexedDB (`plato-tools-chora`, `kv`, `chora-resume`),
  taken once and not used if older than two minutes. The files are read into memory BEFORE the record is
  deleted: in WebKit a `File` given back by IndexedDB reads from the database's own copy, which goes with
  the record, so that the file could not be opened a moment after ("The object can not be found here"; 4
  reloads of 15 on the deployed site, December 2026). Files of more than 100 MB in all (`READ_MOST`) are
  not read whole: their record is left, and goes when Chora next starts. The page
  comes back to `#chora` (a reload keeps the fragment); Chora waits for what the page chooses as it
  starts (`host.settled`, Methodos's `takenUp()`: a workflow taken up chooses its step's file) and opens
  that, or, when the page chose nothing, the files kept, chosen in step 1 again. The page's own reload
  hook says the chosen files would be lost unless Chora is shown with them open (`holds()`): not while
  it is starting, or its engine is in another tab.
- **Words.** What Chora shows is in plain words, in a scholar-facing workflow or not (November 2026): a
  statement about a place (not an attestation), a web address (not an IRI or `@id`), a suggestion and a
  match (not a candidate and an identity), the background map (not the basemap), the version check (not
  Mneme), "the map" (not Chora), a line and an area (`shapeWord` in `card.js`, not GeoJSON's names). The
  words are where they were: `CHORA_ADOPT_PAGE`, `CHORA_ADOPT_TEXT`, `CHORA_TRACE`, `CHORA_TEXT` and the
  `chora…` functions in `src/engine/words.js`, `CARD_SAID` in `src/engine/plain-panels.js` (one table now,
  no longer laid over another), the permission's in `src/lib/permission-words.js`, and the rest in the
  modules' own templates. Of the plain layer only what a search sends is still laid over Chora's own
  (`PLAIN_ADOPT`: in a workflow, without the type and the gazetteer's ids). The notes Chora writes into
  a dataset (`choraDrawingNote` and the others) are part of the record and are not reworded: they still
  say "basemap" and "(Chora)". A term a user must type into a file stays, with what it is (`uriSpace`,
  `base_uri`, once, in `CHORA_TRACE.noOpenBase`); "georeference" stays, and is explained where it is first
  met (the Historical maps panel, and the box for one). `test/chora-plain.test.js` holds every table to it,
  with the written notes as its control.
- **Tests.** Chora's browser checks open it in the main page (`chora_boot` in `e2e/app_test.py` goes to
  `#chora` from another page, so that the page loads afresh, and chooses the files in step 1); the
  checks of Chora in the page are `chora_layout_checks` (no map code before it is opened; the tools rail
  folded and the workflow rail kept at 1440 × 900; "Tools ▸"; leaving; a reload at `#chora`; step 1's
  line above the map at 1440 and 600 px; the map's code refused, then the reload offered), and, in
  `chora_seams_checks`, the file chosen shown at once with no reload, leaving by "Leave the map" or the
  browser's Back (a line being drawn stopped), and, in a workflow, "Open Chora", a reload at `#chora`, a
  save from another dataset that does not do the step, a save that does the step `place` with the very
  file it wrote, and reloads for a permission (while Chora starts, the file said lost; open, nothing,
  and the file, place and view back; after a save, the file saved kept in step 1). In `chora_draw_checks`,
  a second save after the first's drawings are let go holds both, and a refused save leaves step 1's
  file readable.

- **The kept file** (`src/lib/kept-file.js`; Stephen, 12 October 2026: "Users would find it useful to
  have their data kept indefinitely"). While "Keep my working data" is on, the latest file (or files)
  the user chose in step 1, dropped, picked or pasted, taken with "Use it", or saved in Chora, is copied
  into OPFS, once the browser has said there is room for it and a margin, a tenth and a megabyte
  (`navigator.storage.estimate()`); with too little, or a write refused, nothing is kept and the line
  under "Choose your data" names the file and says to choose it again (a later choice that is kept
  clears that line; a result for a choice no longer the latest is not said).
  - **Its folders.** Each choice is written into a folder of its own, `kept-file-<time>-<count>` (`0`,
    `1`, … and `about.json`, `{ kept: 1, chosen, files: [{ name, size, type }] }`, written last so that
    a half-written copy is never taken for one); only once it is whole are the folders of earlier
    choices removed. So the last choice stays kept while the next is written (a reload meanwhile loses
    neither), and a folder left over (a removal that failed, a write never finished) is swept when the
    store is next read: older whole choices and damaged ones at once, unfinished ones once they are ten
    minutes old (another tab may be writing one).
  - **One queue, and the setting asked again.** Every write and removal, from any store in the page
    (the page's and the Permissions panel's), goes through one queue, so that a "Forget it", "Clear
    them" or the setting turned off is never overtaken by a keep in flight; and a keep asks the setting
    again (`keep()`, given by the page) once its files are written, before `about.json`: turned off
    meanwhile, nothing is kept (`'off'`). At the page's start with the setting off, whatever is there is
    let go.
  - **Whose choices.** The user's own (`keepChoice` in `src/page/kept.js`), a dataset saved in Chora among
    them, never a file the page or a workflow chose for them. A new choice replaces the kept one. **One
    copy at a time:** while a workflow is followed (`methodos.following()`) nothing is written here,
    since the workflow keeps its own copy under its record (and an earlier kept choice goes, as it is no
    longer the latest; the kept file itself, chosen again with "Use it", is left while the workflow
    copies it). When the workflow lets its file go (Leave, or another workflow followed), Methodos hands
    the File it still holds over (`page.letGo`, before its own copy is dropped), and it is kept here
    once.
  - **How long.** With no time limit, until the user forgets it ("Forget it" under "Choose your data",
    or in the Permissions panel, which lists it with its name, size and date), "Clear them" in the
    tracker, the setting turned off, or another choice.
  - **Read back as checked** (`aboutOf`): the format, names the page can show as they are, sizes, each
    file there at its size, and a media type of the plain shape `type/subtype`, at most 100 characters;
    anything else is let go.
  - **Two tabs.** A change is told to other tabs through localStorage (`plato-tools.kept-file`, a time
    stamp alone), and their line is drawn again. "Use it" compares the kept file with the one its line
    names (`sameAbout`): if another tab has changed it since, the line is drawn again, and nothing is
    chosen.
  - **Offered, never chosen silently**, on a new visit, a reload (at `#chora` too), or any Back or
    Forward, unless a workflow taken up chooses its own file (`keptAtStart`, after `methodos.takenUp()`):
    `#kept-file`, above the drop zone, `role="status"` (announced politely), "Kept from last time:
    parishes.csv (313 bytes), chosen 12 Oct. [Use it] [Forget it]" (`keptLine`). "Use it" chooses it as
    if just dropped; "Forget it" lets it go and the line goes (the focus moves to the heading). A file
    chosen any other way takes the line away.

- **The worker** is the page's engine, a worker of Chora's own, with commands of its own, sent one at a time: `chora-load`,
  `chora-search`, `chora-overview` (every place's point, at most 50,000), `chora-place` (one
  place's view, with its identities as Krisis reads the whole dataset), `chora-save`, `chora-mint` (a
  traced place's address, below) and `chora-export-places` (the places of a map made, below).
- **The session database.** `chora-load` reads the dataset with `run()` and `options.sink`, so every
  format arrives as place-centric records, and writes each to `/chora.sqlite3` on the origin
  private file system, with the boxes and points of its current geometries and the names it is
  searched by, settled at the end of the file, where what is retracted or superseded is known. One
  dataset at a time.
- **The search box** finds a place by its label or any current name (toponym or romanized; not
  denied, retracted or superseded), by part of it, in dataset order, each place once. A name's
  `sourceLabel` (the name as the source prints it) is not searched. Both sides are folded
  (`fold` in `src/engine/chora/fold.js`): NFKD, marks dropped, lower case, so case, accents and
  compatibility forms aside (ﬁ fi, ſ s, µ μ); œ, æ, þ, ð and ß as oe, ae, th, th and ss; ς as σ;
  U+0000 and U+0001 dropped. What it gives is a fixed point of FTS5's trigram case fold, which is
  not JavaScript's (it takes ς to σ, ſ to s, µ to μ and the Greek symbol letters ϐ ϑ ϰ ϖ ϱ ϕ ϵ to
  their letters, and SQLite reads U+FFFE and U+FFFF as U+FFFD): tried over every code point, fold
  leaves none that FTS5 would fold further, so the index, the scan and the name shown agree. A place
  found by a name and not its label comes with `matched`, the first such name, which the list shows
  ("Byzantium — also Konstantinoupolis"). The names go to SQLite as they are read (`sx`, a row per
  name, written 64 rows to a statement; and `sxa`, a row per attestation with an `@id` giving the
  range of `sx` numbers its names took, kept only until the withdrawn names are taken out and then
  dropped, its pages used again by what is made after it); then one row per place holds its
  folded label and names joined (`sf`), apart from the records. A query of three letters or more is
  looked up in an FTS5 trigram index of `sf` (`sft`, which does not copy its text), as one phrase; a
  shorter one scans `sf` with `LIKE`. A page goes on from the last place of the one before (`after`,
  and the reply's `next`), not past an offset. The count is made once per query (folded) and kept;
  it costs what the hits cost, so the first page of a query that matches many places is the slow
  one. The page's queue to the worker (`queue.js`) sends only the latest of the new queries waiting,
  so a place chosen is not kept behind searches nobody will see; Next and Previous are each sent, the
  page they ask for worked out when they are sent (so Next clicked twice goes on two pages), for the
  query there when they were clicked: if the box holds another by the time they would be sent, they
  send nothing (`pageRequest`), since a page of the new query worked out from the pages of the old
  would be neither's. A reply is shown only if it is for the query its request was made for and that
  query is still in the box (`answers`). The list's state is `window.__chora.lastSearch`.
  - *Measured*, on synthetic places made by a script (three attestations each, two names and a
    romanized form in each, one attestation in fifty retracted), read into an in-memory database by
    sqlite-wasm under Node: at 50,000 places, dropping the attestation ids from `sx` took it from
    30.6 to 13.5 MB and the whole database from 91.1 to 73.9 MB. At 540,000 places (a database of
    800 MB: records 443 MB, `sx` 148, `sft` 126, `sf` 54): the first page of a query of three
    letters or more, count included, 14 to 31 ms for 5,600 to 89,000 hits; of one or two letters
    matching nearly every place, 96 to 147 ms; any later page about 2 ms. An independent review
    measured about 200 ms for the count of a common trigram at DEEP's scale, once per query.
    Earlier, on 540,000 synthetic places of about 1.9 KB each in a 1.6 GB database on disk (Node's
    SQLite, with the attestation ids still in `sx`): labels alone took 450 to 1,000 ms a search and a
    deep offset up to 900 ms.
  - *What names cost to load*, measured by timing `load()` over the same kind of synthetic file
    (20,000 places, 146,800 current names after the label and repeats within an attestation are
    left out; in-memory sqlite-wasm under Node, database size as `page_count` × `page_size`, the
    branch and `main` run alternately, two loads a run, on a shared machine): `main`, which
    searches labels only and has no `sf` or `sft`, loads it in 3.5 to 4.4 s to an 18.4 MB
    database; with the names and their trigram index, 5.6 to 6.3 s and 34.9 MB. So names cost
    about 2 s and 16.5 MB per 20,000 places here: about 100 µs and 0.8 KB a place, or 14 µs and
    110 bytes a name, of which `sx` is 6.4 MB, `sft` 5.9 MB and `sf` 2.4 MB. Writing `sxa` a row
    per attestation and not a row per name took the load from 6.4 to 6.7 s to 6.1 to 6.4 s, and
    writing `sx` 64 rows to a statement to 5.8 to 6.0 s; the database is the same size.
- **The place card** shows each attestation with its status (`view.js`). A relation that names its
  target only (`relatedLabel` with no `relatesTo`, PLATO #18: "in the Delta") is shown by its name,
  as text: it is looked up nowhere, links nowhere, and never places the place on the map; the
  store's list of related places (`p.rel`) holds addresses only. An attestation whose
  `timespanRole` is `EvidenceSpan` (PLATO #20) dates the texts that mention the place: its timeline
  entries are `evidence: true`, written "mentioned in texts dated …" and drawn hatched, with a
  legend only when there is one, and it is never a location's own date. `WhenTrue`, the default,
  and any role PLATO does not define are shown as the date of the claim. A location given only
  relative to other places (a `qualification` with `relativeQualifier` or `relativeTo`, one anchor
  or a list, #19, and no coordinates) is a line under Locations in words, with its distance and
  bearing when given. An anchor that is a place of the dataset is a link to it, any other its
  address's last segment, so the source's own words follow where it gives them: in PLATO's
  Trismegistos example neither anchor is a place of the dataset, so the card writes "between 2207
  and 1767, as written “between U01 Assuan (2207) and U01 Philai (1767)” (relative; not drawn)".
  It is never drawn and never places the place on the map. A location with coordinates and a qualification is drawn, as before; one
  with coordinates Chora cannot draw (a WKT polygon) and a qualification is not "only relative",
  and is left out as it was. A name
  is written with its language tag (else its script), its romanised form, and the system of
  transliteration where one is named (#21: "Sṯt (egy-Latn-t-egy-egyd) in Egyptological
  transliteration" for a Demotic name known only so; with a romanised form the system is that
  form's), and with what it denotes where that is not a toponym alone (#22: "Agrianes toponym,
  ethnonym" for the land of a people, "Agrian demonym" for its inhabitants). A `HomelandOf`
  relation (#22) is written as any relation is, by its type's name. The card's words are pure
  functions in `src/chora/card.js` (`nameItem`, `relationItem`, `locations`, `timeline`), tested
  without a page; `test/chora-view.test.js` and `test/chora-card.test.js` also run PLATO's own
  Trismegistos example (`schemas/examples/place-centric-trismegistos.json`, read from
  `PLATO_REPO`, so a missing checkout fails them) through the view and the card, with the expected
  words taken from the example.
- **How well a location is known** (Issue #16; WHG's place#64 and place#9), drawn for the chosen place
  only (`src/chora/vague.js`, pure but for drawing on a canvas context it is given). PLATO says it two
  ways, and the map draws each, and nothing it does not say: a location with no `spatialPrecision` has no
  mark and no casing, and one with no `precisionKm` no circle.
  - **Around a point, a mark per `spatialPrecision`** (a point, and each point of a MultiPoint), told
    apart by its form: `exact` four ticks out from the point; `approximate` a whole dashed ring;
    `uncertain` three small hollow rings a third of a turn apart round the point, and no ring;
    `historical_approximate` the dashed ring broken at the top right, where an hourglass sits in a badge
    (radius 8, the glyph 12 pixels tall) clear of the status's disc. Dark ink on white, so that no colour carries the meaning and
    they read on a light basemap and a dark one (CARTO's Dark Matter); a dashed ring's white is unbroken
    under its dashes, so that a gap shows white and not the map. The status keeps its colour, fill and
    dashes on the disc inside the mark, as before. `drawMark` draws each on a 2D context, 44 pixels
    square: the map makes its images with it (`chora-precision-<value>`, added again at every
    `style.load`, since a new style has none; drawn at twice the size for a finer screen), and the key
    draws the same marks with it, so that the two cannot differ. The values are `PRECISIONS` in
    `src/engine/chora/draw.js`, which the unit test holds to the pinned schema's enum.
  - **On a line, or an area's outline, a casing per `spatialPrecision`**, and no mark (a line or an area
    has no point for a mark to sit around): under the status's own line, an ink line 8 pixels wide
    (`LINE_CASING`) on an unbroken white one 11 wide, in the precision's pattern (`LINE_DASHES`, in line
    widths as MapLibre's `line-dasharray` has them): `exact` solid, `approximate` dashed, `uncertain`
    round dots whose period is twice the casing's width (so that they never run into a band),
    `historical_approximate` dash and dot. One layer per precision (`chora-vague-casing-<value>`, and
    `chora-vague-casing-white` under them), so that the status keeps its own line's dashes on top. The
    key draws a sample of each with `drawLineSample`, from the same constants.
  - **A circle of `precisionKm`** around a point, or each point of a MultiPoint: `circleAround` in
    `src/engine/chora/geo.js`, 64 points at that great-circle distance on a sphere of the earth's mean
    radius (6371.0088 km), wound anticlockwise (RFC 7946), drawn as a polygon on the ground, so that
    MapLibre projects it with everything else and it is the right size at every zoom and latitude (a
    radius in pixels would be right at one zoom and one latitude only). Its longitudes run on past 180
    across the antimeridian, and a circle that holds a pole is closed through it. A radius reaching past
    the equator by more than the centre's own latitude (km / R ≥ π/2 + |lat|, `circleTooLarge`) is not
    drawn: as a polygon it would fill the far hemisphere. Faintly filled in its status's colour, edged
    with dots, which no status's line uses, under the place's own geometries. **The view is fitted to
    the circles too** (`unionBbox` of the place's box and each circle's `bboxOf`, at most zoom 9, in
    `selectPlace`): fitted to its point alone, 25 km is some 650 pixels away and the circle off the map.
    PLATO defines `precisionKm` for points (how far the true location may be) and for polygons (the
    boundary's uncertainty), which a circle would not show; of a line it says nothing, and **reading a
    line's as its boundary's, as an area's, is the tools' own**. A line's or an area's radius is written
    on the card and not drawn. Where a location gives a list of precisions or radii (PLATO allows one
    "for heterogeneous geometries"), the first is drawn and written, as the view keeps it.
  - **Layers and cost.** One GeoJSON source more, `chora-vague` (`setPlace(fc, vague)`, from
    `vagueFeatures(view)`): `chora-vague-circle` (fill) and `chora-vague-circle-edge` under the place's
    geometries, `chora-vague-marks` (symbol, icons only, no glyphs) above its points; the casings read
    `chora-place`, whose features carry `precision` (`placeFeatures`). A denied location's mark, casing
    and circle are faint, as its geometry is. Nothing is added per feature to the page, and the overview
    (every place's point, up to 50,000, clustered) is drawn as before: its index (`pov`) holds no
    precision, and a place's several locations may differ in it. `window.__chora.vague` counts the marks
    and circles of the place shown, and is reset to none when a dataset is opened.
  - **The key**, `#chora-map-key` at the map's lower right, shown once a place is: a line saying that each row
    shows a point's mark and then a line or an area outline drawn like this; each precision, its mark
    around the disc of a point as the map draws it and its casing under an asserted line, named in words
    with PLATO's gloss (`keyRows`); the circle ("points only"); and "No mark". Its symbols sit on a patch
    of the basemap's grey in both themes, as the map itself does not change with the theme; the panel
    round them follows it. Closed at first, one line to open, so that it covers none of the map until it
    is wanted (open, it took a corner of the map that a click to draw could land on); on a map narrower
    than 34rem it is at the top right, under the zoom buttons.
  - **The card** names the precision in words with PLATO's gloss and how far out the location may be:
    "Point, approximate (estimated from maps or descriptions), to within 25 km", "to within 10 m"
    below a kilometre, "to within 12,000 km (too large to draw)" past `circleTooLarge`; for a line or an
    area, "boundary to within 2 km" (`precisionWords` in `card.js`). A value PLATO does not define is
    written as given.
  - **The attribution** (MapLibre's, on the map) is dark on its pale ground in both themes, written out
    and in the compact button: it inherited the page's light text in Dark, on a map that stays light.
  - **Not drawn, by design**: directional relations ("south of", "on the way to", place#64), which PLATO
    has not settled; `relativeQualifier`'s `Near`, `Beyond`, `UpstreamOf` and `BetweenXAndY`, which stay
    a line in words on the card as before (#19). A place with no location of its own is shown by the
    places it is related to, or its country, as before. Your drawings (Terra Draw's) are not styled by
    the precision chosen for them.
  - **Tests.** `test/chora-vague.test.js`: every point of a circle that many km from its centre by an
    independent haversine, at the equator, 30°, 60°, 80° and southward; its radius in Web Mercator
    pixels at three latitudes and two zooms; the antimeridian and the poles; every ring anticlockwise
    (its reverse, the control, clockwise); no circle past `circleTooLarge`, and the card's "(too large to
    draw)"; each mark drawn differently in ink and white only; each casing's pattern, dots at least
    twice the casing's width apart; the key; the card's words. In the browser (`chora_vague_checks` in
    `e2e/app_test.py`, on `test/fixtures/chora/place-centric-vagueness.json`): as the place is chosen,
    the circle's edge on the canvas every way from the point (inside, then outside); a pixel inside it
    that changes when its fill is hidden, beside one outside that does not; its rendered edge, found by
    halving between a point inside and one outside with `queryRenderedFeatures`, within 3% of its km at
    zoom 6 and 8, east and north, at 59.9° north; a precise point drawn with its mark and no circle beside
    one with a circle; each value PLATO's schema defines drawn in its own image, and a line cased in its
    precision's pattern alone, with no mark; the key's entries; the card's words.
- **The overview** reads a covering index of the places with a point (`pov`), not the records.
- **A pool and an outputs folder of its own.** A SQLite SAHPool holds every file in its folder open,
  so a second tab on the same pool cannot start. Chora asks its worker for its own pool
  (`init` with `pool: 'chora'`, `.opfs-sahpool-chora/`), and saves to `chora-outputs/`, since a run
  clears its outputs folder when it starts: the page's runs and Chora's saves, in one tab, never lose
  each other's file. Two tabs with Chora open still share one pool, and the second's Chora cannot start:
  Chora's `init` takes the pool at once, and when the browser refuses a file another tab holds
  (`createSyncAccessHandle`: a `NoModificationAllowedError` in Chromium and Firefox, an
  `InvalidStateError` in WebKit, which means other things too and is taken for this one only if a new
  file of no one's is granted: `heldElsewhere()` in `src/engine/held.js`, whose `askForEach()` asks for the
  files one at a time before a pool is installed, so that a tab refused keeps none of them) the worker's error says `kind:
  'pool-busy'`, and Chora says it is open in another tab (`CHORA_TEXT` in `words.js`), not
  the browser's words, and opens nothing chosen there; the page's own tools work in that tab as ever.
- **Saving** writes the whole dataset as PLATO JSON Lines, `<input>.chora.jsonl`, if it was read
  from them, and otherwise as PLATO JSON, `<input>.chora.json` (`choraSavedFormat` in `words.js`,
  which the page's button and its note on the saved file follow too), each record as it was
  read with its drawings appended as new attestations: one `run()`, a conversion to that format
  whose `options.augment` puts each place's drawings after its own attestations. JSON Lines keep
  every line in its place, identity relations among the places included, and are the smaller file.
  The pipeline does not check what `augment` adds, so drawings are checked against the pinned JSON Schema, and
  against the places the dataset has, before anything is read or written. A drawing for a place whose
  `attestations` are not a list (the schema refuses it, and Chora still opens it) is refused, naming
  the place, since it could only replace them. Problems the writing finds are shown even when Mneme
  passes, as it compares attestations and nothing else.
- **Refused before the version check.** A run whose report says the file cannot hold what was read
  (`refusalOf` in `save.js`: the kinds Mneme calls not read, a line that could not be read, and, in the
  report of the writing only, what the writer itself left out: `attestation-centric`, an
  attestation-shaped line of a place-centric file, which the PLATO JSON (Lines) writer drops, and
  `identity-relations-lost`, held back by the PLATO JSON writer where its working database could not
  be had) stops the save before Mneme,
  which is ~90% of a save's time (14 minutes of DEEP's) and could only fail: the file written is
  removed (`discard`), nothing is offered, and the page says why (`chora-not-kept`). A dataset whose
  opening was incomplete (`readIncomplete`: cut short, or a reader that read on past part of its
  input it could not read, such as a sheet of the tables) is refused before anything is written, as
  not read to the end (`chora-unreadable`), with that reading's errors as why; this is tested before
  the opening's report, which then also holds `unreadable`. One whose opening read to the end and
  reported such a problem is refused before anything is written as `chora-not-kept`. A write that
  ends incomplete is removed in the same way, and the report begins with the refusal, then the run's
  own problems: `chora-not-kept` when the dataset was read to the end and the writer left its file
  short (`identity-relations-lost`), else `chora-unreadable`. Problems of the data itself (a place
  the schema refuses) do not stop a save.
- **A write that stops part-way** (a gzip cut short: `run()` catches the `DataError`) or ends knowingly
  short returns no outputs, and leaves the file it was writing. `run()` closes every output it opened
  and did not close (the browser cannot remove a file whose access handle is open); removing the file
  is `save()`'s job. It gives the run an `env.output` that keeps the name of each file opened, and,
  with no outputs to go by, removes the file by those names and the name expected (`discard`).
- **Known: a save cut off with its page** (the tab closed or crashed mid-save) leaves its partial
  file in `chora-outputs/` until the next save, which clears that folder first. Opening a dataset
  leaves the folder as it is, and a partial file cannot be told there from a completed save without a
  record of which saves completed. A save that completed and passed is not there: it was moved to
  `chora-saved/` when it was handed to the page.
- **Progress** of a save is shown under its button, step by step: each event from `save()` says
  which (`save`: `finding`, `writing`, `checking`) and, where known, how many attestations that step
  reads (`total`), in words by `choraSaveProgress`.
- **Storage.** Before a dataset is opened and before it is saved, the page estimates what it needs
  (`src/engine/chora/storage.js`, from the full DEEP run: to open, about 1.3 times what is read, and
  about 2 times for RDF, which needs a triple store beside Chora's database; to save, the file and
  Mneme's ledger, about 2.3 times the records, and a triple store again for RDF), and warns plainly
  when `navigator.storage.estimate()` says too little is left. A triple store is counted wherever the
  pipeline uses one (its `needsStore`: RDF, attestation-centric PLATO, W3C annotations, TEI, and a
  CSV or plain GeoJSON whose column matching finds the places' web addresses), from the format
  detected, not the name. A CSV or GeoJSON is counted as read by address before it is opened (its
  columns are not matched then, so the estimate errs toward a warning), and as the opened dataset was
  read when it is saved (`loaded.input.profile`, from `genericProfile`). A file is gzipped when its first two bytes say so, whatever its name.
  A gzip of one member is read at the size its trailer gives (ISIZE, the size modulo 4 GB), unless
  that is less than 4 times the compressed size, when the larger of it and 20 times (DEEP's ratio) is
  taken; a gzip of several members (bgzip, known by its first header, or any whose last 64 KiB holds
  another member's header) has only its last member's size there, so the same fallback is taken.
  Chora does not ask the browser to keep its storage (`navigator.storage.persist()`), whatever the
  dataset's size: Firefox shows a permission prompt for it, and the tools add no consent prompts of
  their own. Persistent storage is to be offered in the toolbox's Permissions window. A unit test
  (`test/chora-scale.test.js`) finds no call of it in `src/`, and an e2e check records none while a
  dataset read at 210 MB opens, with its space warning given.
- **A place's key** is its `@id`, or `#n` (its position among the records) when it has none
  (`placeKey` in `store.js`). Loading and saving both count the records `run()` gives, in the same
  order and by one rule (`keyer`: every record counts, and one that is not a place has no key), so a
  place without an address is found by the same key in each. A place given twice under one `@id`
  gets its drawings at the first, which is the one Chora shows. A place of the tables has
  the address made from its `place_id`, encoded as PLATO says, the same when read to load and to
  save.
- **Mneme is the oracle.** The same run then compares the input with the file written (`verify()`
  in `save.js`): nothing lost or changed, whatever the dataset's status, nothing that identifies or
  describes a place changed or removed, and exactly as many attestations added as were drawn. A
  dataset with no attestations yet, a list of places to locate, leaves Mneme nothing to compare,
  which it reports as a problem: for a save that is the one problem allowed, and the counts must
  still show exactly the drawings added. On a save that passes, the page says whether the file is a
  conversion, and shows what the writing of it reported, which Mneme cannot see. The append-only rule is shown kept, by the check a publisher
  would run, not assumed.
- **Drafts** are kept in the origin private file system, `chora-drafts/`, one file per dataset,
  named by a hash of each input file's name, size and last change. A drawing made on a copy of the
  world (longitudes past 180) is moved back onto it whole (`wrapLongitudes` in `draw.js`), and one
  across the antimeridian is refused when it is finished, in words, as the save would refuse it.
  The file a save wrote is offered only while the drawings are those it holds. Saved through the save
  dialogue, which returns once the file is written, the drawings it holds are let go; saved as a
  download, which the page cannot see finish, they are kept until the user says the download is complete.
- **The basemap** is Natural Earth, served from this site from `public/basemap/`. Every address in
  its `style.json` begins `{base}/`, which the page replaces with the folder's address as text,
  since `URL()` would escape the braces of the glyph template. `node scripts/build-basemap.mjs`
  rebuilds it from pinned commits, refusing any download whose sha256 differs, and records inputs
  and outputs in `sources.json`; on the same pins it reproduces the committed files byte for byte.
  [public/basemap/README.md](public/basemap/README.md) has the rest.
- **The privacy guard.** MapLibre's `transformRequest` is the permissions module's (see
  [Permissions](#permissions)): it refuses any site but this one and those of the basemap shown whose
  permission is allowed, at every request, and Chora counts each refusal (`window.__chora.blocked`).
  Beneath it is the page's Content Security Policy, and MapLibre's worker is made from a `blob:`
  (`blobWorkerUrl`) so that its requests are under the policy too.
- **Other basemaps** (OpenFreeMap, Ancient World (CAWM), Roman Empire (DARE), OpenStreetMap, CARTO, or a pasted style or tile address) are
  used only once their permission is allowed: `basemap:<provider>` for a built-in one, whose sites
  are all in the module's `REGISTRY` (a style's sources, glyphs and sprites may be on sites other
  than its own: CARTO's are on `tiles.basemaps.cartocdn.com`, and its TileJSON's tiles on `tiles-a`
  to `-d`), and `basemap:<site>` for each site of a pasted one. Chosen before then, the basemap is
  remembered as the one wanted (`basemaps.wanted()`), the map stays as it is, and one "Needs
  permission" line opens the panel at it; allowed, it is used from the next load, and the page
  reloads with the files, the place and the view kept (`keepForReload` and `takeResume` in
  `resume.js`, above). Withdrawn, the map goes back to Natural Earth at once; set to Never, the basemap is
  not offered. A pasted style is read by the page, through the module's `fetch`, once its own site
  is allowed; any further sites it names (`styleOrigins`) each get a line, and the map does not use
  it until they are allowed too. Sites named only by a TileJSON are not found this way, and are
  refused. The chosen basemap and pasted ones stay in `localStorage`. **A pasted basemap is never used
  without a click in this load** (`basemaps.automatic`, `current({ chosen })`, 1 October 2026): its
  address, its permission (`added`) and its being the one chosen are all in storage that any page of
  the site's origin can write, so at load, and when a permission changes (which may be another tab's
  doing), the map stays on Natural Earth, the site is asked nothing, and one line names it as the
  remembered choice with "Use it now"; the user's click (that button, its radio, or pasting) uses it,
  for this load. A provider of the `REGISTRY` (OpenFreeMap, CAWM, DARE, OpenStreetMap, CARTO), whose sites are
  fixed in the code, loads as before. After the reload for a pasted site's permission the click is
  needed again, which is the cost of the rule. A basemap whose style cannot be loaded
  gives way to Natural Earth, and the page says why ("… could not be loaded from <site> (…)"). So does
  a raster one none of whose tiles loads: its style is made here (`styleFor`), so it always loads, and
  `map.js` counts its tiles from each `setStyle` instead; once the map is idle with none of them
  loaded and one failed (a refused one is not a failure), that is the style's failure. One tile
  failing among others loaded is not. A map error goes to the console with only the
  site of its addresses, since a key may be in the query or the path. A drawing's note names the
  basemap it was drawn on if it is a built-in one, and a pasted one only as such. CARTO's key is given at build time as `VITE_CARTO_API_KEY`, and without it CARTO
  is shown disabled. It is to be scoped by referrer to the site's address (`https://plato.pelagios.org` since the tools moved there in November 2026: a key scoped to `https://pelagios.org` alone, as it was before, does not work there), so it never works on
  localhost and no test may need it. Vite writes it into the built page, where anyone can read it:
  the scope is its protection. Never commit it (`.gitignore` does not cover `.env` files). It is to
  reach the build from a GitHub Actions variable, which `pages.yml` does not yet pass.
- **Ancient World (CAWM)** (`cawm`, added 14 October 2026) is the Consortium of Ancient World
  Mappers' raster tiles, `https://cawm.lib.uiowa.edu/tiles/{z}/{x}/{y}.png` (256-pixel PNG, XYZ,
  Web Mercator, CORS `*`), in a group of its own. Its TileJSON (`index.json`) gives zooms 1 to 11, and
  zoom 0 is not there (404), so its source says `minzoom: 1, maxzoom: 11` and the map's own zooms are
  untouched: MapLibre draws zoom 11's tiles larger beyond 11, and below zoom 1 the map shows no
  basemap. Its licence is CC BY 4.0, as its site says, and is kept on the basemap as
  `licence: {iri, credit, confirmed: true}` (`credit` is their suggested citation), the shape the
  export of #37 is to read; no other basemap carries one yet. The tiles are made for the ancient
  Mediterranean and Middle East: elsewhere their water may be missing or wrong (the site says another
  region may need water polygons of its own), and the chooser says so beside its name (a basemap's
  `note`). The raster wrapper has no `glyphs`, and needs none: nothing Chora draws over a basemap
  has text (the precision marks are a symbol layer of icons alone). **Known risk: the
  server's TLS chain is incomplete** (14 October 2026: `curl` without `-k` fails with "unable to
  verify the first certificate"). Browsers usually repair it by fetching the missing intermediate
  (AIA), but one that does not refuses every tile; the map then goes back to Natural Earth and says
  that it could not be loaded from `https://cawm.lib.uiowa.edu`, as above. Its e2e checks answer its tiles by a route, and a failed
  connection by `route.abort('failed')`. Scope's drawn area is on Natural Earth alone, with no
  chooser, so CAWM is not offered there.
- **Roman Empire (DARE)** (`dare`, added 15 October 2026) is the Digital Atlas of the Roman Empire's tiles,
  `https://dh.gu.se/tiles/imperium/{z}/{x}/{y}.png` (256-pixel PNG, XYZ, CORS `*`), in a group of its own, under
  `basemap:dare` ("Digital Atlas of the Roman Empire"). Zooms 3 to 11 are there (0 to 2 are 404, 12 is 404:
  measured 15 October 2026), so its source says so. Its licence is CC BY-SA 3.0, as its terms say
  (imperium.ahlfeldt.se, info_api.php), with the credit they ask; a map made on it is CC BY-SA (below).
- **Every preset says what a map made from it may do** (`export`): "Making an open map", below.
- **The gazetteer lookup** (`src/engine/gazetteer/`), shared with Krisis, speaks the W3C
  reconciliation protocol, with the token in the `Authorization` header only. WHG has 16 slots for
  the whole site, so there is one request in flight whoever asks. `createLookup` gives one shared
  lookup per endpoint in a page or worker (`whgazetteer.org` with or without `www.`), and the first
  call's options stand: a later call's differing options are ignored with one `console.warn` each,
  but a later token replaces the token and `token: null` clears it (also `lookup.setToken(t)`,
  `lookup.clearToken()`). A tool reads the token from its one keeper (`permissions.token` in
  `src/lib/permissions.js`) and passes it, rather than keeping a copy of its own. On a page the
  lookup's `fetch` is `permissions.fetch` (cat `gazetteer`), and **every page caller of
  `createLookup` must pass it**: a later call whose `fetch` is another function than the shared
  lookup's (by identity; the platform's `fetch` if the first call gave none) throws a `TypeError`
  ("the WHG lookup on this page already uses another fetch; pass permissions.fetch") and changes
  nothing, rather than be given a lookup that sends past its permissions; a later call with no
  `fetch` uses the lookup's, and `shared: false` may have any. A `PermissionError` that fetch throws
  (told by `name === 'PermissionError'`, or by `retry === false` on any error a wrapper throws) is
  never tried again, except its kind `network` (fetch failing beneath the module: the service was
  not reached), which is no answer and keeps the retries unless it says `retry: false`. The job ends
  at once as a `GazetteerError` of kind `refused` whose `refusal` is the PermissionError's `kind`
  (`never`, `undecided`, `reload`, …) and whose message is its words, token cleaned: "The gazetteer
  was not asked: …", or for `moved` (the request WAS sent, and its answer, a redirect, not used)
  "The gazetteer's answer was not used: …". The lock and the queue are let go and the jobs behind it
  run. A request refused before it was sent is not counted against WHG's allowance: the pacer's
  charge for it is taken back from the ledger before the lock is let go; a `moved` one, which was
  sent, stays counted. What is held when: within a page or
  worker, the shared lookup's queue runs one request at a time, and a request's retries and the
  pauses between them finish before the next request in that page starts. Across tabs and workers,
  each TRY of a request is made holding the Web Lock `plato-tools:gazetteer:<site>`, which covers
  the pacer's read and write of its ledger (and any wait the pacer asks for), the request, and
  reading its answer; the lock is let go before the pause that precedes a retry (after a 429, a 5xx
  or no answer), so another tab or worker may make its request during that pause. What is
  guaranteed about WHG's 600 queries a minute: the pacer's ledger (times and counts per site only)
  is kept in IndexedDB and used only holding that lock, so where a platform has both (browsers,
  pages and workers alike) every tab and worker of an origin shares ONE allowance; in Node, which
  has no IndexedDB, and wherever there is none, the allowance is per lookup; other origins and
  programs are not counted. If IndexedDB cannot be read, refuses, or does not answer an open or a
  transaction within `ledgerTimeoutMs` (5 s), the lookup warns once and counts in that tab's memory
  from then on. A ledger entry dated after now (a clock stepped back) counts as sent now, so it
  never makes a wait longer than the window. Each try of a request is abandoned after `timeoutMs`
  (60 s) and counts as no answer, so a hung request cannot hold the lock for longer than that (plus
  the pacer's wait) per try. Tests use `shared: false` and
  `locks: null`, or a fake LockManager and a fake `ledger`. Every assumption about the World
  Historical Gazetteer, and whether it is verified, is in `whg.js`, so that a correction is made in
  one place.
- **Historical maps** (`src/chora/overlays.js`, `remote.js`): a IIIF image placed by a IIIF
  Georeference Annotation, drawn by `@allmaps/maplibre` (pinned exactly, with a test that the one
  `@allmaps/transform` installed is the version `src/engine/georef/` names; loaded only when a map is
  shown, in a chunk of its own). What is pasted (`parseInput`) is followed to a georeference
  (`resolve`). Every permission a step needs (`iiif:<site>` for a map's servers, `allmaps:allmaps`
  for Allmaps' annotation server) is named at once (`NeedPermission`), before anything is fetched,
  each in a "Needs permission" line under the paste box, so that one reload brings them all; a
  manifest is one step and its images the next. The map waiting, and what is typed in the box, are
  kept across that reload (`keepForReload`) and the map is added after it. A map pasted and maps kept
  (from the last visit, or withdrawn) can wait at once: what they wait on (`mapNeed`) is built by
  `withNeed` from the two parts, each replaced only by its own, so the maps kept, looked at again on
  every change of permission, never take the place of the map pasted; the reload hands over both
  (`reloadHandOver`: the map pasted, and, for the record only, whether maps kept waited: they are
  looked at again after every load whatever it says), and after it the maps kept are
  admitted again and then the map pasted is added. A permission set to Never
  is done without: the maps that need it are not shown, and nothing is said of them, but a map just
  pasted says it is set to Never. With no georeference, Allmaps is asked only from "Look for a
  georeference", which shows no notice: it needs `allmaps:allmaps`, and its line, like any other.
  The Allmaps Editor is always linked unless `allmaps:allmaps` is set to Never (Stephen, 2026-10-01):
  following the link is the user's own act, so it needs no permission, and its words say it sends
  the map's address ("Open in the Allmaps Editor ↗ (sends this map's address)"). A georeference of several maps
  (Allmaps' `/images/<id>` often holds several of one image) is a choice (`NeedChoice`): each with its
  label, date and number of control points, the most recently `modified` offered first.
  **Fetching** (`remote.js`): every document through `permissions.fetch`, which follows no redirect;
  the redirects measured (see [Permissions](#permissions)) are avoided before asking: http is asked
  over https, an image's information at `{id}/info.json` with no trailing slash, Allmaps at
  `/images/<id>` computed here (never `?url=`). Allmaps' own `?url=` address for an image
  (`annotations.allmaps.org/?url=<image id or info.json>`, which forwards) is read by `parseInput` as
  that image (`allmaps-image`) and asked at `/images/<id>`, as "Look for a georeference" asks, under
  `allmaps:allmaps`; its `?url=` of anything else (a manifest) is fetched as written, and refused as
  forwarding. An address that still forwards (an ARK resolver) is
  refused with "This address forwards to another one, which PLATO tools does not follow. Open it in a
  new tab, and paste the address it ends at.", and the address offered as a link to a new tab.
  **Admission** (`admit`): only where the page's policy was shown to be enforced
  (`permissions.enforced()`; otherwise maps are refused in words, since their tiles could go
  anywhere); the page fetches the image's `info.json` itself and refuses the map unless the id it
  gives IS the image the georeference names (the renderer builds tile addresses from that id); it
  then gives the renderer the information (`addImageInfos`, so the renderer asks for none) and the
  annotation, naming the image by the id the information gives exactly, over https (the renderer
  looks it up as written, so `…/grid/` against `…/grid` would have it fetch the information again
  itself), and sets the map's transformation from the georeference (`setMapTransformationType` with
  georef's `allmapsTransformationName`): the renderer takes the transformation's type but not a
  polynomial's order, and would draw an order-2 map at order 1. Maps shown are kept in OPFS
  (`chora-overlays/`, working data: cleared at the next load when the user keeps none) and admitted
  afresh on the next load; a change of basemap puts them back in a new layer without fetching
  anything. **What is shown survives a reload made at once**: ticking "Show" or moving the opacity
  (`keepShown`) writes the map's record from the copy `overlays.js` holds, in turn with every other
  write of that map (one queue per map, so a later write never lands under an earlier one and a map
  let go is not written back), and notes the new state at once, synchronously, in sessionStorage
  (`chora-overlays-shown`, this tab's only, let go once the record holding it is on disk). An OPFS
  file is written only when its writable closes, so a reload within those milliseconds (or, before
  the fix of 4 October 2026, while the folder was still being read first) brought a map back hidden;
  `kept()` reads the note over the record, and reads only a map's own file (`<24 hex>.json`, holding
  that key): while a write is open Chrome lists its swap file, `<key>.json.crswap`, in the folder
  too, holding the record being written (the old `kept()` read it as a second copy of the map). A
  note is read only if Show is a boolean and the opacity a number from 0 to 1 (another page of the
  origin can write it, below), and is otherwise let go; a record on disk whose state is not one is
  read as a map just added (shown, opaque). `window.__chora.overlayWrites` counts the writes not yet
  on disk (as `draftWrites` does for drawings), and a reload for a permission waits for them
  (`keptWritten`). The unit test (`test/chora-overlays-kept.test.js`) holds a fake OPFS's close to
  stand for the reload, with the note taken away as the control; the browser checks hold
  `FileSystemWritableFileStream.prototype.close` and reload at once, showing (back shown) and the
  other way (hidden: back hidden). **A permission withdrawn** takes its maps off the map at once
  (they stay kept, and come back once it is allowed again); tiles the renderer has already asked for
  cannot be called back. Each map's row names its image's site, with a "Permissions…" button that
  opens the panel there.
- **Why tiles cannot be guarded request by request** (the spike of 2026-09-30, @allmaps/maplibre
  1.0.0-beta.44, render beta.84): tiles are fetched in a pool of five workers, each made from a
  `blob:` (the renderer's own code, kept so by the build: the built chunk makes them with
  `createObjectURL`), so they are under the page's policy. A `fetchFn` cannot be passed to them (a
  function cannot be cloned: `DataCloneError`, logged only, and no tile loads), so the page sees no
  tile request. A map admitted for site A reached site B two ways: an `info.json` whose id is on B
  (the tiles are built from it: refused at admission), and a tile answered with a redirect to B,
  which the worker follows after admission. Only the policy stops the second (CSP Level 3 checks
  every hop); the browser checks run it against the built page. The renderer reports a tile its
  worker could not fetch only to the console (a `ResourceFetchError` naming the tile; no event), so
  the page listens there, for its own maps' tiles, and says in plain words that part of the map could
  not be loaded.
- **Attribution**: the manifest's credit and licence (Presentation 3 `requiredStatement` and
  `rights`, 2 `attribution` and `license`), as text only; the manifest's logo, thumbnail,
  rendering, homepage and seeAlso are never used. David Rumsey's manifests carry no licence, so it
  comes from a table by site (`HOSTS`). A non-commercial licence gets one neutral line, and the
  licence is linked in the traced attestation's citation of the map (`source.licence`).
- **Tracing** (`src/engine/chora/trace.js`): a drawing made over a map is traced from the topmost
  map shown whose mask holds it whole, else the topmost holding part of it (with a warning); a
  georeference that cannot place it (a fold) passes to the next. It keeps georef's `toPixels`
  record and its box of image pixels (at least 1 px each way), and must come back through the
  georeference to within 0.05 of the map's pixels there (georef's `metresPerPixel`), or it is not
  kept. A point traced is, until the user chooses otherwise, a `RepresentativePoint` whose
  `spatialPrecision` is `approximate`: a map's symbol stands for the place, and is not the feature
  (a `FeaturePoint` only where the map draws the feature itself); a traced drawing may also be a
  `LabelAnchor`. Saved, it cites the map (`georefCitation`, the canvas and the box as the locator,
  a point's box padded by 32 canvas pixels with georef's `pad`; `cito:citesAsEvidence`) and the
  georeference (`georefAnnotationCitation`, `cito:usesMethodIn`, derived from the map), and its
  notes are `georefNote`, with the date the georeference was fetched, then `choraTracingNote` appended, as
  Hermes writes them and as the template's contract requires (PLATO
  3acab8e's pattern; the tests compare with its example, read from the pinned PLATO). Moved or
  reshaped, it is traced again, or no longer cites the map and says so, and loses the traced
  point's defaults. The geometry saved is the one drawn.
- **Tracing with assistance** ("Trace area", "Trace line", "Snap to ink"; `src/chora/ink.js`, loaded only
  when first wanted, in a chunk of its own): a shape proposed from a historical map's own pixels, which the
  user accepts (Enter), edits like any drawing, or lets go (Esc). The design is `ink-tracing-design.md` with
  its amendments. The chunk is loaded by the first press of a trace tool, and a click on the map made before
  it has arrived waits for it (`app.js`, `traceWanted`): the first click of a user who presses "Trace line"
  and clicks the river at once is not lost on a slow connection (a browser check holds the chunk until the
  click has landed). The tool set once it has arrived is the one wanted then, so a tool pressed again, or a
  drawing tool chosen, before then leaves tracing off.
  - **Where the pixels come from.** The IIIF tiles of the map's image, asked for exactly as the renderer
    asks (`@allmaps/iiif-parser`'s `getTileImageRequest` and `getImageUrl`), fetched by the page through
    `inkfetch.js` and `remote.js`'s `fetchImage`, that is through `permissions.fetch` under the map's
    `iiif:<site>` permission (no credentials, no redirect followed, from the map's own image server only;
    two at a time; a 429 waited out as Retry-After says; a refusal said in words: 401 or 403, IIIF Auth
    being unsupported, CORS or no answer, a redirect, or the permission's own words), and decoded with
    `createImageBitmap` (no colour-space conversion, no premultiplied alpha). A level-0 server gives its
    `tiles`; a level-1 or 2 server without them gives the parser's default regions. The window is 512
    working pixels each way at the scale factor read (the smallest offered at least half the image pixels
    per screen pixel), grown when a line followed or a fill reaches its edge, to 2048, then once at one
    scale coarser, then "too large" in words. An edge tile is not at its scale factor: each tile is placed
    by its region and scaled by its region over its bitmap's size (`compose`).
  - **A permission withdrawn** (any change seen through `permissions.onChange` that leaves a site no longer
    allowed) lets go at once of everything read from that site for tracing: the page's cache of fetched
    tiles (which keeps a tile only while its site is allowed), the worker's tiles and the window it made
    ready (`{ type: 'forget', origin }`), and any proposal or snapping made from them. The map itself goes
    from the map as any map does.
  - **Who does what.** The page plans (`ink/job.js`: the scale, the window, its tiles, its growth) and
    carries the proposal into the world through the map's georeference (`toWorld`, no densifying); the
    worker (`ink.worker.js`, made from a `blob:` with the permissions module's `blobWorkerUrl`, so under
    the page's policy, and fetching nothing) does one window's pixel work (`ink/step.js`), and keeps the
    window made ready so that a slider re-proposes without reading it again. Jobs carry a generation id:
    a new click or Esc lets the older go.
  - **The engine** (`src/engine/chora/ink/`, pure, tested in Node on synthetic maps): the 3×3 median of
    CIELAB (an area) or of L* alone (a line), L* as Float32 and a*, b* as Int8, the RGBA let go once
    converted. An area: ΔE76 from the clicked colour, a scanline fill (gaps bridged by growing the
    boundary, filling, and growing the fill back), refused when it reaches the window's edge or covers
    more than 60% of it; outlined by d3-contour (ISC), each edge pixel placed within the pixels by its
    cover (1 − ΔE over the local contrast), holes smaller than (4 × the map's pen stroke)² left out. A
    line: Sauvola's adaptive threshold on L* (or ΔE, "match the colour"), the seed on the darkest pixel
    within 6 screen pixels, the component under it and those across gaps ahead taken in, each thinned in
    its own box (exact distance transform, Felzenszwalb–Huttenlocher; Zhang–Suen), the skeleton kept
    within a thickness band (0.5 to 2 widths; measured 2026-10-01 without it: no faster, a road four
    times as thick no longer cuts the line, though a line ending on a bar twice as wide then stops at it
    rather than running on along it, a limit left), read as a graph (junction pixels within 2 px one node, spurs pruned),
    followed both ways by the least turn (direction over 2 widths, stopping past 60°), gaps jumped up to
    3 widths ahead in a ±20° cone, never into a chain used; each point moved across the line to the
    ink's centre, the ends carried to where the ink stops. Douglas–Peucker in image pixels, corners kept,
    ε halved while the result crosses itself, down to 0.1. **Half pixels**: a contour's coordinates are
    pixel corners (IIIF's convention; no half pixel added); a skeleton's are pixel centres (+0.5).
  - **Accepted**, a proposal is an ordinary Terra Draw drawing (an area as its outline: Terra Draw takes
    no holes, and the page says they were left out), cited from the map it was traced from exactly as one
    traced by hand is, its round trip checked. With no place chosen, Enter keeps the proposal and says to
    choose one. The draft keeps what was proposed and how (`trace.assisted`); its notes are
    georefNote's fixed template first and then `choraAssistedNote` (`words.js`, the one place they are
    made), appended after it: how it was proposed (ε in image pixels, the gaps bridged, the holes left
    out) and "accepted as proposed" or "edited by hand: moved k, added a, removed d, of n proposed",
    counted against the proposal (`ink/edits.js`). Attested, not computed: a person accepted it. Moved
    off its map, it keeps saying it was proposed from that map's ink, and that the citation was dropped
    (`uncitedParts`).
  - **Offered** once a map shown has drawn a tile (`maptileloaded`: the renderer's `firstmaptileloaded`
    comes only when the first tile it asked for loads, and never when that one is refused). Until then
    the buttons are `aria-disabled` (not `disabled`, so that they can be focused) and their tooltip says
    why. A server that lets no other site read it is refused at admission (the image information).
  - **Snap to ink**: Terra Draw asks for a snapped position on every move, synchronously, so on each
    `moveend` the worker finds the ink's ridges (a line's centre) and edges over the view, the page
    carries them into the world through the georeference as one MultiPoint, and bins them by screen
    pixel; a vertex within 10 screen pixels goes to the nearest ridge, else edge. Alt held: no snapping.
- **Georeferencing** comes from `src/engine/georef/`, which belongs to Hermes; Chora keeps none of
  its own.

### Tracing a map into a new dataset

Stephen's decisions of 14 October 2026 (plan #34, item 6). A map shown under "Historical maps" is traced
into a dataset of its own, each feature a place: Chora's "Trace into a new dataset", outside a workflow, and
the step `trace` of Methodos's "Trace a historical map" (below, "Workflows"). The engine is pure and in
`src/engine/chora/` (`seed.js`, `trace.js`'s `featureParts` and `sheetOutline`, `save.js`'s `newPlaces`,
`rights.js`); the page's part is `src/chora/traced.js` (what is kept, the forms, the new places a save adds),
wired in `app.js`.

- **The map's settings** are asked once, keyed by Chora's map key (`overlays.js` `keyOf`), and kept in
  `localStorage` (`chora-trace`, working data: gone at the start when none is kept, as the drawings are):
  the base address (needed, decision 8; written to Options' `#base`, its one store, through the host's
  `setBase`), the dataset's title, the map's date (pre-filled from the manifest's `navDate`, read by
  `georef/iiif.js` `manifestNavDate`; nothing else of the manifest is read for a date), whether each place is
  dated by it, the names' language (and their script, asked only where the language implies one other than
  Latin: `seed.js` `scriptOf`), the defaults for a point, a line and an area (`TRACED_DEFAULTS`:
  RepresentativePoint, Extent and Extent, each approximate; a line is an Itinerary only when the user says
  so), and an uncertainty radius of the user's own, written as `precisionKm` and said in the notes to be
  the tracer's estimate. In a workflow that looks the places up, also whether the map's outline is the
  lookup's Scope (on unless unticked).
- **The seed** (`seedDataset`): place-centric, no places, a draft, titled "Places traced from <map>",
  under the base address (its `uriSpace` and `@id`), with no licence (decision 10: nothing at dataset level;
  the map's licence is on each citation of the map, and the dataset's is its maker's to give). Its base address
  and title are fixed in the settings from the moment it exists (they are its file's). Its text is
  kept with the settings until it is first saved, so that the very file, and the drawings kept under its
  fingerprint (`drafts.js`), can be opened again: at a workflow's step `trace` with nothing open at once,
  elsewhere from "Go on tracing …". It is chosen in "Choose your data" (`host.choose`) and kept there as the
  user's own choice is (`host.keep`). A dataset open that is not the seed, saved from a tracing and opened
  again or any other, can be traced into ("Trace it into the dataset open"): the places traced are new
  places of that dataset (`save.js` `newPlaces`), so their addresses are minted under its own base address,
  its `uriSpace` (`traced.js` `datasetBase`, from the header Chora's load gives), shown fixed in the settings
  with its title, and never the base in Options or in the map's settings, which Agora's mint would refuse as
  `place-outside-base`. A dataset open with no `uriSpace` is refused in words (`CHORA_TRACE.noOpenBase`):
  give it one, or trace into a new dataset with none open. The minting itself takes the dataset open's base
  too (the seed's is the settings' base), so settings kept from before cannot send a place elsewhere.
- **A feature** is a draft of its own kind (`kind: 'feature'`): a drawing made with no place chosen, or a
  shape from the map's ink accepted with none, while a map is traced. It opens the name form over the map
  (`#chora-name-panel`): the name as the map writes it, the place's label (how it is shown in lists, not what the map says: the
  name until changed), its kind, the name's language (the map's), its script and a romanised form where the
  language implies another script; Enter adds the place (its address minted by the worker's `chora-mint`,
  `seed.js` `mintPlaceId`: `<base>place/<the label as letters, digits and hyphens>`, a number after it when
  taken, by the dataset or by a feature not yet saved), Cancel or Esc lets the drawing go. "Add to “…”
  instead" makes the drawing one more geometry of the place last named (a point: its `LabelAnchor`, with no
  precision). "New place" deselects and opens the form before anything is drawn: the next drawing is the
  form's, and what was typed stays. A feature's role and precision start as the map's defaults, marked so
  (`defaulted`) until the user chooses, as `TRACED_POINT_DEFAULTS` are; dropped off the map, a feature keeps
  them (a drawing of a place the dataset has does not).
- **Kinds** (`seed.js` `KINDS`): 24 Getty AAT concepts, each checked against AAT's own record on 14 October
  2026, written `{ label, identifier: <full AAT IRI> }`; free text is a label alone. Never required; the last
  chosen is the next default. Krisis reads the identifier and the word (`kinds.js` `placeKinds`, through
  `match.js`'s `typeIds`), so a lookup ranks a candidate of the place's kind first.
- **Shown at once, listed a page at a time.** Every feature is given to the drawing tool with the place
  chosen's drawings (`visibleDrafts`), not the chosen place's alone; "Traced from the map" lists them 50 at a
  time, the latest first, each with its role and precision, "Edit the name" and Remove (removing a place's
  first drawing removes what was added to it).
- **Saved** (`traced.js` `newPlacesOf`, then `save()` with `newPlaces`): one place for each named, its label,
  and one attestation (decision 4, `seed.js` `featureAttestation`, which wraps `newGeometryAttestation` and
  adds the names, kinds and timespan: Chora's own path for a place the dataset has is unchanged), its
  geometries in the order drawn (the one named first), the map's date as its timespan unless the settings say
  not, and `featureParts`' citations and notes: the map cited as the evidence once for each part's box, its
  source carrying that map's own licence, credit and date (by the key each part was traced from: a part over
  another sheet never carries the first sheet's), its credit as written (`citation`, from the manifest's
  requiredStatement or attribution: decision 10, nothing at dataset level) and its date
  (`plato:source_timespan`, with `sourceLabel` as written); the georeference cited as the method; then
  georefNote's sentences with the control-point misfit (decision 5: the misfit is never made a precision; left
  out, not thrown, where a draft's record does not know it), the label-anchor sentence only when every part is the label, and how each part was traced.
  A feature not yet named is not saved, and the save says so. `save()` writes the new places after the
  input's own (the pipeline's `options.extraRecords`), refuses one whose address the dataset has
  (`chora-place-exists`) or that has nothing traced, and `verify()` expects their attestations added and
  exactly that many more places (`compare`'s `countPlaces`: the places the attestations are about), so that
  two places saved as one fail it (a place of the dataset that had no attestation, drawn on in the same save,
  counts as one more). The save's line says the places added; it tells the page whether it traced places from
  a map (`host.saved(file, base, { traced })`), and only such a save does a workflow's step `trace`.
- **Rights** (`src/engine/chora/rights.js`, one reading for every tool that shows or traces a map):
  `attributionOf` (moved from `overlays.js`), the georeference's own licence (`annotationLicenceOf`: an
  annotation's `rights`, else CC0 for Allmaps' annotations), and `rightsOf`, one verdict: free to reuse
  (the public domain, CC0, CC BY, CC BY-SA, RightsStatements.org NoC-US and NKC), not (NC, ND, In
  Copyright), or not known (no licence named: a credit in words is not read as one, and one that says "public
  domain" or "no known restrictions" is quoted and said not to be a licence). Its words are shown
  with the map's settings and the tracing.
- **The picker** (`overlays.js`): `pickerForm`, `pickMap` (what was pasted, a map kept, or one chosen from
  a page of several, to a map admitted or the offer to look for a georeference) and `pickerStatus` are the
  one component a page that shows a georeferenced map uses (Chora's "Historical maps", and a later "Make an
  open map").
- **The sheet's outline** (`trace.js` `sheetOutline`): the georeference's mask (else the whole image)
  through `toWorld`, its edges followed along the map's curve, simplified (Douglas–Peucker) to at most
  1,000 corners, as `scope.js` `areaCheck` takes it. In a workflow that looks the places up it is set as the
  workflow's area Scope (`host.setScopeArea`, Methodos's `setScope`), said under "Trace into a new dataset"
  and shown in the tracker's Scope line, never silently.
- **Hidden with a map shown**, Chora's historical maps are not drawn (`createLayerManager`'s `pause`, the
  layer's visibility): drawn into a map of no size, the renderer threw ("coordinates must be finite
  numbers", from proj4) when Chora was left with a map shown.
- **How large, measured** (14 October 2026, on this machine: an Intel Core i7-14650HX, 24 threads; headless Chromium,
  through `~/.config/plato-tools/heavy.sh`, capped at 6 GB). `e2e/trace_scale.py` traces one point by hand on the grid
  fixture map, copies it into the drawings kept (`chora-drafts/`) as N features, each a place of its own, a fifth of
  them areas traced with assistance (120 corners, their proposal kept, as Chora keeps it), opens them again from the
  page loaded afresh, names one more, and saves. At 2,001 features (a kept file of 5.28 MB): opened and shown on
  the map in 0.24 s (20 ms of it giving them to the drawing tool), the map idle at
  0.29 s; the write of every drawing kept after one more change 123 ms; saved, with the version
  check passing and 2,001 attestations added, in 1.2 s; 104 MB of the page's JavaScript heap. At
  5,001 (13.2 MB kept): 0.35 s (68 ms), idle at 0.39 s; each write 245 ms; saved in
  2.6 s (5,001 added); 141 MB. So `drafts.js`, which writes the whole file again at every change,
  was left as it is: a change at 5,000 features is a quarter of a second of writing, after the change and not
  before it, and the proposals kept are a small part of the file. Above 5,000 features it is unmeasured, and
  nothing is refused for its size.
- **Tests.** `test/chora-new-places.test.js` (the seed passing Elenchos, the citations shaped as PLATO's
  `place-centric-georeference.json`, Mneme with N places and N attestations added and failing on one
  changed, one missing, or two made one), `test/chora-traced.test.js` (golden attestations of a point, a line,
  an area and a label anchor, `test/fixtures/chora/traced/`, made with `GOLDEN_WRITE=1` and read through
  before they were committed; a missing one fails), and the browser checks `trace_map_checks` (on the IIIF
  fixture server, its manifest given a `navDate` by a route) and `trace_workflow_checks` in
  `e2e/app_test.py`. `e2e/trace_scale.py` measures it at scale (Limits).

### Adopting a gazetteer location

"Find in a gazetteer…" on the place card (`src/chora/adopt-ui.js`; the engine, pure, is
`src/engine/chora/adopt.js`) looks the place up in the World Historical Gazetteer and adopts a record's
location as one act that records two claims: an identity (this place IS the record) and a geometry
(it is located where the record says).

- **Only places with an `@id`.** An identity needs the place's address, so the button is disabled, with
  the reason beside it, for a place Chora keys as `#<n>`.
- **Asking WHG** goes through the shared lookup (`createLookup`, one queue per page) with Krisis's
  `permittedFetch`, under the same permission (`gazetteer:whg`) and the same token keeper
  (`permissions.token`) as Krisis on the main page, and the token's field is the main page's
  (`tokenFieldHtml` in `src/lib/token-field.js`, `#adopt-token`, with the same states, words and
  Remember and Forget; Enter gives it for the tab and moves on to the name). Until it is allowed, the module's one "Needs
  permission" line stands in for Look up; there is no notice or consent of Chora's own. One query, the
  name typed, always with `type: 'Place'` and `limit: 10`; no filters (WHG's filters remove candidates, never rank them).
- **Ranking, honestly** (`referenceOf`, `rankCandidates`): by distance only when the place has its own
  current geometry; inside or outside the box of its related places or countries otherwise; with neither,
  the gazetteer's order, said as such. Candidates without coordinates come last and say so. WHG's score is
  relative and its confidence the name's, so nothing is preselected. The numbers in the list are the
  numbers of the markers (HTML markers, which need no glyphs from the basemap's style).
- **What the dataset already says** comes from Krisis's `createIdentityCollector`, run over the whole
  dataset as Chora's store reads it (`identitiesOf`, given with each place's view): `linkState(entry,
  candidate, { exact: true }) === 'linked'` is "already linked" (the geometry only is recorded), and
  `linkState(entry, candidate) === 'denied'` is "ruled out" (struck through, nothing to adopt; "Different
  places?" links to Krisis). A link wins over a denial. Decisions in Krisis not yet saved are not seen.
  Amendment 6 is met only in part: a link to a legacy WHG cluster page (`whgazetteer.org/places/<n>/portal/`)
  is NOT counted as a link to any record, since a cluster cannot be told apart into records; the panel
  says "This place is linked to a WHG cluster page; whether it holds this record is not known"
  (`clusterLinks`). A place whose `@id` is the record's own w3id is that record already: the location
  only is recorded, with a note saying so (an identity with itself is no claim).
- **The record** is fetched with `entity()` (LPF; the token only for WHG's own records). A
  GeometryCollection's members are offered one by one; a geometry's `when` is carried into the
  attestation's timespans, or the geometry is refused with the reason. A line's role is Itinerary by
  default, or Extent (`rolesFor`). If the record cannot be fetched for a passing reason only (no answer,
  too many requests, or a 5xx: `fallbackAllowed`), WHG's representative point is offered, labelled as only
  that; never after a 403 or 404, and never for a WHG record whose licence cannot be known (an id with no
  dataset).
- **Never copied:** a 451, or a source whose `redistributable` is `false` (Krisis's `upstreamLicence`,
  tested directly, not through `licenceWarns`). Its marker is hidden, the record is said to be consulted,
  not copied, and "Draw it yourself" makes the next drawing of the place cite it (`consultedParts`:
  `citesForInformation`, since the user saw the record's name and description but never its location;
  the record as locator, no licence). Cancel beside it, closing the panel, or choosing
  another place disarms it.
- **The attestations** (`adoptionAttestations`) share `created` and the contributor and have no `@id`.
  Both cite `gazetteerSource(WHG_SERVICE)`; the geometry with `cito:citesAsEvidence`, the record's w3id as
  the locator, and the upstream source's licence as `https://spdx.org/licenses/<id>` (never WHG's own,
  which the notes give beside it). So the same source `@id` (`https://whgazetteer.org/`) carries different
  `licence` values across a dataset, one per upstream source copied from, and the notes give both the
  upstream licence and WHG's own. The record's address is in both notes, verbatim, to pair them; a WHG
  record of its own is named with its dataset's name and id too. Agora's report reads that `licence` against
  the dataset's own (see "Licences that travel with a contribution" under Publishing), and takes a geometry
  copied this way with no licence (WHG gave none) for one of unknown licence. A licence that warns gets one neutral
  line, never a block.
- **The draft** is one draft kind in `chora-drafts/` (`kind: 'adoption'`, `adoptionDraft`): the one
  geometry chosen, the candidate's address, name and point, the attribution entry used, the place's
  identities, the time of adopting; no lookup and no token. Removing it removes both claims. Saving makes
  the attestations then (`draftAttestations`, with the contributor asked for as for drawings), so Mneme
  counts 2 added for an adoption, 1 for a place already linked.
- **Errors** (`lookupProblem`): a quota 401 keeps the token and says try tomorrow; a refused token offers to
  give it again or forget it; a per-query error or `gateway.answered: false` is "try again", never "nothing
  found".

### Making an open map

Issue #37 (plan #34, item 8; Stephen's decisions of 14 October 2026). "Make a map" in Chora (a panel under the
places, `src/chora/export-ui.js`) makes a plain map of the view, its places labelled, as an SVG and a PNG under a
licence that Wikimedia Commons accepts, with the file's Commons page ready to paste. It is also the last step of
Methodos's "Make an open map" (below, "Workflows"). The engine is pure and in `src/engine/chora/export/`; the page's
part is `export-ui.js`, `export-raster.js` (pictures), `export-fonts.js` (the font) and `relief.js`.

- **The view** is what Chora's map shows (`{center, zoom, width, height}`), made into a map `width` pixels wide
  (`project.js` `exportView`: the same ground, the zoom raised by the ratio). **Projections**: Web Mercator as
  MapLibre draws it (`mercator`: held to MapLibre's `MercatorCoordinate` on fixed views, a place near 180° on the
  copy of the world nearest the centre), and equirectangular over the same bounds, true to scale on its middle
  parallel, so that it can be a Wikipedia location map's base (`equirectangular`); no equal-area one. A picture
  made in Mercator is remapped to equirectangular row by row (`tiles.js` `rowSources`: the two share width and
  longitudes, so only rows move).
- **The places** are those of the overview in view (`places.js` `inView`), at most `PLACE_CAP` (200) in the
  dataset's order, the panel saying how many there were; all ticked, untick to leave one out. The worker's
  `chora-export-places` gives each as `exportPlace` reads it: its locations (not denied, not withdrawn), its names,
  its point (the store's), its label's kind from its types (`labelClassOf`: water, a region, else a settlement),
  its identities (`records`) and each attestation's sources and citations (`licensing`). Clustering is not used.
  Each point is a red dot with its circle of uncertainty to scale where it has `precisionKm` (`geo.js`
  `circleAround`, geodesic); Chora's four marks of how well a location is known are drawn only with their key
  (`marks.js`: the marks restated as one list of shapes, which `vague.js` `drawShapes` draws on a canvas and
  `furniture.js` `shapesSvg` writes as SVG: one description, two readers).
- **Labels** (`labels.js`). The name: the preferred label, or a name attested for the place (`nameChoices`, by
  language and script, a denied one not offered), or the whole map's rule "the name in <language> where one is
  attested, else the preferred label", which a label's own choice overrides and which sets the file's
  `xml:lang`. One language a file: another is a click away. Placement (`placeLabels`) is ours, deterministic and
  greedy: areas first, then points; eight positions round a point in the cartographer's order (upper right, lower
  right, upper left, lower left, right, above, left, below), seven near an area's point; the first inside the map
  that overlaps no label placed, no mark and no furniture (and Natural Earth's own names, where drawn). None free:
  the least overlapping, said to overlap ("drag it"). A label may be dragged in the preview (its box's top left
  from its point is kept, `offset`, scaled with the width), put back, hidden, re-classed (a region in spaced
  capitals, water in italic), sized, and given one short note on a second line. No arrows. Text is measured in
  the page in Noto Sans (`export-fonts.js`, Fontsource's subsets, OFL `public/fonts/NotoSans-OFL.txt`), the font
  the PNG is drawn in; in Node by an estimate.
- **Backgrounds.** Every basemap preset has an `export` field (`basemaps.js`), in the licence shape CAWM's has
  (`{iri, credit, confirmed}`), with `data` (OpenStreetMap's ODbL), `templates`, `refused`, `vector` and
  `coastline` (the words that name the coastline's source). Natural Earth is drawn as true vectors
  (`vector.js` `styleNodes`: its style read layer by layer, filters by the style specification's
  `featureFilter` and paint by its `createExpression`, at the screen's zoom, widths scaled to the file), only its
  plain layers (`compose.js` `NE_PLAIN`: ocean, land, rivers, lakes) unless "Modern borders and names", "Seas
  named" or "Mountains, deserts and other regions named" is ticked (`NE_MODERN`, `marine-labels`,
  `physical-labels`: public/basemap/README.md). A raster basemap (CAWM, DARE, OpenStreetMap) is its tiles,
  fetched through the permissions within a budget of 400 (`tiles.js` `tilePlan`: as fine as the map's size asks,
  up to the provider's `maxzoom`; over the budget a coarser zoom, said), stitched on a canvas and embedded as one
  `<image>`; a style (OpenFreeMap) is drawn by an offscreen MapLibre map of the map's size (`export-raster.js`
  `renderOffscreen`, its canvas within the graphics' limit, `maxCanvasSize` set to it and said where it binds)
  and embedded. An SVG with a picture in it is said to be mostly a picture, the PNG perhaps better for Commons,
  which tags it `{{SVG with raster elements}}`.
- **The shaded relief** (`src/engine/chora/relief.js`, `src/chora/relief.js`): below.
- **A georeferenced historical map** shown in Chora may be the background, over the basemap or alone, at its
  opacity. Where its warp is affine (polynomial order 1, Helmert, straight) and the projection Mercator, its image
  is fetched once from its IIIF server at the size the map gives it (`iiifImage`, at most 4,000 pixels) and
  embedded with `transform="matrix(…)"` from three of its corners placed by `georef.toWorld` and projected, clipped
  by its mask in the same matrix (`compose.js`). Any other warp, or equirectangular, is drawn by an offscreen map
  with the map's own layer manager (`historicalRendered`) and embedded as a picture. Its rights (`rights.js`
  `rightsOf`): free to reuse (rightsstatements.org's NoC-US as `{{PD-US}}`), or stated by the user from
  `licence.js` `STATEMENTS` (`{{PD-old-100}}`, `{{PD-Art|PD-old-100}}`, `{{PD-Art|PD-old-assumed}}`, or the licence
  its manifest gives; `needsStatement`: NKC, "no known copyright", is not a statement that it is in the public
  domain, so it is the user's), the manifest's own words shown beside; the manifest's `navDate` more than 120 years
  ago pre-selects `{{PD-Art|PD-old-assumed}}` (`suggestedStatement`), only where its rights say nothing either way:
  a map its holder licenses for no commercial use is never pre-selected, stays refused, saying so, until the user
  chooses, and the panel says that the choice states the scan is a faithful reproduction of a public-domain map,
  which overrides the licence its holder states (`OVERRIDE_WORDS`); refused while nothing is stated. The statement is recorded as the user's, in the Commons page. The georeference's residuals
  (`controlPointMisfitKm`) go in the description, not on the map; its address is `{{Map}}`'s warp url.
- **The licence** (`licence.js` `composeLicence`), worked out from what the map is made of with
  `agora/licence.js` (`licenceTerms`, `licenceReasons`, `attestationLicences`): the user's own drawing and labels
  CC BY 4.0 unless they choose CC BY-SA 4.0 or CC0; share-alike anywhere (DARE's CC BY-SA 3.0, OpenStreetMap's CC
  BY-SA 2.0, a source's) raises the map to CC BY-SA 4.0, credit asked raises CC0 to CC BY 4.0, each said why;
  ODbL data (OpenStreetMap's, through OpenFreeMap or a WHG record) is a Produced Work, `{{ODbL OpenStreetMap}}`
  beside, never a raise. Refused, each named with why: a licence not known (a pasted basemap's, a source's with
  none or another), a rights statement, NC, ND, CARTO's terms, and a historical map with no rights stated. **A
  refused map still downloads** (Stephen, 15 October 2026), for the user's own use: its attribution, and the PNG's
  Copyright, say in words why it is not under an open licence ("Not under an open licence: …"), and it claims none
  (no `cc:license`); there is no Commons description and no upload link. The places' sources that ask for credit
  are credited by their own gazetteer (`placeCredits`: "Pleiades (CC BY 3.0), through the World Historical
  Gazetteer", from the `place:<ns>:` of a WHG address, `places.js` `gazetteerOf`). `self` is true only when every
  part is in the public domain or CC0, or the user's own; otherwise the licence is the plain template.
- **The furniture** (`furniture.js`): a scale bar always, "at latitude N" (the middle of the map, the standard
  parallel for equirectangular), the variation from top to bottom said where it is over a tenth; a north arrow,
  a locator inset of Natural Earth's land with the map's extent, a title, the key, each if wanted; the
  attribution on a pale panel: the map's author and licence, the background's credit, the relief's, the
  historical map's, the gazetteers the places were identified with (`recordSites`, named: a WHG w3id address by
  the gazetteer its record comes from, `place:pl:` Pleiades, `gn` GeoNames, `wd` Wikidata, `tgn` Getty TGN, `osm`
  OpenStreetMap, else "World Historical Gazetteer"), the places' sources that ask for credit ("The places'
  sources: …"), and the coastline's source ("Modern coastline: Natural Earth, 50m (public
  domain)", or "Coastline: as <background> draws it").
- **The SVG** (`svg.js`, `compose.js`): deterministic (the same settings, the same bytes: a golden file,
  `test/fixtures/chora/export/golden.svg`), its groups Inkscape's layers, text as `<text>` in `FONT_STACK`
  ("Noto Sans, DejaVu Sans, Liberation Sans, sans-serif": Commons ignores web fonts, and has both Noto and
  DejaVu with polytonic Greek), a halo by `paint-order="stroke"`, its title and description, a Dublin Core
  description, and **the map's settings in the root element's `data-plato-map` attribute** (JSON, not an element of a namespace of ours: Commons refused the file with "illegal namespace" when one was tried on 31 October 2026, and `settingsIn` still reads the `<plato:map>` element of files made before then; JSON: the view, width,
  projection, background, layers, relief, historical map and statement, places left out, each label's choices
  and offset, the rule, the furniture, the licence, the title), which "Remake from a map made here" reads
  (`settingsIn`) to make the same map again, its width and resolution brought within the panel's bounds (400 to
  8,000 pixels, 72 to 1,200 dpi).
- **The PNG** is drawn by the browser from the same SVG with the fonts inlined (`cssWithData`: the woff2 files
  as `data:` addresses; an image drawn from an SVG may load nothing else), at the map's size, and given its
  resolution (pHYs, from the dots per inch chosen) and its words (`png-meta.js`: tEXt, or iTXt where Latin-1
  cannot hold them: Title, Author, Description, Copyright, Source, Software, Creation Time, and the settings as
  `plato-tools:map`).
- **The Commons page** (`commons.js` `filePage`): `{{Map}}` (title, description and legend in the file's
  language, author, date, map date, projection, scale, latitude and longitude (the map's centre, in decimal
  degrees: the template's own documentation is not on Commons, so its centre; the bounds in the description in
  words), source (with the places' sources credited), warp status (`external`, when the map has a georeference made outside Wikimaps Warper) and url, permission, other versions), then the
  licence (`{{self|cc-by-4.0}}` for a map wholly the user's own or in the public domain, else the plain
  `{{cc-by-4.0}}` and its kin, with the parts credited in the source) and the
  templates of what it is made of (`{{Natural Earth}}`, `{{ODbL OpenStreetMap}}`, `{{PD-USGov-NASA-SRTM}}`,
  `{{PD-USGov-USGS}}`, a historical map's statement, `{{SVG with raster elements}}`). **The author is Chora's
  contributor, by name, with their ORCID iD where given; never an email address** (`authorWords` writes none,
  and a name with `@` in it is not written). "Upload to Wikimedia Commons ↗" is a link to `Special:Upload` with
  `wpDestFile` and `wpUploadDescription` (the licence tag in it, as on the page) filled in (`uploadUrl`); not `wpLicense`: the form's Licensing box has no value for own work under CC BY 4.0, and none for `cc-zero` in lower case, so it selected nothing and the form warned that the file would be deleted (checked on Commons, 2 Nov 2026), saying in words what
  following it sends, as the Allmaps Editor's link does: it is the user's own navigation, and nothing is sent by
  the page. A link longer than 7,000 characters is not offered: "Copy the description" is.
- **The preview** is the SVG itself, put into the page over the map (`#chora-export-preview`), its labels drawn
  in the page's Noto Sans; a label dragged there is placed again from where it was dropped.
- **Requests**: on Natural Earth, nothing leaves this site (the basemap's files and the relief file are its
  own). A raster basemap's tiles, an OpenFreeMap style's, and a historical map's image go only to the sites whose
  permission is already allowed for showing them, through the permissions' fetch or MapLibre's guard.
- **Not done**: a fully vector OpenFreeMap (it is a picture); labels along a line or curved; `<switch
  systemLanguage>` translations in one file (one language a file, by decision); Natural Earth's names in another
  language than English (a known limit, not cheap: the towns come from `ne_10m_populated_places_simple`, which
  has one name, English; its other languages are in the full `ne_10m_populated_places`, and the seas' and regions'
  `name_xx` columns, so a choice of language means re-fetching and re-pinning those sources, a name table per
  language in `public/basemap/` (the place file alone grows several times over) and a per-feature fallback where
  a language has no name; the places Chora draws are labelled in the language chosen in the panel already, and
  only Natural Earth's own modern names are English); the inset's own coastline at 10m. Measured, not
  fixed (it is not unusable): see "Scale and hand checks" below. OpenStreetMap's tile usage policy discourages bulk downloads: a map on it fetches at most 400
  tiles, once, when it is made.

- **Scale and hand checks (#39).** `e2e/open_map_scale.py` (through `heavy.sh`) makes the map from 200 constructed
  places of the Aegean (120 exact points, 40 approximate with circles, 25 areas, 15 lines, each named in Greek and
  Latin) with every option on: the modern features, sea names and regions, the shaded relief (the browser checks'
  fixture file), the finer coast, a georeferenced historical map, north arrow, inset, key and title. At the zoom
  that holds most of them in one view, 169 of the 200 are in view and on the map (the rest are outside it; a map
  holds only the places in view). Headless Chromium with software GL, 31 October 2026, this machine: the preview
  (re)composed in 0.6 s at 1,600 px wide and 1.2 s at the panel's widest, 8,000 px; the SVG 0.4 MB at 1,600 px and
  2.7 MB at 8,000 (0.1 s to download), the PNG 0.9 MB (1.5 s) and 5.6 MB (2.6 s) at 150 dpi; the page's JS heap 92 MB;
  the browser's whole process tree peaked at 2.6 GB (1,600 px) and 3.5 GB (8,000 px) (not broken down by
  process; the page's own heap is a small part of it). No page error. So the cap is not a problem on this machine; the
  memory is the figure to watch on a small one at 8,000 px. **What cannot be checked here** (Commons' own
  renderer and template): run `node scripts/commons-hand-check.mjs ~/Downloads/commons-hand-check`, which writes
  `Attica-test-map.svg` (the golden map: Ἀθῆναι, Ἐλευσίς, Saronicus Sinus in Noto Sans then DejaVu Sans) and
  `Attica-test-map.description.txt` (the `{{Map}}` page as the tools fill it). Upload both to Commons as a test
  file (a user-page test or the sandbox, deleted after) and look at: (1) the PNG thumbnail Commons draws of the SVG
  (librsvg 2.60; the local test runs 2.52): the Greek with its breathings and accents (not boxes or fallback
  glyphs), the halos, the dotted circles, the key; (2) the page: that `{{Map}}` accepts every field (title,
  description, legend, author, date, `map date`, projection, scale, latitude, longitude, source, `warp status`,
  `warp url`, permission, `other versions`) with none shown as an unknown parameter, that `latitude` and
  `longitude` as decimal degrees of the map's centre (38.1000, 23.6500) are the format it wants (it may want
  `{{Coordinate}}` or degrees-minutes-seconds), and that `projection` and `scale` are free text there or from a list.

**Tests**: `test/chora-export.test.js` (projection, clipping, labels, the style read, the golden SVG parsed by
saxes, 14 licence cases, the Commons page word for word, PNG chunks), `test/chora-export-pieces.test.js` (the
tile plan, the row remap, the places in view and read), `test/chora-export-rsvg.test.js`, `test/chora-relief.test.js`
and `test/chora-basemaps.test.js`; and `open_map_basemap_checks`, `open_map_compose_checks`,
`open_map_export_checks` and `open_map_historical_checks` in `e2e/app_test.py`. **Commons' renderer**:
`chora-export-rsvg.test.js` draws the golden map with `rsvg-convert` (librsvg, as Commons uses: 2.60 there, 2.52
on Ubuntu 22.04) seeing only DejaVu and Noto (a fontconfig of its own), and asserts every character of the
labels, polytonic Greek among them, is drawn as a glyph and not as librsvg's missing-glyph box (a frame round the
character's code); its detector is shown to find a character no font has, and not to take a Latin A or an l for
one. It needs `librsvg2-bin`, `fonts-dejavu-core` and `fonts-noto-core` (the gates install them), and fails, not
skips, without them. The browser checks probe the PNG's pixels on a test style of Natural Earth's (its colours
flat and loud, answered by a route), never screenshot diffs.

### A map image placed on the world map

The map-image tool (its name is `TOOL_NAME` in `src/engine/georef/author.js`, not yet confirmed, and is
written nowhere else in `src/` or `index.html`: `scripts/vite-tool-name.mjs` writes it into the page's
marks, `<span data-georef-name></span>` and `<!-- georef-name -->`, as the page is built or served, and `test/georef-page.test.js`
fails if another source file spells it) is slice 1 of `docs/plans/georeference-a-map.md` (13.3). It opens
at `#georef` from its card, as Chora does at `#chora`: `src/page/georef-panel.js` (`openGeoref`) imports
`src/georef/app.js` the first time, mounts it once into `#georef-root`, and shows and hides it after
that (`body[data-georef]`: the rest of the centre and the tools are hidden, and "Leave" gives them back).
The page's own script does not import `src/engine/georef/` for the name: that brought 114 kB into what
the page loads as it starts.

- **The pure parts**: `src/engine/georef/author.js` (control points, the Helmert and affine fits through
  Allmaps, misses and leave-one-out in metres, `assess()` and its plain-words flags, the text outputs)
  and `src/georef/image.js` (which images are taken, the 100-megapixel limit and what it says, the size
  of the copy shown, the view's pan and zoom, the files' names, the licence's form).
- **The image** is a local PNG, JPEG, WebP or TIFF (a TIFF is read by the tool's own reader, "A TIFF" below). It is decoded once, **as stored**
  (`decodeStored` in `src/georef/orientation.js`), because the file's own grid is what a GIS reads and
  what the points, the world file and the tiles are counted in. `createImageBitmap(..., { imageOrientation:
  'none' })` is NOT enough: measured in Chromium 158, Firefox 159 and WebKit 27, all three still turn a JPEG
  or PNG as its EXIF note asks (a WebP's note none follows), and CSS `image-orientation: none` does not change
  `naturalWidth` or what `drawImage` draws. So `exifOrientation` reads the note itself (a JPEG's APP1, a PNG's
  `eXIf`, a WebP's `EXIF`, wherever the block lies; only a tag that is one SHORT, as both browsers were measured to
  follow, December 2026; a quarter turn of a JPEG is checked against its frame header, because Firefox does not follow a
  note that comes after an XMP block), `followsNote` asks the browser once per kind, with a
  two-pixel probe picture carrying orientation 6, whether it turned the picture, and if so the picture is
  drawn back onto a canvas of the stored size with the inverse matrix (`showMatrix`, exact: no pixel changes).
  A file with a note is shown from a copy drawn from those pixels, and the page says so (`W.turned`); the
  record's `image.orientation` is the note, for information only (pixels are always the stored ones).
  The decode gives the size; over the limit it is refused with a size that would be taken; a copy of at most 3,840 pixels on
  its long side is what is shown and what is drawn on the map. Positions are kept in the image's own
  pixels, measured from its top left corner (a click is measured from inside the view's border).
- **What is kept** (`src/georef/store.js`): the image's bytes, its description and the work on it (the
  points, the fit chosen, the licence, the opacity) in OPFS, folder `georef-map`, from the moment the
  image is chosen and at every change, so that the reload a permission asks for loses nothing. One map
  at a time; "Forget this map" removes it. What is read back is checked (the description, each point
  as a new one is, the image's SHA-256 against its description). With "Keep my working data" off, what
  was kept is removed by the PAGE as it next starts, whether or not the tool is opened and without
  loading it (`src/lib/georef-kept.js`, called from `src/page/georef-panel.js` as the kept file's `keptAtStart` is),
  unless that load is the reload for a permission (`sessionStorage` `plato-tools.georef.reloading`, set
  by the tool's `onBeforeReload`, read once by the page and passed to the tool as `reloaded`).
- **Two tabs, one folder.** `work.json` carries `rev`, a word made afresh at every write, and each tab's
  store remembers the image and the rev it last read or wrote. `keepWork` writes only over its own
  (`'kept'`), else says why not: `'newer'` (the same image, written since by another tab), `'elsewhere'`
  (another map), `'gone'`, `'failed'`. `keepImage` answers `'elsewhere'`, and touches nothing, when the
  folder holds control points that are not this tab's, unless told `over` (the user pressed "Keep this map
  instead"). Each step holds the Web Lock `plato-tools.georef.map`, and gives up after `LOCK_WAIT` (10 s), as
  `'failed'`, when another tab does not let it go; a tab that changed something says so on
  the BroadcastChannel of the same name (`CHANNEL`), and the others `check()`.
- **Letting the map go** (`clearMap`, `src/lib/georef-kept.js`). Chromium will not remove a folder while any file
  in it is held open (tiles being made, in any tab), and then removes nothing of it. So the map's three files are
  removed by name, `work.json` first, and one that cannot be removed is written empty; only then is the folder
  tried. When a file can be neither, the answer is `'failed'` and the page says that the map is still kept.
  `keepImage` removes only those three: tiles and GeoTIFFs in the folder may not be saved to disk yet, and each tab
  removes its own.
- **What is not kept is said, and asked about.** `drawKept` (`src/georef/app.js`) shows
  `#georef-kept-warning` above the panes, whatever pane is shown, whenever the map in hand is not in the
  browser's storage as it is on the page (`W.unkept`, by why; also when "Keep my working data" is off), with
  a button that saves the points as CSV and one that keeps the map after all. `unsaved()` is what the
  page's `beforeunload` guard asks (`leaveLoses` in `src/page/leaving.js`): `'points'` (not kept, and not the points
  last saved as CSV), or `'tiles'` or `'geotiff'` (being made, or made and not yet saved). A reload for a
  permission lists the same in the panel. A kept map that cannot be opened again is not removed: its points
  are offered as CSV (`unread`), also while another image is in hand, and it is no longer this tab's to write over
  (`store.leave`). The same for one whose image is cut short or whose description cannot be read (`read()` gives its
  points with `file` null). The same image chosen again (SHA-256, and size in pixels where known) takes the points
  up (`store.resume`). "Delete these points" deletes only what this tab read (`forget(sha, { rev })`). With no points
  in hand, or all of them in the CSV last saved, the box is quiet (`.georef-quiet`): nothing is there to be lost.
  `window.__georef.unkept` is `{ why, lost, quiet, words }` or null.
- **The world map** is Chora's `createMap`. For Helmert and affine the image is drawn as a MapLibre
  `image` source at the four corners `cornersOf()` gives, which is exact for them (both are affine in
  Web Mercator). For a thin plate spline it is NOT (four corners are two triangles): see "The thin plate
  spline, the warp and the web map tiles" below. `window.__georef.overlay.kind` says which is drawn:
  `image`, `warped` or `tiles`.
  The marks on both panes are the page's own elements, placed by the view's transform and by
  `map.project`.
- **The background map** is chosen as Chora's is, from Chora's basemaps (`src/chora/basemaps.js`:
  Natural Earth from this site, OpenFreeMap, OpenStreetMap, CAWM, DARE, CARTO with its key, and those
  pasted in Chora) and with Chora's kept choice (`localStorage` `chora-basemap`, shared: one background
  map for the site's maps, and no key of the tool's own). Natural Earth is the default and asks nothing.
  Any other is given to the map only when `basemaps.permitted()` says every site it asks is allowed and
  in this load's policy, and the page's protection is shown to be enforced (`useBasemap` in
  `src/georef/app.js`); until then the map stays on Natural Earth, the page says why
  (`fallbackOf` in `src/georef/basemap-choice.js`, the pure part: `permission`, `never`, `disabled`,
  `unprotected`, `click`), and the permissions' own "Needs permission" line is shown. Allowing reloads
  the page, which keeps the image and its points as it does for the gazetteer. No new permission
  category, and nothing new in the policy: the sites are those of `basemap:<provider>` in the REGISTRY.
  The page always says which background map it is on, where its detail comes from, how far in that
  detail goes (`detailZoom`, read from the sources as the map loaded them, so a TileJSON's `maxzoom` is
  the provider's own figure and none is written here) and what is owed for it (`creditOf`, from each
  entry's `export`); the provider's attribution is MapLibre's control on the map. The map's own zoom is
  not limited (MapLibre's 22), since the image drawn on it is the detail at close range; "Show it on
  the world map" goes to zoom 12 where the style's own detail reaches it (`showZoom`), else 10. On a
  change of style the view is the map's own and is not touched, the image is put back by the
  `onStyleLoad` hook, and `drawOverlay` moves its layer to the top if any layer the style came with is
  above it (`aboveBasemap`; `window.__georef.overlay.aboveBasemap`). A style that cannot be loaded goes
  back to Natural Earth, says so, and lets the choice go, as Chora does. A pasted basemap is listed and
  can be chosen here (by a click in this load, as in Chora) but is added in Chora, where its address is
  pasted. State for the checks: `basemap`, `basemapWanted`, `basemapFallback`, `basemapWaiting`,
  `basemapDetailZoom`, `basemapError`. Unit tests: `test/georef-basemap.test.js`; browser checks: the
  "background map" checks of `georef_checks`, where OpenFreeMap is a stand-in (`ctx.route`: its style,
  the TileJSON it names and empty tiles, each counted).
- **The gazetteer's permission** is shown on the choose-image step as a note (`permissions.needs`), and
  again as the one line in the name route's form.
- **State for the checks**: `window.__georef` (phase, image, points, fit, result, pending, overlay, kept,
  and `name`, the name route's: open, phase, refused, candidates (as listed, with `bestName`, `topName`, `movedUp`,
  `beyond`, `position`), `shown` and `pinned` (those in view: `shownOf`), `seed`, requests, gate, where, and the queries as last sent; `dataset`, the last
  save of the PLATO dataset: phase, files, places, drops) and `window.__georef_map`. The browser checks are `georef_checks` in `e2e/app_test.py`,
  on a synthetic grid drawn there with a known Helmert; the gazetteer is a stand-in there
  (`ctx.route`), which the name route's checks count the requests to.

**A map from Wikimedia Commons** (slice 3 of the plan, its 4.2 and 4.7; the SOURCE only: nothing is uploaded,
and no upload helper or `{{Map}}` text is written). On the choose-image step a map can be named by its
`File:` title or the address of its page on `commons.wikimedia.org`, and the tool fetches it as the image.
The pure part is `src/engine/georef/commons.js` (`test/georef-commons.test.js`); the form is
`src/georef/commons-ui.js`, a chunk of its own loaded as the tool is mounted (`import('./commons-ui.js')`
in `mountGeoref`), which mounts into `#georef-commons`. `src/georef/app.js` gives it `take(file, source)`
and knows nothing else of it.

- **The permission is `iiif:commons`**, a named service of the existing `iiif` category ("Historical
  maps"), on three sites declared in the `REGISTRY`: `commons.wikimedia.org` (the API, and the file's page),
  `upload.wikimedia.org` (the originals) and `thumb.wikimedia.org` (the smaller copies Commons makes). The
  third site is measured, not assumed: on 16 December 2026 a separate research pass read the `imageinfo`
  answers of 145 real TIFF files on Commons, and the `thumburl` of every one of the 145 was on
  `thumb.wikimedia.org` (that measure was of TIFFs; a JPEG's or PNG's copy was not part of it, and
  `siteAddress` takes a copy on any of the three). No
  new category: the category's heading fits, and its words (`CATEGORY_WORDS.iiif.learns`) were given one
  more sentence for what Commons learns, which a IIIF server's words did not say (which file, that it was
  fetched, the tool's name; that nothing is written there). `policyFor` puts the three in `connect-src` and
  `img-src` as it does any allowed site. The "Needs permission" line is on the choose-image step
  (`permissions.needs`); allowing it reloads the page, and the name typed is back afterwards
  (`sessionStorage`, `plato-tools.georef.commons`: the words typed, for the tab, removed once the image is
  taken or the map forgotten). Nothing is asked by typing or by the reload: only "Look it up" asks.
  What is typed is parsed only to build the question (`parseTitle`): an address may come without its
  `https://`, a `#…` at its end is left off, and its letters are left exactly as typed (MediaWiki makes
  the first a capital by its own rules; doing it here would turn "ß" into "SS" and cut an astral letter
  in half). The title shown, linked to and recorded is the one the API answers with (`page.title`). Only
  `File:` and `Image:` are taken as the prefix: whether the API also resolves another language's word for
  the namespace (`Datei:`) is not verified, so such a name is refused as "not a file", in words that say
  which word to use.
- **What is asked, in order.** (1) "Look it up": ONE question, `GET
  https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=url|size|mime|extmetadata|sha1|timestamp&iiurlwidth=3840&redirects=1&titles=File:…`
  (`infoAddress`; `origin=*` is in the address, as the API requires of a request without cookies;
  `timestamp`, `iiurlwidth` and `redirects` were added to the parameters first decided: the version's date,
  the address of the smaller copy, and a renamed file followed by the API itself). (2) What Commons says
  is shown, as text, with a link to the file's page: pixels, file size, kind, licence, author, credit,
  description. Nothing is downloaded. (3) Only "Use this map" or "Use the lower-resolution copy" fetches
  the image, once, with a progress bar and Cancel. The question itself can be cancelled too ("Cancel the
  question"), and is given up after 30 seconds (`PATIENCE`) whatever the fetch does, so one that hangs
  never holds up the queue. All of it goes through `permissions.fetch` (no
  cookies, no redirect followed, only the three sites): `Special:FilePath` is never used, since it
  answers with a redirect; the addresses are the ones `imageinfo` gives, and one that is not on the three
  sites is not taken (`siteAddress`).
- **What is fetched** (`choiceOf`, decided from what Commons says, before any download): the ORIGINAL when
  it is a JPEG, PNG or WebP of at most the tool's 100 megapixels (`MAX_PIXELS`) and at most `MAX_BYTES`,
  200 MB (the bound chosen here: Commons' originals run from 0.1 MB to 2.4 GB, and the file is held in
  memory while it arrives and while its fingerprint is taken). The original that arrives is checked
  against the size and the SHA-1 Commons gave for it, and is not used if either differs (`changed`: a
  transfer cut short with no `Content-Length` to show it is caught by the size). Only an original that
  has PASSED that check is kept in memory (`client.keep`, for a second "Use this map" on the same page); a
  copy has no fingerprint to check and is never kept. On `changed` or a 404 the answer that described the
  file is dropped with it (`client.forget`), so the next look-up asks Commons afresh; "Forget this map"
  drops every answer and the kept bytes (`client.clear`, from the form's `reset`). A TIFF original is
  taken too, to `MAX_TIFF_BYTES`, 600 MB, not 200 (the median TIFF on Commons is 117 MB, a 100-megapixel RGB one
  300 MB): the reason for any bound is memory, here the bytes held whole as they arrive and read whole again
  for the SHA-1 (Web Crypto has no incremental hash), beside the decoded picture (4 bytes a pixel, up to
  400 MB) and the copy put in the browser's private storage. `choiceOf` gives `{ original: true, tiff: true,
  copy }` for one within both bounds, and the form shows BOTH buttons, "Use this map" (primary) and the
  copy's, with the memory the TIFF needs said in words (`originalTiff`). Whether the reader can take it is
  known only once it has arrived (a Deflate or JPEG TIFF is refused then, in words): the form then lets the
  kept bytes go (`client.release`), sets `choice` to `{ original: false, why: 'tiffRefused', copy }` and the
  copy becomes the way left; the original is fetched once and never again. For an original over the pixel
  cap or either byte bound, or a refused TIFF, only the copy Commons makes at 3,840 pixels wide is offered, as a
  clearly stated lower-resolution copy (at most `MAX_COPY_BYTES`, 60 MB): only when it is smaller than
  the original (of a TIFF, no larger: a TIFF of 3,000 pixels has a JPEG copy of its full 3,000, offered
  as "a copy of the original's own size", `sameSize`, not as a lower-resolution one), and only when the
  copy's own width times height, as Commons gives them, is within `MAX_PIXELS`, checked before anything
  is downloaded. The words say that the points are placed on the copy's pixels, that every output refers to the
  copy, and that the full-resolution original cannot be used in this version. The copy's size is read from the decoded image, never from the API's `thumbwidth`, which can
  differ from what is served. Anything that is not an image, and an image whose "smaller copy" would be a
  drawing of it (SVG, GIF, DjVu), is refused.
- **Then it is a local file**: `take()` decodes it, takes its SHA-256, keeps it in OPFS with its points,
  and everything after is as for a file chosen. Where it came from is kept in `about.json` as `source`
  (`sourceFor`, checked on reading by `sourceOf`: `kind: 'commons'`, `title`, `page` (made from the title,
  never read back), `sha1` and `timestamp` of the version, `copy: 'original' | 'thumbnail'`, the
  original's `width`, `height`, `bytes` and `mime`, and `stated`: what Commons gave for the licence and
  author). It is written in the georeference record (`image.source`) and said in the PLATO dataset's
  Source (`citation`), and under the image's name on the page for as long as it is worked on.
- **The licence** is read from `extmetadata` (`licenceFrom`: `LicenseShortName`, `LicenseUrl`, `License`,
  `AttributionRequired`, `Artist`, `Credit`, `Attribution`) and never guessed: no licence named is flagged `missing`; one
  whose address is not in the tools' own table (`src/engine/agora/licence.js`, `licenceTerms`) and which
  Commons does not call public domain is flagged `unknown` (`Attribution-Swisstopo`), named as Commons
  names it, and NOT put in the licence field for the user. It is shown before the download and is
  confirmed or corrected once, by the same form as a local file's, when the record or the dataset is
  first written (`licenceOffered` fills the fields; the focus is on the licence, not on the one-click
  "public domain"). Confirmed with its name unchanged, the address of its text is kept with it
  (`licenceConfirmed`: `work.licence.url`), written as `licenceUrl` in the record and as the Source's
  `licence` in the dataset, whose `citation` says "as Wikimedia Commons gives it for the file, confirmed by
  the person who placed the image"; corrected, it is the user's statement and carries no address. Public
  domain: the page says credit is not required and is recommended, and the author is offered as the
  credit. Share-alike: the page says, after the licence gate's own words
  (`src/engine/chora/export/licence.js`), that what is made from the image is a derivative and must be
  shared alike, under the same terms.
  `Attribution` is the line of credit the licensor asks for: when the page gives one it is shown, kept
  (`stated.attribution`) and offered as the credit in place of the author's name. Public domain is only
  what Commons says by an exact mark (the code `pd` or `pd-…`, `cc0`, `cc-zero`; the short name "Public
  domain" or "CC0"; CC0's or the Public Domain Mark's address), never a name that merely begins so; the
  words add that a work can be in the public domain in one country and not another. Commons gives no
  address for "Public domain" and none is made up (`stated.url` stays null): the Public Domain Mark's
  address is written in a dataset only from what the USER states in the licence form, as for a file of
  their own. A licence that forbids commercial use or derivatives, or reserves all rights (by its
  address, Commons' code or its name), is flagged `restricted`, with plain words that a warped map is a
  derivative, and is not put in the licence field. A file may be offered under several licences and the
  answer names one (no field of `extmetadata` known to this code lists the rest; not verified against a
  real multi-licensed file): the page always says so, on the facts and above the licence form. Read back
  from storage, the address of a licence's text is believed only if it is a known licence's
  (`licenceTerms`) or the very address Commons gave for that image (`licenceOf(v, source)` in
  `src/georef/image.js`); any other is dropped. `webAddress` writes an address as `URL` reads it (its
  `href`), never as the characters given. The tool's own outputs are text files that describe the image and
  do not contain it, so nothing is refused here: the statement is for what the user makes with them.
- **The rules the requests keep to** (Wikimedia's policy pages as read on 16 December 2026;
  `createCommonsClient`): one request at a time (three at once is the most allowed); GET only; the answer
  about a file kept in memory for the session (`missing` and `invalid` are answers too; an answer that was
  none is asked again). **Pauses.** A 429 (or a 503 that names a pause) stops everything for its
  `Retry-After` when a page can read it. A page of another site can read that header only if Commons
  exposes it (`Access-Control-Expose-Headers`), which is not verified: when it cannot be read the pause is
  `BACK_OFF`'s, 5 seconds, then 15, then 60 for refusals running together (an answered request starts the
  count again). A 429 or 5xx sent without `Access-Control-Allow-Origin` reaches a page as a failure of the
  network, indistinguishable from no connection, so the same pause follows EVERY network failure and
  every question given up, and the words say so. A request made within a pause is refused in the page
  (`wait`), not sent. The pause is kept for the tab (`sessionStorage`,
  `plato-tools.georef.commons-pause`: `notBefore`, `strikes`, `header`, read back only as far as it can
  be true, at most an hour), so a reload does not end it. **The header.** A browser cannot set
  `User-Agent`, so the API question carries `Api-User-Agent`: the tool's name (`TOOL_NAME`, its spaces as
  hyphens), `/`, the version from `package.json`, and the repository's address in brackets
  (`apiUserAgent`; never a name or an email address). That header makes the browser ask Commons first
  whether it may be sent (a CORS preflight). Only the FIRST question ever asked with it, if it fails as
  the network does, is asked once more at once without it: answered, the header is `dropped` for the tab;
  failed too, nothing was learnt (`unsure`), the next question goes with the header again with no second
  request, and a failure then drops it. Once a question with the header has been answered (`sent`) no
  failure ever sends a second request (`counts().agent`).
  **Whether Commons accepts that header from a browser is NOT verified**: no request has been made to
  Commons from this code. The image requests carry no header of the tool's own, so that they stay
  "simple" requests which a browser sends without a preflight (whether the image servers answer one is
  not known).
- **Safety.** What a file's page says (author, credit, description) is HTML from the web: `textOf` takes
  the tags out, with the contents of every element whose own tag says it is not shown (`hidden`,
  `aria-hidden="true"`, a style of `display:none` or `visibility:hidden`): Commons' templates write a
  sort key and a QuickStatements line that way, which are no part of what a person reads. Nothing is told
  from a class (what a class hides is the stylesheet's to say, and none is guessed at). The form writes
  it with `textContent` only (no `innerHTML` in `commons-ui.js`), and so do the two places in
  `src/georef/app.js` that show Commons' words (above the licence form, under the image's name);
  `test/georef-commons.test.js` holds all three to that. Nothing is written to Commons; no request has
  credentials, a body or a token.
- **Not verified, and to check by hand before it is announced**: a real answer from Commons in a browser
  (the fixtures have the shape of real answers and made-up values); the `Api-User-Agent` preflight;
  whether a 429 from Wikimedia's front end carries `Access-Control-Allow-Origin` at all (without it the
  browser reports only a failed request, and the page says "could not be reached", that Commons may be
  turning requests away, and the pause it then keeps) and whether its `Retry-After` is exposed to a page;
  whether the API resolves a localised namespace prefix; what `extmetadata` gives for a file with several
  licences, and whether any class on a file's page hides text that `textOf` therefore still reads; a large
  original (100 MB and more) on a real connection and a small computer; Safari.
- **State for the checks**: `window.__georef.commons` (`phase`, `title`, `problem`, `wait`, `file`,
  `choice`, `progress`, `settled`, `requests`) and `window.__georef.image.source`. Browser checks: the
  "from Commons" checks of `georef_checks`, where Commons is a stand-in (`ctx.route` on the three sites,
  every request counted). Playwright answers a preflight itself when a route is set, so the fallback
  without the header is tested in Node only. The stand-in's 429 sends `Retry-After` WITHOUT exposing it,
  as a page of another site gets it unless Commons says otherwise (the page then keeps its own 5 seconds);
  a second title exposes it, to check that an exposed one is kept to, and that the pause outlives a reload.
- **The command line.** `--allow-host commons` names the service, as `--allow-host allmaps` does
  (`fromFlags` takes any id of the `REGISTRY`), and no command asks Commons anything: the grant allows
  Commons' three sites and nothing a command checks (`test/georef-commons.test.js`). It was left in for
  that reason and so that the flag reads the same for every service.
- **In a workflow** the `georeference` operation (`src/engine/methodos/operations.js`) declares what the
  step CAN ask: `gazetteer:whg`, `iiif:commons`, `basemap:<provider>`. Nothing reads that list to ask or
  allow anything (only the tests do; `test/methodos-georeference.test.js` holds it to what the tool's
  modules ask under): each is asked in the tool's own "Needs permission" line.

**The name route** (the plan's 4.3 and 14.2; "Name it", offered once a place is clicked on the image)
finds the place in the World Historical Gazetteer by name in place of a click on the world map. Its pure
part is `src/engine/georef/name-route.js` (`test/georef-name-route.test.js`); the form is in
`src/georef/app.js`, which makes no request of its own (`test/georef-page.test.js` holds it to that).

- **What it asks, and through what.** `nameQueries()` makes the queries with Krisis's `planQueries`
  (`src/engine/krisis/lookup.js`), so the Scope reaches WHG as every lookup sends it (`countries`,
  `contained_in` or `bounds`, with the kinds, dates and sources of the Scope): the modern name first when
  one is given, then the name as the map writes it, both in one POST, each asking for `NAME_LIMIT` (200)
  candidates. They are sent through the page's one WHG lookup (`whgLookup()` in `src/page/lookup-service.js`, made with
  `permissions.fetch`: one queue whoever asks), given to the tool with the Scope as `mountGeoref`'s second
  argument (`lookup`, `onRefused`, `scope`, `editScope`, `saved`).
- **A Scope is needed.** With no *Where* in the Scope in force (`hasWhere`) nothing is sent, and the form
  says how to set one. This is checked first, before the permission and before the token. The Scope is the
  page's own (`src/scope-page.js`, unchanged): the workflow's while one is followed, else this tab's
  (`sessionStorage`, `plato-tools.scope`), read with `scopeUi.current()` and edited in the page's editor
  (`scopeUi.open('#georef-scope-edit')`, which shows over the tool: `body.scope-editing`). The one change
  outside the tool is that `src/page/methodos-host.js` tells it of a change (`georef.scopeChanged()` in `mountScope`'s
  `onChange`); a change of Scope asks nothing by itself, since the editor reports one at every tick.
- **When it asks.** At Enter, or when the typing pauses (`PAUSE_MS`, 400 ms, with `MIN_CHARS`, 3,
  characters), never at each letter. One request is in flight at a time: what is typed meanwhile is asked
  when it comes back, and the answer that came back, stale by then, is kept but not shown (it is not
  aborted: an aborted request has still been counted by the gazetteer). Answers are kept for the session,
  in memory only (`createAnswerCache`); the count of requests the tool has sent in this tab is kept in
  `sessionStorage` (`plato-tools.georef.requests`, a number) so that it survives the permission's reload,
  and is shown against `WHG_REQUESTS_A_DAY`.
- **The candidates** (`candidatesOf`): those the modern name found, in the gazetteer's order, then those
  only the label found, each once; twelve shown at a time (`SHOWN_AT_ONCE`). Each shows its name, kind,
  source, identifier (the w3id form, `whgIri`) and where the gazetteer puts it (`repr_point`). No score is
  kept or shown (it is relative to its own answer), nothing is chosen for the user, and an empty answer
  adds nothing and says so (`answerOf` tells it from an answer refused or a Scope WHG could not apply).
- **A candidate chosen** makes the control point with `namedPoint()`: at the gazetteer's position,
  `origin: 'named'`, `source: 'WHG'`, the w3id as `id`, the label and the name kept. Or it is kept as the
  point's identity only, and the position is the next click on the world map (`origin: 'clicked'`, the
  identity still recorded). That is offered always, and put first for a record that has an outline (its
  point is only a representative one, and the form says so); it is the only choice when the fitted map is
  under about 20 km across (`scaleWarning` in `author.js`, the plan's gate) or the record has no position.
- **Not in it yet**: a second search when the Scoped one is empty (unscoped, then a disc around the fit's
  guess: the plan's 14.4 "fall back"), and a record's own geometry (only its representative point is used).

**The proposals from the fit so far** (the plan's 14.4; `src/engine/georef/propose.js`, the lead's, and
`test/georef-propose.test.js`). Once two control points or more are placed, an answer's candidates are
listed in the order `rerank()` gives: the relative name score plus `SEED_WEIGHT` times a weight that falls
with the distance from where the fit puts the clicked pixel (`seedFor`: Helmert up to three points, affine
from four, whatever fit is chosen for the output; the point being placed again is left out of it).

- **It is a re-sort in the page, and asks nothing.** `showAnswer` (`src/georef/app.js`) calls
  `proposeOrder(candidates, scores, seed)` on the answer as the gazetteer gave it; the one call of
  `reconcile` is still the name route's, and `test/georef-name-route.test.js` holds the page to one. What is
  kept is the answer in the gazetteer's own order with its name scores (`nameScores`, the one place a score
  is read; none is shown or published), in `createProposalCache`, a `Map` in memory keyed on the names, the
  Scope as it was sent and the limit (`cacheParts`), never on the seed: so a new point, or another place
  clicked while the list is open, only re-sorts. Nothing of an answer is written to any storage.
  `candidatesOf`'s `reorder` is left as a seam and is not used by the page.
- **What is shown.** With a seed, `W.name.foundRanked` says the order is a suggestion; the gazetteer's own
  first by name is marked "best name match" wherever it falls (`li[data-best]`), each candidate has its
  `proposalWords()` (`.georef-cand-proposal`), and one beyond three sigma is flagged (`li[data-beyond]`), not
  hidden. Nothing is pre-selected, and the count of requests is shown as before. With fewer than two points,
  or points that cannot be fitted, the list is exactly the name route's.
- **The origin.** `originOf(candidate)` is `'proposed'` only when the seed moved that candidate up
  (`movedUp`: it stands higher than the same sort puts it with the seed given no weight, so a candidate that
  rose because another fell, or because two queries' lists were merged, is not "proposed"); otherwise
  `'named'`. A candidate kept as the identity only is still `'clicked'`.
- **Known and left**: with two names asked, the lists are merged by score once there is a seed (the label's
  best match, 100 in its own list, stands with the modern name's), where the name route alone lists the
  modern name's first. The seed is published for the checks rounded (`seedSummary`).

**The widened searches** (the fallback for a name the Scope's search does not find; `widenOf`, `widenNote`,
`discRadiusKm` in `src/engine/georef/name-route.js`; `widenName` in `src/georef/app.js`; the last tests of
`test/georef-name-route.test.js`; the check "Georeference, by name, widened" in `e2e/app_test.py`, whose stand-in
has the name `Fernley` only outside the Scope).

- **Offered, never run.** When the scoped search answers `none` (or `failed-closed`), `naming.scopedEmpty` is set and
  two buttons appear: the name with no Scope at all (`widen.kind` `'wide'`: no filter key of any kind is sent), and,
  with two control points or more, the name within a disc round where the fit puts the clicked pixel (`'disc'`: WHG's
  `lat`, `lng`, `radius`, radius 3 sigma and at least `MIN_DISC_KM` 10, whole km; a filter that INTERSECTs, not combined
  with the Scope's, which is therefore not used). Only `widenName`, from a click, passes a `widen` to `askName`; the
  typing's pause, Enter and a change of Scope never do. Everything else is as for any name: one request in flight,
  the 400 ms pause, 200 asked, 12 shown, nothing chosen, the scale gate, the permission and token checks first.
- **Re-rank and flag.** The answer is ranked by the fit as any other (`proposeOrder`) and a candidate beyond 3 sigma is
  flagged, not hidden. With fewer than two points there is no seed, so nothing is ranked or flagged and the words say so.
- **Provenance.** A point made from a widened candidate has `note` (`widenNote`): "Found by a search wider than the
  Scope: ..." with the disc used, or that no Scope was used, and the Scope that was set and not used. `note` is a new
  optional field of a control point (kept in the record's `controlPoints`, a last `note` column of the CSV, and
  appended to the point's notes in the PLATO dataset); an ordinary point has none.
- **Measured live (aggregate, 14 empties of the 97-label seed run, 2 requests of 14 queries).** With no Scope all 14
  were answered (a name search always fills its window, 195 to 200), the right place within 1.5 km of the known position
  among them for 2 of 14 and first for 0 of 14 (by name, or re-ranked by a simulated fit 5 km out). A disc of 15 km
  round a guess 5 km out found nothing for 14 of 14, and one of 50 km round the known position found something for 1
  of 14, so for these labels the name, not the Scope, is what fails: the offers recover little here, and say so.

**The control points as a PLATO dataset** (`src/engine/georef/dataset.js`, `test/georef-dataset.test.js`;
"Save as a PLATO dataset" and "and as Linked Places Format" under the other outputs).

- **The shape.** A place-centric draft: one SpatialEntity for each control point, with one attestation: the
  name as the map writes it (`names`, when a label was given; the modern name is only the place's `label`,
  since the map does not attest it), the position as a WGS84 Point (`geojson` and `reprPoint`, role
  RepresentativePoint, `approximate`), and a citation of the image as the evidence (`cito:citesAsEvidence`,
  PLATO's pattern for a geometry taken from a map: `ontology.ttl`, `plato:Geometry`). No Web Annotation or
  IIIF JSON is embedded, and the vendored schema is not changed.
- **The image** is a local file: its Source's `@id` is `urn:sha256:<the SHA-256 of its bytes>`
  (`imageSourceId`), its title the file's name. The licence the user gave in the tool is the Source's
  `licence` when it is a web address, the Public Domain Mark's address for "public domain", and in either
  case is kept in words, with the credit, in the Source's `citation` (PLATO's licence is an address only).
- **The pixel** has no field in PLATO, so it is in the citation's `locator`, in ONE form written by
  `pixelLocator()` and read by `parsePixelLocator()` and by nothing else (a test searches the tool's other
  files for it): `xywh=pixel:X,Y,1,1`, X and Y the whole pixel the point falls in, counted from 0 at the top
  left (a point on the right or bottom edge is given the last pixel). The exact position (to the hundredth
  of a pixel the tool keeps), the image's size, the fit and that it is worked in EPSG:3857, the point's miss
  and leave-one-out figure in metres (to 0.1 m) and its origin (`(origin: clicked|named|proposed)`) are in
  the attestation's `notes` (`GEOREF_WORDS.dataset.note`). A structured field may replace the locator later:
  change the two functions.
- **The gazetteer record** chosen for a point (its `id`, when it is a web address) is an `identityRelations`
  entry of the place (`exactMatch`, with a `basis` saying it was chosen in the tool); a point with none has
  none. When the position is the gazetteer's own (`named`, `proposed`, source WHG) the gazetteer is cited
  too, by that record (`cito:citesAsDataSource`, `gazetteerSource(WHG_SERVICE)` as Krisis and Chora cite it).
- **The addresses** are minted as Chora mints a traced place's (`mintPlaceId`: `place/<the label as letters,
  digits and hyphens>`, numbered when taken; `control-point-N` for a point with no name) under the stand-in
  base (`STAND_IN_BASE`, `agora/address.js`), which is also the header's `@id` and `uriSpace`: nothing is
  asked here, the base is asked at publishing as for any dataset under the stand-in, and Agora refuses to
  publish while it is there. The attestations have no `@id` (Agora mints them). The contributor is written
  only when this browser remembers one (`src/chora/contributor.js`, `load()`); it is not asked for.
- **Checked before it is written.** `datasetProblems(doc, validators, explain)` checks the header and every
  place with the repository's own validators (`prepare()`, `explainSchema`), and the page writes nothing when
  it returns anything (`W.dataset.refused`), or when the rules could not be loaded (`W.dataset.noRules`). In
  the page the check runs in a worker of the tool's own (`src/georef/rules.js` and `rules.worker.js`),
  started at the first save: the schemas are compiled into functions, which the page's Content Security
  Policy rightly refuses in the page itself (as the engine's own worker is where every other check is made).
  The worker asks this site alone, for the files under `plato/`.
- **As Linked Places Format** (`datasetLpf`): the repository's own writer (`recordToFeature`,
  `collectionHead` in `src/formats/lpf.js`, v1.1 context, as the pipeline's `lpf` target), with what it
  reports it could not hold (`dropWords`, in `report.js`'s words). Kept: every point (`@id`, title, Point),
  the name as written, the identity links (`links`, exactMatch), and each citation as a label, which is
  the Source's title and the locator ("grid.png, xywh=pixel:…", so the whole pixel survives and
  `parsePixelLocator` reads it from the label's end) with the Source's `@id`. Dropped, each said on the
  page: the notes (so the exact pixel, the fit, the misses and the origin), `created`, the citation
  function, the Source's `citation` and `licence`, the geometry's role and `spatialPrecision`, `uriSpace`,
  the gazetteer Source's `authorityType`, the identity's `basis`, the contributor; that names and geometry
  came from one attestation; and LPF's feature classes are missing (none can be derived).
- **Off the other outputs' path**: its own button (no `data-out`), no fit needed, the licence asked as the
  record asks it (`afterLicence`), and the engine loaded only in that worker.

**The workflow** (`src/engine/methodos/recipes/georeference-a-map.js`; `test/methodos-georeference.test.js`)
is the interview's "A map image" with the want "Place a map image on the world map". It begins from no
file and has two steps, both the user's and both done in the tool: `georeference` (said done, which the
tracker refuses until the tool has an image fitted: `page.georef()`, the tool's `summary()`) and
`georeference.save` (done by the first file saved in the tool, through `methodos.georefSaved`, as a
download in Chora does the map's step). Neither takes nor gives a hand-off: there is no type for a
georeference until something takes one. The tracker's link opens the tool at `#georef`. The workflow is
titled by what it does: Methodos's files do not spell the tool's name, and read it from the page's mark
where they say it.

**The thin plate spline, the warp and the web map tiles** (slice 2 of the plan, 13.3; the browser spike
that measured it is the plan's 14.9 on the branch `pilot-tool-gaps`). Unit tests: `test/georef-warp.test.js`;
browser checks: `georef_warp_checks` in `e2e/app_test.py`, called at the end of `georef_checks`.

- **A third fit.** `FIT_CHOICES.thinPlateSpline` (`author.js`; from 3 points; `STRAIGHT` lists the two that
  are affine). `fitPoints` returns `mercator(pixel)` for every fit, and `affine: null` for the spline. Its
  misses at its own points are nothing by construction (they are still measured: what is left is rounding),
  so `assess()` names no point to doubt from them; its flags say plainly what the fit does (it passes
  through every point and hides a bad one by bending the map), name the point with the largest
  leave-one-out figure, and warn below `SPLINE_FEW` (6) points. `worldFile` and `cornerSnippet` refuse a
  fit with no affine (a `DataError`); the page does not offer them, nor the `.prj`, and says why. The
  record carries `affine: null` and `looRmsMetres`.
- **Leave-one-out for the spline, from one fit.** Fitting again without each point is n fits of n points:
  50 points 35 ms, 100 points 272 ms, 200 points 2.7 s, on every change, on the page's own thread. For an
  interpolating spline the answer is known from the one fit (Rippa 1999, equation 8, which holds with a
  polynomial part): with A the spline's whole system `[K P; Pᵀ 0]` and w its weights, the miss at point i
  when it is left out is `w_i / (A⁻¹)_ii`, in each axis (`splineLeftOut` in `author.js`; one inverse of
  n + 3 rows: 200 points about 20 ms). The test holds it to the fit-again figures (`brute: true`), to
  5 mm or half a percent. Helmert and affine are fitted again, as before. `MAX_POINTS` (300) is the
  most control points a map may have: `checkPoints` refuses more, and `readPointsCsv` reads nothing of
  a file with more, both in words.
- **The forward mesh** (`src/engine/georef/warp.js`, no imports, pure): `forwardMesh(f)` cuts the image into
  triangles and pushes every corner through the fit's own forward transformation. The backward
  transformation of the fitting library is never used: it is not the inverse of the forward one. A
  straight fit is ONE cell, two triangles, which are exact (and what makes the slow browsers bearable).
  A fit that bends is MEASURED, not trusted to a fixed grid: it starts as `BENT_MESH` (32) cells each
  way, each a fan of eight triangles about its centre, and a cell is cut in four wherever its triangles
  are further from the fit than `MESH_TOLERANCE` (a quarter of an image pixel on the ground, which is
  at most half an output pixel at the most detailed zoom ever offered), looked at half way along each
  of the fan's eight lines and at every control point inside the cell (`f.pixels`); again and again,
  to at most `MESH_DEPTH` (7) cuts and `MESH_CELLS` (20,000) cells. A cell beside smaller ones takes
  their corners into its fan, so no gap opens between them. `mesh.worst` is the furthest it found
  (output pixels at that zoom) and goes into the file's metadata; `mesh.short` is set when the limits
  were met first, and then the page says where and by how much and makes no tiles (`GEOREF_WORDS.
  spline.short`). Why: a fixed 64-cell grid was within half a pixel of a gentle bend and 5 to 13 output
  pixels from the fit at its own control points when two of them were close together and at odds (the
  review of 16 December 2026: 60 px apart, one 30 px off, on a sheet of 15,000 px), while the page and
  the file's metadata said the fit passed through every point. The tests hold the measured mesh to half
  a pixel on those scenes, at the control points, round the pair and over the sheet, and show the fixed
  one failing. Everything drawn (the tiles, and what the world map shows of a spline) is drawn from
  this one mesh by `drawTriangle`, whose clip is grown as the spike grew it (`GROW`: scaled about the
  triangle's centre by 1 + 0.75 / its inner radius; without it seams of see-through pixels appear).
  `window.__georef.mesh`: n, cells, triangles, depth, worst, short.
- **The fold-over check**: `foldOver(mesh)`. A sound map turns every triangle the one way round, and
  that way is taken from the control points themselves (`mesh.sound`: the sign of their best straight
  map), not from which way most triangles turn, so that a fold over more than half of the image is
  still called the fold (`most`, `share`: the folded part of the image, by area) and a mirrored map is
  not one. Triangles turned the other way, or flat, are folded; and because a fold between two close
  control points can be smaller than any triangle of a grid, the fit's OWN turning (the sign of its
  Jacobian, by a small step) is looked at near every control point: at it, half way to its nearest
  neighbour and on a ring a third of the way there (`mesh.turned`). The measured mesh, cut fine where
  the fit is sharp, shows such a fold in its triangles as well. The page adds the control points
  nearest the fold (`foldWith`, from the points the fit was made of), says it in the flags and in the
  panel, marks it "!" on the image (`.georef-mark.fold`), and makes no tiles; the record, the points
  and the dataset are still written, and the words say so. A straight fit cannot fold.
  `window.__georef.fold`. Since 16 December 2026 this refusal is what is left when leaving control
  points out of the fit does not cure the fault (the next item).
- **Control points left out of the fit** (`src/engine/georef/omit.js`, `soundFit`; `test/georef-omit.test.js`;
  the browser check `left_out` in `georef_warp_checks`). A spline that folds, or cannot be drawn truly
  (`mesh.short`), is made again without the control points that cause it. The page's `fitNow` calls
  `soundFit(points, opts, { pause, cancelled })` for every fit and takes from it the fit, its mesh and
  what is still wrong; a straight fit comes back exactly as `assess()` gives it.
  - **The judge and the search are two things.** The judge of every fit that is used is what it was:
    Allmaps' fit, its measured mesh, `foldOver` and `mesh.short`. It is slow (300 points: about half a
    second for a sound fit, up to two for one at fault, most of it the mesh cutting itself fine round
    the fault), so it is not asked which point to leave out. The search works a thin plate spline of
    its own (`ownSpline`: the system `[K P; Pᵀ 0]` inverted once, as `splineLeftOut` does). From the
    inverse, the leave-one-out miss of every point is `w_i / (A⁻¹)_ii`; the spline without point i has
    the weights `w - (w_i / (A⁻¹)_ii) · column i`; and the inverse without point i is `A⁻¹` less
    `(column i)(row i) / (A⁻¹)_ii`. So a point is tried out of the fit with no new fit.
  - **The steps.** (1) The fit of every point is looked at on a plain grid of 48 cells and round its
    control points (`forwardMesh(f, 48)`, `foldOver`). A fold seen there is believed only where the
    fit itself is turned over: near a control point (`places`), or at a place of a finer look over the
    turned triangles' box (`turnedIn`: the Jacobian's sign by a quarter-pixel step, 41 places each
    way). A coarse triangle can come out turned where the fit squeezes the map hard and folds nothing
    (the review of 16 December 2026: a sound point was left out of two such scenes as "fold"), and
    that fit goes on to the measured mesh. With no fold believed, the measured mesh is made
    (the `turned` places already found are handed over, `limits.turned`). Sound: nothing is left out.
    (2) The points near the fault (inside its box, and the nearest, `OMIT_NEAR` = 8 at least) are
    ranked by leave-one-out miss; the first `OMIT_TRY` (3) are each tried out, and what is still wrong
    near the fault is measured: for a fold, the places still turned over on a grid of 24 cells over the
    fault's box (grown by half its size or one and a half times the points' spacing) and round the
    points there; for a bend too sharp, the largest weight left on a point there (a spline's second
    derivative is unbounded at a control point, in proportion to its weight, which is what the mesh
    cannot follow). The one that helps most is left out. When none of the
    three cures a fold or even lessens it, the rest of those near the fault and then the others
    (nearest first, `OMIT_WIDE` = 40 in all at a step) are tried too, though not once `OMIT_MANY` (20) points are out. (3) When nothing is seen wrong there, the
    points left are fitted by Allmaps and judged; a new fault goes back to 2, and after `OMIT_SINGLY` (8)
    such faults a few more points go between the judge's looks. (4) The points left out, the last first,
    are tried back in and judged, one by one or in runs halved on a fault, at most `OMIT_RESTORE` (60)
    times: a point stays out only if the fit is at fault with it, or the tries ran out.
    The same points give the same answer: no clock is read.
  - **No limits** (the owner's decision, 17 December 2026). Points are left out until the fit can be
    drawn; the only floor is `OMIT_KEEP` (3), where the spline is an affine fit and cannot fold.
    `gaveUp` (`none`) is left for points no three of which can be fitted. With points left out the fit
    carries `compare`: the leave-one-out root mean square over ALL points of the spline, Helmert and
    affine, taken at the points the spline uses (the left-out points' gross misses would swamp it), and `better`, the straight fit to recommend; the page offers a button for each.
    It cannot tell which of two points at odds is the wrong one: in 9 of 216
    generated scenes (30 to 80 points, 2 to 5 of them wrong) it left out a sound point close beside
    a wrong one, and the fit was sound all the same; the words say to check the neighbours too.
  - **Measured without the limits** (17 December 2026): 300 points, 3% random: 4 s; 20%: 15 s;
    all random: 18 s; the page is held for about half a second at most, and counts the points out as it goes.
  - **Measured** (Node 24 on a desktop; the whole of `soundFit`, beside what the page did before, a fit
    and its mesh). Sound fit: 50 points 46 to 150 ms, 150 points 170 to 280 ms, 300 points 410 to 560 ms
    (as before, plus the plain grid: about 4%). One to three wrong points, cured: 50 points 80 to 390 ms
    (before 180 to 340 ms, to refuse), 150 points 170 to 300 ms, and 2.5 s in one scene where the fault was a bend too sharp and the judge was asked twice (before 230 to 800 ms), 300 points
    0.6 to 1.2 s (before 0.5 to 1.5 s); it is often quicker than the refusal was, because the measured
    mesh of a folded fit is not made. Not cured (a tenth of the points wrong, the search given up):
    150 points 1.2 to 3.1 s, 300 points 3.1 to 7.9 s (with the wider trials, in three uncured
    scenes of 300 points, 3.9 to 5.4 s against 2.9 to 5.5 s without them), of which the longest single piece without a
    pause is one measured mesh (up to 1.7 s at 300 points, which the page already spent). `pause` is
    awaited between pieces, so the page answers in between, and a newer change gives the search up
    (`cancelled`: the page's `fitSeq`).
  - **One fit object for everything.** `fit.of` is `pointsKey` of ALL the points (so `fitIsOf` holds
    and a change to any point, used or not, is a change of fit, which withdraws a file made before);
    `metres` and `loo` are as long as the points, and for a point left out both are how far the fit of
    the others puts it; `rmsMetres`, `maxMetres`, `worst`, `looRms`, `worstByLoo` and the flags are of
    the points used; `pixels` are the used points' (the mesh is checked at them) and `keptIndex` says
    which point each is; `omitted` (from 0), `used`, `omittedWhy` (`fold` or `short`). So the overlay,
    the table, the tiles and the warped GeoTIFF need no change to use the right fit.
  - **Where it is said and written.** The table: `tr[data-omitted]` and the words `table.omitted`
    beside the number. Both maps: `.georef-mark.omitted`. The flags: `spline.omitted` (which, why, what
    to do), class `georef-omitted`. The tiles' and the GeoTIFF's panels: `spline.omittedFile` before,
    `spline.omittedMade` after. `tilesMetadata`: `controlPoints` is the count used, with
    `controlPointsLeftOut` and `leftOutNote`, and the description says it; `tiffDescription` the same in
    words. `pointsCsv(points, fit)`: every point, with a last column `used_in_fit` only when the fit
    leaves some out; it is not read back (the omission is worked out again), so the file round-trips.
    `georeferenceRecord`: `usedInFit` on every point, `controlPointsUsed`, `controlPointsLeftOut`,
    `leftOutBecause` and a convention, only when some are left out (a record with none left out is
    byte for byte what it was). `vrtWithGcps(points, { omitted })`: the points used alone, by their own
    numbers, and a comment. `controlPointDataset`: every point a place, the note of one left out says
    so (`dataset.note`, `leftOut`). `window.__georef`: `omitted`, `used`, `omittedWhy`, `gaveUp`.
    The seed of the name proposals and of the places near a click (`seedPoints` in `src/georef/app.js`)
    leaves the same points out.
- **What the world map shows of a spline** (`makeWarped` in `src/georef/app.js`; `previewPlan`): the copy
  shown (at most 3,840 px) warped through the same mesh into a picture whose sides run east and north
  over the fit's whole footprint, at most 4,096 px on its long side, given to MapLibre as a `canvas`
  source at that picture's corners. Drawn 256 triangles at a time, yielding when 12 ms have passed, so
  that a slow browser does not freeze. It is drawn ONCE for a fit: a change of opacity or a style loaded
  again comes through `drawOverlay` and does not begin it again (`warping`, `window.__georef.warps`).
  When it cannot be drawn (no canvas of that size, or the fit made no mesh) the fit's line says so
  (`spline.notDrawn`) and does not stay on "being drawn". `window.__georef.overlay` is then
  `{ kind: 'warped', corners, fitCorners, size }`.
- **The tiles** (`src/engine/georef/tiler.js`, the order of work with its drawing, storage and hashing
  given from outside so that it runs in Node's tests; `src/georef/tiler.worker.js`, which gives it
  canvases and OPFS). EPSG:3857, 256 px, PNG or WebP (quality 0.8; a browser that answers a WebP request
  with a PNG is refused, since the header would lie), see-through outside the map. The page fits and
  hands the worker the MESH, so the worker loads neither Allmaps nor `words.js` (37.5 kB built). The image
  is decoded once, as stored (`decodeStored`, in the worker too), from the copy kept in OPFS when it is whole, else the
  file handed over. `tilePlan(mesh, z)` gives each triangle to exactly the tiles it touches, row by row
  (no empty tile in a turned map's corners), and counts every zoom down to 0; the count said before
  starting is therefore the count made. Tiles are made depth first, a tile above the most detailed zoom
  composed from its four children; each is encoded, its SHA-256 taken, and its bytes appended to the
  run's spool file at once, so the archive is never held in memory.
- **Zoom and the cap.** `zoomChoice`: the zoom offered first is the whole zoom nearest the image's own
  detail; the most that may be asked is the first whole zoom above it (never more than twice the
  image's detail), and never above `ZOOM_LIMIT` (22). `MAX_TILES` is 12,000 in one file (the spike's
  8,915-tile run took 136 s): over it the page refuses before anything starts and says to choose a
  lower zoom. `window.__georef_maxTiles` (a number) LOWERS the cap, never raises it: it is there so that
  the refusal can be checked with a small image. `estimate()` multiplies the count by what the spike
  measured of a tile (`MEASURED`: 86 kB and 6 ms for PNG, 8.5 kB and 9 ms for WebP, on a generated sheet
  of noisy paper in Chromium on a desktop): a rough guide, and the page says it is.
- **The PMTiles writer** (`src/engine/georef/pmtiles-writer.js`, from the spike's): `layoutPMTiles` takes
  the tiles' lengths and keys (no bytes) and gives everything before the tile data and the order the
  data must follow in; `buildPMTiles` is the same for tiles held in memory. Tile ids are pmtiles'
  `zxyToTileId`; the data is clustered; identical tiles are written once; directories are gzipped, with
  leaf directories when the root would not fit 16,384 bytes; the header carries the map's bounds, a
  centre and the zooms; the metadata is `tilesMetadata()` (`author.js`): the tool, the licence and the
  credit the person gave (asked before the first file, as for the record), the fit, the count of
  control points, the RMS miss and the leave-one-out RMS, and the mesh (its triangles, and how near the
  fit they were found to be).
- **The gate** (`verifyArchive`): after writing, the handle the archive was written through is CLOSED and
  the file opened again from the folder, read only, as any reader would open it. EVERY tile is then
  read back through pmtiles' own reader and its SHA-256 compared with the one taken when it was
  encoded; the header's count, kind, zooms, bounds and centre and the metadata are held to what was
  written (`expect`). Any difference removes the file and nothing is offered (the spike found that the
  official `pmtiles verify` passes an archive with one byte changed inside a tile). The unit test flips
  one byte and sees that tile, and only it, refused.
- **Whose file it is** (two tabs, and what a visit leaves). Each run's two files carry the run's own id
  (`runFiles`: `georef-map/tiles-<id>.pmtiles` and `.spool`), and the tab that made them holds a Web
  Lock of that id for as long as it offers them. So one tab never writes over or removes another's;
  and what `sweepOld` removes when the tool next takes an image (the reload included) is only a file
  whose lock nobody holds, and the two names an earlier build wrote: the page then says that tiles
  left by an earlier visit were removed, and how much (`tiles.leftover`). With no Web Locks a file is
  swept only when it is over a day old. A map changed or forgotten in another tab still takes the
  whole folder, so the file offered is not trusted to be there: the worker records the SHA-256 of its
  first `HEAD_SPAN` (16,384) bytes, which are the header and the root directory, and `offered()` opens
  the file again and compares its length and that checksum before it is saved and before it is shown.
  A file that is not there as it was made is said to be gone and is withdrawn; "it is still in this
  browser's storage" is said only after that check has passed. A cancel that cannot remove its files
  at once (a worker just stopped may hold them) says so, and when they go, instead of "nothing was
  kept". `take()` stops a run and lets its files go BEFORE the new image takes the folder.
- **Past the edge of the world.** `beyondWorld(mesh)` (`warp.js`) gives the share of the image, by its own area, that
  the fit puts past 180° or 85.05°, and on which sides (nothing when it is less than a pixel). Tiles and the
  north-up GeoTIFF cannot hold that part (tile columns are not wrapped round 180°): it is said under the fit,
  in both panels before a file is made, in what is said of the file made, and inside the file (the PMTiles
  description and `georeference.notInTheTiles`; the TIFF's ImageDescription). A corner past 180° has no longitude, so
  `cornerSnippet` refuses such a map and the record's `corners` are null; the world file, the sidecar and the
  GeoTIFFs of the image as it is keep the whole image, placed past the edge, and the page says so.
- **Room.** Before a run `navigator.storage.estimate()` is asked: with less left than twice the size
  guessed (the spool, then the archive) the run is not begun, and both figures are said
  (`problem.room`). A full disk met all the same is a short write, which ends the run with `no-room`.
- **The panel** (`src/georef/tiles-panel.js`; words in `GEOREF_WORDS.tiles` and `.spline`): the kind of
  tile, the most detailed zoom, the estimate, Start and Cancel, progress in a live region, a "this
  browser is slow at this" line when the first twenty tiles take over 25 times `MEASURED`, the result,
  the download (`saveBlob`, the tool's own save), and how to put the file on a page. Cancel is
  `worker.terminate()`, then the removal of what was half written. `start()` asks everything again
  itself, whatever the button showed (a fold, a mesh that falls short, too many tiles, too little
  room), and the browser checks press the button made to answer to see that it does. A file is the
  file of ONE fit and one licence: a change of either withdraws it and stops a run in hand (at the
  end of a run the fit is held to the points as they are then, `fitIsOf`). Nothing made is taken up
  again after a reload. `window.__georef.tiles`: phase, format, zoom, cap, choice, estimate, over,
  progress, slow, result (with `file` and `head`), files, left, viewing, problem, said, ended.
- **Seeing the file on the world map** (`src/georef/tiles-view.js`, imported when asked for): the archive
  is read from OPFS by pmtiles' `FileSource` and served to MapLibre through `plato-georef://z/x/y`,
  which has its own line in `permissions.transformRequest` (a tile address of it only; the test refuses
  nine other addresses). `plato-relief://` is not reused: it reads one fixed file and tones its tiles.
  The tiles' source and layer (`georef-tiles`) are written in that one file (`add`, `remove`), which
  `drawOverlay` calls; they take the image's place and the page says which is shown.
- **What a browser needs, and what is not known.** A worker with `OffscreenCanvas`, `createImageBitmap`,
  `convertToBlob`, and OPFS with `createSyncAccessHandle`. Checked in Chromium by every check of
  `georef_warp_checks`, and in Firefox by its last one (a Helmert fit and a bent sheet, each made, read
  back, saved and read by the harness; Playwright's builds of both). Playwright's WebKit build grants the sync access handle in an ordinary (persistent) profile, and
  has no file storage at all in a context without one, where the tool says so in words (`no-storage`; this paragraph
  said until December 2026 that WebKit refuses the handle: the context asked had no profile). The tool itself has not
  been checked there; the spike measured WebKit's drawing at about 100 times slower. Real Safari and iOS
  have not been tried: the page says "Tested in Chromium and Firefox" and claims nothing else. There is
  no in-memory fallback for a browser without OPFS. (A GeoTIFF of the image as it is, from a JPEG, and the GeoTIFFs written again from the pixels, the north-up warped one included, are below; a TIFF is read, see "A TIFF" below.)
- **At real size, measured once** (16 December 2026; Chromium, Playwright's headless build, this desktop;
  a Helmert fit of five control points placed by rule, not read from the map; the zoom nearest the
  image's own detail; the whole run from "Make the tiles" to the file offered, read-back included;
  memory is the browser's resident memory at its peak, summed over its processes and, in brackets, its
  largest process). A real scan, a county map of 6,544 by 5,054 px (33.1 MP, a 58.6 MB PNG): 1,061
  tiles to zoom 13; PNG 6.1 s, 122.1 MB, 1.87 GB (0.83); WebP 9.1 s, 7.8 MB, 1.81 GB (0.82). A made
  sheet of noisy paper, 11,500 by 8,600 px (98.9 MP, a 42 MB JPEG): 1,826 tiles to zoom 12; PNG 9.8 s,
  202.4 MB, 2.16 GB (1.14); WebP 17.1 s, 22.5 MB, 2.11 GB (1.15). In all four every tile was read back
  and matched, the count said beforehand was the count made, the file saved was the file checked, and
  the page's longest gap between frames was 50 ms. The sizes guessed beforehand were 91 and 9 MB, and
  157 and 15.5 MB: the PNG of the real scan came out a third larger than the guess, which the page now
  says can happen. Not measured: a thin plate spline at these sizes, the zoom above the nearest, Firefox
  at these sizes, any phone.
- **Size of what the page loads**: nothing of this is in the page's own start but the words (`words.js`
  is in the start-up chunk, as all the page's words are) and a few lines of CSS. The tool's chunk holds
  `warp.js` and the panel; the worker and `tiles-view.js` are chunks of their own, fetched when tiles
  are first made and first shown.

#### A TIFF (reading one; nothing writes one)

A TIFF is read by `src/engine/georef/tiff-read.js`, written for the tool (no dependency: the earlier research
on 145 real TIFFs on Commons found geotiff.js wrong on big-endian files and UTIF and `tiff` not worth it, and
90% of the files are uncompressed strips, 96% uncompressed or LZW). It is pure: bytes in, no DOM, no worker,
no import, and tested in Node (`test/georef-tiff.test.js`, with the writer `test/tiff-writer.js`).

- **What it reads.** Classic TIFF, either byte order (BigTIFF is refused in words); the FIRST image of the file (TIFF 6.0), or the
  first that is not marked reduced-resolution or a mask (NewSubfileType bits 0 and 2): later directories are never read, so a
  damaged one cannot spoil it, and the largest is not preferred; compression 1 (none) and 5 (LZW, new style, with predictor 2), in
  strips or in tiles; PlanarConfiguration 1; 8 bits a sample (one BitsPerSample value for every sample is read, as libtiff does),
  1 sample (grey; WhiteIsZero is inverted), 3 (RGB) or 4 (RGB plus the alpha that ExtraSamples 1 or 2 names, kept as it is: not
  composited, an associated (premultiplied) alpha not divided out, so its colours are as stored; a fourth sample of ExtraSamples 0 is
  not alpha, and is dropped). Refused, each with words in `GEOREF_WORDS.tiff.refuse` (the codes are `TiffRefusal.code`): other
  compressions, other than 8 bits, a palette, CMYK, YCbCr, Lab, separate planes, signed or floating-point samples, predictor 3,
  old-style LZW (told as libtiff tells it: a first byte 0 and a second with its low bit set, so a new-style stream that begins with
  the literal 0 and no Clear is refused as libtiff would misread it), over `maxPixels` (`DEFAULT_MAX_PIXELS`, the tool's 100 megapixels;
  a test holds the two equal), a side over `MAX_SIDE`, 32,767 (the most a canvas can be in Chromium and Firefox; Safari's is 16,384,
  where the browser's refusal is said as `memory`), a file cut short, strips or tiles that do not add up, a row of tiles over 64 MB, an
  LZW stream that does not decode.
- **Checked before anything is read or made** (`validateUnits`, at the end of `readTiffInfo`): every strip's and tile's place inside the
  file; an uncompressed one's byte count at least its rows; an LZW one's byte count at most 1.5 times its output plus 16 and at
  least a 4,096th of it (a code is at most 12 bits and gives between 1 and 4,096 bytes); all LZW counts together at most the file.
  The canvas (`tiff-bitmap.js`) is made after that, so a file that cannot be read costs no memory.
- **Rows, not an image.** `readTiffInfo(blob)` reads the header and directory only (a refusal for size or kind
  reads nothing of the picture); `readTiffRows(blob, info, onRows)` then gives RGBA in bands from the top,
  `onRows(y, count, rgba)`, the array REUSED for the next band. Only `blob.slice().arrayBuffer()` is used, so the
  file is not in memory whole, with ONE exception: an uncompressed strip is read `BAND_BYTES` (8 MB) at a time however
  long the strip (some writers put the whole picture in one strip), but an LZW strip is read compressed in one piece (its
  byte count, checked above) and decoded in chunks of 1 MB into the same band assembler (`RowSink`), which undoes the
  predictor row by row; so a file written as ONE LZW strip is read whole (its compressed size, up to 1.5 times the picture's and
  in practice about half of it). A tile row is assembled from its tiles into one band (at most 64 MB). Memory is about one
  compressed strip, one band, and the output.
- **LZW** (`lzwDecode`) is a table decoder that stops at the strip's expected size (so a stream with more in it
  cannot make more output) and throws `corrupt` when the stream ends early or uses a code the table does not have;
  every code takes at least 9 input bits, so it always ends. It is checked against the TIFF 6.0 specification's
  own example, against files made by libtiff and tifffile (`test/fixtures/georef/tiff/README.md`; 600 by 500
  noisy pictures in strips of 37 and 101 rows, with and without the predictor, were also compared once from
  Pillow, so the table fills and clears many times), and against a fuzz of 1,200 files with bytes changed at
  random, each of which must be read or refused as a `TiffRefusal`, never anything else.
- **Where it runs.** `src/georef/tiff-bitmap.js` draws each band into an `OffscreenCanvas` of the image's size
  (`putImageData`) and returns it as an `ImageBitmap` (`transferToImageBitmap`: moved, not copied). The page
  starts it as a module worker from a blob, as the tile maker is (`src/georef/tiff-page.js`, `tiff.worker.js`,
  `permissions.blobWorkerUrl`; no request is made), through the hook `decodeStored(file, { tiff })` in
  `src/georef/orientation.js`, so `take()` and the tile maker (`tiler.worker.js`, which decodes the kept
  file again, in its own worker, with `tiffToBitmap` directly) read a TIFF the way they read anything else. One
  TIFF is read at a time, by `tiff-runner.js` (tested with a stand-in worker): asking for another, choosing any other file (take()
  calls `cancelTiff()` first), or "Forget this map" terminates the worker, which frees the canvas at once; `take()` also checks
  that it is still wanted right after the decode, before the preview, the JPEG and the hash. There is no cancel button for a long read.
  The kind of a file is told by its first bytes (`kindOf`), not its name or type: a TIFF called map.png is a TIFF. **Memory**: the canvas is 4 bytes a pixel, so a
  100-megapixel RGB picture is 400 MB, plus the strip being read, over and above the file (which is also a Blob
  that the browser may keep on disk). `take()` then draws a copy at 3,840 pixels for the screen (always, for a
  TIFF: browsers but Safari show none; on white where it is see-through, as a JPEG). Where the browser will not
  make a canvas of the size the reader says `memory`.
- **Orientation.** The tag is read (`info.orientation`) and never applied; it comes back with the pixels and
  `take()` treats it as it does a JPEG's: the pixels are the stored ones, and the page says that the file asks
  to be shown turned. A TIFF's orientation is not read by `exifOrientation` (a TIFF's directory can be anywhere in
  the file), only by the reader.
- **From Commons** (`commons.js`, `commons-ui.js`): see "What is fetched" above: `MAX_TIFF_BYTES` is 600 MB, and a
  TIFF within it and the pixel cap is `{ original: true, tiff: true, copy }`, with both buttons; the original is
  checked against Commons' size and SHA-1 like any other; a refusal by the reader leaves only the copy.
  Unverified: the same flow against Commons itself, in a browser (the checks use a stand-in), and Safari/iOS (canvas
  limits are smaller there: iOS Safari has refused canvases of far less than 100 megapixels).
- **Measured** (16 December 2026, Chromium, Playwright's headless build, this desktop; decode in the tool's worker,
  from `src/georef/tiff.worker.js` under the dev server, one file at a time, resident memory summed over every
  process of the browser, sampled every 30 ms; `RSS before` is the browser with the page loaded and the file
  chosen, before the decode):

  | File (Pillow/libtiff) | Size | Pixels | Decode in the worker | RSS before | Peak RSS |
  | --- | --- | --- | --- | --- | --- |
  | RGB uncompressed, 1 strip | 180 MB | 60 MP (10,000 by 6,000) | 0.44 s and 0.41 s (two runs) | 440 MB | 1,008 MB and 950 MB |
  | RGB LZW, predictor 2, 64 rows a strip | 98 MB | 60 MP | 1.9 s and 1.95 s | 440 MB | 882 MB and 957 MB |
  | RGB uncompressed, 1 strip (one run) | 300 MB | 100 MP (10,000 by 10,000) | 0.66 s | 443 MB | 1,413 MB |

  The two 60-megapixel files were also read in Node and every RGBA byte compared with Pillow's own decode of the
  same files: the SHA-256 of the 240 MB of pixels is identical for both (and Node's resident memory stayed at
  about 148 MB, so reading is by strip and the rows are not collected). The whole tool, from choosing the file in
  the picker to "ready" (reading, SHA-256 of the file, the 3,840-pixel copy, keeping the file in private storage, the
  first fit), took 2.1 s for the uncompressed file (peak 1,519 MB, from 571 MB) and 2.8 s for the LZW one (peak
  1,366 MB), headless Chromium with software GL. These are one machine's figures for synthetic scans (a
  paper-like pattern with a little noise, so LZW compresses it about 1.8 to 1): a real scan's LZW is slower or
  faster as its data is. The canvas itself is 4 bytes a pixel (240 MB, and 400 MB at the 100-megapixel cap), which
  is most of the growth in RSS; what the tool's reading adds beyond it is a strip or two.

### The panes, the places near a click, and what came with them (December 2026)

- **Which pane is shown** (`applyView`, `homeView`, `viewNow` in `src/georef/app.js`): a native radio
  group, `#georef-show` ("Both", "Map image", "World map"). The pane not shown has `hidden`. "Both" is
  the default where the tool's root is at least 50rem wide (measured by a `ResizeObserver`, in
  `sizeChanged`, not by a media query: the section is a container); below that its label is hidden and
  the image is shown unless the world map was chosen. The choice, and the answer about nearby places,
  are in `localStorage` under `plato-tools.georef.prefs` (`georefPrefs` in `src/georef/store.js`, which
  checks what it reads back). `georefPrefs` holds no copy: every `read()` is of the storage and `set()`
  merges into what the storage says now, so an answer withdrawn in another tab is not sent under, nor
  written back, by a tab that last saw "yes"; `askNear` reads it before sending, and a `storage` event
  gives up a request waiting or in flight. `window.__georef.show` is `{ view, choice, wide, visit }`.
- **A hidden MapLibre map has no size.** After a pane is shown again `layout()` runs at once and on the
  next frame, and resizes the map only when `.georef-mapwrap` has a size (`mapSized`); a
  `ResizeObserver` on the root, the image's view and the map's wrap calls `sizeChanged`. `showWhole`
  (fitBounds) is deferred with `wholeWaits` until then: a map restored with the world map hidden is
  fitted when it is first shown. The image's view is fitted again on a change of size only while the
  user has not moved or zoomed it (`viewAuto`); otherwise what was at its centre stays there.
- **A visit** (`visitPane`, `endVisit`): with one pane shown, the other is shown for a moment, never
  unasked. `why: 'mark'` ("Mark it on the world map": the map is centred on `seedNow(pixel)` when there
  is a fit, and has the focus; the point made, `add` ends the visit and the status line says so; Escape
  or "Cancel this point" cancels and returns). `why: 'show'` ("Show it on the world map" of a candidate;
  "Back to the image" or Escape returns, to the button pressed). Choosing a radio ends a visit.
- **The page's width.** Under `body[data-georef]` the workflow rail's children are not displayed (it is
  `display: contents` at narrow widths, so the children are hidden, not the rail), the section spans
  every column, and from 78rem the page's `max-width` is 120rem. With a workflow followed,
  `#georef-back-workflow` is shown beside "Leave" (`openGeoref` in `src/page/georef-panel.js`). From 80rem of the
  container, `.georef-body` has a third column of 22rem for `#georef-name` while it is not hidden
  (`:has()`); it scrolls within itself. The fit line and the flags are directly under `.georef-body`.
- **The places near a click** (`src/engine/georef/nearby.js`; `nearQueries`, `nearRadiusKm` in
  `name-route.js`; `nearAfterClick`, `startNear`, `askNear` in the page). One POST of two queries on one
  disc round `seedFor`'s position (rounded to 3 places, about 100 m, which is also the cache key):
  `fclasses: ["P"]` (in practice GeoNames only), and `namespaces: NEAR_HISTORICAL` (the bundled sources
  less the large modern ones) or the Scope's sources if it names some. Radius `clamp(3 × sigma, 2, 12)`
  km. The query string is empty; `planQueries` is not used, as it drops nameless places. No Scope is
  needed and none is sent: `inScope` applies a Scope's countries or drawn area to the answer (a
  containing place cannot be applied in the page, and is not). `groupNear` joins records that share a
  folded name or alternative name within `max(1 km, sigma)`, never more than `NEAR_SAME_MAX_KM` (3),
  by union-find, lists places in the order below (a card says how far the record it shows is), and
  puts historical gazetteers' records first within a place. `window.__georef.near` has the phase, what
  was sent and the places.
- **What was measured against WHG** (December 2026; earlier probes in the plan): the public
  `/reconcile` accepts an empty `query` with `lat`, `lng`, `radius` (km); results have score 0, carry
  `repr_point` and no distance; `limit` is at most 500 and a longer answer is cut off silently. The
  public answer carried **no `total`**, and `offset` was refused ("supported only with mode
  familysearch"), so there is no paging and no count: `truncated()` uses `total` if one ever appears
  (`readResult` in `src/engine/gazetteer/index.js` keeps it) and otherwise a list as long as its limit.
  Measured later: the results are **nearest first by `repr_point`** (500 records near Winchester,
  monotonic, all within 0.83 km); a probe earlier the same month had found them in no order.
- **A cut-off list** (`nearAnswer`, `reachKm` in `nearby.js`). The order is checked from the data, never
  assumed: from the point as sent, no record may be more than `NEAR_ORDER_SLACK_M` (50 m) nearer than
  the furthest before it, and records with no point only at the end. A list in order is complete out to
  its furthest record; R is the least such reach of the cut lists, rounded down to 10 m and never more
  than the radius asked for, and records of every list beyond R (or with no point) are dropped. The
  answer is then `{ kind: 'found' | 'none', radiusKm: R, cut: true }`; `near.radiusKm` is R, so the
  count line, the margin in the order line and `nearNote` all say R. The disc filter matches an area
  that only overlaps it, and the order is by that area's one point, which may be far outside: it comes
  late, can only lengthen the reach past the radius (which caps R), and if the gazetteer ever ordered
  such an area otherwise the check would fail, not claim too much. A list not in order (`kind: 'capped'`)
  lists nothing (`W.name.near.capped`). Nothing is asked again: one click is one request.
- **When it is asked.** Only with the gazetteer allowed, a token, and the remembered answer "yes"
  (`nearReady`, and the first line of `askNear`). The first click that could ask shows one question
  (`#georef-near-ask`) and sends nothing; the answer is remembered, and `#georef-near-on` in the name
  form changes it. Automatic from `NEAR_AUTO_POINTS` (3) control points, `NEAR_PAUSE_MS` after the
  click; at two, `#georef-near-offer` asks; with fewer, a note. One in flight: `stopNear` aborts it on
  another click, on a name's own search (`askName`) and when the form closes; `host.onRefused` aborts
  it as it does a name's. Requests are counted with the name route's. The question is also said in the
  status line (`W.name.near.askSaid`), and takes no focus. With a name already kept for the point
  (`pending.identity`) a click on the image asks nothing. "Show every kind of place" sends one request
  within the radius asked for the list shown, under the same rule for a cut-off list.
- **What a point made from it says.** "Use the gazetteer's position" gives `origin: 'proposed'` and
  `nearNote()` as the note (CSV, record, dataset); kept as an identity only, with the position clicked,
  the note says the position was marked by hand. The card's first button is the identity one, the
  warning `W.name.near.selfConfirm` stands over the list, and the scale gate applies as it does to names.
- **Smaller things.** `finerBasemap` (next-step line, no control points, Natural Earth shown): chooses
  the first built-in map of another site and, if it is not allowed, opens Permissions at its entry;
  nothing is asked of that site by the button. `removePoint` keeps the points as they were in `putBack`
  (`{ points, deleted }`; a CSV import's is `{ points }`), and `#georef-undo` offers them until the next
  change. `askForget` asks in `#georef-forget-ask` when there are control points (`window.__georef.forgetAsk`).
  `kindWord` in `name-route.js` gives a kind in plain words (GeoNames feature codes by a table, then by
  class); codes with no word are in `kindCodes` and are said to be codes. Every control point's card has a
  name part ("no name" where it has none: see "The control points as cards", below). Escape: the forget question, a visit, the name form, then the point in
  hand; before those, an open question about another image is answered (kept) and the licence form
  closed. "Place again" with only the world map shown is a visit to the image, ended by the click there.
  `georefCardKept` in `src/page/georef-panel.js` writes the card's line from `georef.summary()` on leaving.
- **The radius.** `NEAR_MAX_KM` is 12, set when a cut-off list could not be used (with 25, six
  clicks of six on the live site were cut off).
- **Every kind of place that cannot be listed** (cut off out of order, or not answered): `askNear` keeps the list it
  was asked from (`near.back`) and puts it back with `near.everyFailed` (`{ kind, km }`), which
  `#georef-near-told` says; the button is then hidden. `stopNear` puts the list back too.
- **Where the list is.** `#georef-near` is the first thing in `#georef-name`: the heading, how many
  (`#georef-near-said`, one line), one line of warning (`#georef-near-warning`, `W.name.near.selfShort`),
  and `<details id="georef-near-about">` for the order, the notes and the warning in full. A card is
  the name with how far, the kind and sources, the position, and three buttons in few words (their
  `aria-label` is the whole of it). `#georef-near-go` in the next-step line ("N places near here") is
  drawn by `renderName` once an answer has come and is hidden by the stylesheet where the form is
  beside the panes (80rem of the container); `goToNear` scrolls to the list and focuses its heading,
  which is described by the line that says how many.
- **A token or a permission given after the click** (`nearNowReady`, from `permissions.token.onChange`
  and `permissions.onChange`): with "yes" remembered and three points or more the places near the
  click in hand are asked for; else the page is drawn again, so that the button that asks is there.
- **Typing with no Scope.** While the places near the click are listed, a pause in the typing is not
  refused for want of a Scope (`askName`: `!entered && nearVisible()`); the list says, as a note, that
  what is typed only narrows it (`filterNoScope`, `noneTypedNoScope`). Enter is refused as before.
- **The image's view.** `layout()` itself notices that the view has another size (it did so only in
  `sizeChanged`, which `applyView` came before, so the new size was taken for the old one and the
  image was not fitted again). A choice of pane says what is shown (`W.show.chosen`), and Escape on
  the one question says that it was closed (`unsayAsk`).
- **The order** (the owner's decision, 16 December 2026; `groupNear`, `nearMarginKm`, `standingOf` in
  `nearby.js`). Within `nearMarginKm(seed)` (`max(2 km, sigma)`, to a tenth) a place is `likely`:
  `'town'`, `'village'` (any member's `standingOf`) or `'several'` (two namespaces or more); the list is
  towns, villages, several, each by distance, then every other place by distance, with all beyond the
  margin (their `likely` is null). `#georef-near-order` says it in one line (`W.name.near.ordered`); where the list's reach is less than the margin it says the reach and that the
  fit may be out by more. Distances are said by `roughKm` (words.js).
  Measured on two live answers at 12 km (the audit's clicks near Odiham and Basingstoke): each town is
  first, at a sigma of 2.5, 4.2 and 8.4 km; by distance they were 4th and 10th. **What the records
  carry**: `place_types` only. TGN gives AAT concepts (300008375 towns, 300008372 villages, 300008389
  cities), OpenHistoricalMap `town`/`village`, Index Villaris `settlement` or `market-town`; GeoNames
  gives a feature code, and PPL covers towns, villages and many suburbs alike (PPLX marks some
  suburbs); there is no population, and `wikipedia` was empty in every record seen. `standingOf` reads
  the words and codes a record keeps (`kinds`, `kindCodes`); "chief town" of a third-order division or
  lower is not a town (in England it is any parish). The grouping is unchanged, and a loose fit still
  joins neighbours that share an alternative name (Greywell with Odiham at sigma 4.2).
- **A card's name** (`place.name`, `nameFrom`, `spellings`): the nearest GeoNames member's name, else
  Wikidata's, else OpenStreetMap's, else the first member's, then `headName()`: WHG titles some GeoNames
  records in another language or script ("Ярмут", "Saŭtamptono"; seen 16 December 2026), and a record
  carries only `name` and `alt_names`, with no language. A name in other letters gives way to the Latin
  title most members write (those the record lists first), else to a Latin alternative name; a Latin
  title no other member writes gives way to one that two or more write and the record lists. Within a
  class, members named in Latin letters come first. `spellings` are the historical members'
  names that differ from it. `place.id`, the card's distance, its position and its buttons are still
  `members[0]`'s (historical gazetteers first), which the card names (`W.name.near.whereOf`); the
  buttons' labels and the point made use that record's own name, so a group that joins two places
  (headed "Hook", used record "Hill-Side") says which record it uses.
- **On the world map** (`drawMapMarks`, `nearInSight`): the cards shown (after the typed filter, up to
  `near.shown`) are `.georef-mark.near` in `#georef-map-marks`, numbered as the cards, at
  `members[0].coords`; the one being looked at has `.looking` in place of the "?" mark. The marks are
  `aria-hidden`, as all are; `renderName` draws them again, also when the form closes. The map is not
  moved to them.
- **The checks**: `test/georef-nearby.test.js`; `georef_layout_checks` in `e2e/app_test.py` (a stand-in
  gazetteer; nothing reaches WHG).

### In use: what the UX audit of December 2026 changed

- **Another image, when this one has control points** (`offer` in `src/georef/app.js`): a file chosen,
  dropped, or handed over by the Commons form goes through `offer`, not straight to `take`. With no
  control points it is taken at once. With some, the page asks first, in `#georef-replace` (no
  `confirm()`): "Save the control points (CSV)", "Keep this map" (which has the focus, so Enter loses
  nothing) and "Replace it". A file that is not an image is never asked about: `take` refuses it and the
  map in hand stays. `window.__georef.replace` is `{ name, was, points }` while the question is open.
  `offer` first awaits `restoring` (the read-back of the kept map begun at mount), so a file chosen
  before the kept map is on the page is asked about too. `drawReplace`, called from `render`, writes the
  question again from the map as it is now, and with no map or no points left takes the image offered;
  `forget` ends with it, so the question does not outlive the map.
- **A file of control points, when there are some in hand** (`importCsv`): asked first, in
  `#georef-import-ask`, in the same way; the focus is on "Keep the points here".
  `window.__georef.importAsk` is `{ name, points, had }` while it is open.
- **The licence question** opens with the focus on the question itself (`#georef-licence-ask`), never on a
  button or on a field already filled in: a licence is written inside published files, so no key pressed too
  soon may record one.
- **Focus is never left on `<body>`**: after "Delete" it is on the same button of the row that took the
  deleted one's place (`render` keeps the focus when it draws the table again; with no rows left, on
  `#georef-next`); after "Use the gazetteer's position", on `#georef-next`, as when a name is kept;
  after "Show it on the world map", on the same button of the list drawn again, and the world map is
  scrolled into view; after a file refused, or the question above answered, on the file chooser.
- **Said by the button pressed** (`sayBy`): "… was made; your browser has it" is also written under the
  buttons (`#georef-out-said`, `#georef-tiles-saved`, `#georef-gt-saved`), which may be two screens below
  the status line. Those lines are not live regions: the status line is the one read out.
- **Permission sentences.** The sentence that says a note's feature needs a permission is a span of its
  own (`W.whgNeeds`, `W.commons.noteNeeds`) and the stylesheet shows it only while the "Needs permission"
  line beside it is shown (`:has(...[hidden])`), so nothing says "needs this permission" of what is
  allowed. The gazetteer's line stays once an image is in hand, on purpose: allowing it reloads the page,
  which loses a half-placed point, so it is offered before one is placed; `W.whgLead` stands before it
  there, in place of the note that is put away.
- **A phone.** The control points are cards at every width (below, "The control points as cards"); the
  basemap's credit breaks its long address. The browser check asks for no sideways scroll at 390 and 360 pixels.
- **Shared parts touched**: the Permissions panel's `.perm-reload` is sticky at the panel's foot while
  the list of sites is in view; MapLibre's bottom-right corner, when the credit is written out in full,
  is kept 130 px short of the map's width so that it wraps clear of the scale (`src/styles.css`); and a
  block marked `data-tip-clear` has its tooltips placed clear of the whole block (below, "Tooltips").

### Reading a name from a box drawn on the map image (December 2026)

The plan's section 15; the tool's `src/georef/read-ui.js`. The user clicks a point, opens its name form, presses "Read the name from the image",
and an adjustable box is drawn on the image, centred on the click. The box is dragged, sized by its corners, or moved with the arrow keys (Shift and the
arrows size it); "Add a line" draws another box for a second line (at most four); Escape puts the boxes away. Confirmed ("Read this box", or Enter in a box),
each box is cut from the FILE (`createImageBitmap(file, x, y, w, h)`, as stored, so its pixels are the file's) or, for a TIFF or a picture its note turns, from the copy shown;
drawn 48 high on a white canvas; turned into the model's input (`tensorOf`); read in `src/georef/read.worker.js`; and the lines joined. The name field takes the reading
only if it is empty; otherwise the reading is offered ("Put it in the name field"). Nothing is searched: `fillName` sets the value without the input event that schedules a search.

- **The model** is the release asset `inference.onnx` of `map-reading-v2` (v1 was Saxton only; v2 adds OS six-inch names, same dictionary, so no code changed but the sha256) (8,041,927 bytes; sha256 in `public/reading/inference.onnx.sha256`), never committed (`.gitignore`).
  `npm run build` runs `scripts/fetch-reading-model.mjs` (in `prebuild`): present and right, nothing is fetched; fetched and wrong, the build fails; not fetchable, CI fails and a local
  build goes on without it (the box then says in words that the model is not in this copy of the site: `read.problem.missing`). Its character list is `src/engine/georef/read-chars.js`
  (from the release's `inference.yml`, Apache-2.0). To change the model: make a new release (`map-reading-v3`, say), and change the URL in the script and the sha256 and size in `src/georef/read.js`.
- **The worker** is made from a same-origin address (`new Worker(new URL('./read.worker.js', import.meta.url))`), so it takes its policy from its own response, not from the page's `<meta>`:
  WebAssembly runs in it, as SQLite's does in the engine's worker, with no `'wasm-unsafe-eval'` in any page's policy. onnxruntime-web (`onnxruntime-web/wasm`) is bundled, its 14.8 MB
  `ort-wasm-simd-threaded.wasm` emitted by the build (`new URL('../../node_modules/…', import.meta.url)`); one thread (more needs cross-origin isolation). It loads on first use only
  (about 23 MB with the model); the worker checks the model's size and sha256 before using it.
- **Measured** (17 December 2026, Chromium, onnxruntime-web WASM): the browser's own pipeline on the 102 Hampshire boxes of the plan's 15.2 reads 88 within two letters (86%) where the Python
  run read 89 (87%), 59 of the 102 readings identical (canvas resizing is not OpenCV's cubic). Not measured: Firefox, Safari, OS maps.
- **Memory** (not measured): `createImageBitmap(file, x, y, w, h)` may decode the whole image before it crops, as `take()` does once on loading (at most 100 megapixels, about 400 MB); each box is cut in turn, never together. A box, its message and an offer belong to the point they were made for: another point, a closed name form, a forgotten or replaced image puts them away (`reader.update()`, `reader.reset()`).
- **Checks**: `test/georef-read.test.js` (the pure parts, `src/engine/georef/read-box.js`), and in `e2e/app_test.py` `georef_read_checks`: the real model reads words rendered on a test sheet, user
  text is never written over, two lines, a blank box reads nothing, and a site with no model says so. Left for later: rotated boxes, matching a rough reading against the county's modern names,
  a better fine-tune, and recording in a point's note that its name was read from the image.

#### The box drawn by underlining (December 2026)

A second way to draw the box (`read-ui.js`, `read-box.js`: `lineBoxOf`, `frameOf`, `levelMatrix`, `nearestOnBox`). Three clicks on the image, while a box is open and marking (`state.read.marking`; `markImage` hands the click to `reader.click`, so it makes no point): the two ends of a line under the name, then the top of the tallest letters. The box is stored as `{ kind: 'line', p0, p1, h }` in the image's pixels: `p0` the left end, `p1` the right, `h` the height at right angles to the line, upward. The reading is taken by drawing the file's pixels through the matrix of `levelMatrix` onto a canvas 48 high, so that the underline lies along the bottom, with the same margin as an upright box has; the cut is read from the file as far as its bounding box and the copy shown is used for a TIFF or a turned picture, as for upright boxes. A line (`#georef-read-link`, an SVG over the image) links the point to the nearest place of the box, whichever way the box was drawn. The e2e check sets a name 14 degrees off level and marks it from its own geometry.

### The tool's frame: one screen, two tabs, a column, dialogs (December 2026)

The owner's brief (plato-tools#44): the tool did the right things but asked for too much scrolling and showed far too much by
default. `html()` in `src/georef/app.js` now builds, inside `#georef-root`:

- **`nav#georef-start`**, the steps to get started (`renderSteps`, `goStep`): 1 Load a map, 2 World map: give your WHG token, 3
  Define the scope, 4 Back to the map image, 5 Choose Point or Linked box. Each `li[data-step]` gets `data-done` and the first not
  done `data-now` (and `aria-current="step"` on its button); a step's button goes to it. With every step done the list folds to one
  line (`#georef-steps-done`) and `#georef-steps-toggle` opens it again (for this load only). Steps are prompts, never gates, except
  the token (below). `window.__georef.steps` is `{ done, now, open }`.
- **`.georef-shell`**, a grid of two: `.georef-mainpane` (the tabs and the panes) and `aside#georef-column`, which is ALWAYS there,
  so nothing is resized when a place is clicked (it used to appear as a third column). The section is `100dvh` high in the
  working state (`body[data-georef] section.georef`), the panes fill what is left, and the column scrolls inside itself. Below
  44rem the column goes under the panes and the page scrolls as any other.
- **The tabs** (`#georef-tabs`, WAI-ARIA tabs: `role=tab`, `aria-selected`, roving `tabIndex`, arrows/Home/End): "Map image",
  "World map", and "Side by side" only where the panes area is at least 50rem wide. They replace the `#georef-show` radios; the
  choice is still `prefs.show` (`store.js`), and the default is now the map image. A tab hidden keeps its state (the image's view,
  the map's camera). The map image tab holds the chooser (`#georef-choose`, smaller once an image is loaded), the image's line and
  "Forget this map", and the image view; its zoom buttons (`zoomCtl()`) are a `.maplibregl-ctrl-group` with MapLibre's own classes,
  so they look and sit as the world map's do (and the world map's "Whole image" is a custom MapLibre control, `#georef-map-fit`).
  The World map tab holds the token (`details#georef-token-box`, folded to "WHG token: given" once there is one), the scope
  (`#georef-scope`: said in words, the area drawn small in `svg#georef-scope-shape`, the kinds of place in a folded list, and a
  dashed outline `georef-scope-line` on the map for an area; country and place outlines are not held by the page, so only an
  area is drawn), the map, and the background map's line, folded.
- **The column**: the next step (`#georef-next`), the Controls (`#georef-controls`: Draw Point / Linked box, reading by
  itself in Linked box mode, the scope in one line; since plato-tools#44's second round the fit and the opacity are on the
  World map tab, below), the name panel (`#georef-name`, always there: `#georef-name-empty` says how to begin,
  `#georef-name-body` is the old form), the control points (`details#georef-points-box`, folded by default, its summary giving
  the count, with the fit's line and flags folded in `details#georef-fit-box` and a badge on the summary when the fit has notes),
  and three buttons that open the dialogs.
- **The gate.** Without a WHG token (`hasToken()`), Linked box cannot be chosen and the reading buttons are
  disabled; the name fields stay usable (disabling them broke the by-name flows), and `#georef-gate` / `#georef-name-tokengate` say so with a button to the World map tab (`goStep(2)`). Clicking
  points on both maps, and by numbers, still works without one. The scope is not a gate: a search with no Where is refused in
  words, as before.
- **The dialogs** (`openModal`, `closeModal`, `listenModals`): native `<dialog class="georef-modal">` opened with `showModal()`
  (so the rest is inert), `aria-modal`, labelled by their heading; Tab and Shift+Tab wrap inside, Escape closes (and, for the
  licence, cancels), and the focus goes back to the button that opened it (`d.backTo`). `#georef-out-dialog` holds the outputs
  and the dataset, `#georef-tiles-dialog` and `#georef-gt-dialog` the two panels, unchanged, and `#georef-licence-dialog` the
  licence form, opened over another when a save needs it. A long job keeps running with its dialog closed; its button then says
  "(running)" and has `aria-busy` (`markBusy`). `window.__georef.dialog` is the open one's id.
- **Words**: `GEOREF_WORDS.frame` (`src/engine/words.js`). Long explanations became tooltips: `help(text, id)` makes a focusable
  "?" (`.georef-q`, `data-tip`, described by the tooltip module); no `title` attribute anywhere.
- **What the page remembers of how it is used** (`georefUi` in `store.js`, `plato-tools.georef.ui`: `{ draw, points, fit }`),
  apart from `prefs`, which some checks compare whole.

#### The linked box, drawn as Recogito drew it

`read-ui.js` keeps `read-box.js`'s geometry and changes how the three clicks are made. In Linked box mode (`drawMode()`), a
click on the image makes the point (`markImage`) and then `startLinked()` opens the reader on it (`open('under')`, with
`marking.linked`). While marking, `hover(x, y)` (from `pointermove` on the view, with no button down) moves `cursor` and redraws:

- stage `start` (no clicks yet): a dashed line (`.georef-readlink-line.georef-draw-link`) from the point to the pointer;
- stage `end` (one click): that line to the first click, and a solid underline (`.georef-draw-under`) to the pointer;
- stage `height` (two clicks): the underline and a semi-opaque box (`.georef-draw-box`) whose height is `lineBoxOf(p0, p1,
  cursor)`; the third click fixes it, as `{ kind: 'line', p0, p1, h, linked: true }`.

A click too near the first (`LINE_MIN`) or a height not above the line is refused, said in the hint (`warned`) and not taken.
`#georef-draw-hint` (a live region) follows the pointer with the stage's few words and the keys. Keys, handled on `#georef-root`
when the focus is not in a field: Backspace or Delete is `undo()`: the fixed height (the box goes back to following the pointer),
the end, the start, and then `'point'`, on which the page cancels the point; Escape is `cancel()`: in a linked drawing the drawing
stops, the point stays and the focus returns to the image view. `state.read.stage` and `.cursor` are published. On touch or pen
there is no hover: each tap places, and the preview follows the last touch. "Underline it" and "Upright box" in the name panel
open the same two ways for a point made in Point mode.

#### The box stays, a kept name stays, one search after the reading (plato-tools#44, December 2026)

The state table and the pure rules are `src/engine/georef/read-flow.js` (tested in `test/georef-read-flow.test.js`); the page's
use of them is checked by `georef_flow_checks` in `e2e/app_test.py`. In short:

| state | the reader | a click on the image (`clickAction`) | Backspace | Escape |
|---|---|---|---|---|
| none | nothing | `new`: makes the point | - | - |
| marking | a linked box being drawn; no search | `reader`: marks the next place | undoes a click; at none, the point | stops drawing; the point stays |
| drawn | a box fixed, not read (reading off, or an upright box) | `reader` | undoes the height | puts the box away |
| held | after a reading: `s.held`, the box and its link line in view, `.georef-readboxes.held` (no pointer events, paler) | `move`: only the pixel moves; box, name fields, reading and list stay; the link line follows (`reader.moved()`) | clicks the height again (not with a name kept) | closes the name form; then cancels the point and takes the box with it |
| kept | "Keep the name": `pending.identity` (with `fromRecord`); the form is closed; the box, if any, is held; "Underline it" is offered (in `#georef-read-kept`, below the form) to draw it again, with no Read button | `move`: the name is kept | nothing | cancels the point |

The box goes only with its point: made into a control point, cancelled, undone, the image replaced, or another box drawn
(`update()` closes the reader when `pending.pixel` is gone or has changed without `moved()`). A drawn, unread box goes with the form
as before (the close button), but is held when a name is kept. `active()` stays false while a box is merely held, so a click is
still the page's. The ids and `state.read.held` are published.

*Reading by itself.* `georefUi().read` (`null` until chosen; the first completed reading sets it `true`, the checkbox
`#georef-read-auto` in the Controls sets it either way; `uiOf` in `store.js`). With it on (`readsByItself`: a token, and the model
not having failed to load in this tab), a linked box is read the moment its height is clicked, in Linked box mode only (`click`
in `read-ui.js` asks `mode()`); the model is fetched only by a Read the user has pressed (or a tick they gave), never by the default. A load
failure is said once (`failedLoad`) and reading is then as if off, though the Read button still tries. The checkbox
(`#georef-readon`) is shown in Linked box mode only.

*Point mode is as it was before the linked box* (corrected after the owner's report, 18 December 2026: the first round had a click in Point mode,
with reading on, open the upright box and look nothing up). `opensAtClick` gives null in Point mode, whatever the reading setting: a click makes
only the point. `searchesAtClick({ mode })` is true in Point mode, so `nearAfterClick` asks for the places near the click as before
("When it is asked", above); reading has no say in it. A box is drawn in Point mode only when "Underline it" or "Upright box" is pressed, and
read only by its Read button; the reading then searches once, as in Linked box mode.

*"Show places near here"* (`offerNear`): shown when `nearRefusal` (read-flow.js) gives no reason: never in Linked box mode ('mode'), nor without
the gazetteer usable ('needs'), with "no" remembered ('no'), with fewer than two points ('few'), or with a name's own search in hand ('busy').
Pressed, it checks again; a reason that has arisen since (another tab said no) is said in the status line and the name panel
(`W.name.near.cannot`), and nothing is sent. `askNear` likewise never gives up silently: `near.why` keeps why ('seed': the fit cannot place the
click), said the same way. When the list is asked for, `showInColumn` scrolls the column (only where it scrolls on its own, beside the panes)
so that the list is in sight: the owner's "appears to do nothing" was a list that came above the part of the column in view, scrolled down to
the control points. The button's press then puts the focus on the list's heading.

*One search.* In Linked box mode `searchesAtClick` is false: `nearAfterClick`, `nearNowReady` and the near switch start no
list of places near, and `scheduleName` asks nothing while a box is being marked (Enter still asks). When the reading is put in
the label field (or "Put it in the name field" is pressed) the reader's `searched()` callback runs `scheduleName(true)`, so the
ONE search is the usual name search, ranked by the fit and the point's pixel (`showAnswer`, `proposeOrder`), in the usual list;
a refusal (no Scope, no permission, no token) is shown in the same panel, and an empty reading searches for nothing. The places
near stay available by their button ("places near").

*What a record gives.* `georefUi().takePos` and `.takeName` (both on until switched off; checkboxes `#georef-take-pos` and
`#georef-take-name` at the top of the list, `#georef-name-take`). `chooseWith` names the rule: with `takePos` off the list's own
cards have only "Keep the name" (primary), as the places near always had; with `takeName` off `namedPoint(..., { fromRecord: false })`
leaves the modern name as typed. A modern name the user typed always wins; the label stays the spelling as read or typed.

**Not verified**: the pen and touch path (no device; Playwright drives a mouse); WebKit; screen readers beyond the roles and
names the checks read; the look in dark mode was seen only in passing.

#### The control points as cards, the controls moved, fewer words (plato-tools#44, second round, December 2026)

- **The control points** (`#georef-points`) are an `<ol>` of cards (`li.georef-pcard[data-point]`, with `data-doubt`, `data-omitted`,
  `data-again` as the rows had): the number in the point's own mark (`mark()` with `markClass(i)`, so doubt, omitted and again look
  as on the maps; "Point" before it for a screen reader), the name wrapping (`W.table.nameAs`, or "no name"), the figures on lines of
  their own, how the position was found (`W.table.origins`, and the point's note) smaller, and "Place again" and "Delete" (same
  `data-act` and `aria-label`s). Each part has `data-cell` (point, name, pixel, geo, miss, loo, origin, acts): the checks read those,
  and `GEOREF_PAGE`'s `cells` keep the old order without the name. The list scrolls within itself (`max-height`). The CSV, the
  record and every other use of the points are unchanged: only the view changed.
- **Point | Linked box** is one joined control (`.georef-seg`: the labels share a border, no gap; the radios are transparent over their
  labels, so keys, clicks and screen readers use them as radios).
- **The World map tab** has a third pane, `#georef-imagefit` ("The image on the world map": the fit's radios and `#georef-opacity`, ids
  unchanged). The Scope stood 20 px lower than the token because the page's rule for every `<section>` gave it a margin of 1.25rem;
  `.georef-worldbar > *` takes margins away, so the three panes start level. The Controls' heading is for a screen reader only.
- **Fewer words**: the near switch ("Offer places near each click") and the Scope's line ("Scope: …") have a `?` with the rest; the
  one question about places near is one line with "What this sends" folded under it (`.georef-why`); the requests line is short with a `?`;
  the warning over a list is one line with a `?`. The Controls' scope line is hidden while the name panel (which says it) is open.
- **The next-step line** is a `div`: the words, then `.georef-next-acts`, a row that wraps with a gap; "Cancel this point" is a button
  (`.georef-cancel`, `--err` on `--card`, above 4.5:1 in light and dark).
- **Checks**: `point_mode`, `near_button` and `box_stays` in `georef_flow_checks`; `test/georef-read-flow.test.js` (`opensAtClick`, `nearRefusal`).

### The image as it is for GDAL: a GeoTIFF of the JPEG's own bytes, and two sidecars

`src/engine/georef/geotiff.js` (pure; no page). Three files that give a GIS the ORIGINAL image where it
is, with no resampling (the plan, 14.10). Words: `GEOREF_WORDS.out`, `.outTip` and `.gis`; page code in
`src/georef/app.js` (`gisState`, `probeFile`, `saveGeotiff`).

- **Convention (exact).** The fit's `affine` is `[a, b, c, d, e, f]`, `x = a*px + b*py + c`, `y = d*px + e*py + f`
  in EPSG:3857 metres, pixel measured from the image's top left CORNER. The GeoTIFF default is PixelIsArea,
  where ModelTransformation maps the CORNER of pixel (0, 0): so the six numbers are written as they are
  (the 4 x 4 matrix is `[a, b, 0, c, d, e, 0, f, 0, 0, 0, 0, 0, 0, 0, 1]`). GDAL's geotransform is
  `[c, a, b, f, d, e]` (also the corner: `geoTransformOf`). The world file is the odd one out: it says the
  CENTRE of the top left pixel, half a pixel in (`worldFile`). Both are checked against the fit's own corners.
- **`geotiffParts(source, fit, opts)`**: a classic little-endian TIFF, one directory, one strip,
  Compression 7, holding the WHOLE JPEG file; tags: size, BitsPerSample, Photometric (1 grey; 6 YCbCr with
  the JPEG's own `YCbCrSubSampling`; 2 RGB when an Adobe marker says transform 0), ImageDescription (what it
  is, the licence and credit: asked once, as for the record), StripOffsets/ByteCounts, ModelTransformation
  (34264), GeoKeyDirectory (projected, PixelIsArea, ProjectedCSType 3857). It returns
  `{ parts: [head, source], size }`: `new Blob(parts)` does not copy the image (a Blob is not copied; bytes are
  passed through). `inspectJpeg` reads markers only, as far as the frame header: only baseline or extended
  sequential, 8-bit, Huffman, one or three components is wrapped; progressive, arithmetic, lossless, 12-bit and
  CMYK are refused in words, and so is a JPEG whose frame size is not the tool's. PNG and WebP are NOT wrapped:
  they get the sidecars and the re-encoded GeoTIFF (next section). EXIF orientation is left
  alone: the pixels are as stored, as everywhere in this tool, and libtiff and GDAL ignore the orientation of a
  JPEG strip.
- **The 4 GiB guard.** A classic TIFF's offsets are 32 bits and wrap silently past 4 GiB (a corrupt file and no
  error), so `geotiffParts` refuses before it reads a byte when head plus file would pass `MAX_TIFF_BYTES`
  (2^32 - 1; the head is under 1 KiB plus the description). BigTIFF is not written.
- **`auxXml(fit)`**: the `<image name>.aux.xml` (GDAL PAM: `SRS` with EPSG:3857 as GDAL itself writes it,
  and `GeoTransform`). It gives GDAL's JPEG and PNG drivers the CRS that a `.prj` beside them does not. A straight
  fit only.
- **`vrtWithGcps(points, ...)`**: a `.vrt` with the control points as GCPs (`Pixel`, `Line`, `X`, `Y` in
  EPSG:3857 metres) and one band per colour band of the image, naming the image by the name the user has
  (`relativeToVRT`). It is for any fit, the spline too. It holds no pixels: GDAL warps from it only when asked
  (`gdalwarp -tps` for the spline), with GDAL's OWN thin plate spline or polynomial through the same points,
  which approximates ours and is not the same code; the file and the page say so. At least three points. `bandsOf`
  gives the bands from the JPEG's frame header or the PNG's header (not a palette or 16-bit PNG, a CMYK JPEG or
  a WebP: no `.vrt` for those, said in words).
- **In the page.** Buttons `aux`, `vrt`, `geotiff`; `STRAIGHT_ONLY` lists the outputs a bent fit has none of
  (the spline keeps the `.vrt`, the CSV, the record and the tiles). The file is looked at once when the image is
  taken (`probeFile`); until then the GeoTIFF and `.vrt` wait. `window.__georef.gis`: `wrap` (true, false or
  "checking"), `bands`, `off`.
- **Evidence (16 December 2026; GDAL 3.8.4 command line and rasterio 1.4.4 with GDAL 3.10.3, both in a scratch
  venv; NO QGIS, ArcGIS or browser-side GDAL).** A JPEG wrapped this way (4:4:4, 4:2:0, grey; 421 by 301 and
  4,001 by 3,001 px) is read by GDAL with no warning, CRS EPSG:3857, the geotransform equal to the fit's, a
  rotated one included; its pixels equal GDAL's own decode of the JPEG exactly (4:2:0 too, 0 difference; Pillow's
  decode of a 4:2:0 file differs at colour edges, because libtiff and libjpeg upsample differently, which is not the
  file's fault). The `.aux.xml` gives the same JPEG the same CRS and geotransform, and a `gdalwarp -tps` from the
  `.vrt` runs. Not tried: QGIS, ArcGIS, TiTiler, geotiff.js (which gives a north-up approximation of a turned file),
  one strip has no random access (at 100 MP a window read decodes much of the image: use the web map tiles to
  browse).
- **Tests.** `test/georef-geotiff.test.js` reads the TIFF back with a reader of its own (the tags, the strip's
  bytes, ModelTransformation at four corners against the fit, the keys), the size guard, each refusal, and the
  sidecars. `georef_geotiff_checks` in `e2e/app_test.py` makes a JPEG in the check's own folder, downloads the
  GeoTIFF and both sidecars from the page and reads them with a reader written there.

### A GeoTIFF written again from the pixels: the image as it is, and the north-up raster

`src/engine/georef/tiff-tiles.js` (pure), `src/georef/geotiff.worker.js`, `src/georef/geotiff-panel.js`
("Make a GeoTIFF (written again from the pixels)", under the web map tiles; words in `GEOREF_WORDS.geotiff`).
For what cannot be wrapped (a PNG, a WebP, a JPEG the wrapper refuses) and for the thin plate spline, which has no
single affine for a GeoTIFF to hold. Two kinds, one file format:

- **The file.** Classic little-endian TIFF, one directory, TILES of 256 by 256 (a web map tile is a TIFF tile),
  Compression 8 (a zlib stream from the browser's own `CompressionStream('deflate')`: no new dependency; works in
  Chromium and Firefox, checked), Predictor 2, 8 bits, RGB or RGBA (alpha is ExtraSamples 2, unassociated),
  EPSG:3857, PixelIsArea, the licence and credit in ImageDescription. Written a tile at a time straight into the
  tool's folder of the browser's private storage through the sync access handle; the header is the last thing
  written, at offset 0, and nothing is held but the decoded image and one tile.
- **`flat`: the image as it is.** Its own pixels as STORED (`decodeStored`, never turned: the EXIF-rotated file is
  written in the grid the control points are in, which is also what the wrapped JPEG's bytes are, since libtiff
  and GDAL ignore a JPEG strip's orientation), not resampled; placed by the fit's affine as a ModelTransformation,
  exactly as the wrapped file is. RGB, or RGBA when there is see-through: a JPEG has none; any other file is looked at
  once, a tile at a time, before the first is written. Straight fits only. **What is and is not exact** (measured, 16
  December 2026, Playwright's Chromium, Firefox and WebKit builds, the probes in the review): (1) the canvas holds a
  see-through pixel PREMULTIPLIED, so the colour under pixels that are nearly see-through is not kept: a (200,100,50)
  at alpha 1 comes back (255,0,0) in Chromium, (255,255,255) in Firefox and (0,0,0) in WebKit; alpha 2 to 16 is wrong by tens
  in both; at 64 and over it is within 4. `premultiplyAlpha: 'none'` on `createImageBitmap` changes nothing (the canvas
  stores premultiplied whatever the bitmap holds), and reading PNG alpha exactly would need a PNG decoder of the tool's
  own (inflate, the five filters, interlace, palettes), which is not written; the alpha channel itself is exact. The page
  says so (`flatNote`). (2) A 16-bit PNG is cut to 8 bits by the browser (0x1234 comes out 0x12). (3) COLOUR PROFILES:
  `decodeStored` asks `createImageBitmap` for `colorSpaceConversion: 'none'`. Without it Chromium applies a PNG's gAMA
  or iCCP and a JPEG's ICC profile (a PNG with gAMA 1.0 and pixels (100,100,100), (10,200,30), (250,128,5) came out
  (168,168,168), (56,229,96), (253,188,38)). With it, Chromium and Firefox give the stored values; WebKit converts
  whatever is asked (gAMA 1.0 gives (167,167,167)...; an AdobeRGB iCCP gives (0,201,0) for stored (10,200,30)), so
  where the tool runs in WebKit (it can, where there is file storage; not checked) its pixels would be converted,
  and the page says "kept as stored in Chromium and Firefox". The same flag applies to the PMTiles tiler and the
  control-point pixels, which share `decodeStored`. Table, `createImageBitmap` then 2d `getImageData`, stored values
  (100,100,100), (10,200,30), (250,128,5) unless shown:

  | PNG or JPEG | Chromium, before | Chromium, now | Firefox | WebKit |
  |---|---|---|---|---|
  | plain RGB | stored | stored | stored | stored |
  | gAMA 1.0 | converted (168,168,168) ... | stored | stored | converted (167,167,167) ... |
  | gAMA 0.4 | converted (87,87,87) ... | stored | stored | converted (88,88,88) ... |
  | iCCP AdobeRGB | converted ((0,201,0) for (10,200,30)) | stored | stored | converted |
  | sRGB chunk | stored | stored | stored | stored |
  | JPEG with AdobeRGB ICC | converted (0,201,0) | stored (10,200,30) | stored | converted |

  `test/fixtures/georef/colour/` (`make.py`: gamma.png, iccp.png, icc.jpg) and an e2e check hold Chromium to it
  (the check fails with the flag removed: it was run so).
- **`warped`: north up.** The image drawn through the SAME forward mesh and `drawMesh` as the web map tiles, at ONE
  zoom (the page offers the nearest to the image's own detail first), onto the tile grid of that zoom: the smallest
  rectangle of whole tiles that holds the map (`warpedGrid`), RGBA, a tiepoint and a pixel scale (the corner of the
  grid in metres and the metres to a pixel, `resolutionAt(z)`). A place outside the map is ONE compressed transparent
  tile that every such position points at (the offsets repeat), so a turned sheet's empty corners cost almost
  nothing. Any fit, the thin plate spline too: the page says this is the way for a GIS user to take a bent map. The
  cap on tiles is the web map tiles' (`MAX_TILES`, and `window.__georef_maxTiles` lowers it) counted on the tiles
  with pixels; the grid may have 16 times that many.
- **The 4 GiB guard.** Offsets are 32 bits and wrap silently, so the most the file can take is bounded BEFORE the
  work, in the worst case (`tiffBudget`: every tile at deflate's own bound `zlibWorst`, the head, 8 bytes a tile of
  offsets and counts), and refused in words with the zoom that would fit (`largestFittingZoom`, warped) or the
  sidecars (flat); the writer checks again as it goes (`room`). That bound is generous (it ignores that a tile
  compresses): about 16,000 RGBA tiles, 1 gigapixel, and the 12,000-tile cap is under it, so the guard is reached by
  a flat picture of about 1 gigapixel (beyond the tool's own 100 MP limit) and is tested with fake sizes. **BigTIFF
  (64-bit offsets) is NOT written**: skipped on purpose, as not worth a second directory layout and reader when the
  tool's limits keep a file under 4 GiB; the page and this note say so.
- **Gate and files.** After the write the handle is closed and the file opened again read only; `verifyTiff` reads
  the header and the directory as a reader would and holds every entry to what was meant: its tag, in the order a TIFF
  needs, its type, its count and its value, every value kept outside the entry on an even offset, and no second
  directory. It then reads every DISTINCT tile once, holds its stored bytes to the SHA-256 taken when it was made and
  unpacks it with `DecompressionStream` to see that it is a whole zlib stream of exactly one tile of pixels (the unpacking
  cost 7 to 8 per cent of the run on the 33 MP scan: 5.4 to 5.8 s flat, 5.6 to 5.9 s warped). A file that fails is
  removed. The page says what this is: the file was opened again, its directory read, every tile's stored bytes read
  back and matching, each unpacking to a whole tile; it does not say that the pixels are the image's (the tests do).
  Per-run name `tiles-<id>.tif` (`geotiffFile`; `RUN_FILE` knows `.tif`, so the sweep of earlier visits removes a stale one,
  and the tiles panel's sweep is told this panel's names too, `others`, for a browser with no Web Locks), the Web Lock of the web
  map tiles' name held by the tab, cancel = `worker.terminate()` then the removal, and a change of the fit or the licence
  withdraws a file. **Room** asked of the browser first is the WORST case, so that a run that cannot end is not begun: for
  the GeoTIFF `tiffBudget` (every tile at deflate's own bound; the file is written once); for the web map tiles
  `roomNeeded` = 2 x tiles x `WORST_TILE` (PNG 270,000 bytes: an incompressible RGBA tile is 262,144 and random noise measured
  226,000 in Chromium and Firefox; WebP 70,000: noise measured 46,000), where the panel used twice the size guessed from one
  sheet (a noisy PNG tile is up to 3 times that guess). `offered()` before a save re-reads the header and
  the directory (their SHA-256, `check`) and the length. The flat kind checks, before writing, that the image decoded is the
  size the fit was made for and that the affine is six numbers (`checkFlatInput`), as the warped kind checks its mesh.
  Saved names: `<stem>-rewritten.tif` (kind `geotiff-rewritten`) and `<stem>-north-up.tif` (`geotiff-northup`), not the wrapped
  JPEG's `-georeferenced.tif`. The user-facing sentences of the pure modules stay in them (as `geotiff.js` and `tiler.js` do);
  those the page shows are in `GEOREF_WORDS.geotiff`. `window.__georef.geotiff`: phase, kind, effective, zoom,
  cap, choice, estimate, refusal, progress, slow, result (kind, name, size, width, height, samples, gridTiles,
  dataTiles, distinct, ifdAt, check, ms, geo, z, file), problem, said, ended, files.
- **Refusals, and which can be reached.** The cap on tiles with pixels and the cap on the grid (16 times it: a long thin
  sheet turned across the map) are separate reasons with their own sentences. The 4 GiB refusal cannot be reached by
  the product as it is: the cap (12,000 tiles) bounds the worst case at 2.93 GiB (RGBA, grid 12,000), and flat reaches it only
  at about a gigapixel, above the 100 MP limit. It stays, tested with fake plans, for the day a limit moves; the zoom it names is
  never below the lowest the page offers (`zoomChoice().min`).
- **Where it is said.** The result line gives the pixel size and the CRS (EPSG:3857) and the tie-down: the six
  numbers for `flat`, the corner and the metres to a pixel for `warped` (`GEOREF_WORDS.geotiff.where`); the same
  is in the ImageDescription.
- **Measured** (16 December 2026; Chromium, Playwright's headless build, this desktop; the 33.1 MP county map of 6,544 by
  5,054 px, a 58.6 MB PNG, a Helmert fit of four control points turned 20 degrees at 8 m a pixel; wall time from "Make
  the GeoTIFF" to the file offered, read-back included; memory is the browser's resident memory at its peak, all
  processes, and in brackets the largest). `flat`: 6.1 s, 50.3 MB, 1.81 GB (0.92), 520 tiles, RGB. `warped`:
  zoom 14, 6.1 s, 42.3 MB, 1.78 GB (0.88), a raster of 6,912 by 6,144 px of 648 tiles, 405 of them with the map in
  them, RGBA. The sizes guessed beforehand (`MEASURED_TIFF`, set from these) are a guide from one scan. Not measured:
  a larger scan, a phone, Firefox at this size.
- **GDAL evidence** (GDAL 3.8.4 command line and rasterio 1.4.4 with GDAL 3.10.3 in a scratch venv; NOT QGIS or ArcGIS).
  All four files (the 33 MP flat and warped; the 2000 by 1500 test sheet flat, and its bent version warped) open with
  no warning: CRS EPSG:3857, driver GTiff, block 256 by 256, Deflate; the flat files' geotransform is the fit's own
  (`gdalinfo` corner coordinates) and their pixels equal the PNG exactly (maximum difference 0, 33 MP included); the
  warped files have an alpha band (the corners 0), a north-up geotransform (pixel `2 pi 6378137 / 256 / 2^z`), and
  reading each of the bent sheet's twenty control positions gives the red disc (160, 30, 30, 255) every time.
- **Tests.** `test/georef-tiff-tiles.test.js` (including constants from a one-off GDAL 3.8.4 run on a sheared flat file and a warped one,
  and a hand-worked origin, so that the georeferencing is held to numbers the module did not compute; and the gate's cases, which fail on
  the first version of `verifyTiff`): a reader written in the test (IFD walk, tile offsets and counts, tiles
  inflated with node's zlib, the predictor undone) holds both kinds pixel for pixel to the source, edge tiles
  included; the shared transparent tile; the tags; the guard with fake sizes and a control at the edge;
  `verifyTiff` caught a changed tile byte, a changed tag, a short file, a changed header (and passes the file as
  written); the grid and `largestFittingZoom`. `georef_gt_checks` in `e2e/app_test.py` (the georef group): a PNG as
  it is (equal to the source), a PNG with see-through (alpha equal, colour equal where opaque), a thin plate spline's
  raster (every tile equal to the PMTiles tile of the same fit and zoom; the discs within 2 px), the cap refusal and
  the forced start, a cancelled run (the file there while it ran, gone after), and the first two in Firefox.

### The shaded relief

`basemap/relief.pmtiles`: a multidirectional shaded relief from NASA SRTM GL3 (3″, void-filled) and USGS
GMTED2010, both public domain, built by `scripts/relief/` (`fetch_sources.sh` needs `EARTHDATA_TOKEN` in the
environment, never in a file; `build.sh` runs each heavy step through `heavy.sh`; `MANIFEST.tsv` lists every
source file with its sha256), 322 MB, grey WebP tiles of 256 pixels: zooms 0 to 10 over 15° W to 60° E and
15° N to 62° N, zoom 11 over 10° W to 45° E and 28° N to 47° N, flat land and sea at grey 181.

- **Hosting**: same-site, on plato.pelagios.org (under `tools/`). The file is not committed (over 100 MB; `.gitignore` names it). The
  Pages workflow (`.github/workflows/pages.yml`, "Shaded relief, from the release asset") downloads the asset
  `relief.pmtiles` of the release `relief-v1` of this repository after the build, checks it against the
  committed `public/basemap/relief.pmtiles.sha256` (a file that differs fails the build), and puts it at
  `dist/basemap/relief.pmtiles`. **While the release has no such asset (404), the step says so and the build goes
  on without it**; any other failure to fetch it fails the build. The gates never fetch it. To publish a new
  relief: rebuild, put its sha256 in the `.sha256` file, and attach it to a release (a new tag needs the workflow's
  address changed too).
- **Ranges on GitHub Pages** (measured 15 October 2026 on pelagios.org, on a `.pbf`, the same
  `application/octet-stream` a `.pmtiles` is served as): Chromium and Firefox asking a range get `206` with the
  exact bytes, uncompressed; Pages compresses that type on the fly only for a client that asks for gzip itself
  (curl with `Accept-Encoding: gzip` got the range of a gzipped body). The `.pmtiles` itself is to be checked once
  the release exists.
- **In Chora**: "Shaded relief" in the basemap chooser, over Natural Earth only, kept in this browser
  (`chora-relief`). The file's first bytes are read first (`relief.js` `available`: a host may answer a missing
  file with a page of its own, as Vite's preview server does), then its header by `pmtiles` 4.3.0 (verified
  against this file), then a tile at a time by range requests. Where it is not on the site, the option says "Shaded
  relief is not available: the relief file is not on this site.", unticked. Each tile is toned (`toneRelief`):
  flat ground (181 ± 2, WebP decoding it as 182) transparent, so the basemap's colour stays; a shadow a warm dark
  at up to 60% opacity, a lit slope white at up to 45%. The toned tiles reach MapLibre as PNGs through a protocol
  of the page's own (`plato-relief://z/x/y`), which the permissions' `transformRequest` lets through, alone; its
  layer is under Natural Earth's rivers and lakes and Chora's own layers.
- **In a map made**: the same toned tiles, stitched within the tile budget, embedded under the places; its
  attribution and its Commons templates (`{{PD-USGov-NASA-SRTM}}`, `{{PD-USGov-USGS}}`).
- **The finer coast (#39).** Natural Earth's 50m coast (simplified to 60% of its vertices) is coarser than the
  relief from about zoom 7, and the relief showed in the sea (islands, headlands the coast leaves out) or ended
  short of the shore. With the relief on, from `COAST.minzoom` (7), `public/basemap/coast-fine.geojson` is also
  drawn: Natural Earth's **10m land** (`ne_10m_land`, public domain like the rest; pinned and checked by sha256 in
  `scripts/build-basemap.mjs`, which writes the file and lists it in `sources.json`), unsimplified to 4 decimals,
  clipped to the relief's bounds, as two kinds of feature (`part`): the land, and the sea (the bounds less the
  land, made by mapshaper's `-erase`). The land is drawn in the style's land colour above the 50m land and under
  the country tint; the sea in its ocean colour **over the relief** and under the rivers, so the relief shows on
  land alone, at the finer coast. On the screen these are the layers `chora-coast-land` and `chora-coast-sea`
  (`src/chora/relief.js` `add`, with the relief; the file, 2.3 MB, 0.7 MB gzipped at gzip's default level (0.9 MB at level 1; measured 6 November 2026), is read only with the relief on);
  in a map made `composeMap` takes `coast` (the file, fetched by `export-ui.js` only with the relief, on Natural
  Earth, at zoom 7 or closer) and then orders the file as the screen is: ocean, land, finer land, country tint,
  relief, finer sea (group `coast`), then the rivers, lakes, borders and names (group `background-overlay`);
  without it the whole background comes first and the relief after it, as before. Nothing new to credit: it is
  Natural Earth. It is still a 1:10 million coast, not the relief's: at the closest zooms a headland of the
  relief can still end a few pixels from the shore. `test/chora-coast.test.js` holds the data (a point the 50m
  land has as land that the finer coast has as sea) and the order; the browser checks hold the layers and the file.
- **Tested** with `test/fixtures/chora/relief/relief-fixture.pmtiles` (590 bytes, made by `make-relief.py` beside
  it: every tile left half flat, upper right in shadow, lower right lit), served to the page by a route that
  honours ranges (206, `Content-Range`).

## Chronos, historical dates

`chronos/` holds the whole of the reader, for anyone to use without the rest: `data/` (the CSV tables, the one place where facts
are edited), `python/`, `js/`, and its own tests and tools. [chronos/README.md](chronos/README.md) says what it reads, how to call it
and how to change a fact. The two programs, Python and JavaScript, must agree: `chronos/tools/agree_reader.py` asks both some 20,000
wordings, and `agree.py` compares 100,000 days in each calendar.

- **The tables on the page.** `scripts/vite-chronos.mjs` serves `chronos/` beside the page, in development and in the build: the
  modules as they are, `tables.json` made at that moment from the CSV files (it is never committed), the tables, the notices and
  the licences. Their names carry no hash, since other projects import them by address.
- **The page** is `src/chronos/` (`app.js`, `table.js`, `view.html`, `chronos.css`), loaded the first time it is opened, by
  `src/page/chronos-panel.js`. Every id and class in it begins with `chronos-`, and every rule of its styles is under `.chronos-app`.
  Its address keeps the question: `#chronos=one&q=…`.
- **A column of dates** is `src/engine/chronos/column.js`, used by the page and by `plato-tools dates`. Two rules hold there.
  Days are written in strict ISO 8601, the Gregorian calendar carried back, with a year `0000` for 1 BC; but a whole year or
  month of the source's calendar is written as that year or month (`1212`, `1215-06`), not as days that begin a week into it. And
  nothing is settled that the words do not settle: a date with several readings has no days until a person chooses.
- **"Read my table" uses it too** (`src/page/column-dates.js`). "Work out the days", beside a column read as the date, hands the
  column to the Table view (`take()` in `table.js`), loaded and not shown. It is shown only where a wording has several readings;
  "Use these days" (or, with nothing to choose, no press at all) takes the finished table (`finish()`) as the page's file,
  `NAME-dates.csv`, with what was said of the other columns carried over (`table.carried`). What `yearsOf()` reads is taken as it
  stands and never put to Chronos (`plain`, and `--keep-plain` on the command line), so that the page and the command line write one
  table. What Chronos adds is recognised by its version's column (`chronosColumn()` in `src/engine/hermes/columns.js`). Not in a
  workflow, nor for a pasted list, a file of several, or a table that has its earliest and latest already.
- **`/tools/chronos/` is an address to share** (`src/chronos/landing.html`): it goes to `#chronos=today`, or to the
  date in `?q=`, with `calendars=all`. Today is worked out in one place (`today.js`), for that address and for the Today button. With
  `calendars=all` every calendar is shown for the visit (`visit` in `app.js`), and what is kept in the browser is not read or
  written for it; the address keeps `calendars=all` while every one is ticked, so that a link copied shows what is seen.
- **`chronos/js/version.mjs` and `chronos/data/UNVERIFIED.md` are made**, by `node chronos/tools/build.mjs` and
  `python chronos/tools/build.py`; each with `--check` says whether it is up to date, which the gates ask.

## Gazetteer lookup

Krisis can also look the subject places up in a gazetteer, through its W3C reconciliation service (the
World Historical Gazetteer by default, or any other by its address), and add what it answers to the
same work file as a local match, for the same review. `src/engine/krisis/lookup.js` holds it; the
talking to the service is the shared gazetteer module's (`src/engine/gazetteer/`, owned by the Chora
work, used here and never changed). The command line is `plato-tools lookup` (with `--dry-run` to see
what would be sent); on the page it is the panel "Look up in a gazetteer (online, optional)" beside
matching (below). At a workflow's step that is the lookup itself (`lookup`, `lookup.levels`:
`LOOKUP_STEPS` in `src/page/tools.js`) the panel is opened as the workflow comes to the step, and again after a
reload, "(online, optional)" is not said, step 2 is headed for the lookup, and the buttons that match
with another dataset are hidden. Opened, the panel reads the places for its preview (the worker's
`places`), which writes nothing and leaves the outputs of the run before where they are, for that
run's "Save …" buttons. This sends each place's name to the gazetteer, and its coordinates only with `--near`.
To WHG it also sends each name's language (whg.js A13): the name's own tag, mapped to its primary subtag
(two letters where the language has them: `eng` as `en`), else the dataset's language (`--lang`, or the
panel's language field, either refused when it is not a code), else none, never `und`. A name tagged
`und` or `mis` is taken as untagged; one tagged `mul` or `zxx` is sent with none; collective codes and
grandfathered tags name no language. A language is not a filter, so it never makes a batch suspect. The region review's levels ask for areas only
(`area_only`, A12), so that a region is never matched to a point, which could not scope the lookup of
the places within it; the places themselves never send it.

- **The token** is never seen by the engine: it is given a lookup made with it (`createLookup`), and
  nothing writes a token into the work file, a report or an error. The command line reads WHG's from
  `WHG_TOKEN` only, refuses `--token`, sends another service a token only from the variable
  `--token-env` names and only over https, and never sends WHG's elsewhere. A query the service refuses
  inside a good answer comes back with the service's words, which the module cleans of the token (and
  of the ones it replaced), and Krisis keeps them as they come (`queries[…].error`). The tests look for
  the token in everything written, beside a control that the service received it and that the query's
  words are kept, cleaned (that check found an unscrubbed per-query error before the module cleaned it).
- **One request in flight.** Krisis relies on the gazetteer module for it and keeps no queue of its
  own: `createLookup` gives one shared lookup per endpoint in a page or worker, so Krisis's and
  Chora's lookups in one page share its queue and one request is in flight whoever asks, and across
  tabs each request is made holding the module's Web Lock for the site. `runLookup` takes the lookup
  it is given and uses nothing of it but `reconcile` and `batchSize` (the first caller's, which the
  plan follows), so it works the same with the shared one; a later `createLookup` with a token
  changes the shared lookup's token, and its other options are the first call's (the command line
  makes one lookup a run, so its `--batch` and `--gazetteer-iri` stand). The tests make private
  lookups (`shared: false`, `locks: null`, as Node 24 has `navigator.locks`, and a `memoryLedger()`
  of their own): shared, each test was answered by the first test's fake.
- **What is sent.** Each place's label, and only its label, unless `allNames` (`--all-names`) sends its
  other names too, one query each. WHG's queries always carry its type, `Place`, in the form the
  module sends it (its `WHG_PLACE_TYPE`, which Krisis re-exports; the module refuses any type but Place
  or Period before a request), so that the preview is what WHG receives (confirmed from WHG's code: an
  unknown type, or two in one request, is refused, and a query without one is unsafe); another service's the first of
  its manifest's `defaultTypes`. The page and the command line read another service's manifest
  through the lookup (`manifestSettings`, the module's `manifest()`, which never sends a token) before
  its first query: its type, and its `view.url` as the template for its candidates' addresses unless
  one is given (`--gazetteer-iri`, or the panel's field). A manifest that cannot be read is said, and
  the lookup goes on without them. A dry run sends nothing, so its preview shows no type for another
  service; on the page, the preview shows it once a lookup has read the manifest. Query properties FILTER, never boost,
  and a wrong value silently removes the right answer (WHG's country codes are patchy), so none is sent
  unless asked for: `countries` (the place's own codes as a JSON list of ISO 3166-1 alpha-2 codes, in
  capitals, as the module's owner confirmed; a code not of two letters is not sent) and
  `nearKm` (`lat`, `lng` and `radius` in kilometres, which WHG resolves as a disc of H3 cells, so the
  edge is approximate, and answers from its upstream gateway only; confirmed). An answer whose
  `scope.applied` is not true is counted and warned of (the filter was not applied). A place's
  queries are never split across batches (`planQueries` chunks), so each place is answered at once. The
  preview gives the places, queries and requests, and the first 20 queries exactly as the service
  receives them (a test compares them with what the fake service received). `planLookup` makes the
  plan from the lookup itself, in requests of its own `batchSize`, and both `runLookup` and the page's
  preview use it, so the count of requests shown is the count sent. A place with no name (no label,
  and no name but its own address, which `gather()` gives a place without a label as its label) is not
  looked up, and is counted (`withoutName`) in the preview and the summary: its address is never sent as
  a query.
- **Ranking, never accepting.** WHG's score is relative to the best in its own answer (the top is about
  100 however bad) and its confidence measures the name only, so neither decides anything. Distance is
  primary: candidates within `maxDistanceKm` come before those further or with no point; within each, a
  candidate whose kind of place conflicts with the place's (below) comes after the rest; then by distance,
  then whether the countries agree (yes, unknown, no), then Krisis's own name similarity (`names.js`, which is
  every candidate's `similarity_score`), then the service's order. The place's own kind is only a tiebreak:
  among candidates within 2 km of each other (`SAME_PLACE_KM`, one place held by several sources), one of the
  place's kind or a narrower one comes first. A place that says nothing of its kind is ranked exactly as
  before the kinds were read.
  A candidate further than `maxDistanceKm` (50) is kept and marked `far`, never dropped (the test has
  three Newcastles, all 100: GB first, Namibia and Australia marked far). WHG's own figures are kept
  apart under `gazetteer: { service, id, score, confidence, match, answer_rank, description, namespace,
  query }`. `candidatesOf` lists a lookup's candidates in this order, after the local ones.
- **Not suggested, and counted:** a record whose every name is a cataloguing placeholder (below), a candidate without an address (`iri` null: a WHG id that is not
  `place:…`, or another service's id with no `--gazetteer-iri` template), one the dataset already links
  to the place or says is a different place, one the review has already decided, and one already a
  candidate. What the dataset says is read by `identities.js` (`currentIdentities`, shared with Chora):
  identities from every attestation and the record's own, negated ones as denials, withdrawn ones
  dropped (`resolveWithdrawn`), WHG addresses in their w3id form and legacy `/places/<n>/portal/`
  addresses kept as found. For this comparison only, a WHG candidate also goes by its authority's
  address (`authorityIris`: `place:gn:2641673` is `https://sws.geonames.org/2641673/`, and likewise
  Getty TGN, Wikidata, OpenStreetMap, Pleiades as `place:pl:<n>`); the address a candidate is suggested and attested by is always
  WHG's w3id.
- **Which places.** `unmatched` (the default after a match: those without a local candidate), `all`,
  `pending` (the default once a lookup has run: those a lookup of this service left unanswered,
  stopped or pending; a place never looked up is not pending), `unlinked` (not linked to the
  service, legacy WHG addresses included, and with no confirmed candidate of it), and `nolink` (no
  gazetteer link at all, "Only places without a gazetteer link": see "Places from an edition (TEI) and
  Places from Recogito", below, for that and the check of a place's own gazetteer address). Looking a place up
  again (a batch, "Look it up again", "Try its other names") replaces its undecided candidates from that
  service and keeps the decided ones. A name typed for one place ("Find this place in WHG…",
  `options.query` with one place in `only`) adds what it finds beside the place's candidates, replacing
  none, and an address already among them is not added twice (it is counted as already suggested): a
  typed name is a further search, not a fresh one. Services are compared by address, and WHG is
  recorded by one (`canonicalEndpoint`: `www.` and a trailing slash are the same WHG), both when a
  lookup is made (`serviceOf`) and when a work file is read.
- **Answers that are not findings.** `.unanswered` (the gateway did not answer, or the query was
  refused) makes the place `unanswered`, to be tried again, never "no match"; a place answered with no
  candidates is labelled with what was sent ("label only"). A first batch of several queries that all
  come back empty, while a filter or another service's type (from its manifest) is sent, is suspect (a
  filter or type the service did not take): its places are marked unanswered and `suspect`, and the
  lookup stops (`suspect`). WHG without a filter is never suspect: all it is sent is then fixed (the
  label, the module's own type, which WHG takes, and the limit), so there is nothing the reviewer could
  check, and a stop would only cost a request. Sending the same places again asked the same way
  (Resume; the same names, limit, filters and type) is the reviewer's word that the empty answers are
  genuine: they are accepted, and the lookup goes on. Without that, a suspect batch could never be
  passed (Resume took the same places in the same order, and stopped again each time). A refused token, a spent allowance, too many queries, no
  answer or a failure stop the lookup, keep what was answered, and mark the rest `stopped`, as does the
  signal (Stop); a fault in the tools does the same and is thrown on. The work file can then be saved
  and the lookup resumed.
- **Attestations: one per source.** A place with matches accepted from the other dataset and from WHG
  makes two attestations, same reviewer and date, each citing its own source; the local = WHG link is
  not stated. WHG is cited as `{ title: 'World Historical Gazetteer', '@id': 'https://whgazetteer.org/',
  authorityType: 'dataset' }` (`gazetteerSource`); a judgement on a looked-up candidate cites its
  gazetteer whatever `source` `attestationsFrom` is given, which stands for the other dataset only.
  **No licence is written into an attestation.** The service's `attribution` is kept in the work file as
  it came, nulls left null (`lookups[].attribution`), and `licenceOf(attribution, namespace, dataset)`
  reads a candidate's (its source's; for WHG's own records its dataset's, then WHG's), or null: "licence
  unknown". It gives `redistributable` as well: false only when the entry says `redistributable: false`
  ("not to be passed on"), and missing or null is not known, never true, like `permits_commercial` and
  `no_derivatives` ("terms partly unknown"). No licence value is written in the code. How an entry is
  read is WHG's (`whgLicence` in `whg.js`, A16, which also records that WHG gives the licences of the
  sources searched, not of each record: a record's own licence is asked of WHG on place#158); which
  entry applies is `licenceOf`'s.
  `upstreamLicence` is the same without WHG's own licence (its source's, or its contributed dataset's, else null), for data copied from a candidate, such as its geometry; `identities.js` keeps exactMatch links apart (`exact`), and `linkState(…, { exact: true })` counts only those.
- **The work file, version 2** (`work.js`): `others` may be null; `places` may hold places without
  candidates; `lookups: [{ id, service, started_at, finished_at, algorithm_version, parameters,
  attribution, counts, stopped, queries: { <place>: { state, sent, found, added, refused?, error?,
  suspect?, scopeNotApplied? } } }]`; a looked-up candidate has `lookup` and `gazetteer`. `readWork` reads
  version 1 and gives it back as version 2, so **saving a version 1 file writes version 2**, which
  earlier tools cannot read. `match()` writes version 2 with `lookups: []`.
- **On the page** (`src/page/lookup.js`, Krisis's lookup block), the lookup runs on the page's own thread,
  never in the worker, so that the token never crosses to it; the worker only reads the dataset's places
  and the links it states (`cmd: 'places'`, `gather()`, a table of places read by the columns chosen).
  **Every request goes through the permissions module** (see [Permissions](#permissions)): the lookups
  are made with `permittedFetch(permissions.fetch, onRefused)` (lookup.js), which asks
  `permissions.fetch(url, { cat: 'gazetteer', subj, …init })`, `subj` being `gazetteerPermission(url)`:
  `'whg'` for WHG, else the service's site. Send (and, on the review screen, Find, Look it up again and
  Try its other names) is offered only while `permissions.allowed('gazetteer', subj)`; otherwise the
  module's one line (`permissions.needs(el, …)`, whose button opens the panel at that permission) is
  shown in its place, nothing is sent, and the preview of what would be sent is still shown (it is
  information, not consent). There is no inline privacy note: what a gazetteer learns, and what keeping
  the token means, are said in the Permissions panel; beside the token field are only where it is kept and
  a line of static help (how to give it, and that forgetting it does not revoke it). A request the module refuses (`PermissionError`) stops the
  lookup: `onRefused` aborts it with the error, and runLookup records `stopped: { kind: 'permission',
  refused: <the error's kind> }`, worded by `LOOKUP_WORDS.refused` (address, never, undecided, reload,
  unprotected, moved, network); `network` is left to the gazetteer module's retries, as any failure to
  reach the service is, and stops as its `network`. The token has one keeper, `permissions.token`
  (`get`, `set`, `forget`, `onChange`, `remember(on)`, `remembered()`, `scope()`): kept for the tab unless the user
  chooses to remember it in this browser (the Permissions panel's "Remember my token in this browser",
  or the lookup panel's "Remember my token"), where the Permissions panel states its scope. The page
  keeps no copy, and never puts the token back into the page. A browser's own saved copy is outside the
  page's control: the field asks for a new password (`autocomplete="new-password"`, which Chrome may
  still ignore) and is in no `<form>`, so that nothing is submitted for a password manager to offer to
  save, and only what is typed or pasted into it is taken (`noteInput`, on each input event: an
  `inputType` of `insertText`, `insertFromPaste` and the like marks it typed; anything else, such as an
  autofill's input event, empties it), so that a password a browser saved for another page of plato.pelagios.org
  and filled in is never sent to WHG. The field is emptied once the token is
  given (Enter or leaving the field gives it for the tab, "Remember my token" for this browser), and
  then shows a masked placeholder (`TOKEN_FIELD.mask`), "Token kept for this tab only" or "Token
  remembered in this browser" beside it (`#whg-token-state`, a status), and "Forget the token", which is
  shown only while there is a token, as "Remember my token" only while it is not remembered
  (`showTokenState()`, drawn from the keeper's `scope()`, which says which store answered: `'browser'`
  when this tab's token is the one remembered, `'tab'` when it is this tab's own, though another tab
  may have remembered another, on the keeper's `onChange` and on the permissions' `onChange`, which is
  where `remember()` is heard). The field's states, words
  (`TOKEN_FIELD` in `words.js`) and actions are `src/lib/token-field.js`'s, shared with Chora's adopt
  panel (`tokenView`, `giveToken`, `rememberToken`, `forgetToken`; `test/token-field.test.js`); both
  empty the field before telling the keeper, whose `onChange` may draw a panel again (Chora's keeps
  what is half typed, and kept the token in the field until the e2e caught it). Forget calls the lookup's
  `clearToken()` and the keeper's `remember(false)` and `forget()`, which forgets the token everywhere in
  this browser that the tab can reach (this tab's copy and the remembered one; another tab's own,
  kept for that tab only, stays until that tab forgets it or is closed), and puts the focus back in the
  field, with no message: the empty field says it, and that forgetting does not revoke a token (only
  regenerating it in WHG does) is the field's static help (`#whg-token-help`), as in the Permissions
  panel, whose Forget does the same and is shown only while there is a token. The token field and its
  buttons (`#lookup-token`) are shown only while WHG is the service chosen (its button, or another
  service's address that is WHG's: `whgChosen()`), or while the region review, which looks up in WHG
  whatever is chosen, has asked for the token (`focusToken()`, until the service is chosen again). The
  keeper's token is handed to the shared
  WHG lookup at start and on every change (`setToken`, through the keeper's `onChange`), and no
  `createLookup` call carries a token. No
  token is sent to another service. What the service says (a stop's message, a query's `error`) is
  cleaned of the token by the module, and Krisis keeps it as it comes; only a fault's stack, which is
  not the module's, is cleaned on the page before the console. The panel previews places, queries, requests, the share of WHG's
  5,000 requests a day, and the first 20 queries exactly as sent (the e2e compares them with what the
  fake WHG received); filters are off by default and say they hide the right answer too. Answers are
  merged into the review's work object after each batch, so "Save the review" works at any moment; a
  stop (refused token, spent allowance, too many queries, no answer, failure, or Stop) keeps what was
  answered and offers Resume (the places the stop left, and those not answered). On the review screen,
  candidates are grouped by where they came from, in the order ranked (`candidatesOf`); a looked-up
  one shows WHG's own figures labelled as WHG's, a far mark rather than being hidden, and its source's
  licence (a warning when not for commercial use or not to be passed on, and "licence unknown" never
  shown as fine). Each place has "Find this place in WHG…" (one query, the name editable), "Look it up
  again" when it was not answered, and "Not found? Try its other names" when it was answered with
  nothing under its label; after one place's lookup the focus goes to its first new candidate. The
  keys do nothing in the panel or the find form. While a lookup runs, Check, Convert, Compare, Match,
  Resume and Finish are disabled, as while the worker runs (each would take the review off the screen
  under the lookup); the review stays usable, and each batch's redrawing keeps what was being typed in
  the find form or the basis field, and its focus. After a refused token the panel is opened, and the
  focus put in the token field. Above Finish, the page says what each attestation
  will cite. The e2e (`krisis_lookup_case`) answers for WHG with `page.route`, never the real service,
  and looks for the token in window.__plato, the page, the console, request addresses and bodies, and
  the saved work file, beside the control that it is in every request's Authorization header.
- **The dataset's language on the page** (`#lookup-lang`) has a typeahead (`src/krisis/lang-combobox.js`,
  WAI-ARIA's list autocomplete: a text field with `role="combobox"` and a listbox; Up and Down, and Home
  and End while it is open, move the active option, as the pointer does; Enter or a click chooses; Escape
  closes the list, or, closed, empties the field; how many are offered is said in a visually hidden polite
  live region, `#lookup-lang-offered`; its words are `LW.langList` and `LW.langOffered`). A native `<datalist>` was not used: its options cannot show a code as
  code, and each browser matches them its own way. The languages are a data module, `src/lib/languages.js`
  (`LANGUAGES`: every ISO 639-1 code that names one language, a few common 639-3 ones, and the historical
  languages a gazetteer's names are often in, `grc`, `ang`, `enm`, `fro`, `sga`, `ota`, `akk`, `egy`,
  `lzh`, `och` and others, each by the code `whgLang()` sends, which `test/languages.test.js` checks).
  `matchLanguages(text)` finds them by code (exactly, then beginning with it: "an" finds `an` and `ang`)
  and by name (beginning with it, then every typed word beginning a word of the name: "old eng" finds
  `ang`), never a word's middle, so that "und" is offered nothing. The list suggests; the field still
  takes any tag `whgLang()` reads, and everything it fed before (`lookupLang()`, `langProblem()`, the
  preview, `--lang` on the command line, a name's own tag) is unchanged. While the typeahead offers
  languages for what is typed, the line saying it is not a code is held back (a name being typed is not
  yet wrong); it is shown once nothing is offered, and when the list closes. Wherever the panel names a
  language code (the field's help, "en, la or ang"; the line refusing one; the preview's "sent as `en`";
  the options, "`ang` · Old English"), it is a `<code class="code-chip">`, styled from the page's tokens;
  in the line refusing one, only the words' own phrase (`LW.langExamplesText`, the last in the line) is
  chipped, never the value typed, quoted before it (`withCodes`).
  The e2e (`lookup_panel_case`) checks the token field shown for WHG only, Remember and Forget in each
  state, the token nowhere in the page, Forget with no message, Enter for the tab, an autofilled value
  never given, the typeahead by "ang" and by "Old Eng", the refusal held back while languages are
  offered and shown otherwise, the typeahead's keys, pointer and live region, and the chips.

### Kinds of place, placeholders and WHG's limits (Issue #34, item 1: #20, #21, #22)

- **What a candidate says of its kind** (whg.js A7, probed live on 12 October 2026). A WHG candidate's
  `type` is the reconciliation protocol's, `Place`, on every one of 13,500 candidates measured: it says
  nothing of the kind of place, and is never shown or kept as one (`isProtocolType`; until 12 October 2026
  every looked-up candidate kept `types: ["Place"]`). The kind is in `place_types`, a list of
  `{identifier, label}` whose shape differs by namespace (A7 lists them): an AAT id from `tgn`, `ofs` and
  some `whg` records only; everywhere else a bare code. `whgPlaceTypes()` reads it as one id per type,
  `aat:300008347`, `gn:P.PPL` (the GeoNames class and code), `osm:village`, `wikidata:Q3957`,
  `kain_par:parish`, `whg:Village` (a contributor's label with no identifier), kept as the candidate's
  `other.types` in the work file.
- **On the review screen** each looked-up candidate has "Kind of place:" with each type: an AAT id by its
  label and the id as a code (`code.code-chip`), any other as its code alone, never a label made up for it;
  "type unknown" when it has none. The labels are WHG's, `GET /types/vocab/` (1,084 concepts), asked for
  through `scope-page.js`'s `whgGet` (the permissions module, `gazetteer:whg`, only once allowed; anonymous,
  no token) and kept in localStorage for a week, the labels alone (`aatLabels()`), under a key of its own
  (`plato-tools.whg-vocab`) so that the pruning of Scope's newest 60 answers never pushes it out; until it answers, and without the permission,
  those Scope bundles for its 19 shortlisted types (`BUNDLED_AAT_LABELS`). `window.__plato.kindLabels` says
  which (`from: 'whg' | 'cache'`). Chora's *Find in a gazetteer…* panel shows each record's kind the same
  way (`.adopt-kind`), with Scope's bundled labels only: it asks WHG for no labels.
- **The place's own kind** is its PLATO types (`gather()` keeps their labels, as before, and now their
  addresses as `typeIds`; a table's type column is read into the same types). `kinds.js` reads both sides by
  two small hand-made tables: an AAT id where one is known, and a facet (settlement, division, water,
  landform, built). Facets are tested first: two kinds whose facets are known and do not go together
  **conflict**, and are never a match whatever the AAT expansions say (Scope's expansion of inhabited places
  holds airports and heliports, under ports; those are taken out of it and are built). Otherwise the place's
  AAT kind or one of its narrower ones, by Scope's bundled expansions, is a **match** (WHG's gateway does not
  match types hierarchically; parishes and parishes as religious divisions are one kind). A settlement, a
  division and a landform go together (a parish named after its village, a village after its hill). A farm,
  a manor, an island, a bay and GeoNames spots (class S) other than the few listed (airfield, airport,
  heliport, castle, monastery) have no facet, and never conflict: a ruin, an estate, a church, Lindisfarne
  or Whitley Bay is often the place itself. A code the tables do not know decides nothing. The review says
  why: "osm:town is the kind of place yours is (town), or a narrower kind: it comes first among records of one
  place (within 2 km of each other)." or "Ranked down: gn:H.LK, where yours is town; after the other
  candidates as near. Never accepted in bulk; decide on it yourself."
  Nothing is said of a kind that goes together, or of one not known.
- **The bulk accept** (`guards.js planGuarded`) never takes a candidate whose kind conflicts with the
  place's: the place is left to the reviewer and counted (`leftOut.kind`, why `kind`), and the result says
  "1 of another kind of place than the place's own". 16.6% of 2,200 accepted WHG matches in a CCEd run were
  the wrong kind (WHG place#273: Windermere a lake, Bicester an airfield).
- **Placeholders** (`placeholders.js`; WHG place#216). A record whose every name is a cataloguing
  placeholder ("Oknoname 037068 Dam") is left out of a lookup's candidates before anything else and counted:
  `counts.skipped.placeholder`, a place's `queries[…].placeholders`, said in the summary ("Not suggested: 2
  records whose only name is a placeholder…") and on a place left with nothing. The patterns are WHG's own
  exclude list (live on its gateway since 9 October 2026) and its two misspellings; its demote list (No Name,
  a bare number, Q1) is not used, as each is a real name somewhere. A record titled "Unknown" with a real
  name beside it (kain_par:11771, Halton Holegate) is kept.
- **WHG's limits** (whg.js A15, live 12 October 2026): 600 queries a minute per identity (a batch of 50
  counts 50), at most 50 a request, 5,000 requests a day per token. The daily cap is a 429 with `code:
  "daily_limit_exceeded"` and `resets_at` (`dailyLimit()`; on a 401 or 403 the old "Daily API limit …
  exceeded", and only that phrase, is still read, as a fallback to retire; any other is a refused token): the lookup stops at once (no retry), keeps what was answered, says
  "WHG's daily limit for this token is reached; it resets at 01:00 BST on 13 October 2026" in the reader's
  own time (or "tomorrow"), and neither asks for the token again nor calls it bad. Any other 429 is the
  per-minute limit, waited out by its Retry-After, which WHG's /reconcile now exposes to a page.
- **Candidate addresses are unchanged.** `LOOKUP_ALGORITHM` stays `krisis-lookup 1`: it is part of every
  candidate's published address (subject, object, algorithm, match parameters are hashed), and a pair
  suggested before is the same suggestion now, with the same score. Only its place in the list changed, what
  the work file says of its kind (never published), and that placeholder records are not suggested, which
  adds no candidate. So a re-lookup after this change keeps every candidate's address, as do Resume (the
  pending places only) and decided candidates.
- **The batch size** stays 25 (`DEFAULT_BATCH`), measured against 10 and 50 on 12 October 2026 (whg.js A14):
  the same 150 DEEP names took 31 to 33 s whatever the size (about 210 ms a query), with no 429, error or
  unanswered query in 72 requests; a larger batch only holds a WHG worker longer (10.4 s at 50, 5.3 s at
  25) and spends fewer requests.
- **Tests.** `test/krisis-quality.test.js` (the shapes per namespace, `kindOf`, `placeKinds`, `kindFit`, the
  ranking beside its control, the work file's round trip, placeholders and their words, the bulk accept's
  refusal beside its acceptance, the daily cap in WHG's shapes beside a refused token, Scope's Sources words)
  and `test/gazetteer.test.js` (`dailyLimit`, the cap never retried beside a per-minute 429 waited out, and
  the backoff where Retry-After cannot be read). The browser checks are `quality_checks` in
  `e2e/app_test.py`, against a stub of WHG in its probed shapes, at 1440 × 900 in London time
  (`QUALITY_SHOTS=<dir>` saves screenshots); `krisis_lookup_case` checks that the labels' GET carries no
  Authorization header and is not made before WHG is allowed or while it is Never; Chora's adoption checks
  look for the kinds in its panel.

### Scope

What every WHG lookup is confined to, as WHG's own Map your Data has it (Issue #33, points 2 and 8;
Stephen's decisions of 12 October 2026). The pure parts are `src/engine/krisis/scope.js`, the bundled data
`src/engine/krisis/scope-data.js`, the page `src/scope-page.js`, the words `SCOPE_WORDS` in `words.js`.
To WHG only: another service is sent nothing of it.

- **The Scope** is `{ where, types, when, sources }`, always read through `normaliseScope()` (what a
  record or storage holds may have been written by another page of the origin): codes checked and in
  capitals, ids bare, an area checked as below, years whole numbers, anything else dropped. **Where**:
  `countries` (ISO 3166-1 alpha-2, all 249 bundled, named by the browser's `Intl.DisplayNames`), a WHG
  place used as a container (`contained_in: [<bare id>]`, case kept: WHG's ids are case-sensitive and a
  full address fails; `containerId()`), or an area drawn on a map (`bounds`, a GeoJSON Polygon). **What**:
  AAT place types, `types: ["aat:…"]`. **When**: `start`, `end` and `temporal: true`, as WHG's Map your
  Data sends them. **Sources**: `namespaces`, lower case, ORed; none chosen is every source.
- **WHG's facts** (its session, 12 October 2026): the Sources narrow WHG's search itself, before its window
  of about 200 candidates by name (a gateway change of 12 October 2026); Where, kinds of place and years are
  hard filters applied after that window, so a narrow Scope of those can starve a lookup; a scoped query with nothing in it
  is answered empty (fail-closed); a spatial filter turns WHG's legacy index off; `area_only` is live on
  production since 10 October (whg.js A12). **Types are not matched hierarchically** (the gateway's
  `aat_paths` are reported empty): each type chosen is kept with its narrower ones, from
  `GET /types/expand/?ids=aat:<n>` (`{ ids }`, the type itself among them), cached with the Scope, and all
  are sent (`typeIds()`); the label always gives the count ("Villages (and 1 narrower type)"), and says
  when the expansion was read from this browser's cache rather than asked for ("…, as WHG gave them on
  2026-10-05, kept in this browser"; `from: 'whg' | 'cache' | 'bundled'`, `at`), so that nothing read from
  storage acts unseen. The shortlist (19 types: inhabited places, cities, towns, villages, hamlets,
  deserted settlements, ports, parishes, parishes as religious divisions, townships, counties, dioceses,
  manors, farms, rivers, streams, islands, castles, monasteries) carries the expansions fetched on 12
  October 2026, used when WHG cannot be asked. Inhabited places stands for 241 narrower types, so a query
  choosing it is some 3 KB larger; the preview shows such a list as "[241 AAT ids]", with the ids folded
  below the queries (what is sent is unchanged).
- **Undated places.** With years given, WHG leaves out every place with no dates unless it is sent
  `undated: true`, which it takes only together with `start` and/or `end` (WHG, 12 October 2026: live end
  to end, gateway indexing a7f10bc; "Newport", gn, 1500 to 1600 gave 0 places without it and 100 with it).
  `temporal: true` goes with the years, as WHG's own Map your Data sends it (accepted; since place#327, live
  in whg3 7efaa4bab, WHG applies the years without it too). A window may have only a start or only an end;
  `temporal_mode` (`possibly` | `definitely`) is not sent. "Include places with no dates" can be ticked
  (`aria-describedby` a note of what it does); unticked, with years given, the tracker's line and the
  panel mark the Scope ("Places with no dates are left out", `excludesUndated()`). `UNDATED_TAKEN` in
  `scope.js` is the one switch (on): off, the box would be disabled with "WHG currently leaves out places
  with no dates whenever years are set" beside it, and nothing sent (`scopeFields`' `undatedTaken` lets
  the tests check both).
- **Precedence** (`scopeFields(scope, { region, own, relaxed })`): a query that already says where to
  look keeps it, and the Scope's Where is not sent for it (`WHERE_KEYS`: `countries`, `contained_in`,
  `lat`, `lng`, `radius`, `bounds`): a place's or a region's constraint from the region review (the
  table's region columns, county then parish, through `constraintFor`), and the panel's own filters (the
  place's countries, near its point). Its types, years and sources are still sent. A region of the region
  review takes the Where alone (`areaOnly`), so the widest regions, and any whose region above has no
  match, are confined by it, and the narrower ones by their container. "With no constraint" (relax `all`)
  sends no Where; a place looked up before its regions are settled ("unconstrained") keeps it.
  `planQueries` adds the Scope to each query and records which parts each place was sent under
  (`queries[iri].scoped`); the preview says which keys are sent and to how many places the Where gave
  way. `runLookup` keeps the Scope in the lookup's `parameters.scope`, and a suspect batch is passed only
  when asked again under the same Scope.
- **Answers.** WHG's `scope.applied` is read for the Scope's own Where as for a region's (`mergeAnswers`
  is told `scoped` when the place was sent the Where): applied false with nothing is fail-closed, and a
  candidate under applied false counts as not applied. A first batch emptied by the Scope's types, years
  or sources alone is **not suspect** (`NOT_SUSPECT` in `lookup.js`): WHG says nothing of whether it took
  them, so the stop could never be told from the likely answer of a narrow Scope; its places are answered
  with nothing, row by row. A first batch emptied under the Scope's Where is suspect as any filter is,
  and the stop says so in Scope's words (`stopped.scoped`). A scoped row with nothing ("Nothing within the
  Scope among WHG's best name matches…"), fail-closed ("WHG could not apply the Scope's Where…") or
  suspect offers "Look it up again without Scope": one place, nothing of the Scope sent. Nothing is ever
  relaxed by itself. In the region review, the existing "With no constraint" drops the Where.
- **The drawn area** (`areaCheck()`): longitudes brought into [-180, 180], the ring closed and made
  counter-clockwise by its signed area (RFC 7946), at most 1,000 corners; one that crosses itself is
  refused, by Terra Draw's own `ValidateNotSelfIntersecting` as it is drawn (`createMap`'s
  `polygonValidation`, which Chora does not give) and again by `selfIntersects()` when it is finished.
  A refusal is said in words beside the map and in the live region (`SCOPE_WORDS.where.areaProblem`),
  never silently, and the Where in force is kept.
- **Where it lives.** In a workflow, beside its record's runner state: the page keeps it (`wfScope` in
  `src/methodos/context.js`) and writes it with the state at every save, so a step's run that began before
  the Scope changed, and ends after, cannot write over the change; `setScope` changes it at once (what is
  drawn next reads it) and queues only the writing. A pending workflow keeps it in `savePending`; a record
  the version rule would not carry on (`changed`) has its own, edited and saved with it; `restartRemaining`
  keeps it. Saved when changed, taken up after a reload, downloaded in the `.workflow.json`, and gone when
  the workflow is left. Methodos's adapters give each step the workflow's Scope (`runStep` and `review`
  pass `scope`; `lookup` and `lookup.levels` send it). **Outside a workflow** the lookup panel uses this
  tab's own Scope, kept in sessionStorage (`plato-tools.scope`) for the tab alone: a Scope that outlived
  the tab with no workflow to belong to would confine lookups nobody remembers asking for. A workflow begun
  while the tab has one offers, in the tracker, to take it in ("Use it" / "No"), never silently; declined,
  the tab's stays the tab's. **Chora** asks Methodos for the workflow's Scope at each search
  (`host.scope()`), so that a change made in the tracker reaches it at once. Its adopt search keeps the
  place's own regions and countries over the Where.
- **On the page.** In the tracker, while a workflow is followed, the Scope is one line after its buttons
  (`div#scope`, like `details.track-about`): "Scope: GB, IE · Villages · 1500 to 1600 · gn ⚠"
  (`SCOPE_WORDS.line`, codes, its tooltip giving each part, the sources by name), which opens to four
  chips (Where, What, When, Sources, the sources by name, and the undated mark), with Edit (`aria-label`
  "Edit the Scope"). There is no card of its own in the rail, and the rail's steps are compact, so that at
  1440 × 900 "This step is done" is in view with at least 8 of 11 steps (checked). The lookup panel shows
  the same chips in `#lookup-scope`, whosever it is. Editing opens `section#scope-editor` in the centre
  column (`body.scope-editing` hides the rest of the centre meanwhile). Each change redraws the editor from
  the Scope just made and gives the focus back to the control that had it (every control has a stable id;
  a year is redrawn after the focus has moved on), with the scroll where it was: arrows through the Where's
  modes, Space on a box and Tab out of a year keep their place. Each Where mode's last value is kept while
  the editor is open, so choosing a mode again gives it back (one Where is sent at a time). What the editor
  says as it works goes to one live region, `#scope-live`. Done gives the focus back to what opened it,
  found again by its selector if it was drawn afresh. The WHG place is found by the region review's kind of
  search, a query of the shared lookup with `area_only`, and only a candidate with `has_geom` true is
  offered as a container (belt and braces); it needs the token (given there or in the lookup panel; its one
  keeper takes it). The drawn area uses Chora's `createMap` with its drawing, on the Natural Earth basemap
  from this site, imported with `import()` only when that mode is first opened: `vite.config.js` keeps
  `src/chora/map.js` and `basemaps.js` out of the shared chunk, so the main page preloads no MapLibre
  (the map chunk, `map-*.js`, which Chora's own chunk `app-*.js` also imports, is 1.1 MB, and Chora's 358 KB:
  `npx vite build`, 6 November 2026; on 12 October the map chunk was 1.2 MB with a shared chunk of 527 KB
  beside it). The page's policy needs nothing more for it.
- **What WHG is asked, and how:** `GET /types/tree/` (the roots), `/types/tree/<n>/` (a node's children;
  `guide: true` nodes are headings, shown in italics and not choosable; nested lists with buttons that open
  a type, no `tree` role), `/types/tree/search/?q=`, `/types/expand/?ids=` and `/api/sources/`, all
  anonymous, all readable from another origin (`Access-Control-Allow-Origin: *`, checked 12 October 2026),
  each through `permissions.fetch` under `gazetteer:whg`, only once it is allowed, and only from the editor
  (nothing at load). Each answer is cached in localStorage for a week (`plato-tools.whg-cache.<path>`, read
  back only when it has the shape asked for and is not dated in the future, which would never expire);
  at mount the cache is pruned of what may not be used and of all but the newest 60 answers (each search
  string is one). Without the permission, or when a request fails, the shortlist and the bundled sources
  (WHG's list of 12 October 2026) still work, and the editor says so. `/types/vocab/` (a flat label map,
  1,084 concepts that day) is not needed by Scope, as the tree's nodes carry their labels; the review asks for
  it, the same way, to label candidates' kinds (above).
- **Tests.** `test/scope.test.js`: the fields for each part, the undated path with the switch forced on,
  precedence beside its control, the preview, the tracker's line and chips, a cached expansion's label,
  the drawn area's checks (wrapping, direction, crossing, each refusal's words), the suspect rule (types
  alone not, the Where yes, in Scope's words), `scope.applied` for the Where, the empty row's words beside
  the unscoped ones, the record's round trip (export, import, reconcile, restartRemaining, IndexedDB, a
  pending workflow), a step's adapter given the Scope, and the bundled data's shape. The browser checks are
  `scope_checks` in `e2e/app_test.py`, against a stub of WHG that answers the tree, the expansion, the
  sources and the queries, and records what it receives; they include the keyboard's place through
  redraws (`document.activeElement`), a country ticked shown at once in a workflow, the rail's layout at
  1440 × 900, a types-only Scope whose first batch is empty, a fail-closed Where, and a drawing refused.
  The lookup panel's preview is drawn again after each change of the Scope, asynchronously (it reads the
  places from the worker first), so a check reads it only once `window.__plato.lookup.preview.scope` (the keys
  it was drawn with) is the Scope's: on the live site on 12 October 2026 the check read it a moment before the
  last change was drawn, and failed once (brought out locally by delaying the worker's answers 1.5 s).

### Wikidata items for the places no gazetteer knows (Issue #36; plan #34, item 9)

After a review, the places left with no match (every candidate judged "not this one" or "different
places", or none found) can be given items in Wikidata, each with the place's names, a description, its
kind, its point, its country and, from the region review, the region it lies in, and come back as
identities. Stephen's decisions of 15 October 2026, as built: `src/engine/krisis/wikidata.js` (pure:
which places qualify, the plan, the QuickStatements text, the licence gate, the work file's `mint`
section, the Q-ids verified and recorded), `wikidata-search.js` (Wikidata's API, asked through the fetch
it is given), `mint-section.js` (the shape of `mint`, a leaf that work.js's `readWork` checks with),
`src/krisis/wikidata-panel.js` (the panel under the review), `plato-tools wikidata search | batch | ids`,
and the Methodos step `wikidata.items`. The words are `WIKIDATA_WORDS` in words.js.

- **Search first (D2).** Before an item is made the place is searched in Wikidata itself, through api.php on
  www.wikidata.org, anonymously (`origin=*`, no cookies) and in series: `wbsearchentities` for the label and
  each other name in its own language (else the dataset's, else English), then CirrusSearch for items with a
  point within 5 km of the place's (`nearcoord:` with `haswbstatement:P625`, both measured on wikidata.org
  on 15 October 2026), then `wbgetentities` once for every id found. The hits come back in the gazetteer
  module's Candidate shape (`entityCandidate`: the labels, aliases, description, classes as `wikidata:Qn`,
  the point, the country as a code from the vendored table), so `lookup.js mergeAnswers` keeps them as any
  lookup's candidates, under a lookup of the service `WIKIDATA_SERVICE`, for the ordinary review; a hit has
  no score and no exact match, so the bulk accept never takes one (guards.js: 'weak'). A request that fails
  leaves the place `unanswered`, never "no match"; three failures in a row, a 429, a refusal or a stop end the
  search, the rest `stopped`. Never `wikidata.reconci.link`, which answers by a redirect that the permissions
  refuse. The permission is `gazetteer:wikidata` (`REGISTRY`: https://www.wikidata.org; the panel's words say
  it sees the names, the coordinates and, for the Q-ids back, the user name typed); `gazetteerPermission`
  gives it for any https address on wikidata.org. On the command line the flag is the consent:
  `--allow-host wikidata`, checked before each request; `--api https://127.0.0.1:…` stands a test service in.
- **Which places (D6, D8)** (`qualifying`): reviewed (no candidate undecided), matched to nothing, linked by the
  dataset to no gazetteer's record (`whgIdOf`), searched in Wikidata and answered, with a web address under
  the dataset's base, a name, a point or a region matched to a Wikidata item in its place, and an attestation
  citing a source; not kept out of the review (`rowState`) or of minting (`mint.items[iri].excluded`). Each
  reason is a list of its own, said in the panel and the command line; those never looked up in another
  gazetteer are counted and warned of, not refused.
- **The licence gate (D3)** (`mintGate`): the public domain (CC0, the Public Domain Mark, PDDL) passes; a licence
  asking credit or share-alike (CC BY, BY-SA, ODbL, ODC-By, the OGL) needs the statement *I hold the rights in
  this dataset, or have the holder's permission, and release these statements under CC0* (`CONSENT`,
  recorded with the name and the date; never a name with @ in it); no commercial use, no adaptations, a
  rights statement, no licence or one not known is refused. Per statement, an attestation whose cited source
  is not free (`attestationLicences` against CC0) contributes nothing, and the plan says so (`leftOut`).
  A source given as a bare address (a citation's `source` as a URI string) has no licence to read, and counts as free
  as a source with none stated does (the same as Agora's reading of it): the reviewer's CC0 statement is what covers it.
- **The plan (D6, D7)** (`planItems`, from `mintCollector`'s records, read in the worker (`wikidata-collect`)
  or by the command line): a label per language and the other names as aliases (a name with no language takes
  the dataset's, else is left out), the description prefilled "<kind> in <region>, <country>, attested
  <first>–<last>" (two to twelve words, lower case, no full stop; editable), P31 from the kind (`classOf`:
  a Wikidata class the dataset names as it is, else kinds.js's AAT concept or word through `CLASSES`, a
  settlement of no listed kind Q486972, else the user chooses or the place is left out), P625 written with as many
  decimals as `precisionKm` allows (`decimalsFor`: the digits written and compared, not a precision Wikidata keeps:
  QuickStatements v1 has no syntax for one and stores every `@lat/lon` at 1e-6 degrees, so a coarse point is
  stored claiming about 0.1 m), P17 from the country code (`src/vendor/iso-countries.json`,
  made by `scripts/make-iso-countries.mjs`; CC0, see its NOTICE) and P131 only from a region of the region
  review matched to a Wikidata item (`regionItem`). No date property. Each statement is a tick-box
  (`mint.options.statements`).
- **Checks beside the plan**: two items of a batch with the same English label and description are warned of
  (`description-clash`: Wikidata refuses the second); the batch is not written, nor consent recorded, while the plan has
  no licence gate (the dataset's records not read), and the Q-ids are verified against the statements the batch
  carried (`verifyItem(entity, item, batch.statements)`: a check whose statement was off is not made).
- **The batch (D5, D8, D10)** (`quickStatementsV1`): QuickStatements v1 text, downloaded as `<stem>.wikidata.qs.txt`:
  `CREATE /* PLATO tools: <title>; <place> */`, then `LAST` with Lxx, Axx, Dxx and each statement with the
  references `S854 "<the place's address>"` and `S813 +<date>T00:00:00Z/11`. A double quote in a text is written
  as it is (the V1 parser takes the first and the last quote of the text as its own) and an address is never
  altered; a tab or newline in a text becomes a space, and is warned of (`whitespace-replaced`); the title never
  goes in with an @ in it. At most `MAX_ITEMS`
  (250) a batch; above it the words point to Wikidata's bot approval and WikiProject Historical Place. An
  unpublished dataset is warned of, not refused. The batch is recorded (`recordBatch`: q1, q2, …, when, the
  places in order, the file's SHA-256). These tools never write to Wikidata (D9): the how-to says to log in
  (autoconfirmed: 50 edits, four days), import V1 commands, run, keep the batch number, and that the batch
  is an edit group that can be undone whole.
- **The Q-ids back (D4):** pasted (`readPastedQids`, set against the batch's rows in order, `pairPasted`) or
  read from the user's own new items since the batch (`readContribs`: `list=usercontribs&ucshow=new`, the
  user name they typed, kept as `mint.user`), each item fetched (`readEntities`) and matched to the batch's
  row whose address it carries as a P854 reference (`matchItems`), then verified (`verifyItem`): a label equal
  in some language, the point within `VERIFY_KM` (1 km) where the row has one, and the reference present.
  An unverified id is shown, never recorded. `recordMinted` records a verified one as a candidate (the entity
  address, under a Wikidata lookup with `parameters.minted`) decided 'match', exactMatch, with a basis naming
  the batch; Finish then writes it as any identity (identity.js, apply.js), citing Wikidata, and the version
  check must find a pure addition. The attestation's note names `krisis-wikidata 1`.
- **A PLATO property on Wikidata is later.** `haswbstatement:` cannot search URL statements or references, so
  our mark on an item is the reference alone until a Wikidata property for PLATO (or w3id) place addresses
  exists; then it would be written as an external id, searchable.
- **In Methodos:** `wikidata.items`, interactive, networked (`gazetteer:wikidata`), after the review in Map your
  data, Match two datasets and Trace a historical map under the question "Will you create Wikidata items for
  the places no gazetteer knows…?" (`will-mint`, no by default: a yes-or-no question's `default` answers it in
  the runner too, so a workflow saved before it was asked carries on). The step is done with the review open,
  whatever the panel recorded (optional); the step that records the decisions takes `wikidata.work ??
  review.work`. In Trace a historical map it runs under both `will-identify` and `will-mint`: a step's `when`
  may be a list, every condition of which must hold (recipe.js). The three recipes' versions were raised (Map
  your data 3, Match two datasets 2, Trace a historical map 2): a workflow saved under the old version resumes
  with `restartRemaining()`, so one saved past `apply` restarts from `apply` (the steps before it kept).
- **Tests:** `test/krisis-wikidata.test.js` (the engine, on a fixture read by the real pipeline, down to Finish and
  the version check), `test/krisis-wikidata-search.test.js` (a fake api.php, the permissions),
  `test/krisis-wikidata-cli.test.js` (the commands against an https stand-in on 127.0.0.1), the Methodos
  suites, and `krisis_wikidata_case` in `e2e/app_test.py` (a fake Wikidata by `page.route`). The one live read,
  `test/krisis-wikidata-live.test.js`, runs only with `PLATO_LIVE_WIKIDATA=1`.

## Workflows (Methodos)

Methodos runs a workflow, a named sequence of the tools' own operations, from a recipe
(`docs/plans/methodos.md`). It is a coordinator over the engine, not a second engine: plain ES modules
in `src/engine/methodos/`, with no page, no storage and no framework, so that the same code runs in
Node (the tests) and in the worker. Phases 0 to 3 are built: the engine, its adapters, keeping a
workflow beyond the tab (phase 2) and the page's interview and tracker (phase 3), below.

- **Operations** (`operations.js`) describe the calls the tools already make: each says whether it is
  automatic or interactive (done by the user, so the step waits), what types it takes and gives,
  which permissions it needs, and whether a cancelled run keeps what it had done (a review and a
  lookup do; a conversion or a part of publishing is all or nothing, and the runner names what such
  a step had written for the host to remove: stopping the engine's call and removing its files are
  the host's, as the page does now). An operation that does not
  exist yet (adopting a match's geometry, finding places in a text) is declared with the reason it is
  not available, and a
  workflow whose answers would reach it is refused at the start, in those words.
  Chora's save is no operation of its own: it completes the interactive step `place`, or `trace` (`placed()` in
  `src/methodos/by-hand.js`; "Chora, the map", above); a map downloaded from Chora's "Make a map" completes the step
  `map.export` (`mapped()`), as a hand-off of its own type, `map`.
- **Recipes** (`recipes/`) are data: "Map your data", "Publish a dataset", "Places from an edition
  (TEI)", "Places from Recogito", "Match two datasets", "Trace a historical map", "Make an open map" and "Release a new
  version" ("Releasing a new version (Mneme)", above); the
  first, the fifth and the sixth have the optional step "Create Wikidata items for the places no gazetteer knows"
  (`wikidata.items`, above) under their question `will-mint`. A step names an
  operation, where each input comes from (a file chosen at the start, `$files`, or an earlier step's
  output, `mint.dataset`, with `??` for "this, or that if it was skipped"), its options (literal or
  from an answer) and the yes-or-no question under which it runs. `recipe.js` checks a recipe
  (every input made before it is used, of a type the operation takes, and never only by a step that
  may be skipped) and gives its digest: the SHA-256 of the whole recipe, its words included, which a
  workflow records. A recipe may also say what it cannot carry from the files it begins with
  (`cannot`, a list of sentences: a reader's limits, in words), which `plan()` gives and the page shows
  under the interview's plan and, folded, in the tracker (`#methodos-cannot`, hidden for a recipe that
  names nothing). A recipe's file may be chosen late (`late: true`: the other dataset of a match, chosen
  at the match, not at the start), and a yes-or-no question may name its two answers in words
  (`answers`, Yes's then No's) and the one it defaults to (`default`), which the interview shows chosen. A
  recipe may say what is to be known before it is followed (`before`, each `{ words, when? }`, under a
  yes-or-no answer as a step is), which `plan()` gives and the interview shows under its plan; and one may
  take no file at all (`files: {}`), which the page starts at once when it is followed.
- **Hand-offs** (`handoffs.js`) are references, never content: `{ type, name, size, sha256 }`, made by
  Krisis's `fileRecords`, with a type from a closed list (`files`, `dataset`, `mapping`,
  `work.krisis`, `work.hermes-text`, `deposit`, `site`, `w3id`, `map`). A hand-off of the wrong type is
  refused in words; a file that is not the one a reference names is refused by Krisis's `filesDiffer`.
- **The runner** (`runner.js`) is pure: a workflow's state is JSON, and `start`, `next`, `complete`,
  `waiting`, `resume`, `stop`, `fail`, `cancel`, `progress` and `invalidate` each return a new state
  or throw, in words, where they do not apply. It keeps the three ways of stopping apart: waiting
  for the user (`waiting`, with what for), a data problem (`stopped`, with what to put right and the
  step to run again) and an execution failure (`failed`, kept so that it can be tried again).
  `invalidate` does a step again and resets every step that took its outputs.
  Files chosen late are recorded by `supply(state, recipe, key, refs)` (by name, size and SHA-256, as the
  files chosen at the start are); until then `inputsOf` refuses, in words, the steps that take them, and
  the state's `late` names them in the recipe's words (`inputsOf(state, id, { late: 'leave' })` leaves
  their input out instead, so that the page can say, offer and choose again the step's other input, the
  dataset a match takes, before the other dataset is chosen; `next()` never takes a step so). Once recorded, other files are refused until the
  ones recorded are forgotten (`forget`, `forgettable`), which is possible only while no step has been done
  with them; doing again the step they are chosen at (the first that takes them) resets every step that
  takes them. A step whose options say `problems: 'report'` (the check of a match's other dataset) is done
  with what its report found, `complete(state, id, outputs, { findings })`, kept with the step and shown
  ("done, with a report"); one that could not read its file to the end still stops.
- **The adapters** (`adapters.js`) are one per automatic operation that has landed (detect, check,
  `check.cube`, convert, compare, revise, the four parts of publishing, match, apply, lookup,
  `relate.containment`), each calling the engine as the worker
  does. The front end gives a host: `open(ref)` for the file a reference names, `env()` for one run's
  environment, `file(output)` for what the run wrote, and, for the lookup, a lookup made on the page
  thread through the permissions module. `drive()` runs the automatic steps until the workflow waits,
  stops, fails or completes. A run whose report counts errors stops the workflow but keeps what it
  wrote, as the page and the command line do; one that did not finish leaves nothing. Each engine call
  is given the step's `signal` (`runStep`'s), so a step cancelled stops its run at the next record, a run
  that did not finish, and keeps nothing it wrote (see "Stopping a run", above). A permission
  still to decide, set to Never, or needing a reload is waiting; any other refusal is a failure.

`test/methodos.test.js` drives "Publish a dataset" through the real engine on PLATO's Antonine example
and checks that every output the record names is the file the engine wrote, by size and SHA-256.

**Saving and resuming** (phase 2). A workflow's record (`record.js`) is the runner's state with an id,
a name and its times: references to files by name, size and SHA-256, never the files, and nothing in
OPFS. `src/methodos/store.js` keeps it as its `.workflow.json` text in IndexedDB (`plato-tools-methodos`,
store `workflows`), saved at every step boundary (`drive()`'s `atBoundary`); with "keep working data"
off it is kept in sessionStorage for the tab alone, and what IndexedDB held is let go. On resume,
`reconcile()` applies the version rule: the same digest continues; a recipe whose words alone changed
(same version, the same steps with the same operations, inputs and options) continues and says so;
anything else stays at its last finished step and offers `restartRemaining()` (the finished steps the
new recipe begins with are kept) or to leave it. `checkChosen()` refuses files that are not the ones
the record names, through `filesDiffer`. A lookup the gazetteer stopped part-way (its quota spent, or a refusal; not a
permission, which waits) fails keeping the answers received as its declared partial result, a work
file; done again, it begins from that file and asks only for the places not yet answered. `exportRecord()` and `importRecord()` write and read the
downloadable `.workflow.json`. Tested in `test/methodos-record.test.js`, and in the browser by
`e2e/app_test.py` through a test hook (`e2e/methodos-hook.js`) the harness bundles and serves itself,
written before the page had a Methodos panel (phase 3) and still run.

**On the page** (phase 3): two self-contained components, mounted by `mountMethodos()` in
`src/methodos/page.js` on elements the host gives it, so that where they sit can change without
changing them. That file mounts the parts and answers the host; each part is a file of its own in
`src/methodos/` (the interview, `interview.js`; the tracker drawn, `tracker.js` and `track-list.js`; the
runs, `runs.js`; the files chosen and kept, `chosen.js` and `kept.js`; the interactive steps,
`by-hand.js`, and the locations', `locate.js`; the project file, `project-file.js`; and so on, each saying
what it does at its top). What they share is one object, `ctx`, made in `context.js`: what of
the workflow's state more than one part reads is there, read and set as `ctx.wf`, and a part's function that
another calls is called on it (`ctx.render()`); what one part alone reads stays in that part. The tests that read the page's source read every file of the folder
(`test/methodos-source.js`).

- **The interview** (`section#methodos`, opened by the one-line banner in the workflow rail, the Methodos
  card, or an address ending `#methodos`) asks two questions, and a few details where they are needed, as radio groups, each a `fieldset`
  with its question as `legend`. The words and the routing are engine code,
  `src/engine/methodos/interview.js`: `choose(have, want)` gives a recipe and the yes-or-no questions
  still to ask, `{ kind: 'grid' }` for "not sure" (a button to the plain grid of cards), or
  `{ kind: 'none', why, tools }` (no composition: it says which tools do the work meanwhile);
  `plan(key, answers)` gives the steps the tracker shows, each with its tool, its act, and, where its
  operation is declared unavailable, the reason. Such a step does not stop the workflow: it is shown
  greyed as "Not yet available", with the reason, is not counted and is skipped (`unavailable`), and
  the last step says what was not done for it (`notes`: "The regions were not identified…"). Answers
  that lead to no workflow also offer "Tell us what you wanted to do": a new GitHub issue, in a new
  tab, titled with the two answers and labelled Methodos (`feedbackUrl()`).
- **The tracker** (`section#methodos-tracker`, in the workflow rail: before step 1 in the page's order,
  beside the steps on a wide screen; see the page's layout, below) lists the steps, each with a
  disabled checkbox (`input.track-check`: ticked when done; the current step marked by `data-current`, a
  ring and a dot, never a tick; unticked and greyed to come; dashed when not yet available, with its
  reason), its state also in words for a screen reader (Done, Now, To come, Not yet available, visually
  hidden in `.track-state`; `stepMark()` in `src/methodos/layout.js`), the state itself in
  `li[data-step][data-state]`, the current one `aria-current="step"`, and "Step 3 of 10" in a polite
  live region; no percentage, no time. The host's `onStep({ id, n, title, tool, text, link })`
  (`src/page/methodos-host.js`) is told each step the workflow comes to: `id` the step's, `n` its place among the steps
  followed (from 0, for `wentOn()`), `title` "Step n of N: Tool, what it does" (the centre's title),
  `tool` a `#tool=` key or null, chosen as its card would choose it (step 2 narrowed), `text` what
  `#for-tool` says of the workflow (its name, and whether the step waits for the user; the step itself
  is the title's, not said again), and `link` Chora's "Open Chora", if any. `onStep(null)` when the
  workflow is left, or every step is done.
- **The join to the tools' runs.** Before a file is chosen the workflow is pending (its recipe and
  answers, for the tab only); the runner starts (`runner.start`, which skips a step not yet available
  and keeps its reason in `unavailable`) when step 1's file is chosen. The host tells Methodos each
  run as it begins (`began({ op, files })`, `op` the operation a step names: `check`, `convert`,
  `compare`, `publish.<part>`, `match`, `lookup`, `apply`) and ends (`ended(...)`, with its report and
  outputs, or an error, a wait or a cancellation). A run is the current step's only if it is the step's
  operation on the step's file (by size and SHA-256); its outputs, copied for the tab, become the
  step's result, and the tracker offers them to the next step ("Use …"). A report with errors stops
  the step (`stop`), a failure fails it (`fail`, keeping a lookup's partial work file, which the
  tracker reopens), a permission not given makes it wait: each is said in the tracker's words. Only
  an interactive step (matching columns, review, Chora's drawing) waits for "This step is done", its
  result taken from the page as it stands; Chora's step is also done by a save in Chora (`placed()`),
  and its "Open Chora" (`#for-tool`'s link) opens Chora in the page, at `#chora`. "Back a step" is
  `invalidate` of the last step done.
- **Save and resume** are phase 2's `workflowStore()` (`src/methodos/store.js`), saved at every step
  boundary, and taken up on load by the version rule (`reconcile()`), whose words the tracker shows
  ("Start the remaining steps under the new recipe" for a changed recipe). After a reload the step's
  file is chosen again and checked (`refsDiffer`): a different one is refused in words and a run on it
  is not counted. Where the browser gives a `FileSystemFileHandle` (Chromium's `showOpenFilePicker`,
  through the tracker's "Choose the file"), it is kept beside the records (`keepHandle`, database
  `plato-tools-methodos-handles`) and resuming is one click; elsewhere the file is chosen again.
  Turning "keep working data" off in the Permissions panel clears both databases at once
  (`keepChanged`), and the workflow carries on in the tab's sessionStorage.
- **Stephen's decisions of 4 October 2026.** A workflow chosen before any file is kept too
  (`savePending`, under `pending:<id>` beside the records, never read as one), shown after a reload as
  not started, with "Discard this workflow". The files the steps make (a dataset, a work file, a
  matching of columns) are kept as working data in OPFS, folder `methodos-outputs`, each under its
  SHA-256 (`src/methodos/outputs.js`), overriding decision 3 for these files only: the record still
  holds only references, and after a reload the next step's file is chosen for it. The tracker says
  what is kept, with "Clear them"; "keep working data" off keeps them for the tab only and clears the
  folder at once, and the Permissions panel's note says so.
- **Stephen's decision of 12 October 2026** (Issue #33 point 5): the user's own file, the one the
  workflow began with, is kept too, for the workflow's lifetime, under the same permission
  (`keepOwn` in `outputs.js`: a copy in the same folder under its SHA-256, written when step 1's file is
  chosen and is the workflow's, once the browser has said there is room for it and a margin, a tenth
  and a megabyte, through `navigator.storage.estimate()`; with too little, or a write refused, nothing is
  kept and the tracker names the file and says to choose it again after a reload), so that the page, after a reload, chooses it
  again by itself in any browser, Firefox and Safari included, not only through Chromium's file
  handles (which still serve where the copy was cleared). It goes with the workflow (Leave, or another
  workflow followed: `keptBy()` in `src/methodos/seams.js`, the user's files and the steps') and with
  "Clear them" (which lets the kept file go too: "Chora, the map"); with working data off it is held for the tab only and never written. Neither "Clear
  them" nor turning the setting off reads it into memory, as they do the steps' files: the File the user
  chose stays held; a copy read from OPFS (after a reload) is no longer held, and is chosen again. The tracker says
  so (`keptWords()`): "Kept in this browser for the next steps: your file and 2 files the steps made
  (…). Nothing leaves this computer.", or, with working data off, "Nothing of yours is kept in this
  browser: …", where it used to promise "never your own files". On any reload, the step's file, the
  user's own or a step's, is chosen again when it is kept (`currentInput()`). When the table is chosen
  again (so, or by hand) after its columns' step is done, the matching that step kept (`columns.json`,
  the step's result) is put back in the Columns panel through the host's `applyMapping()`, as a saved
  matching loaded is, and the tracker says so (`restoreMatching()`): the page's guesses would otherwise
  replace the user's matching without a word, and the steps after run on them. Where it is no longer
  held, the tracker warns that the columns shown are guesses.
  A file dropped in step 1 gives a handle too where the browser can (`getAsFileSystemHandle`,
  feature-detected; a folder's handle, or a refusal, gives none and the drop goes on).

`test/methodos-interview.test.js` holds the interview to `test/methodos-predicted.json`, which the
browser checks (`methodos_page_checks` in `e2e/app_test.py`) answer through the page and compare with what
it shows.

**Places from an edition (TEI) and Places from Recogito** (#28 phase 5; plan #34, item 2). Two recipes
built on Hermes's readers, `recipes/places-from-tei.js` and `recipes/places-from-recogito.js`: Elenchos
checks the file chosen, Metaphrasis reads it into PLATO JSON through the reader (a TEI edition, with the
Reading options in force; a Recogito export, with the IIIF georeferences and manifests of its maps dropped
with it, one input, as "Georeferenced regions" above has it), and then the steps Map your data takes
without regions, from `recipes/downstream.js`: the lookup in WHG, the review, the decisions recorded
(`apply`), Chora where drawing is wanted, the check again, the comparison with the dataset read, the
writing out, and Agora's four parts when publishing. The questions are Map your data's own objects
(`ASKS` takes them from its recipe, so the words cannot drift), less the regions: an edition and an
export do not say which region a place is in. The operations, the adapters and the page's handling of
each step are Map your data's; nothing is forked. In the interview, "An edition in TEI" and
"Annotations from Recogito", with "Places on a map…" or "A citable, published dataset", lead to them
(`ROUTES`); drawing and publishing are asked as in Map your data, and the base address, optional, when
publishing (minting takes it, as Publish a dataset asks it: `baseAsked` reads an answer the first two
questions settle too). Every other answer with either still names no workflow.

What the readers cannot carry is said in each recipe's `cannot`. **A gazetteer reference is the place's own
identification** (Stephen, 12 October 2026): a TEI `@ref`, a list of places' idno or Recogito's link is the
place's address, as a table's id column is, and is never replaced. Every place is still looked up in WHG
(Krisis's default choice); "Only places without a gazetteer link" in the lookup panel chooses, in one
click, the places whose own address is no gazetteer's and that the dataset links to none (`nolink` in
`selectPlaces`), and the preview says how many places will be looked up before anything is sent. The
lookup goes through the gazetteer module's batched requests (25 queries a POST by default, 50 at most).

- **The ref's own record is never suggested.** `mergeAnswers` skips a candidate whose addresses
  (`addressesOf`: WHG's and the authority's) include the place's own, or whose id is the one the place's
  address names (`whgIdOf`, the inverse of `authorityIris`, in `src/engine/krisis/identities.js`, for WHG,
  GeoNames, Getty TGN, Wikidata, OpenStreetMap and, new, Pleiades: `pleiades.stoa.org/places/<n>` is
  `place:pl:<n>`). It counts as `skipped.linked`.
- **The ref is checked against WHG** (`refCheck` in `lookup.js`): that record's point is the ref's
  location. When WHG's best other candidate (not one the dataset already links) is further from it than
  `disagreeKm` (25 by default; "Flag a place whose own gazetteer link is further than …" in the lookup
  panel, kept in the lookup's parameters), the place is flagged: `work.places[iri].ref` is
  `{ state: 'disagrees', record, best, distance_km, limit_km }`, the review screen shows both records and
  the distance (`lookupPage.refCheck`, `p.ref-check`), and the bulk accept never settles it
  (`planGuarded`'s `flagged`, said in its words). A ref whose record WHG did not answer, or which has no
  point, is `unresolved` (`why`: `not-found`, `no-point`), said so, and never flagged. The lookup's counts
  hold `refsDisagree` and `refsUnresolved`, said in its summary.
- **Regions placed are counted.** With georeferences, the conversion counts the regions on images
  (`regions on images`, every region reported by a region kind) and those placed (`regions placed`), and
  its summary says "7 of 16 regions on images placed on a map", so a georeference for another map, or a
  manifest that does not match, is not silent in the step's summary.

A place name with no ref, an unlinked mention, and a region with no transcription or quoted name (whose
name, in a Studio export, is only the gazetteer's title, which is not carried) give nothing to look up;
the lookup counts the last as `withoutName`.

**Match two datasets** (plan #34, item 4; Stephen's decisions of 14 October 2026). `recipes/match-two-datasets.js`:
the user's own dataset, the one the decisions are about, is either a table, read as Map your data reads it
(its columns matched, checked, made PLATO JSON under the base address, by Map your data's own three steps),
or a dataset already in a PLATO format, checked (`check-a`) and taken as it is: which, the interview's route
says through an answer it sets and never asks (`from-table`), and the match, the decisions and the comparison
take `dataset.dataset ?? $files`. The other
dataset goes to Krisis's local match as it is, in any format the tools read. It is a file chosen late
(`files.others`, `late: true`): the workflow begins without it, and it is chosen at the match, in Krisis's
"Match with another dataset…" (`src/page/run.js` tells Methodos the run's `others`; `began()` in
`src/methodos/runs.js` records it with `supply`, keeps it in this browser as the user's own file, and does
not count a match on another file once one is recorded: "Forget <name>", below the steps, lets it go while
no step has been done with it). The tracker names it from the start ("The other dataset: not yet chosen…",
`#methodos-late`). After the match it is checked (Elenchos, `check-other`, `problems: 'report'`): what the
check finds is kept with the step and shown in its row, and does not stop the workflow; a file that cannot be
read stops the match itself. As that run puts the review away, the review step offers "Open the review
(<work file>)", which opens the match's work file again on the dataset it was made of. The review counts as
the step's only if it is of the match the workflow recorded, your dataset and the other dataset both
(`reviewDiffers()` in `containment.js`): a review Krisis made again with another file is refused, in words, and
"Open the review" is offered. One question, "Add the
decisions to your dataset, or keep them in a file of their own about it?" (Yes by default): Yes writes the
dataset with the new attestations (`apply`'s 'dataset'), then compared with your dataset by Mneme, whose report
says what was added, changed or lost (Krisis's Finish already refuses a result that is not only added to, so
the comparison shows it; it does not itself stop the workflow on what it finds); No writes the attestation-centric document of the answers alone, with no
comparison (it is not a version of the dataset). The apply adapter takes the output from the answer
(`intoDataset`), and the page counts a Finish only when it makes that output. When the result is
published (`exportCandidates`, from "Will you publish the result?"), the review's suggestions are exported
as a candidate set before the decisions are recorded, as `relate.containment` does, for the dataset's own
address or the base address, so that every answer names the candidate it answers (`promotedFrom`); on the
page the Finish counts only once they are exported (`unexported()` in `containment.js`). Publishing follows
as in the other recipes. In the interview, "A list of place names" or "A dataset already in a PLATO format"
with "A match of two datasets" leads to it (the base address asked for a table always, for a PLATO dataset
when publishing); a match from anything else names Hermes and Krisis. A Leave hands the main page only the
file the workflow began with, never the other dataset with it. The project information names each of the
user's own files for what it is ("the other dataset, chosen at the step …": `filesWords()` in `record.js`),
as resuming does.

In the review, a candidate of the other dataset whose kind of place conflicts with the place's own (kinds.js
`kindFit`, from the types both give: a lake for a village) comes after the others and says why
(`kindOfCandidate` and `candidatesOf` in `src/engine/krisis/work.js`); a place of the other dataset already
accepted for another of yours says so ("Already accepted for Newton.", `acceptedFor`), and can still be
accepted. Neither changes which pairs the match suggests, its algorithm or the candidates' addresses, and
there is no bulk accept of a local match. Tested in `test/methodos-match.test.js` (the plan, the routes, the
late file, both outputs walked in Node with fetch throwing, the candidate set, the review's ordering, and
the project file holding both of the user's files) and `match_two_checks` in `e2e/app_test.py`.

**How large, measured** (14 October 2026, on this machine: an Intel Core i7-14650HX, 24 threads; through
`~/.config/plato-tools/heavy.sh`, capped at 6 GB). `node e2e/match_scale.mjs 50000` matched two synthetic
datasets of 50,000 places each with the command line's `plato-tools match`, three times: 66.4 s (13.9 million
pairs of names compared, 4,918 of 5,000 planted pairs suggested), and, with a fifth of each dataset a common
word and three letters, 67.6 s ("San Xyz") and 63.4 s ("Kafr Xyz"), each under 1% of the pairs of names
compared, 13,942 of 14,000 planted pairs suggested. The whole run took 3 min 19 s, and its largest process
held at most 486 MB (`/usr/bin/time -v`, maximum resident set size). The first trial's review (a.json, 13.3 MB,
with its 6.4 MB work file: 8,469 suggestions for 7,378 places) opened in the page's Krisis review in 0.1 s,
with 19 MB of the page's JavaScript heap in use, and each move to the next place took 0.04 to 0.06 s
(headless Chromium; the worker's own heap not measured). Nothing is refused for its size. Above 50,000 places in
a dataset, the match is unmeasured; and a review in which most places have several candidates (the synthetic
data gives few) is unmeasured at this size too.

**Trace a historical map** (plan #34, item 6; Stephen's decisions of 14 October 2026). `recipes/trace-a-map.js`
begins from no file (`files: {}`): followed, the page starts the runner at once (`startB` in
`src/methodos/interview.js`; `fileKey` is undefined for it, and the "not started" words are not said), and the
workflow waits at its first step, `trace` (operation `trace`: interactive, Chora's, declaring `iiif:<site>`,
the map's server, known once its address is given, and `allmaps:allmaps`, for looking a georeference up;
taking nothing, giving a dataset). Chora makes the dataset from the map there ("Tracing a map into a new
dataset", above), told the step at hand by `host.step()` (Methodos's `step()`), and its save does the step
(`placed()`, for `place` or `trace`: `CHORA_STEPS`; with no dataset that went to the step, the guard on the
dataset Chora had open is skipped, and the step is refused, in words, for a save that traced no place from a
map); "This step is done" takes the dataset chosen in step 1. Then Elenchos;
under "Will you look the places up in the World Historical Gazetteer…?" (`will-identify`, asked as a
question) Map your data's lookup, review and decisions through the same operations and adapters, the
lookup within the map's outline (its area Scope, set by Chora: `host.setScopeArea`), checked again and
compared with the dataset traced; then written out, and published if asked (the w3id rules, as for every
dataset, only once its status says published: the dataset made from a map is a draft). The base address
is needed from the start (`asks.base` not optional; the interview's route `base: { needed: true, why }`,
whose words are said under the field). The recipe's `before` says WHG's daily cap of 5,000 requests per
token, under `will-identify`. In the interview, "A map image" with "Places on a map" or "A citable,
published dataset" leads to it. Tested in `test/methodos-trace.test.js` (the recipe, the operation, the
routes, the plan, the runner with no file, and walked end to end in Node against a fake WHG, which is sent
the names and the outline as bounds and nothing else of the map or the dataset; with no Scope, no bounds)
and `trace_workflow_checks` in `e2e/app_test.py`.

**Make an open map** (plan #34, item 8; Issue #37; Stephen's decisions of 14 October 2026).
`recipes/make-an-open-map.js` begins from a list of names (pasted, or a table, CSV or GeoJSON) or a dataset in a
PLATO format, the interview's route saying which (`from-table`, set, never asked, as Match two datasets has it):
a list or a table has its columns matched, is checked and made a PLATO dataset under the base address (needed for
it, with why: the lookup records each match against the place's own address, which a place of a list has only
under it; a pasted list's ids are made from its names, "Hermes", above); a PLATO dataset is checked and taken as it
is. Then Map your data's lookup, review and decisions, through the same operations and adapters; **the places
located in Chora, every time** (`place`: recording the decisions gives each place its identity, not its location,
and a match's location is adopted by hand in Chora, as decided, so a list of names would otherwise reach the map
with nothing to draw; a dataset whose places have locations goes on with "Nothing to draw"); checked again; and
the map made in Chora and downloaded there (`map.export`: interactive, Chora's, taking the dataset, giving a
`map` hand-off: `handoffs.js`'s new type, "a map made in Chora, as an SVG or a PNG, its settings kept in it").
Its download does the step (`mapped()`, `CHORA_STEPS`), when Chora has open the dataset that went to the step
(else said why, as for `place`); the other format downloaded after (the PNG after the SVG, say) is kept with the
same step, beside it (`runner.addOutputs`: only the last step done, of the types it gives, by SHA-256 once); "This step is done" is not offered there, and the tracker says to make the map
in Chora instead. No tracing (that is "Trace a historical map", the other direction: a georeferenced historical
map is here only an optional background) and nothing published, so no `out` step: the result is the map. The
recipe's `cannot` says the cap of 200 places in view, that a place with no location is not drawn, what cannot go
to Commons and why, and that a label with no room is said; its `before`, WHG's daily cap. In the interview, the
new want "A map image for Wikipedia or Commons", from "A list of place names (a spreadsheet or CSV)" or "A dataset
already in a PLATO format", leads to it; from anything else, why not, and Hermes or Chora meanwhile. Tested in
`test/methodos-open-map.test.js` (the recipe, the operation, the routes and base address, the plans, and walked
in Node from three pasted names through a fake WHG, which is sent the names alone, to a map made by the export's
engine of the located places, whose hand-off a dataset cannot stand in for) and `open_map_workflow_checks` in
`e2e/app_test.py` (followed on the page from the interview and three pasted names, against a stub of WHG, each
place's location adopted in Chora, to the SVG downloaded, which does the last step; nothing asked of any site but
this one and the stub).

**The base address, in one field** (Stephen, 12 October 2026). Every workflow that publishes asks it in the
interview, through the one field (`#methodos-base`), optional, filled in from Options and written back
there; its question is one object, `recipes/asks.js` `BASE`, which every recipe's `asks.base` is. Map your
data asks it with regions (needed) and when it publishes (optional, with or without regions): a route's
`base.when` may list several answers, and `base.needed` may name the answer under which it is needed.
Map your data's steps are unchanged (its conversion takes the base, and minting on the page takes Options'),
so its digest changed only by the question's words, and a workflow kept from before carries on under the
version rule (`test/methodos-base.test.js` resumes one of each of Map your data, with and without regions,
and Publish a dataset).

`test/methodos-tei-recogito.test.js` checks both recipes against Map your data's (the same questions,
the same steps after the dataset, the same operations), the interview's routing, and walks each in Node
through the real engine against a fake WHG: `test/fixtures/tei/prose-constructed.xml` (five places,
their Pleiades refs kept, Kenchreai's GeoNames ref kept, the five queries in one POST, Argos flagged
because WHG's best candidate, an Argos in Indiana, is 8,900 km from its Pleiades record, three identified
by the bulk accept) and `test/fixtures/annotations/recogito-studio-regions-constructed.json` with the
Rocque map's georeference and manifest (13 places, seven placed through the georeference and citing it,
"7 of 16" in the summary, four with no name not looked up, nine identified). It also checks: a ref's own
WHG record is not suggested, whether the ref is WHG's address or GeoNames' (`whg-constructed.xml`); a
Pleiades ref agreeing, disagreeing, not answered and with no point, and the distance set by the reviewer;
the export read without its georeference, or with another map's, places none and says "0 of 16"; and the
addresses both ways for each authority. The browser checks (`recipes_checks` in `e2e/app_test.py`) follow
each from the interview to the dataset downloaded, against a stub of WHG, and read the downloaded file:
the count before sending, "Only places without a gazetteer link" taking none, the queries in one POST,
the flagged Argos shown with both records and left by the bulk accept, the regions' summary, and, at
1440 × 900, at least 8 steps in view with "What this workflow cannot carry" open (it scrolls within
11rem). Each end check is shown failing on the same file with its identities (TEI) or geometries
(Recogito) left out. `RECIPE_SHOTS=<dir>` saves the tracker at 1440 × 900.

### The project file

A whole workflow in one file, `<name>.platoproj`, so that work moves to another browser or computer, or
to a colleague (plan #34, item A2; Stephen, 12 October 2026: "PLATO Tools should have its own `proj`
files and not handle WHG's"). It is the file WHG's Workbench will store for sharing (item A1, its `plato`
doc_type), so **the format is a contract**: the spec is [docs/project-file.md](docs/project-file.md),
and any change to it raises its version. The tools never read WHG's `.whgproj` files or synced projects:
one is refused in words ("open it in WHG's Map your Data").

- **The format** (`src/engine/methodos/project.js`, pure, run by the page and the command line alike): a
  zip whose first entry is `manifest.json` (`format: 'plato-tools-project'`, `version: 1` (the major),
  `minor: 0`, `tools: { version, commit }`, `created`, `workflow: { id, name, recipe: { key, version }, at
  }`, `parts`, and `left` for the files the workflow names that are not in it), then the parts it lists,
  each once, each with its size and SHA-256: `workflow.json` (the record, exactly its `.workflow.json`,
  the Scope in it), `review.krisis.json` (the review open on the page: decisions, candidates, regions;
  a Krisis work file), `chora-handback.json` (Chora's hand-back for this workflow: references only;
  the page wrote one until 13 October 2026, and reads it still), and `files/<sha256>` (each file the record names: the user's own, `own: true`, and the
  files the steps made). The extension is `.platoproj`; its media type is `application/zip`. **Versions**:
  a greater major is refused; a greater minor of the same major opens, says "saved by newer PLATO tools;
  what they added is not read" (`newerWords()`), ignores the keys it does not know, and a later save says
  that what they added is not kept; a role or an entry it does not know is never ignored unless its part
  is marked `optional: true`; at its own minor or below, an unknown key is damage.
- **The zip is read by its central directory**, which is authoritative, as for Python's reader and WHG's:
  the end record is found, the directory read, each local header checked against its entry (name,
  method, and CRC and sizes where the header carries them), the entries checked not to overlap, and each
  entry read by its offset and compressed size (`blobSource(file)`: `file.slice()` in the browser; the
  command line reads its file by offset with `fs`), never scanned for signatures. (fflate's streaming
  `Unzip` did scan, and refused any project whose own file was a workbook or a zip: a part's stored bytes
  holding `PK\x03\x04` read as a new entry. Found in review, 13 October 2026.) A file with no central
  directory, ZIP64, an encrypted entry, a method other than stored or DEFLATE, a name that is not UTF-8 or
  comes twice, or a directory that disagrees with its entries, is refused in words.
- **Save the project** (the tracker's folded "Save or open the project", after the Scope's line, so that
  the steps and buttons stay in view at 1440 × 900). Beside the button it says what goes in, from the
  workflow itself (`projectWords()` in `src/methodos/seams.js`): "The project file holds your own data …:
  the workflow, with your answers and its Scope, your file parishes.csv, the 4 files its steps made and
  the review open (…), with its decisions. … Never in it: your WHG token or any other key, the permissions
  you gave, and your other workflows; the reviewer's name is in it only where the review records who
  decided." A box, ticked by default, puts the user's own file in (`left-out` in the manifest when
  unticked); a file the browser no longer keeps (cleared, or never kept) is listed as `not-kept`, said
  after saving, and chosen again where a step needs it, as after a reload. The files are read from the
  outputs folder (`outputs.js` `get()`) as streams, hashed as they go, and a file whose bytes are not the
  ones the record names is refused rather than saved under another's hash. The zip goes, a chunk at a
  time, into the file chosen in Chromium's save dialogue (`projectTarget()` in `src/page/methodos-host.js`, asked at the
  click), or is gathered and downloaded elsewhere (one copy, the compressed zip). Refused while a step
  runs, and refused in words over 4 GiB, a part or the whole (no ZIP64), or with a review over 64 MB.
- **What is never in it.** The WHG token, the CARTO key the build was given, and the values in the
  addresses of the basemaps pasted in Chora (`chora-basemaps`, where an `?api_key=` is kept): the page
  passes them as `secrets()` (`projectSecrets()` in `src/page/methodos-host.js`), and every part is searched for each
  (`secretSearch()`: the JSON parts as text before they are encoded, the files a chunk at a time with the
  last bytes of each chunk kept, so that one split across two is found); a part that holds one, the
  user's own file included, is refused ("parishes.csv holds your WHG token or another key, which a project
  never does, so the project was not saved") and what was written is aborted. Nor any other key, the permission grants, the file handles, and
  this browser's storage keys. The reviewer's name and ORCID are in it only as the review records them
  (a work file's `reviewer`, which a bulk accept or a lookup writes, as "Save the review" saves it); the
  name remembered in this browser (`plato-tools.reviewer`) is not. The manifest and the record name the
  user's files by name, size and SHA-256, as the record always has.
- **Open a project**: from the banner while no workflow is followed ("…, or open a project saved
  before"), or the tracker's "Open a project". It is untrusted input, like any file the user chooses:
  `readProject()` refuses, in words, a file that is not a zip, a zip whose first entry is not
  `manifest.json`, another format, a newer version ("saved by newer PLATO tools (PLATO tools 1.4.0), in
  version 2 …"), any key, role, path or entry it does not know, a part listed twice or missing, a part
  longer or shorter than its manifest says or whose SHA-256 differs, a record that `importRecord()`
  refuses, a review that `readWork()` refuses, a hand-back not for its workflow, and a file the record
  does not name, nor one whose manifest's `workflow` (its id, name, recipe, or the step it is at)
  disagrees with the record. Before any file is written, the sum of the file parts' sizes is checked
  against the room the browser reports (`navigator.storage.estimate()`, with a tenth and a megabyte to
  spare), or, with working data not kept (held in memory), against 512 MB, and refused in words. Each part
  is read a slice at a time, inflated, hashed and handed to its sink: the files are written straight into
  the outputs folder under their SHA-256 (`outputs.js` `writer()`: OPFS's writable, put in place only at
  `close()`, which comes only once the hash matches; in memory where working data is not kept), the JSON
  parts are read into memory, bounded (`LIMITS`: manifest 1 MB, record 4 MB, review 64 MB, hand-back 64
  KB). A refused project leaves nothing behind: the sink in flight is aborted, and every file part the
  manifest named that was not kept before is dropped (`fileParts` on the error). The new record is saved
  before the workflow it replaces is removed, so that a tab that dies between the two leaves two
  workflows, never none. A workflow already open is let go only once the user has said so ("… is open. Open
  … in its place? This workflow, and the files this browser keeps for it, are let go: save it as a
  project first to keep it.", with "Keep this workflow" focused), and only after the project has been
  read whole. It is then taken up by the version rule (`reconcile()`) at the step it had reached, exactly
  as after a reload (`takeUp()` in `src/methodos/take-up.js`, shared with the load): its file chosen again
  where the step takes one, and the review in the project opened again (`openReview`, after choosing the
  dataset it was made of). Nothing read from it runs or asks another site: the base address the workflow
  was begun under is written into Options only if Options has none, and said; a hand-back in a project
  saved before 13 October 2026, at Chora's step only, is named in the tracker, the file to be chosen in
  step 1 and the step said done by hand, and is never written to storage.
- **Size.** Nothing is held twice: the parts stream both ways (a part is read from its Blob a chunk at a
  time, deflated at level 6, or 1 over 16 MB; the reader awaits each sink's write before the next chunk).
  A project is about the size of the workflow's kept files (what the tracker's "Kept in this browser" line
  counts) plus the review open, deflated.
- **On the command line**, `plato-tools project info [--json] FILE` lists the manifest and reads every
  part through, checking its size and SHA-256, as the page does before opening it; 0 when it would open, 1
  when it is refused (with the page's words), 2 when the file cannot be read. There is no runner for
  workflows on the command line.
- **Tests.** `test/methodos-project.test.js`: the manifest round trip (every part back byte for byte,
  from a Blob and from bytes), restoring at the right step (with the control a step earlier), a changed
  byte, a cut part, a part longer than its declared size and a missing one refused with the part named
  (the same project untouched opening), the versions (a greater major refused; a greater minor opened
  with its note, its unknown keys and an optional unknown part ignored; the same keys at minor 0 refused,
  as is an unknown role not marked optional), `at` and `name` disagreeing with the record, the central
  directory (none, one disagreeing with a local header, an entry twice, stored entries read, a 3 GiB
  declared size, room asked before any sink), a workbook and a 300 KB file holding `PK\x03\x04` seven
  times as the user's own file, a sink failing mid-part leaving the outputs folder empty (beside the same
  project keeping its four files), unknown keys, roles, paths, entries and files refused, WHG's `.whgproj`
  and other non-projects refused, nothing secret in it (absent beside present; the token planted in the
  review and in a step's output refused, each beside its control; a secret split across two chunks
  found), a part over 4 GiB refused, a kept file changed refused, the user's own file left out and listed,
  and the command line's exit statuses. Seventeen deliberate breaks of the reader and writer were each
  caught by them (13 October 2026). In the browser, `project_checks` in `e2e/app_test.py`: Map your data
  saved mid-review, a fresh profile (a new context) holding nothing, a tampered copy refused there and
  leaving nothing, the project opened at the review with the same decisions, carried on to the decisions
  recorded, the question before replacing a workflow, and a workflow begun with a workbook (.xlsx) saved
  and opened in a fresh profile with the workbook chosen again, byte for byte. `PROJECT_SHOTS=<dir>` saves
  screenshots at 1440 × 900.

### Projects in WHG's Workbench

A workflow's project can be kept in the World Historical Gazetteer's Workbench, opened from there in
another browser, and shared read-only (plan #34, item A1; Stephen's decisions of 14 October 2026, D1 to D7;
WHG's API: "Workbench Projects API" in WHG's documentation). The site is static: WHG keeps the projects, with
the user's WHG token; nothing is sent until the user asks, and only under the `collaborate:whg` permission.

- **The client** (`src/engine/workbench.js`, pure: the fetch and the token are given, so the command line
  and the tests use it as the page does): `workbench({ fetch, token, base, userAgent })` with `list()`
  (`GET projects/?doc_type=plato`), `create()`, `get()`, `push()` (`PUT` with `base_version`), `remove()`,
  `share()`, `unshare()`, `shared(token)` (no `Authorization` at all), and, from Issue #38, `versions(id)`
  (`GET projects/<uuid>/versions/`: `[{ version, created, by }]` newest first, no snapshots; `by` is WHG's
  `saved_by.name`, else `username`, never anything else of the user; a bare array is read as well as
  `{ versions: [...] }`) and `version(id, n)` (with the snapshot; a pruned version, which WHG answers 404, is a
  `WorkbenchError` of kind `pruned`). A title holding U+0000 is refused before any request (`bad-title`, in
  words), by the client and, earlier, by `fit()`; WHG's own 400 `nul_character` is a `refused` in words. The token goes in the
  `Authorization: Bearer` header and nowhere else (never `?token=`, a title, an error or a log); with none,
  nothing is sent (`kind: 'token'`). Only a UUID is put into an address. Requests omit credentials and never
  follow a redirect. Every refusal is a `WorkbenchError` whose `kind` the page acts on and whose message
  says why in words (`WORDS`, `whyWords(e, action)`): 401 (the token field is opened), 403 `beta_required`
  (the account is not enrolled; there is no self-service enrolment, so WHG's development page is linked),
  403 `origin_not_allowed`, 403 without a code (a viewer saving, an editor deleting), 404 (deleted, or a
  share link withdrawn: said for what was being done, and the link here let go where a save or a share had one), 409 (WHG's version and snapshot), 413, 429 (`withPause()`
  waits as long as `Retry-After` says, once, the page counting down, then stops in words), and anything else
  "Not saved to WHG. Your work is kept in this browser." with the reason.
- **Gzip uploads: measured (Issue #38), not built.** WHG accepts `Content-Encoding: gzip` on POST and PUT, but
  the 2 MiB cap also applies to the decompressed body, so it raises no capacity, only lessens what is sent.
  Measured on this repository's own projects (the request body, base64 envelope, against its gzip): a 2.1 KB
  project 3,070 B to 2,266 B; a 5.9 KB one 8,194 B to 6,058 B; a 13.6 KB one 18,419 B to 13,492 B (about 26%
  saved each time; gzip of the body is about the size of the zip itself, since base64 only adds the 4/3). A
  zip of deflated text at 250 KB saved 37%; at the worst (incompressible, 1.5 MB) 25%. Real projects are a
  few KB, so the saving is a few KB; only one near the cap would save as much as 0.5 MiB. That does not repay
  a second request path that cannot be tried against WHG from here (a 415 or `bad_encoding` would have to be
  handled, and a browser needs `CompressionStream`). Revisit if projects of several hundred KB become usual.
- **The envelope** (`envelope()`, `unwrap()`; docs/project-file.md, "Stored in WHG"): the `.platoproj`
  itself, base64, with its size and SHA-256, because WHG stores snapshots as `jsonb` (keys reordered, white
  space dropped, `\u0000` refused). Whatever comes back is unwrapped, checked, and read by `readProject()`
  exactly as a file.
- **D1, the cap.** `fitProject()` writes the project, measures the request body as it will be sent, and,
  over 2 MiB, leaves files out, the user's own first, then the largest of the steps', never the record or
  the review, each marked `why: "too-large"` (format 1.1); a write plainly over is stopped early. The panel
  says which files will not go before saving (a dry run while the panel is open, once for each state of the
  workflow); still too large, it refuses and offers "Save the project".
- **The link** (`src/methodos/store.js` `setLink()`/`linkFor()`, D7): `{ projectId, version, sha256, shared,
  savedAt, base, title, state }` beside the workflow's record, in IndexedDB `plato-tools-methodos-links`,
  cleaned on the way in and out, let go with the record (and for the tab only when working data is not
  kept); never in a project file, and never a share token. `version` and `sha256` are the last pushed or
  pulled, so that a merge of decisions can be added later; `state` is a digest of the workflow and its review
  (`stateOf()` in `src/methodos/whg.js`), so that the panel can say "Not saved to WHG since …: the workflow
  has changed since". A copy made from a share link keeps only `{ origin: { workflowId, version, title } }`:
  WHG's answer to a share link names no project, and the link itself is a secret.
- **History and restore** (Issue #38; `whg.history()`, `whg.restore()`, `whg.savedBy()`; the "History"
  button of the part "In the World Historical Gazetteer", shown once the workflow is linked): lists the saves
  (who, when; WHG keeps the newest 25), each but the newest with "Restore this version". Restoring asks first
  in the page, then reads that version (checked whole by `unwrap()` before anything is pushed) and PUTs its
  snapshot with the newest version as `base_version`: a new version on top, never an overwrite, the versions
  between kept; a save made in between is the usual 409. The restored project is then opened here through
  `openOrAsk()` in the workflow's place (asked first), linked at the new version. A conflict on "Save to WHG"
  asks `savedBy()` who saved the newer version and says "saved by <name> on <date>"; if WHG does not say, the
  message goes on without (`WORDS.newer`). Not built (follow-up): the decision merge on a conflict (D2(c)) with
  the common base fetched through `version()`. Not built either: gzip uploads, which were measured (above).
- **The page** (`src/methodos/whg.js` for what is done, `src/methodos/whg-panel.js` for what is said; the tracker's
  folded "Save, open or share the project", its part "In the World Historical Gazetteer"): "Save to WHG", on
  click only and at a step boundary (D3), to the personal team (D4); a workflow with no link first looks in
  your list for a project holding it (same title, then each opened to compare its envelope's workflow id and
  `created`: at most five, since WHG's list carries nothing of the envelope, so each comparison fetches a whole
  snapshot of up to 2 MiB against the budget of 120 requests a minute) and offers "Save to it" or "Save as a new WHG project". A stale save is never saved over (D2):
  "Open the copy on WHG" (it may be your own from another browser; opened through the same question as any
  project, in place of the workflow open) or "Save mine as a new WHG project". "Open from WHG" (also the
  banner's "one kept in WHG") lists your projects (title, role, when saved, version), each opened through
  `openProject(blob, name, …)` as a file is, and, yours, deleted after a question asked in the page ("Keep
  it" focused; never a browser dialogue): WHG's own pages never show `plato` projects, so this list is the
  only place to see and delete them. "Share a read-only link" shows `<the page's own address>#whg-shared=<token>`
  (so that a preview build shares links to itself) with what anyone with it can read (the names, the
  decisions, the reviewer's name, any files in it; always the newest save); "Stop sharing" withdraws it, and
  sharing again mints a new token. The section has its own token field (`#whgp-token`, `src/lib/token-field.js`,
  as the lookup panel's), shown while no token is held or WHG refused it, and the "Needs permission" line.
- **A share link** (D6; `src/page/share-link.js`, `openShared()`): on load (or a `hashchange`), `#whg-shared=<token>` is
  read and removed from the address at once (`history.replaceState`). If `collaborate:whg` is not allowed in
  this load's policy, the page says what the link is and asks (the policy is written at load, so a reload may
  be needed: the token is held in `sessionStorage` `plato-tools.whg-shared` across it, and cleared once used,
  on "Not now", or as soon as the permission is set to Never). A read that fails for now (WHG not reached, or
  answering with an error) keeps the token in the tab's memory only and offers "Try again", saying that a reload
  would need the link pasted again, as it is no longer in the address. The project is read with no `Authorization`, refused unless its `doc_type` is `plato`,
  checked by `readProject()` without writing anything, and shown in the tracker read-only (`viewShared()`:
  every action hidden, its steps and where it is shown) with "Make my own copy", "Download .platoproj" and
  "Close". A copy is opened as a project is, given a new workflow id, and keeps its origin; opening the link
  again shows WHG's newest save, read-only, never a second copy. The share tokens seen in the tab are among
  the secrets a project file refuses (`projectSecrets()`).
- **The command line** (D5): `plato-tools project info [--json] <share link>` reads the shared project with
  no token and `User-Agent: plato-tools/<version> (+https://plato.pelagios.org/tools/)`, unwraps and checks
  it as a file, and says once that the link is now in the shell's history; it is the only command that asks
  WHG for anything. `PLATO_TOOLS_WORKBENCH` points it at another Workbench (https, or http on this computer),
  for the tests.
- **Tests.** `test/workbench-fake.js` is a fake of WHG that copies WHG's own code (`workbench/access.py`,
  `views.py`, `doctypes.py`: CORS for an allow-list only and never with credentials, the order Bearer, origin,
  budget, beta, then the body cap, the opaque 409, sharing, the HTML 404 off its paths, `jsonb`'s key order
  and its refusal of `\u0000`, now a 400 `nul_character`; since Issue #38 also the versions endpoints, a pruned
  version as a 404, and `Content-Encoding: gzip` with 400 `bad_encoding`, 415 `unsupported_encoding` and 413 on
  either size, which the page does not use), usable in-process (`fake.fetch`) and as a server (`node test/workbench-fake.js
  serve --port <n> --origin <origin>`, with a control API under `/__fake/`). `test/workbench.test.js` (the
  envelope through a key-reordering round trip, base64, the token only in the header and nothing sent without
  it, every refusal with its control, the pause, sharing with no `Authorization`, D1's order),
  `test/methodos-whg.test.js` (the link store, saving, a stale save, a 404, opening, matching, sharing; the
  share token in no store), `test/workbench-cli.test.js` (the command against the fake served). In the
  browser, `whg_checks` in `e2e/app_test.py` drives every path above against the fake served, through
  Playwright's routing (which answers CORS preflights itself and does not apply CORS to a fulfilled answer, so
  the answers' CORS headers are read at the route instead); `A1_SHOTS=<dir>` saves screenshots.
  `test/workbench-live.test.js` makes the round trip against the real WHG (create, read back, push, a stale
  push refused, share, the shared read with no token, a preflight from pelagios.org, unshare, delete), by hand
  only, with `WHG_TOKEN`; without it, it is skipped.

## Permissions

Nothing goes to another site unless the user allows it, in one panel for the whole toolbox: the
header's **Permissions** button, Chora's included. `src/lib/permissions.js` is the only way a tool asks
another site, and `src/lib/permissions-panel.js` the panel; its words are in
`src/lib/permission-words.js`.

- **A permission is (category, subject)**, categories by what the site learns: `basemap` (a provider
  of the `REGISTRY`, `openfreemap`, `osm`, `cawm`, `dare` or `carto`, each declaring every site it asks, or a pasted
  basemap's site), `iiif` (a historical map's host, or `commons`: Wikimedia Commons, on three sites), `allmaps` (the service), `gazetteer` (`whg`, or
  another service's site), `linked` (a host), `collaborate` (`whg`: WHG's Workbench, which keeps the
  projects saved to it, whole, and lets whoever has a share link read them; a service only, apart from
  `gazetteer:whg`, though both are on whgazetteer.org), `llm` (a language-model service: `anthropic`, which is
  `https://api.anthropic.com`, or another service's site, such as Ollama on `http://localhost:11434`; it learns
  every word of the text sent to it and which key sent it). Its state is Allowed, Never, or Not decided (nothing
  recorded, the default). Not decided, a feature shows one line, "Needs permission: <name> —
  Permissions…", which opens the panel at that entry, where it can also be allowed for this tab only;
  Never, the feature does without, and says nothing. Never beats allowing for the tab. Everything
  decided is remembered (`localStorage` `plato-tools.permissions`); a site, rather than a known
  service, is listed as "Added on <date>", in words that do not claim the user added it (a sibling
  site may have, or the carrying over of an old consent); Forget all forgets them. The module reads
  storage again only when its text has changed (MapLibre asks at every tile), and carries old consents
  over once per load, never on the way to a request. `remembered()` gives the panel a person's name,
  or a pasted basemap's host and whether its address may hold a key, never the address. Tabs keep in step through the storage event.
- **The API.** The pure core, `src/lib/permissions-core.js`, re-exported by the module: `CATEGORIES`,
  `REGISTRY`, `parse`, `originsFor`, `check(grants, cat, subj, tab)`, `allowedOrigins`, `policyFor`,
  `fromFlags`. The page's side: `state(cat, subj)` (`'allowed' | 'never' | 'undecided'`),
  `allowed(cat, subj)` (allowed and in this load's policy: may be asked now), `waitsForReload`,
  `set(cat, subj, state)`, `allowOnce`, `forget`, `forgetAll`, `list()` (never the token),
  `onChange(fn)`; `fetch(url, { cat, subj, …init })`, which asks only that permission's sites, never
  with credentials, never follows a redirect (`redirect: 'manual'`: an answer that is a redirect, to
  any site, is refused as `moved`, since the page cannot see where it points), and throws a
  `PermissionError` whose `kind` is `address`, `insecure` (a plain http site, other than localhost and
  127.0.0.1: IIIF addresses often are, and none can be allowed), `undecided`, `never`, `reload`,
  `unprotected`, `moved` or `network`, and whose message names the site, never the address (a key may
  be in it); every kind but `moved` (sent, and answered with a redirect or from another site) and
  `network` (sent, or tried, and failed beneath the module) means nothing was sent. What it does with
  an answer is the core's `checkAnswer(r, url, sites)`, so that a fetch in Node (the command line's,
  for `wikidata`) refuses exactly what the page does: a redirect, a browser's opaque one or Node's
  3xx, and an answer from another site. The gazetteer lookup must be given it as its `fetch` by every
  page caller (`createLookup` refuses a later caller with another);
  `transformRequest(() => [[cat, subj], …], { onBlocked })` for MapLibre; `needs(el, cat, subj)` for
  the one line (for an http site it says why, in words, offers nothing to allow, and returns
  `'insecure'`; it throws only for what is no site at all), or `needs(el, [[cat, subj], …])` for a feature that needs several sites at once (one
  line naming those still to allow; the panel opens at the first); `open({ focus: 'cat:subj' })`; `onBeforeReload(fn, { loses })`, `reloadLosses()` and `reload({ confirmed })` (a part of the page that
  cannot keep something across the reload says so in `loses()`, and the panel then asks first, with
  Cancel: the main page names the files chosen, a run in progress and the review decisions not yet
  saved; Chora, while it is shown, a line or area still being drawn, an address typed in the paste box and a save running); `mount({ state })`
  for the header button and the canary; `keepWorkingData()`; `persistChoice()` and `choosePersist(on)`; and
  `token`, the World Historical Gazetteer token's one keeper (`permissions.token`: `get`, `set`, `forget`,
  `onChange`, the API Krisis's own keeper had before it moved here, and `remember(on)`, `remembered()`:
  kept for the tab unless the user chooses to remember it; the panel says which, and that only
  regenerating the token in WHG revokes it, and offers Forget only while there is a token, forgetting
  the choice to remember it too, as the lookup panel's Forget does), and `llmKeys`, the keys of language-model
  services (below); there is no other.
- **Language-model services** (`llm`; plan #34 item 12, branch B2). The hosted adapters of Hermes's text
  engine (`src/engine/hermes/text/providers/`) route as `{ cat: 'llm', subj }`; before this category they
  were refused as no permission at all. Four things stand between a text and the service, and any one stops a send:
  - **The permission**, as for any site: `llm:anthropic` (api.anthropic.com only) or `llm:<site>` for another
    service (https, or http on this computer). The panel's words say what it learns (every word of the text, which key
    sent it) and that its terms are its own. From the next load, as always.
  - **The key** (`src/lib/llm-keys.js`, `permissions.llmKeys`): in this tab's memory only. It is in no
    `localStorage`, `sessionStorage`, IndexedDB, OPFS, cookie, file or address (a test reads the module's source for
    those words, and searches the stores for a key), so a reload or a closed tab forgets it; there is no "remember"
    choice, unlike the WHG token, because this key spends money. It is **bound to the site it was typed for**:
    `keyFor(subj, url)` gives it only for an address on that site, `boundTo(subj)` says where it may go, and
    `guardKey` (`ask.js`), beneath the permissions module's fetch, refuses a request that carries it (in the
    address, a header or the body) anywhere else, whatever built the request (`KeyError`, not retried). The panel lists
    what is held, never the key, with Forget; withdrawing the permission (Never, forgetting it) or "Forget all
    permissions" forgets its key too. `secrets()` gives the page's `projectSecrets()` every key held, so that a
    project file holding one is refused, and `redact()` is given it by the adapters.
  - **The user's agreement to the run** (`src/engine/hermes/text/consent.js`, pure): `assessRun` before anything
    is sent, `consentWords` (names the service, shows the estimate, the ceiling, and that the provider's terms apply
    to the text; never what the provider does with it, which is not known), `giveConsent` (a frozen record, only for
    a run that is not blocked), and `limitProvider`, the provider the engine is given: the same adapter, whose
    `extract` sends nothing without a consent for this service, site and model, nor once it is withdrawn, nor
    while `permitted()` (the permission still allowed, the key still held) says no.
  - **A hard ceiling on cost**, $2 a run unless the user changes it (`parseCeiling`). Before sending, a run whose
    worst case (the high end of the estimate) is over it is blocked, with words; while it runs, the sum
    spent is counted from the provider's own reported usage and no part is sent whose worst case would take the
    total over (`CeilingError`: what was found before is kept; raise the ceiling to go on). A ceiling is a promise about
    money, so it needs a price: a model the price table lacks, a table more than 90 days old, and any OpenAI-compatible
    service elsewhere (the table has none) block the run as `no-price`; a server on this computer is not charged and is
    not held to a ceiling. A run over 200 parts or $5 at worst still needs the second confirmation.
  `planSend({ service, permissions, model, chunks, ceilingUsd })` (`ask.js`) is what the page calls: it is given the
  permissions module (as an adapter is given the fetch), holds no key, and returns the readiness (`ready`: ok, or
  why: never, undecided, reload, no-key), the estimate, the assessment and the words to show; `confirm()` is the
  user's agreement and returns the provider for `runExtraction`, or throws a `ConsentError` whose `kind` says why. The
  page that shows these is the next branch's (B3); none exists yet, and `OPERATIONS['text.find']` stays unavailable.
  The command line's `--allow-host anthropic` (or a site, for the `llm` category) is the flag-as-consent as elsewhere.
- **The Content Security Policy.** The first script in each page's `<head>` is the pure core, its
  `export`s removed, and `src/lib/csp-head.js`, put there inline by `scripts/vite-csp.mjs` at the
  page's `<!-- plato:csp -->` (a page without the mark fails the build). It writes, from the grants,
  before the page asks for anything: `default-src 'self'; script-src 'self'; style-src 'self'
  'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: <sites>; connect-src 'self'
  blob: <sites>; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'`,
  where `<sites>` are the sites of the permissions allowed, each checked against a strict origin rule
  twice (https, or http only for localhost and 127.0.0.1; a port no higher than 65535), so nothing
  kept in storage can add a directive. Storage that cannot be read gives the policy
  of nothing allowed. The policy cannot be widened
  while the page runs: a permission allowed takes effect from the next load (the panel offers the
  reload, and Chora keeps what is open); one withdrawn is refused at once by `fetch` and
  `transformRequest`. No `'wasm-unsafe-eval'` is needed: SQLite's WebAssembly runs in the engine's
  worker, which is made from this site's address and so takes no policy from the page (it fetches
  only this site's files; any request to another site belongs on the page, through the module).
  MapLibre's worker is made from a `blob:`, and is under the policy. The engine's worker cannot be
  put under it as things stand: ajv compiles PLATO's JSON Schemas with `new Function`, which a
  policy without `'unsafe-eval'` refuses (measured: the page stops with "Error compiling schema"; with
  `'unsafe-eval'` added, checks and Chora run). `'unsafe-eval'` was considered and refused (1 October
  2026). The plan, as a follow-up: compile the validators at build time with ajv's standalone code,
  from the vendored schemas, and then start the worker from a `blob:` (with `'wasm-unsafe-eval'` for
  SQLite). Until then, every request to another site is made on the page's own thread, through the
  module, never in the engine's worker.
- **The canary** (`src/lib/csp.js`) proves two things at start, and only both count. First, that a
  policy is enforced at all in a worker made from a `blob:`: the worker fetches a `data:` address,
  which only a policy can refuse (`connect-src` does not list `data:`), and, as the control, a
  `blob:` of its own, which the policy allows. That proves enforcement, not what the policy allows:
  a policy widened to every site refuses `data:` too. So, second, `checkPolicy` reads the page's one
  Content Security Policy `<meta>` and requires its text to be exactly `policyFor()` of the sites
  published with it, each a plain site, with `connect-src` and `img-src` naming nothing else but
  `'self'`, `blob:` and (images only) `data:`. Unless both hold, the module asks no other site at all
  (`unprotected`), whatever is allowed, the panel says so in a plain line, and Chora stays on Natural
  Earth and says why. What it cannot see: a policy sent by a server header (GitHub Pages sends none).
  The canary used to wait for a `securitypolicyviolation` event, which WebKit never raises, so Safari
  had no other site at all. `node scripts/canary-engines.mjs` (opt-in: set `PLAYWRIGHT_MODULE` to an
  install of Playwright, which is not a dependency; an engine without its browser is skipped, said
  so) runs the real module in Chromium, Firefox and WebKit under the policy written, none, one that
  lists `data:` and one widened to `*`, with the `<meta>` as served and as written by a script: on 1
  October 2026 (Playwright 1.62: Chromium 151, Firefox 153, WebKit 26.5) each gave the expected answer.
  The browser reports the canary's refused `data:` request in the console ("Connecting to
  'data:text/plain,canary' violates … connect-src"), which no page can silence, so the page then says,
  once per load (`announceCanary`), that this was its test and was blocked as it should be, or warns
  that the page is not protected, with the panel's reason. Playwright evaluates a bare expression with
  `eval()`, which the policy forbids: the browser checks give it functions.
- **The shared origin, plainly.** The tools are served on `plato.pelagios.org` (under `tools/`, since November 2026; on `pelagios.org`, shared
  with every other Pelagios site, before), which they share with PLATO's own published pages: its guide, its
  specification, WebVOWL. Everything the tools keep in this browser, permissions, choices, a pasted basemap's address
  and key, the WHG token if remembered, a reviewer's name, the working data (Chora's drafts, its
  last output, the historical maps it keeps in `chora-overlays/` and their notes in sessionStorage),
  can be read and changed by any page of `plato.pelagios.org`, on that computer only. A
  page there could forge a grant; the panel lists whatever is kept, so a forged grant is seen and can
  be withdrawn, and the policy admits only plain sites. The panel says this in words. Moving the
  tools to an origin of their own was considered and not done (2026-10-01); the audit of that day
  proposes it again. Until then, **nothing read from storage is trusted to act on its own**: a pasted
  basemap is used only after a click in this load (above, Chora), and is rebuilt from its address alone
  when read (`pasted()`: its kind, its name and its group come from the address, never from fields a
  sibling could write, such as `local` or `provider`; a click chooses the basemap as it was listed, at
  that address, not whatever storage holds by then, `sameBasemap`); a remembered
  contributor's or reviewer's ORCID is checked again on load (`orcidUri`, `checkReviewer`) and dropped,
  and the cleaned value written back, if it is not one; a historical map's shown state (its note or
  its record) is read only if Show is a boolean and the opacity a number from 0 to 1, and a map kept
  is admitted afresh, permissions and all, on every load; what Chora keeps across a reload for a
  permission is usable for two minutes, and taken once. That exposure, plainly: the kept file (above,
  "Chora, the map"), the user's latest choice in step 1, stays in this origin's OPFS, where any
  page of `plato.pelagios.org` open on that computer could read it, for as long as it is kept, with no time
  limit: until the user forgets it, clears it, chooses another, or turns working data off; with working
  data off it is not kept at all. A workflow's own files (its user's file included) stay in OPFS,
  readable the same way, for the workflow's lifetime. The panel says both. Files are chosen from
  storage without a click in two places: a workflow's kept file chosen again (Stephen, 12 October 2026),
  and the files Chora kept across a reload for a permission; each only reads the file in this browser
  (nothing is sent), and the page names what it chose. On a new visit or a reload the kept file is only
  offered.
- **The frame and the referrer.** The head script also guards against framing: framed by another
  origin (the top window's address cannot be read), the page hides everything it has behind one line,
  "PLATO tools cannot be used inside another site's page", and publishes `__platoCsp.framed`. Framed
  by this site's own origin, any page of `plato.pelagios.org`, it cannot tell, and does not try: script
  cannot stop same-origin framing, and only a `frame-ancestors` header or an origin of the tools' own
  could. Each page's `<meta name="referrer">` is `strict-origin-when-cross-origin`: another site, on a
  link followed or a tile asked, is sent this site's origin at most, never the page's address. Not
  `no-referrer`: OpenStreetMap's tile usage policy requires a Referer on requests to
  `tile.openstreetmap.org` ("Do not set a restrictive Referrer-Policy that prevents the Referer header
  being sent", read 1 October 2026), and CARTO's key is scoped by it. Links written from the data (a
  source's address, an ORCID) carry `rel="noopener noreferrer"`, so they send nothing, and the panel
  says that following one is a visit the user makes, outside the permissions.
- **Working data.** "Keep my working data between visits" (on by default,
  `plato-tools.keep-working-data` is `no` when off): off, Chora clears its drawings not saved, its
  last output and the historical maps it keeps (`chora-overlays/`, and their notes in sessionStorage) at the next load (not at a reload for a permission), and the output once saved to disk.
  The dataset's working copy, in Chora's SQLite pool, is cleared at every start anyway (`clearOnInit`).
  Off, Methodos keeps a workflow, its files and the user's own file for the tab only (above), and the
  page keeps no file of the user's (the kept file) and offers none. Turned off, what was kept for these
  goes at once, Chora shown or not. The panel lists the kept file
  under "Your working data" (`#perm-kept-file`), with "Forget it".
- **Persistent storage.** "Keep large datasets' working files (ask the browser for persistent
  storage)" calls `navigator.storage.persist()` once, when the user ticks it, never on load (Firefox
  asks the user, which is why Chora no longer calls it itself), and remembers the browser's answer
  (`plato-tools.persist`: `{granted, at}`), which the panel shows. Unticking forgets the choice; the
  browser's answer can be undone only by clearing the site's data in the browser, which the panel says.
- **Redirects.** `permissions.fetch` never follows one (`redirect: 'manual'`), and a browser cannot
  read a redirect's `Location` (the answer is opaque), so it cannot tell where it pointed. Every
  redirect is refused, as `moved`, in words naming the site. What e2 found in real IIIF and Allmaps
  data is that the redirects that matter are mended by the caller before asking: an `http:` address
  asked as `https:`, an image service's `{id}` given its `/info.json`, and Allmaps' annotation found by
  the hash of the image's address rather than through its redirect. A redirect to another host (an
  ARK resolver, say) is refused with words, never followed: allowing the resolver's site would not
  say where it sends the user next.
  Measured on 1 October 2026, with 37 curl requests, without `-L`,
  sending `Origin: https://pelagios.org`:

  | Case | Request | Status | From → to | Same origin? |
  |---|---|---|---|---|
  | Digital Commonwealth ARK manifest | `https://ark.digitalcommonwealth.org/ark:/50959/ks65px29g/manifest` | 302, then 301 | → `digitalcommonwealth.org/search/commonwealth:ks65px29g/manifest` → `www.digitalcommonwealth.org/…` | No: 2 hops, 3 hosts |
  | n2t resolver | `https://n2t.net/ark:/50959/ks65px29g` | 302 | → `https://arks.org/ark:/…` | No |
  | http manifest or info.json | Rumsey, DC, LoC, Gallica, Stanford, Bodleian over http | 301 or 302 | → https, same host and path | Scheme only |
  | Image id without /info.json | Rumsey (relative Location), DC (303), LoC (scheme-relative `//tile.loc.gov/…`) | 302 or 303 | → `{id}/info.json` | Yes |
  | Image id with a trailing slash | DC | 301 | → without the slash | Yes |
  | Allmaps `?url=<image id or info.json>` | `annotations.allmaps.org/?url=…` | 301 | → `/images/<id>` (404 when there is no georeference); pasted, it is asked there instead | Yes |
  | Canonical https manifest, info.json or tile | every server tested | 200 | — | — |

  The decision (c2, 1 October 2026): `permissions.fetch` stays strict and refuses every redirect.
  Callers avoid the same-origin cases: upgrade to https, use `{id}/info.json` without a trailing
  slash, and compute the Allmaps `/images/<hash>` themselves (Chora's `remote.js`). Cross-host
  forwarding (ARKs) is refused with words that ask the user to open the address in a new tab and paste
  the address it ends at. A test shows the module never reads a `Location`, so a relative or
  scheme-relative one needs no resolving. Following redirects whose final address stays within the
  same permission's sites (option b) could be reconsidered with this table to hand.
- **Chora's old consents** (`chora-basemap-consent`, a list of sites) are carried over by the head
  script at load, by the module at its first read, and by the module again when another tab writes
  the old key (the storage event): a provider all of whose sites are listed becomes
  `basemap:<provider>`, every other site `basemap:<site>`, and the old key goes.
- **The command line has no settings: the flag is the consent.** A command that asks another site
  takes `--gazetteer` (`whg` or a service's address) and repeatable `--allow-host`, makes grants for
  that run with `fromFlags({ gazetteer, allowHost, hostCategory })`, and asks `check()` before each
  request; tokens come from the environment, never from a file the tools write. A value of
  `--allow-host` that names a known service (`allmaps`) grants that service; a site grants it only for
  the category of what the command fetches (`hostCategory`, `iiif` for a georeference's maps), and is
  refused when the command gives none. **Changed on 1 October 2026:** a site given to `--allow-host`
  used to be granted for `iiif` and `linked` both. No command asked another site then, so nothing that
  ran changed; a command written against the old rule must say its `hostCategory`, as `wikidata` does
  (`gazetteer`).
- **Adopting it.** Chora's basemaps and historical maps (`iiif`, `allmaps`) use it, as do Krisis's
  gazetteer lookup (`allowed('gazetteer', 'whg')` before sending; `token` for the token: "Gazetteer
  lookup", above), the Wikidata search (`gazetteer:wikidata`), WHG's Workbench (`collaborate:whg`) and
  the language-model services (`llm`); Hermes's linked sites (`linked`, per host) when it fetches.

## Limits

- **Private windows.** Every run writes its working files to the browser's private file storage
  (`navigator.storage.getDirectory()`, in `src/engine/worker.js`), and so does Chora. **Firefox refuses
  it in a private window** ("Security error when calling GetDirectory"), so nothing runs there, whatever
  the file's size: no check, no conversion, no map. The page asks for the storage once as it loads
  (`storageProbe()` in `src/page/storage.js`; `window.__plato.storage` is `ok` or `refused`), and when it is
  refused, or not there at all, says so above step 1 (`#storage-warning`: "This browser window does not
  let the page keep working files, so the tools cannot run here: use an ordinary window, not a private
  one", `NO_STORAGE` in `src/engine/words.js`) and leaves the run buttons off; a run that meets the
  refusal anyway, and Chora, say the same words (`storageRefused()`), never the browser's. Measured in
  Firefox 148 (November 2026; the browser checks open a real private window). A private window that
  does allow the storage keeps it in memory and allows very little, so large files fail there (as this
  paragraph said before; not measured again): the page warns, in the same place, when the allowance
  looks too small for the file chosen (`storageCheck()`). Playwright's WebKit on Linux has file
  storage in a persistent profile, sync access handles included, and none in a context without one: it
  refuses with "The operation failed for an unknown transient reason", words it also has for passing
  faults, so Chora goes by what the page's own probe found (`window.__plato.storage`), not by them.
  Safari itself is not measured.
- **A press on a button as a field is left.** A field left by pressing a button tells its `change`
  between the press and the release. If what is drawn then writes the button's words with `textContent`
  (even the same words), WebKit loses the click, since the text node pressed is gone; every
  browser loses it when the button is replaced, and Chromium when it is disabled at the release. So (`src/lib/press.js`): a
  button that is drawn again has its words written with `label(button, words)`, which keeps the text
  node, never with `textContent` (`test/press.test.js` looks for it); and what a field's `change` draws
  goes through `whenReleased(fn)`, which waits for the release of a button held down. What the change
  MEANS (the token, the name) is taken at once, so the press acts on it.
- **A dropped connection.** The engine's own files (SQLite's WebAssembly, asked for at the first run)
  not arriving is said as that, "check the connection and press the button again" (`NOT_DOWNLOADED`,
  `downloadFailed()`), and the button pressed again runs. Natural Earth's style or data not arriving is
  said in the basemap's panel under the map, opened, with "Try again" (`localFailed()` in
  `src/chora/basemap-chooser.js`). Chora's module not arriving asks for a reload, which comes back to the map; while
  it is on its way the map's box says "Loading the map…". An engine whose script itself did not arrive
  is not covered: by the code it is said as "The engine stopped", and nothing starts it again but a
  reload (read, not measured).
- **Tracing with assistance** (`src/engine/chora/ink/`; measured on the synthetic maps of
  `test/chora-ink-lines.test.js`, 2026-10-01, in working pixels):
  - **A line 3 px wide running near 45° thins short**: the 3×3 median leaves it two pixels wide on the
    diagonal, which Zhang–Suen erases. So a plain curve's end there is carried on straight from where
    the skeleton stops (7 px short of the ink at radius 30, 13.5 at radius 90) while the arc curves
    away: up to 4.8 px short at radius 30 and 3.9 at radius 90 (2.2 and 2.3 at 104a9f9); within 2.2 px
    at 6 px wide. The arc test holds the ends to 5 px, a limit, not a target. Drawn bends (a straight
    leg turning by 20° or 45°, 1.5 to 5 widths from the end) are placed to 2.5 px. And a short stroke
    (2 to 5 widths long) 3 px wide at about 50° thins to four pixels, so its width at the click is
    over-read (13.18 for 3), the thickness band takes every skeleton pixel but the seed's, and it is
    traced as one point (a `test.todo` there, run and reported as to do while it fails).
  - **A flat end narrower than 6 px on a slant** is placed as a round one, half a width short of where
    the ink stops: the pixels do not tell the two apart there (`FLAT_END` in `ink/index.js`).
  - **A line ending on a bar twice as wide** can run on along it: the thickness band cuts the bar's
    widest pixels out of the skeleton, and the stem's chain runs round into one half of the bar with
    no junction to stop at. On a bar as wide, the line stops at it, within 1.3 px of its near edge.
- **A workbook** (.xlsx, .ods) is read whole, one sheet at a time, since SheetJS cannot stream one; a
  workbook over 50 MB is warned of, as tables or as a table of places. Only one sheet of a workbook
  of one's own is read per run; a hidden sheet of an ODS workbook is not known as hidden. CSV files, and a zip of them, stream at any size, as the JSON,
  JSON Lines, LPF and RDF routes do.
- **Matching two datasets is measured to 50,000 places each** (about 65 s, under 500 MB, on 14 October
  2026; "Match two datasets", above): nothing larger is refused, and nothing larger is measured.
- **Tracing a map into a new dataset is measured to 5,000 features** (14 October 2026; "Tracing a map into a
  new dataset", above): at 5,000, opened and shown in 0.35 s, 245 ms to write the drawings kept after each
  change, the save 2.6 s; the target, 2,000, opened in about two-thirds of that time, and written and saved in about half. Nothing larger is refused, and nothing larger
  is measured.
- **A document's header comes first.** `dataSets` or `relationTypes` written after the records are
  reported, not read.
- **Web annotations** give attestations about places the file does not describe, so each place is
  labelled with its address, with a warning. A region on a georeferenced map is carried as a
  point, never as its outline.
- **Revising a new version against its release** (Mneme, "Releasing a new version") is measured on
  DEEP's export (`e2e/revise_scale.mjs`, 18 October 2026): 1,414,328 attestations about 539,372
  places, one in a hundred deleted, changed and added, took 17 minutes on the command line (22 to 25
  in two earlier runs of the same code under more load) and 2.0 GB of memory at peak (the revised
  dataset, 1.16 GB as text, held in memory for the checks), and found exactly the edits planted:
  14,144 retracted, 14,143 replaced and 14,143 added, nothing paired (the export carries addresses,
  so the pairing of the tables case does not apply), the version check of the output clean. Nothing
  larger is refused, and nothing larger is measured.
  The revised dataset is held in memory as Blob parts until the checks have read it back, as a
  review's finishing holds its output (below), on top of what the reading and the checks need.
- **Finishing a review with the dataset output holds the dataset written in memory** until the
  version check has read it back (the engine's hosts have no way to read an output again): as Blob
  parts, so about the size of the file in UTF-8, on top of what the conversion and the check need. A
  very large dataset may need the attestations-only output instead.
- **A long SQLite step cannot be interrupted** from the command line: Ctrl-C takes effect when it
  ends. Nor by a stop between records (`options.signal`), which comes when it ends; the page's Cancel,
  which ends the worker, stops at once.
- **Memory that grows with the addresses checked.** `RecordCheck` (`src/engine/impossible.js`)
  remembers the address of every place and attestation, to find one given to two things, as a 96-bit
  hash in a typed array (`src/lib/seen.js`): 24 to 48 bytes each, 403 MB at its limit of 16.7 million,
  past which the report says that the rest were not checked for repeats. `plato-tools
  check` of DEEP (539,372 places, 1,414,328 attestations) takes 46 s and 331 MB at its peak, against
  43 s and 266 MB without these checks (one run each, December 2026). `e2e/check_scale.mjs EXPORT
  --work-dir DIR` measures it again, and plants repeats to see that exactly those are found.
- **Memory that grows with the named things written.** Streaming keeps memory flat in the number
  of records, except for two sets that grow, linearly, with the distinct addresses written: with
  typing (the default for N-Triples; `--no-typing` leaves it out), `Json2Rdf` keeps each named node
  it has typed (`typedNamed`, one set of addresses per class), so that none is typed twice; the LPF
  writers keep each place written (`placed`), to report an identity match whose place is not in the
  file. On data rich in addresses they dominate: the audit of 30 September 2026 measured 358 MB
  converting 300,000 places whose attestations all have minted addresses to N-Triples with typing,
  against 221 MB without.
- **`datacube` holds the cube's graph in memory** (`graphOfFile` in `src/lib/datacube.js`): the
  file streams in, but every statement is kept until the checks have run, so a cube export larger
  than memory cannot be checked. The page's *Check the Data Cube* holds it too, in the tab, and from a
  dataset also holds the cube it makes; the size it can check there is unmeasured.
- **A match review keeps the places of both datasets in memory**: their names and points, not their
  attestations, but a gazetteer of millions of places needs a machine with room for them.
- **Matching finds names alike in their letters, not translations or short respellings**: Köln and
  Cologne, or Wum and Wem, are not suggested (see Match review for the limits of three-letter words).
  A pair that shares little but its first three letters (Bruxelles and Brussels) is compared only
  when blocking finds it at all, through a trigram that is not common in the other dataset; in a large
  gazetteer, where "bru" is common, it may not be. **Qualifiers are lists, one per language** (see
  Match review), and only English, Welsh and Latin is on by default and measured: a pair that differs
  by a word not on a list chosen (Great Marlow and Marlow, a manorial name, Wootton Bassett and
  Wootton) is not found, nor one whose cores are spelt differently (Chipping Ongaar and Ongar), and a
  qualifier pair is suggested at 0.88 whether or not it is the same place.
  The default threshold stays 0.85: in the DEEP trial 0.80 added noise and found nothing more, and 0.90
  lost real pairs that differ in a suffix or are in two languages.
- **RDF output is N-Triples only**, and Linked Places Format v2 is refused until it is specified.

## Testing

```bash
npm test                                  # the engine and the command line, in Node (the heaviest tests on a sample)
PLATO_FULL_TESTS=1 npm test               # the same, those tests in full (every night on GitHub)
pip install -r e2e/requirements.txt       # once, in a .venv: Playwright and what the browser checks read pictures with
python3 e2e/app_test.py                   # the page itself, in Playwright's bundled Chromium
python3 e2e/app_test.py --sections=whg,scope   # those sections alone (python3 e2e/sections.py --list)
python3 e2e/app_test.py --url=https://plato.pelagios.org/tools/   # the deployed page, once it is made from the commit checked out here
python3 e2e/app_test.py --prove-it-fails  # every check pointed at a page with no tools: all must fail
python3 e2e/walkthrough.py                # Map your data walked through, recorded: a video and screenshots (below)
python3 e2e/walkthrough.py --headed --slow   # the same in a window, paced for showing it live
python3 e2e/review_autosave_scale.py      # keeping a review's progress, timed in the browser at 1,000 to 50,000 decisions
python3 e2e/ink_budget.py                 # the budget of tracing with assistance, timed in the page
node e2e/ink_memory.mjs                   # the tracing worker's memory, for its budget
node scripts/install-test.mjs             # install the packed tools as npx does, and run the command
node e2e/compare_scale.mjs deep-plato.jsonl.gz --work-dir DIR   # the version check at full scale
node e2e/revise_scale.mjs deep-plato.jsonl.gz --work-dir DIR    # Mneme's revision at full scale (through heavy.sh)
python3 e2e/scale_test.py --input deep-plato.nt.gz --target plato-jsonl --out out.jsonl
PERSEUS_P4_FILE=/path/to/text.xml node scripts/check-perseus-p4.mjs   # TEI P4 against a real Perseus file (opt-in)
```

**The full gates run on GitHub, not here.** Every branch pushed (any but `main`) runs
`.github/workflows/gates.yml`: its jobs side by side, each with PLATO checked out at the pinned
commit: **unit**, **e2e** and **prove-it-fails** (each in several jobs, numbered), **same-checks**,
and last **gates**, which passes only if all the others did and is the one name to ask of a commit.
They also run every night on `main` (03:17 UTC), and by hand with `gh workflow run Gates --ref <branch>`; both
of those run everything. What a push may leave out is decided by the job **plan** (`scripts/ci.mjs`), which leaves
a thing out only when it is certain, and says why in the run's summary (`test/ci.test.js` holds each rule):

- **Only Markdown changed since `main`**, `README.md` and `public/` apart (a browser check gives the page the one,
  and the other is served): the browser jobs and same-checks are skipped, and **gates** passes
  without them. It does so only when plan succeeded, said that they were not needed, and they were skipped; a job
  skipped for any other reason fails it, as one that failed does. The unit tests always run (they read the README).
- **The heaviest unit tests** (`FULL_SET` in `test/full-set.js`: 200,000 rows through the engine, and a null in every
  position of every example) run on a sample: 10,000 rows, and one position of each kind. In full they run
  every night, in a run started by hand, and with `PLATO_FULL_TESTS=1`. They cannot go unrun unnoticed: each says in
  the log what it ran, and a run of the full set fails if one did not say "in full"; and when the last run of it on
  `main` (nightly or by hand) did not succeed, or is over seven days old (GitHub stops the schedule of a quiet
  repository), or GitHub cannot say, every push runs them in full itself. So does a deploy that no Gates run vouches for. A new one calls `amount()` and is added to `FULL_SET`.

- **The sections**: `e2e/app_test.py` is run in sections, each in a browser profile of its own, and
  `e2e/sections.py` is the one list of them, with about how long each takes. The job **plan** shares
  them out among the browser jobs from that list (`--plan=e2e:7,prove-it-fails:4` in `gates.yml`: more
  jobs are asked for there), so no list of a job's checks is kept by hand. **A new section** (a function
  `(pw, url, tmp)` that makes its own profile) is one line in `SECTIONS`; a new check in a section needs
  nothing. Chora's are three (`chora`, opening and reading; `chora-draw`, drawing and saving;
  `chora-permissions`), over one profile's making (`chora_profile()`). The main page is one section and cannot be divided: its checks share a page, and one of
  them is that nothing before it asked another site. A section that raises is one failed check, and
  the next still runs. Here: `python3 e2e/app_test.py --sections=whg,scope`, and `--list` of
  `sections.py` for the names. How long each took is in every job's log (`section …`): put a figure
  right when the jobs grow uneven.
- **What keeps a check from being dropped unseen**: functions of checks that no section reaches fail
  `test/e2e-sections.test.js` (and the job **plan**); the rest is **same-checks**, below.
- **unit**: `npm test`, `scripts/install-test.mjs` (the tools installed as npx installs them, and
  the command run) and `npm run build`. It installs `librsvg2-bin`, `fonts-dejavu-core` and
  `fonts-noto-core` first (`scripts/ci-rsvg.sh`: each attempt has a limit, and a second leaves out the mirror
  the first used, which once took 18 minutes over 50 MB), for the test that draws a map as Commons does (`test/chora-export-rsvg.test.js`),
  which fails without them; locally, `sudo apt-get install librsvg2-bin fonts-dejavu-core fonts-noto-core`.
- **The browser jobs' machine** is Playwright's own container image, with its browsers, their libraries and fonts in it:
  nothing is installed by apt. Its tag is the version pinned in `e2e/requirements.txt`, read by plan, so a
  new version there (Dependabot's, say) brings its own image.
- **e2e**: `python e2e/app_test.py` against the build, in Playwright's Chromium. Its `RESULT:` line
  is in the run's summary, with every failing check named.
- **No request to WHG goes unanswered by a stub**: every browser context the checks make has a route
  (`guard_whg()` in `e2e/app_test.py`) that stops a request to `whgazetteer.org` no stub of the check's
  own answers, and fails the section it was made in, naming it. Every run first asks that guard to stop
  one request and to let a stubbed one be, and does not start if it does not (`guards_whg()`).
- **WebKit**: the section `webkit` runs a few checks in Playwright's WebKit, of what it does unlike the
  other engines; the rest is checked in Chromium (and some in Firefox) alone, so that the gates stay quick.
- **prove-it-fails**: `python e2e/app_test.py --prove-it-fails`, green only when every check fails
  against a page with no tools on it (the harness can fail); a check that passed there is named in
  the summary. Every check runs, as in **e2e**, but a wait on that page ends after a second
  (`FAST` in `e2e/app_test.py`) where it used to run its full timeout: the page has no script, so
  what a check waits for there is true at once or never. Only waits on that page are cut short
  (`toolless()`), not on a page other than the one with no tools (about:blank, a framing page, the
  real page that a few checks open in this mode), and never a navigation or a fixed pause. Nor once
  the harness may have put into it something that acts later: a script tag or new content
  (`add_script_tag`, `set_content`) or an `evaluate()` naming a timer, a promise or an async
  function (until the next navigation), or an init script naming one (for good, on the page or its
  whole context, as init scripts run again on every navigation). A check that passes there fails the
  job as before, with one limit: the test for "acts later" reads the script's text, so a script that
  changes the page later without naming a timer, a promise or `async`, and a check that passes only
  more than a second after that change, would be missed here and caught by `PROVE_FULL_WAITS=1`,
  which waits in full everywhere (some 85 minutes on GitHub). Planted vacuous checks of each kind (a
  wait on what the page has, an absence after a wait that timed out, a state set 3 s later by a
  script tag, by `evaluate()`, by an init script) were each caught, October 2026. The run's last
  lines give the number of checks and of waits cut short, and a run that cut none short fails (the
  shortener no longer recognises the page; of a run in parts, same-checks asks it of them all). Most of
  the time left is the pages whose init scripts define an
  async function (the stand-ins for `navigator.storage`, which Chora's context has), waited on in
  full by the rule above.
- **A pause in the browser checks** is `time.sleep()`, which in `e2e/app_test.py` is not the module's: Playwright's
  synchronous API delivers events (a download, a request, a routed request) only while it is called, so over a plain
  sleep a list a listener fills cannot grow, a wait for it is in vain and an absence read from it cannot fail. The
  file's own (`pause()`) lets Playwright go on working, and every run first checks that it does
  (`delivers_events()`), or stops. In another script, give it the Playwright (`A.deliver_through(pw)`).
- **same-checks**: `e2e/sections.py --join` over what each browser job recorded (`--record=`): every
  section listed was run to its end once in each mode; every `check()` and `attempt()` in the source
  was reached in each mode (by its line); the names of the checks run in **e2e** and in
  **prove-it-fails** are the same list (a check run twice counts twice); there are at least
  `CHECKS_AT_LEAST` of them; and the walkthrough was run in each. Each thing left out is said by name.
- **The walkthrough** (below) runs in one browser job of each mode after the checks, with no pauses, as a step
  of its own: in **e2e** every one of its steps must hold, and in **prove-it-fails** every one must
  fail. Its `RESULT:` or `PROVE-IT-FAILS:` line is in the summary, and its screenshots are kept with
  the logs when the job fails.

```bash
git push -u origin my-branch
gh run list --branch my-branch --workflow Gates -L 1   # the run's id
gh run watch <id> --interval 300 --exit-status          # exits non-zero if any job failed; poll no faster
```

A branch lands on `main` when its Gates run is green: the hour-long browser runs on this desktop are
no longer needed for landing. A new push to the branch cancels its run in progress. A job that
fails uploads its log as an artifact (`gh run download <id>`), and every browser job the details of its
failures in full (`ran-<mode>-<n>`; the log cuts each short). The run is given no secrets: what
needs a token (`WHG_TOKEN`) is skipped, as it is locally without one. Keep quick, targeted checks
local while working (`node --test test/x.test.js`, `npm test`), and push for the full gates.

`npm test` reads PLATO's examples from a checkout of PLATO beside this one, or wherever
`PLATO_REPO` says; it should be at the pinned commit, as it is in CI. The tests check that:

- JSON to RDF gives exactly the graph `jsonld.js` gives, and JSON to RDF to JSON loses nothing, on
  every PLATO example;
- the table validator agrees with the reference CSV on the Web implementation (rdf-tabular), on
  good and broken tables;
- every key the JSON Schema allows is carried or reported by every writer;
- no writer states what a source denies, a withdrawn claim as current, or a computed value as
  evidence;
- Recogito's exports become the attestations designed for them;
- the version check finds each kind of deletion and change, each made by one edit to a version
  that passes;
- the match review suggests near namesakes and not far ones, refuses a tampered work file, and
  writes attestations the checker passes;
- the command line gives what the engine gives, with the right exit status;
- nothing is asked of another site without its permission, Never beats allowing for the tab, a forged
  or injected grant cannot reach the policy, and the token is in no list and no error;
- tracing with assistance proposes known shapes from synthetic maps drawn in code (`test/ink-synth.js`,
  seeded; non-square windows, off-centre asymmetric shapes, a 1001 × 701 image tiled at an odd size):
  outlines and centrelines within a pixel, the half-pixel conventions, faint ink on a vignette (where one
  threshold fails), specks and JPEG blocks, gaps, colours, the seam between tiles; and its tiles are
  asked only through the permissions, and let go once a site's permission is withdrawn.

The browser checks run the page under its Content Security Policy, and check that with nothing
allowed it asks no other site, Chora open or not; that a permission allowed in the panel, from its "Needs
permission" line, is used after the reload and refused at once when withdrawn; that a page served
without its policy is found unprotected by the canary and asks nothing; and that turning off "Keep
my working data" clears Chora's drawings, and the historical maps it keeps, at the next load; that a
pasted basemap written into storage as allowed and chosen is not used, and its site asked nothing,
until a click; that a page framed by another origin hides itself; that a link carries the origin at
most, and a data link nothing; and that a planted ORCID is dropped on load. `page_shell_checks` open a
real Firefox private window (the refusal of the file storage is the browser's own, with an ordinary
Firefox window beside it that runs), stop SQLite's WebAssembly and Natural Earth's files on their way,
hold Chora's module back to read what its box says meanwhile, and follow two workflows to a lookup step
and through Agora's parts without choosing "What to prepare" by hand.

Chora's historical maps are checked against a real second origin: `e2e/iiif_fixture_server.py`
serves `test/fixtures/chora-iiif/` on three free ports, A (the image server allowed), B (never to
be asked) and C (which sends no CORS header), and logs every request it receives. It serves `ink.png`,
a synthetic map for tracing with assistance, as IIIF tiles cut and scaled with Pillow (JPEG, PNG, and
with its full-resolution tiles refused, 403). That log is the census: Playwright's request events
also list requests the browser stopped. Allmaps' annotation server is answered by `page.route`.
The checks include nothing asked of A before its permission is allowed in the panel, and the map
pasted then added after the one reload, also when a map kept waits on A too (both come back); a tile answered with a redirect to B, in the built page's
tile workers (B must get nothing in the whole run, and is not in `window.__platoCsp.origins`,
while the honest map on A draws); an `info.json` naming B; an address on A forwarding to B; Allmaps
asked nothing until its permission is allowed from "Look for a georeference", then at `/images/<id>`
only; the renderer's own transformation of 25 pixels against `src/engine/georef/`'s, to 1e-7 m, at
order 1 and 2, with the renderer's order-1 transformation of the order-2 map as the control; a
permission withdrawn, and set to Never; maps refused on a page without its policy; and tracing with
assistance: a line and an area proposed, carried on, accepted, saved and cited, a slider asking
nothing more, a permission withdrawn letting go of the tiles read, Snap to ink, and a server without
CORS or refusing the pixels (403).

A check that finds nothing is worth something only if it could have found something: each test of
an absence has a presence beside it, or a control that finds the same thing when it is there.

### Map your data: how it flows

A recipe marked `plain` ("Map your data" alone) is followed as one thing to do at a time. What is
decided and said is in `src/engine/plain-flow.js`, pure and tested by `test/plain-flow.test.js`; what is
done with it is in `src/methodos/` (`carry-on.js` first) and `src/page/`, each place asking `plainWf()` or `isPlain()`.
The recipe's steps, ids and version are as they were, so a workflow begun before is taken up as it is,
and every other workflow and tool behaves as before.

- **It begins with a table.** The page says when a file's columns are read (`methodos.tableRead()`); a
  file that is no table is refused, and nothing begun. At the columns another table takes the place of
  the first without a word only where nothing later was ever done (`wf.further`) and no review is
  held; else it is asked whether to start again with it, and "Keep the first file" puts the first back
  with its columns as they were chosen. A table whose rows need numbers has that as the columns' one
  button (`#columns-ids`), and no "This step is done" until then.
- **What needs nobody runs by itself** (`runsItself`: check, dataset, apply, again, compare), once the
  step before has ended cleanly and the workflow has come to the step by going on: not after a reload,
  nor after "Back a step", which goes to the last step with a decision (`backTo`). A problem stops it,
  with the step's own button. The file a step takes is chosen for it (`bring()`). The locations' step
  goes on by itself only where there is nothing to take, and no licence to ask about.
- **Going back keeps the review** (`goBackTo()`). Back at a lookup, the review its answers were in, with
  the decisions made, is kept as a file of the workflow (the record's `earlier`: `{ work, answered }`,
  held, saved in a project and let go with the steps' files: `keptBy`, `refsIn`) and opened again after
  a reload (`openEarlier()`); "Go on to your suggestions" goes on with it, and a lookup adds to it. Back
  before the lookup its answers cannot stand, so it is asked first, with the decisions counted
  (`decisionsMade()`: from the review open, else from the file kept, as a record begun under an earlier
  version has no count).
- **The regions' decisions survive a reload.** The review they are made in has no step's file until the step is done, so the
  record holds its key (`reviewing`, `holdReview()`), and `openEarlier()` opens it from what the browser keeps of a review's
  progress (`src/lib/review-progress.js`); at the places' lookup, from the regions' step's own result. Nothing is sent for it.
- **Nothing is lost without asking.** Places still open when the review is said done, a lookup that found
  nothing, another table and "Stop and discard…" each ask (`#methodos-asked`, `#methodos-discard`).
- **A lookup that failed** says why by its cause (`LOOKUP_WORDS.failure`: the token, the limit, the
  service, the connection), with the raw reason under "Details"; "no matches" is said only of places the
  gazetteer answered for, and the review opens once one was.
- **What is on the screen** is a list of what each operation shows (`SHOWS`): anything not in it is in the
  one fold "More options (for experts)" (the lookup and the saving of decisions have one more within them, each named for what it holds). Exactly one button is marked as the one to press, directly under
  the title (`onePrimary()`), and it is one that can be pressed: where WHG is not allowed yet it is the one
  that allows it (`allowShown()`), "This step is done" is not shown at the regions until each is settled,
  and "Go on without matches" is below the places until there is a decision to save (`finishWords()`). A finished step's result is in its row in the rail.
- **Its words** are said by step in `src/engine/plain-steps.js` (tested by `test/plain-steps.test.js`), in one
  vocabulary: a *suggestion* is what WHG offers, a *match* is one accepted, *your places* are the data;
  "World Historical Gazetteer (WHG)" once on a screen, then WHG. A new sentence goes there, not in the page.
- **Two ways in** (`offerMap()`, `quickStart()`). The first card of the page (`#methodos-door`) starts it with a
  spreadsheet or a pasted list. A table chosen with no workflow followed is offered it (`#map-offer`, with its count
  of places), and begins with that file. Neither is shown once a workflow is followed. The first card is also put away once
  a tool is chosen by its card, as the page is then about that tool: the banner starts Map your data instead (`#banner-door`),
  and so does a button at the head of Guided steps, shown always.
- **What a lookup sends is one sentence** (`lookupSends()`), made from the parameters its searches carry, so
  that it cannot leave one out; the counts and the filters are under "Details". Which places to look up is
  not asked until some have been. Outside a scholar-facing workflow the panel says its queries as it did.
- **WHG is allowed with one reload and no dialog**, at the lookup, by the button that needs it: `whgAsk({ plain })` asks
  nothing at the start of this workflow (the other workflows that look places up still have the card there).
- **The columns' questions stand under the title, before the button** (`renderColumnOffers()`, `asksUnder()`): a last row that
  reads as a total (`totalRow()` in `hermes/columns.js`) is asked about, and left out only when told to
  (`withoutRows`, each `{ row, cells }`, its number in the sheet and what it held, kept with the columns as `reading`,
  which `bin/plato-tools.mjs` honours; a row that holds something else since the file changed is read, and reported:
  `generic-row-not-left-out`); a
  column of the table's own numbers is offered as the ids before any are made up; and the regions. Nothing is
  left out, and no answer assumed, unasked.
- **A pasted list is shown as names** (`drawPasted()`, `hermes/pasted.js`), its table of columns one press away: a list's
  number before a name, and a region after a comma, are each asked about, every such name shown ("1066: Hastings" begins so too), and
  the list made again as answered, always from what was pasted (`pastedFrom()`; kept for the tab in sessionStorage,
  `plato-tools.pasted`), so that either answer can be put back.
- **The user's places are the rows of the table.** The regions a lookup adds to the dataset are not counted, listed on
  the map or written to the spreadsheet as rows; what each was matched to is in columns on the rows within it.
- **In the list of steps a group that is done is folded to a line** where the list would not fit the window
  (`foldDone()`), with a button to show it; the numbers of the steps after it do not change.
- **"Scope" is said as narrowing the search** (`SCOPE_SAID`); what it is and does is `scope-page.js`'s, unchanged.
- **At the map, looking comes first** (`lookOnly()` in `src/chora/dataset.js`): the count, the places without a
  location by name (`loaded.unlocated`), and each place named beside its point (up to 60 places); historical maps
  and the map image are in one fold, the drawing tools wait for a place to be chosen, and saving for a drawing.
- **On a phone** the button that saves the review is fixed to the foot of the window (`src/styles.css`, below 60rem).
- **The end** is the download: one press makes the file and downloads it under a name of the user's
  (`downloadName`), and only then is the step done; the card after it counts what is in the file.

`myd_flow_checks` in `e2e/app_test.py` walks all of it; `FLOW_SHOTS=<dir>` saves each step at 1440 and
390 pixels wide.

### The walkthrough: Map your data, shown and recorded

`e2e/walkthrough.py` follows "Map your data" on the real page as a visitor does, from the interview to
the file downloaded, twice: **places** (WHG's own twelve-place sample, `test/fixtures/generic/whg-lp7-12.tsv`:
its columns read by their LP-TSV roles, looked up, reviewed with one decision by hand, three accepted
in bulk and one tie left to the reviewer, the matched places' locations taken through the licence gate,
the map, the spreadsheet; the checks, the conversion and the saving run by themselves) and **regions** (ten farms
with a parish and a county, `test/fixtures/methodos/parishes.csv`: counties, then parishes within
them, then the places within their parishes, reviewed, recorded, located, the map, the spreadsheet).
Fourteen steps each. WHG is never called: every request to it is answered by the script, so a walk is
the same every time and needs no network and no token. The browser is Playwright's own Chromium with a
profile made for the run: never the Chrome installed, with a window or without.

```bash
~/.config/plato-tools/heavy.sh python3 e2e/walkthrough.py                  # recorded, no window (about 1.5 minutes)
~/.config/plato-tools/heavy.sh python3 e2e/walkthrough.py --headed --slow  # in a window, each caption held 4 s
python3 e2e/walkthrough.py --walk=regions --pace=2500 --out=DIR            # one walk, another pace, another place
python3 e2e/walkthrough.py --pace=0 --no-build                             # as a check only (20 s), on dist/ as built
python3 e2e/walkthrough.py --prove-it-fails                                # against a page with no tools: 28 of 28 must fail
python3 e2e/walkthrough.py --break=no-candidates                           # the real page, WHG's stub finding nothing: must stop at the lookup
```

A caption bar along the bottom of the window says what is being done (it is the walkthrough's, put
there through the element's style object, which the page's Content Security Policy allows;
`--no-captions` leaves it out, for screenshots of the page as it is). What a run writes goes to
`.scratch/walkthrough/` (in `.gitignore`; `--out=` for elsewhere), and only that run's files are there
after it: `NN-<walk>-<step>.png` as each step ends, `walkthrough-<walk>.webm` as Playwright records
it (1280 × 800, about 6 MB for the 52 seconds of a walk at the default pace), and, where `ffmpeg` is
installed, `walkthrough-<walk>.mp4` (H.264 at 8 frames a second, about 2 MB) and a
`walkthrough-<walk>.gif` (720 px wide, 2 frames a second, 48 colours, about 4 MB). With `--headed`
the same files are written.

Every step ends on something read from the page or from a file the page wrote (the queries sent, the
decisions in the work file, the locations in the dataset downloaded, the rows of the spreadsheet), and
a step that does not hold stops the walk there, with `NN-…-FAILED.png`, what the page said, and exit
status 1. That it can fail was shown each way it could be vacuous: against a page with no tools all 28
steps fail (`--prove-it-fails`); on the real page with the stub answering wrongly the walk stops at
the step that depends on the answer and names it (`--break=no-candidates`: the lookup, and the
counties; `--break=no-licence`: where the locations are taken); and the two things it reads off the
page as drawn, below, each failed on the page as it was before it was mended.

Looking at its screenshots at 1280 × 800 found two things wrong on the page, both mended and both now
read by the walkthrough where it shows them (19 November 2026):

- **A label parted from its own list.** The bars of controls of the review and of the regions are
  rows that wrap, and at this width a label was left at one line's end with its list on the next
  ("How certain" and its list; the bulk accept's "as" and its list). Each label and its list are now
  one `.field` (`index.html`, `drawBulk()` in `src/page/review-bulk.js`, `.field` in `src/styles.css`), which goes
  to the next line whole; the bulk accept's button is in the field of the list that says what it
  accepts as. `BESIDE` in the walkthrough reads, for every label shown in a bar, whether it is on its
  list's line.
- **The step at hand out of sight in the tracker.** In the rail only the list of steps scrolls, and
  the step at hand was brought into sight when the workflow came to it, but not when the list was then
  given less room: at "Use the locations of the matches", the step's words and its licence box take
  the room, and the list showed steps 1 to 5 of 11 with the step at hand, the seventh, below them. A
  `ResizeObserver` on the list now brings the step back into sight (`stepInSight()` in `src/page/workflow-layout.js`).
  `IN_SIGHT` reads it at the licence step, where the list does scroll.

Tests that need the DEEP exports (from
[WorldHistoricalGazetteer/epns](https://github.com/WorldHistoricalGazetteer/epns), in
`../deep/data/export` or wherever `DEEP_EXPORT` says) run when the exports are present and are
skipped, visibly, when not. `e2e/scale_test.py` runs one conversion in the real page at full scale,
sampling memory and disk, and `e2e/verify_jsonl.mjs` and `e2e/verify_nt.mjs` check its output
independently.

## Development

```bash
npm run dev      # a local server
npm run build    # the site in dist/; fetches PLATO's files at the pinned commit first
npx vite build   # the same, with the PLATO files already in public/plato/
```

A push to `main` builds the site and publishes it to GitHub Pages (`.github/workflows/pages.yml`), at
https://plato.pelagios.org/. It runs the unit and install tests first, unless that very commit has a Gates run that
succeeded, which ran them (`node scripts/ci.mjs gates-passed`; when GitHub cannot say, they run). The build's own checks
are made every time.

- **The page's own code** is `src/app.js`, where the page starts, and its modules in `src/page/`. Step 1 is
  `files.js` and `kept.js`; the table's columns `columns.js`, `column-offers.js` and `column-levels.js`; reading and
  the preview `reading.js` and `preview.js`; a run `run.js`, `storage.js` and `results.js`; choosing a tool
  `tools.js`; the map and the map-image tool, opened and left, `chora-panel.js` and `georef-panel.js`; a workflow
  followed `methodos-host.js` (what Methodos asks of the page, and `onStep`), `workflow-layout.js`,
  `plain-folds.js` and `share-link.js`; the match review `review.js`, `review-place.js`, `review-bulk.js`,
  `review-kept.js` and `review-candidates.js`; the lookup `lookup.js`, `lookup-service.js`, `lookup-place.js`,
  `regions.js` and `wikidata.js`; and what leaving would lose `leaving.js`. A variable one module alone changes is
  that module's, exported and read by the others; one that several change is in `shared.js` (`page`, `table`,
  `review`). As the modules import one another both ways round, none calls another's functions as it is loaded:
  what each does to the page is in a function (`wire…`, `mount…`) that `src/app.js` calls, in an order that
  matters. The tests that read the page's code as text take all of it from `test/page-source.js`.
- **The site** (since November 2026) is PLATO's own published site at the root, copied as it is from the
  `site` branch of `pelagios/place-attestation-ontology` with every path kept (the guide, the specification,
  the ontology's files, the schemas, the releases), and these tools under `tools/`
  (`scripts/assemble-site.mjs`, `test/assemble-site.test.js`). Not from that repository's `gh-pages` branch:
  PLATO's former address, `pelagios.org/place-attestation-ontology/`, is published from it, and its pages are
  small ones that forward to this site. Copied here they would forward to themselves, so a tree whose
  `index-en.html`, `guide/index.html` or `index.html` forwards to this host is refused and the build fails. The tools are built with a relative base
  (`vite.config.js`), so nothing in them names where they are. The workflow also runs every day, and by hand,
  to bring in what PLATO has published since: it reads `tools/deployed.json` from the site (the commits
  deployed, written by the deploy before), does nothing when neither has changed, and does not run the tests
  again for a commit of the tools already deployed (the workflow's first comment says why that is safe). No
  token is used.
- **The tools' former address** was `pelagios.org/plato-tools/`, which GitHub now answers with a 301 to the new
  host, the path kept. It is published nowhere any more. Links made before the move arrive at the root or at a
  path that is not there, and two small pages send them on: the root page (PLATO's own, with one script put
  first in it; or written here while PLATO's is still a plain refresh to `index-en.html`) sends an address with
  a query, or with a fragment that is the tools' (`#chora`, `#tool=…`, `#methodos`, `#whg-shared=…`), to
  `tools/` with the same query and fragment, and leaves a term's anchor to reach the specification; `404.html`
  sends a path that exists under `tools/` (`spike/`, `basemap/relief.pmtiles`) there. A new fragment of the
  tools' has to be added to `TOOLS_FRAGMENT` in the script only if links with it were published before the
  move, which none can be now. The browser checks open both pages (`site_layout_checks` in `e2e/app_test.py`),
  locally against the build put together with a stand-in for PLATO's site, and against the deployed site with
  `--url=https://plato.pelagios.org/tools/`.
- **What the move left behind.** A browser keeps storage by origin: what a user's browser kept for the tools at
  `pelagios.org` (permissions, a remembered WHG token, working data, datasets saved in Mneme) is not at
  `plato.pelagios.org`, and cannot be fetched from there. Sites that allow the tools by their origin or
  referrer (WHG's Workbench allow-list, CARTO's key) have to name the new one.

- **A release.** The version is in `package.json` (and `package-lock.json`), `CITATION.cff` and
  `.zenodo.json`, which must agree, and the git tag (`v0.9.0-alpha.1` style). The `alpha.N` in a
  version is for developers; everything a user reads calls the tools a *beta release* (since 30 December 2026; *experimental* before). After updating
  `CITATION.cff`, run `node scripts/badges.mjs`: it writes the README's three badges (DOI, status,
  version) into `badges/` as static SVG files, from `CITATION.cff`'s `version` and its concept DOI
  under `identifiers` (no badge service is used, since those can break). Commit them with the
  release; `test/badges.test.js` fails while a committed badge differs from what the script makes,
  and `node scripts/badges.mjs --check` says the same. Only the concept DOI
  (`10.5281/zenodo.23133141`) belongs in the repository: a version's own DOI does not exist until
  Zenodo has archived the tag. Before tagging, turn `CHANGELOG.md`'s *Unreleased* section into the
  release's, dated, and open a new empty one above it.
- **The page's layout** (Issue #33, Stephen's decision of 12 October 2026), desktop first, after the
  Furo layout of the PLATO guide: `main.layout` is a grid in `src/styles.css`. From 78rem, three
  columns: the tools as a rail on the left (`#toolbox`, each card its name and label, its sentence moved
  under "More" as `.more-lede`, copied there by `src/page/workflow-layout.js`), the steps in the centre (about 46rem),
  and the workflow rail on the right (`#workflow-rail`, about 18rem, sticky: the tracker while a
  workflow is followed, else the one line that opens the interview, so that nothing moves when a
  workflow begins; the workflow's Scope is one line inside the tracker, after its buttons: see "Scope"
  above, whose editor, `section#scope-editor`, opens in the centre). From 60rem to 78rem, the
  centre and the workflow rail, with the cards as a grid below the steps. Below 60rem one column, the
  rail's contents flowing with the page (`display: contents`), and the tracker a strip held at the top
  of the window (`#methodos-strip`, "Step n of N: Tool, what it does ▾"), which opens to the whole
  tracker (`.open`, `aria-expanded`, controlling `#methodos-track`) and closes again when the workflow
  comes to another step, when the page brings the next thing into view, and when the tracker goes.
  Below 60rem only, the step's own buttons ("This step is done", "Choose the file", "Use …",
  "Download …", "Open the review …") are also under the centre's title (`#methodos-here` in
  `#workflow-head`, `.step-actions`; `stepButtons()` in `src/methodos/centre.js`), each pressing the
  tracker's own, as the folded strip hides those. In the
  rail the tracker is a flex column of which only the list of steps scrolls, so that the step's message
  and its buttons ("This step is done", Back, Leave) are always in view; how Methodos follows the tools
  is folded after the buttons (`details.track-about`). The grid has twelve rows for the centre's
  children shown at once (at most ten today), then a flexible row: `layout_checks` fails if more than
  twelve of `main.layout`'s children are shown. The rails are placed by grid line and span every row (the rows
  are given, the last flexible), so the order of reading and of the keyboard is unchanged: the tracker
  before step 1, the tools after the steps. The masthead and footer span the columns.
  **While a workflow is followed** (the tracker shown: `body[data-workflow]`, the recipe's key, set by
  `workflowMode()` in `src/page/workflow-layout.js` from `onStep`), there is one numbering: the page's own section
  numbers are hidden, and the centre is titled with the tracker's current step (`#workflow-title`
  in `#workflow-head`, the same words as the tracker's line, `whereWords()`), with `#for-tool` moved
  under it. As the workflow comes to a step (`onStep`, which asks Methodos's `step()` for the step's
  operation), what the step's run needs is set once, so that the user may still change it: Agora's
  "What to prepare" (`#part`) to the step's part, and the lookup's panel opened at a lookup step. Once its file is chosen and recognised, step 1 folds to one line (`#files.folded`,
  `#chosen-line`: the file's name, size and format, and "Change", which opens it again); a workflow
  followed with its file already recognised folds it as it begins. A run's Working and Result join step
  2's panel. When the workflow goes on to a later step (`wentOn()`), the last run's result stays in view,
  labelled as the step's it was (`#result-of`, "Result of step 2: Elenchos, check the table",
  `resultLabel()`), until the user first acts on the new step (a click in step 2's panel, `park()`): it is
  then put away (`parked`) and summed up in its step's row of the tracker, with "Show its result", which
  shows it again, labelled. A new run lets it go; going back to its step, or leaving the workflow, shows
  it again as the page's own. After a file is chosen and recognised, and whenever the workflow goes on,
  what is to be done next (step 2's action, under the step's title) is scrolled into view and its
  heading given the focus (`showNext()`), politely: only when the focus is on the page itself, on step
  1, the rail or the title (not a field being typed in, such as the pasted list), or on a button of
  steps 2 to 4. In a workflow the view is scrolled from the step's title down; outside one only as far
  as needed (`block: 'nearest'`), so that step 1's line saying what the file is stays in view with step 2
  where both fit. Outside a workflow the page keeps its numbered sections. The pure parts are in `src/methodos/layout.js` (`test/methodos-layout.test.js`);
  the browser checks are `layout_checks` in `e2e/app_test.py`, at 1440, 1000 and 600 px.
  **While Chora is shown** (`body[data-chora]`; Stephen's decision of 13 October 2026) the centre holds
  the workflow's title (in a workflow), step 1, folded to its line once its file is recognised, and
  `section#chora`, which the page scrolls to from the first of them as Chora opens; the rest of the
  centre is hidden (Scope's editor, opened, has the centre to itself as ever). From 78rem the tools
  rail folds away and the centre takes its place (`grid-column: 1 / 3`), and the workflow rail stays
  where it was, with the tracker and Scope. "Tools ▸" (`#chora-tools`, first in Chora's head,
  `aria-expanded`, controlling `#toolbox`; `body[data-chora-tools]`) brings the rail back beside the map,
  and "◂ Tools" folds it again. Below 78rem the tools' grid of cards is not shown under the map, and
  "Tools ▸" shows it there; below 60rem the tracker's strip stays at the top of the window, and the map
  takes the column. Chora's panel is beside its map while `section.chora` is at least 50rem wide (a
  container query), as tall as the window less a little, the panel scrolling on its own (choosing a
  place scrolls the panel, not the page, so that the map stays in view); narrower, the two stack, the
  map first at 60% of the window's height, and the page scrolls to the card. Where the map is narrower
  than 34rem its key goes to the top right, under the zoom buttons, clear of the basemap's switcher.
  Leaving the map gives the layout back as it was, the tools unfolded: the fold is Chora's alone. The
  browser checks are `chora_layout_checks`.
- **The toolbox.** The page opens with the introduction, step 1's drop zone, and one card per tool
  (`nav#toolbox` in `index.html`), and the README with a table of them. When a tool lands, update
  its card and its row in the same change. A card is a link to `#tool=<key>` (never a button's id),
  which narrows step 2 to that tool: each part of step 2 names in `data-tools` the tools it is for,
  and `src/page/tools.js` (`TOOLS`, `chooseTool`) does the rest. With no tool chosen, step 2 offers every
  action, Chora's map included. Hermes's card goes to the drop zone; Chora's is a link to `#chora`,
  which opens the map in the centre with the file chosen, and is marked (`aria-current`) while it is
  shown; a tool's card chosen while the map is shown goes back to the steps.
  The cards are grouped, one `ul.tools.choose` under each plain `h3.tool-group` heading (Guided workflows,
  Bring your data in, Check and convert, Identify and locate, Publish and keep, Explore), with each
  card's name an `h4`; the order is decided in `docs/plans/methodos.md` (11.2). Each group is a
  `div.tool-set` with `data-cards` (its number of cards), and the groups flow in one grid of card-wide
  columns (3, 2 or 1, by container query: 1 in the tools rail from 78rem), each spanning as many columns as it has cards, so that a
  group of one shares a row; in three columns the group of four (Check and convert) is two by two, with the two groups of one down
  its left; its list is on those columns by `subgrid`. A planned card
  (`li.tool.coming`: Peripleo, last) has a badge and no link, and is never chosen. Methodos's card,
  first, is a link (`#methodos-card`, no `data-tool`) that opens the interview. A
  check that wants the n-th card counts across the groups, not `:nth-child` within one.
- **The introduction** (`#intro`) can be hidden, and stays hidden (localStorage
  `plato-tools.intro`). `public/intro.js`, a classic script in `<head>`, sets `html.intro-hidden`
  before the first paint; it is a file, not an inline script, so that a policy of
  `script-src 'self'` allows it.
- **The colour theme** is Auto (the device's setting), Light or Dark, chosen in the page's header
  (`#theme-switch`, three radio buttons; Chora's too) and remembered per browser (localStorage
  `plato-tools.theme`; nothing for Auto). `public/theme.js`, a classic script in `<head>` before the
  stylesheet, sets `html[data-theme="light|dark"]` before the first paint, and takes up a choice
  made in another tab. In `src/styles.css` every dark rule is written twice, under
  `@media (prefers-color-scheme: dark)` for `:root:not([data-theme="light"])` and again for
  `:root[data-theme="dark"]`, word for word; `test/theme.test.js` fails if a twin is missing or
  differs, so add a colour to both. The statuses' colours are tokens (`--status-…`), used by the
  card's labels and its timeline's bars alike. What does not change with the theme is the map: its
  basemaps, the places drawn on it (`STATUS_COLOURS`, defined in `src/chora/card.js` and imported
  by `src/chora/map.js`), and its controls (MapLibre's own white control group).
- **Tooltips** are the site's own (`src/lib/tooltip.js`, loaded by the page; its styles are the
  commented block in `src/styles.css`), never the browser's: give an element `data-tip="…"`, or
  `data-tip-template="id"` for a `<template>` of rich text (no links or controls: a tooltip cannot
  be entered), not `title`. A `title` that appears anyway, such as MapLibre's on its buttons, is
  turned into a tooltip as it appears. Each shows on hover and on keyboard focus, stays while the
  pointer is on it, closes with Esc (which still reaches the page: Terra Draw and the match review use it), and is named by its element's `aria-describedby`; an element
  that cannot take focus, and is not inside a link or button that can, is given `tabindex="0"`
  (except in an SVG drawing). `npm test` and the browser checks fail if a `title` attribute is left
  on the page, or written by its scripts, Chora's among them. The pages Agora writes carry no script and no tooltips.
  In a block of buttons in rows a tooltip below one button lies over the next row: mark the block
  `data-tip-clear="above"` (or `"below"`) and its tooltips are placed against the whole block
  (`clearOf`), on that side if they fit, in line with their own button.
- **Wording** lives in `src/engine/words.js` and `src/engine/report.js`, so that the page and the
  command line say the same thing. British spelling, plain words.
- **The PLATO guide links to these headings and files of this repository**, and a heading renamed or a file
  moved breaks the guide without a word. `test/guide-links.test.js` reads this list and the guide's pages in
  `PLATO_REPO`: it fails if one of these is gone, or if the guide links to one that is not listed. A link to the
  repository alone, to its Issues or to a workflow's file as code, needs nothing kept.
  - `README.md#from-the-command-line`
  - `README.md#tables-of-figures-a-census-a-return`
  - `DEVELOPERS.md#address-rules-hermes-addresses-1-2026-10-01`
  - `test/fixtures/annotations/README.md#the-mapping`
  - `test/fixtures/tei/README.md#the-mapping`
  - `test/fixtures/generic/README.md#the-mapping`
  - `test/fixtures/tei/keys-constructed.xml`
  - `test/fixtures/tei/isicily-ISic000934.xml`
  - `test/fixtures/generic/gazetteer-ids.csv`
  - `chronos`
- **The example files** offered on the page and in the README are `examples/try-files/`, zipped into
  `public/try/` by `python3 scripts/build-try-zip.py` (the same bytes each time). `test/try-files.test.js` runs every
  one and holds it to what its README says, fails if a file is added with nothing expected of it, if the zip is
  not the folder as it is, or if the size given on the page or in the README is not the zip's, and checks that
  both READMEs name every workflow. `9-workflows` says which file suits each workflow.
