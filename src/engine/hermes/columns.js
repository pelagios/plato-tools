// Reading an ordinary table of places (a CSV file, or the properties of plain GeoJSON features):
// which column holds what, guessed from the column names and a few of their values, and each row
// read through that mapping into one PLATO attestation.
//
// The mapping is a JSON object, { "column name": field }, where field is one of FIELDS' keys,
// "note" (kept in the attestation's notes as "column: value") or "skip" (not carried over, and
// reported by name). Every column goes to exactly one of these. A field may also be given as an
// object, { "field": "address", "pattern": "https://pleiades.stoa.org/places/{id}" }: a column of a
// gazetteer's ids, from which each place's address is made through the pattern (addresses.js,
// addressFromPattern). resolveColumns gives the fields as strings (`mapping`) and the patterns beside
// them (`patterns`); mappingToSave puts the two back into the one JSON object. A column that is not recognised is
// kept in the notes, never put in `properties`: a property would claim the source said something
// PLATO defines, when all that is known is that a column had that heading. The mapping and the
// reasons are made with no prototype (Object.create(null)), so that a column called "__proto__" or
// "constructor" is a column like any other, and only FIELDS' and OTHER's own keys are fields.
//
// The shapes are those of the spreadsheet tables (src/formats/tables.js, rowToAttestation) wherever
// the tables have one: a latitude and longitude become a location exactly as the locations sheet's
// do, a date column is the date as the source writes it, a start and end the earliest start and
// latest end, a type column a type's label (and its identifier, when it is a web address).
import { isAbsoluteIri } from '../../lib/context.js';
import { expandLpf, LPF_PREFIXES, FCLASS, GN_CLASS, DCT_DESCRIPTION, nameAndLanguage } from '../../formats/lpf.js';
import { placeAddress, isGazetteerAddress, addressNote, addressFromPattern, patternProblem, patternId, GAZETTEER_PATTERNS } from './addresses.js';
import { withinNote } from './within.js';
import { countryOf } from '../countries.js';
import { parseGridRef, gridRefToWgs84, looksLikeGridRef, isMissingMarker } from './gridref.js';

/** What each field of the mapping means, and whether one column only may be mapped to it. */
export const FIELDS = {
  name: { single: true, words: "the place's name: its label, and a name the file attests" },
  alternativeNames: { single: false, words: 'other names for the place; several in one cell are separated by ; or |, and a name written with its language after an @ (Livorno@it) is read as the name and its language. One written with none has none: the language column is the name\'s only, since other names are so often in other languages (Roma, Rome, Urbs). Give each its own language with an @, or its own row' },
  latitude: { single: true, words: 'latitude, in decimal degrees' },
  longitude: { single: true, words: 'longitude, in decimal degrees' },
  wkt: { single: true, words: 'a point or shape in Well-Known Text (WKT)' },
  geometry: { single: true, words: 'a GeoJSON geometry, written out in the cell' },
  gridref: { single: true, words: 'a grid reference of the Ordnance Survey National Grid (TQ 33760 80560) or the Irish Grid (O 15 34), read as the centre of its square' },
  id: { single: true, words: "the place's own identifier in the file, from which its web address is made" },
  address: { single: true, words: "the place's web address in a gazetteer (Wikidata, Pleiades, GeoNames, the World Historical Gazetteer…): each row is then evidence about that place" },
  type: { single: false, words: 'what kind of place it is; several in one cell are separated by ; or |' },
  language: { single: true, words: 'the language of the name, as a code such as en, la or grc' },
  source: { single: false, words: 'the source the row comes from: a title, or a web address' },
  locator: { single: true, words: "where in the row's source its statement is found: a page, a folio, a passage (book 2, chapter 1). It is the citation's locator. With no source column, the file is the source, and the locator is added to the row's place in it" },
  date: { single: true, words: 'the date as the source writes it' },
  start: { single: true, words: 'the earliest date: a year (such as 1066, or -0499 for 500 BCE: ISO 8601 has a year 0, so a year BCE is one less than its number) or an ISO date' },
  end: { single: true, words: 'the latest date: a year (such as 1066, or -0499 for 500 BCE) or an ISO date' },
  within: { single: false, words: 'a region the place lies in (a parish, a county, a country…), with its level: 1 for the widest, then 2, 3…; given as {"field": "within", "level": 2}' },
  split: { single: false, words: 'several regions in one cell, narrowest first, such as "Rotherhithe, Surrey, England": split on a separator into levels, given as {"field": "split", "separator": ", ", "levels": [3, 2, 1], "firstIsName": true}' },
  // The columns of the World Historical Gazetteer's LP-TSV template that are none of the above (#42).
  featureClass: { single: false, words: 'the class of feature, as GeoNames and Linked Places Format code it: one of A, H, L, P, R, S, T; several in one cell are separated by ; or |' },
  aatType: { single: false, words: 'what kind of place it is, as an identifier of the Getty Art & Architecture Thesaurus (300008347, or aat:300008347); several in one cell are separated by ; or |, and each goes with the type beside it when the row has as many of each' },
  matches: { single: false, words: "the same place's web addresses in gazetteers, which the table itself gives (close matches): full addresses, or ids with a prefix of Linked Places Format (wd:Q90, gn:2988507, tgn:7008038); several in one cell are separated by ; or |" },
  countryCodes: { single: false, words: 'the modern countries the place lies in, as ISO 3166-1 alpha-2 codes (GB, FR); several in one cell are separated by ; or |' },
  description: { single: false, words: 'a description of the place, in words: carried as its description (as Linked Places Format has one), not as a note' },
  // A table of figures (a census, a return; figures.js): the roles that make a column a coordinate or a
  // figure. Their entries carry what they need, and the table's own description goes beside the columns.
  period: { single: true, words: 'the period the figures are for, as the table gives it: a year, an ISO date, or two years (1851-1861)' },
  dimension: { single: false, words: 'a coordinate of the figures in the same row (occupation, sex, age group…), each different value a code of that dimension; given as {"field": "dimension", "dimension": "occupation"}' },
  value: { single: false, words: 'a figure, one to a row, its coordinates the row\'s dimension columns; given as {"field": "value", "measure": "persons"}' },
  attribute: { single: false, words: 'a flag or other fact about the figures in the same row, its values codes the table\'s description declares; several columns may give one attribute, and one cell may hold several values with a separator; given as {"field": "attribute", "attribute": "status", "separator": ";"}' },
  figure: { single: false, words: 'a figure whose coordinates are the column\'s own (a table with the categories across): {"field": "figure", "coordinates": {"occupation": "Farmers"}, "measure": "persons", "totalOf": ["Farmers", "Miners"]}' },
};
/** The fields that make a table a table of figures. */
export const FIGURE_FIELDS = new Set(['period', 'dimension', 'value', 'figure', 'attribute']);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/**
 * A saved mapping with the table's description beside it, { columns: { column: field }, table: { … } }
 * (figures.js; `table` may be left out), or null for any other thing. A mapping alone with columns
 * headed "columns" and "table" has an entry for each (a string, or an object with a `field`), never
 * two objects that are not.
 */
export function figuresSpec(saved) {
  if (!isObject(saved) || !isObject(saved.columns) || (saved.table !== undefined && !isObject(saved.table))) return null;
  if (saved.table === undefined && saved.clusters !== undefined) return null;   // a saved matching with groups of spellings (cluster.js), not a description
  const entry = (v) => typeof v === 'string' || (isObject(v) && typeof v.field === 'string');
  return entry(saved.columns) && (saved.table === undefined || entry(saved.table)) ? null : saved;
}
export const OTHER = { note: 'kept in the notes, as "column: value"', skip: 'not carried over; the report says so' };

/**
 * Each kind the reader reports, and how: 'loss' (not carried into PLATO), 'warning' (carried, but
 * worth a look), 'error' or 'note' (nothing wrong, but said). The words for each are in src/engine/report.js (LOSS_TEXT).
 */
export const GENERIC_KINDS = {
  'generic-column-skipped': 'loss',
  'generic-coordinate-missing': 'loss',
  'generic-coordinate-not-number': 'loss',
  'generic-coordinate-range': 'loss',
  'generic-geometry-collection': 'loss',
  'generic-geometry-invalid': 'loss',
  'generic-wkt-invalid': 'loss',
  'generic-gridref-invalid': 'loss',
  'generic-decimal-comma': 'note', 'generic-comma-three-digits': 'warning', 'generic-coordinates-kept': 'warning',
  'generic-gridref-disagrees': 'warning',
  'generic-gridref-square-only': 'warning',
  'generic-date-invalid': 'loss',
  'generic-language-invalid': 'loss',
  'generic-row-empty': 'loss',
  'generic-row-no-name': 'loss',
  'generic-no-address': 'loss',
  'generic-address-not-web': 'loss',
  'generic-whg-record': 'loss',
  'generic-whg-staging': 'loss',
  'address-not-a-place': 'loss',
  'generic-id-shape': 'loss',
  'generic-same-id-empty': 'loss',
  'generic-address-merges-ids': 'warning',
  'generic-address-merges-names': 'warning',
  'generic-address-shared': 'note',   // rows of one name under one address: what an address column is for, but never unsaid
  'generic-dates-reversed': 'warning',
  'generic-id-shown-otherwise': 'warning',
  'generic-fclass-invalid': 'loss',
  'generic-aat-invalid': 'loss',
  'generic-match-not-address': 'loss',
  'generic-match-no-place-address': 'loss',
  'generic-ccode-invalid': 'loss',
  'generic-ccodes-not-carried': 'loss',
  // A variant written "Qanawat@" (WHG's delimited format, a name whose language was left empty): read without the "@" (the LPF writer's kind, lpf.js nameAndLanguage).
  'lpf-name-at-no-language': 'warning',
  'generic-feature-key': 'loss',
  'generic-not-feature': 'loss',
  'generic-csv-extra-cells': 'loss',
  'generic-csv-row': 'warning',
  'address-pleiades-part': 'warning',
  'address-web-page': 'warning',
  'generic-csv-duplicate-header': 'warning',
  'generic-no-ids': 'warning',
  'generic-id-empty': 'warning',
  'generic-same-id-label': 'warning',
  'generic-stand-in-base': 'warning',
  'generic-mapping-missing-column': 'warning',
  'generic-mapping-unknown-column': 'warning',
  'generic-mapping': 'error',
  'generic-within-same-level': 'warning',
  'generic-within-no-base': 'warning',
  'generic-country-unresolved': 'warning',
  'generic-split-extra-parts': 'loss',
  'generic-nothing-converted': 'error',
  'generic-no-location-read': 'warning',
  'generic-heading-row': 'warning',
  'generic-heading-row-doubt': 'warning',
  'generic-row-left-out': 'warning', 'generic-row-not-left-out': 'warning',
  'generic-features-not-list': 'error',
  'generic-empty': 'warning',
  // A sheet of a workbook read as a table of places (generic.js, openSheet).
  'generic-sheets-not-read': 'warning',
  'generic-sheet-hidden': 'warning',
  'generic-sheet-empty': 'error',
  'generic-sheet-formula-no-value': 'loss',
  'generic-sheet-error-cell': 'loss',
  'workbook-whole': 'warning',
};

/** The name of the column that stands for a GeoJSON feature's own id (its `id` member, not a property). */
export const FEATURE_ID = '(feature id)';

/**
 * The name of the column made for a table that has no ids of its own, at the user's asking ("Number
 * the rows" on the page; "(row number)": "id" in a mapping given with --columns): it holds row-1,
 * row-2… by each row's place in the file. The ids are made up, and said to be: they follow the rows'
 * order, so rows added or moved later change them. It is never guessed, and never made from a name.
 */
export const ROW_NUMBER = '(row number)';
/** The id made for the k-th row of the file (the first row after the headings is 1). */
export const rowNumberId = (k) => `row-${k}`;
/** Whether a saved mapping asks for the rows to be numbered: its "(row number)" column is the id. */
export function numbersRows(saved) {
  const c = figuresSpec(saved)?.columns ?? saved;
  if (!isObject(c) || !Object.hasOwn(c, ROW_NUMBER)) return false;
  return (isObject(c[ROW_NUMBER]) ? c[ROW_NUMBER].field : c[ROW_NUMBER]) === 'id';
}

/** A column heading reduced for matching: case, accents, spaces and punctuation do not count. */
export const normaliseHeader = (h) => String(h).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Column headings, normalised, and the field each reads as (item, itemLabel and coord are the
// Wikidata Query Service's). An address column counts only if enough
// of its values are web addresses; a coordinate only if one of its values is a number.
const HEADINGS = {
  name: ['name', 'placename', 'toponym', 'title', 'label', 'placelabel', 'placetitle', 'nametoponym', 'itemlabel', 'ortsname', 'toponyme', 'toponimo', 'nomdelieu', 'nomdulieu', 'nombredellugar', 'nomedelluogo'],
  alternativeNames: ['alternativenames', 'alternativename', 'alternatenames', 'alternatename', 'altnames', 'altname', 'names', 'variants', 'variantnames', 'variantname', 'namevariants', 'othernames', 'aliases', 'alias', 'alsoknownas', 'aka'],
  latitude: ['lat', 'latitude', 'y', 'reprlat', 'latdd', 'decimallatitude', 'latwgs84', 'breite', 'breitengrad', 'geobreite', 'geographischebreite', 'latitud', 'latitudine'],
  longitude: ['lon', 'lng', 'long', 'longitude', 'x', 'reprlong', 'reprlon', 'londd', 'longdd', 'decimallongitude', 'lonwgs84', 'longwgs84', 'lange', 'laenge', 'langengrad', 'laengengrad', 'geolange', 'geolaenge', 'geographischelange', 'geographischelaenge', 'longitud', 'longitudine'],
  id: ['id', 'identifier', 'placeid', 'featureid', 'localid', 'recordid'],
  address: ['uri', 'url', 'iri', 'link', 'placeuri', 'placeurl', 'placeiri', 'wikidata', 'pleiades', 'geonames', 'whg', 'tgn', 'item'],
  type: ['type', 'types', 'featuretype', 'featuretypes', 'placetype', 'placetypes', 'category', 'categories', 'class', 'fclass', 'featureclass', 'featurecode', 'fcode', 'kind'],
  language: ['language', 'lang', 'languagecode', 'langcode', 'namelanguage', 'namelang'],
  // title_source: the World Historical Gazetteer's LP-TSV heading for where the name (its "title") was found.
  source: ['source', 'sources', 'citation', 'citations', 'reference', 'references', 'bibliography', 'ref', 'bibref', 'titlesource'],
  // Where in the source (the citation's locator). Not "page" or "location": a table's own page or place is more often something else.
  locator: ['locator', 'locus', 'passage', 'citationlocator', 'sourcelocator', 'pinpoint', 'folio'],
  // The rest of the LP-TSV template's own headings (fclasses, aat_types, matches, ccodes), each read as
  // its field only while its sampled values have that field's form (guessColumns).
  featureClass: ['fclasses'],
  aatType: ['aattypes', 'aattype'],
  matches: ['matches'],
  countryCodes: ['ccodes', 'ccode', 'countrycode', 'countrycodes', 'iso2'],
  // The template's description column: what the table says of the place, in words.
  description: ['description', 'descriptions'],
  date: ['date', 'dates', 'period', 'when', 'datelabel', 'year', 'datum', 'jahr', 'annee', 'fecha', 'ano', 'anno'],
  start: ['start', 'from', 'startdate', 'begin', 'begindate', 'mindate', 'earliest', 'notbefore', 'datefrom', 'fromdate', 'yearfrom', 'fromyear', 'startyear'],
  end: ['end', 'to', 'enddate', 'maxdate', 'latest', 'notafter', 'dateto', 'todate', 'yearto', 'toyear', 'endyear', 'until'],
  wkt: ['wkt', 'geowkt', 'geometrywkt', 'wktgeometry', 'shapewkt', 'coord', 'coords', 'coordinates'],
  geometry: ['geometry', 'geom', 'geojson', 'thegeom', 'shape'],
  gridref: ['gridref', 'gridrefs', 'gridreference', 'gridreferences', 'ngr', 'osngr', 'osgb', 'osgb36', 'osgrid', 'osgridref', 'osgridreference', 'osref', 'bng', 'britishnationalgrid', 'nationalgrid', 'nationalgridref', 'nationalgridreference', 'irishgrid', 'irishgridref', 'irishgridreference', 'igr'],
};
// "Breite" and "Länge" are also a width and a length: each is a coordinate only beside the other (guessColumns).
const PAIRED = { breite: 'longitude', lange: 'latitude', laenge: 'latitude' };
const BY_HEADING = new Map(Object.entries(HEADINGS).flatMap(([f, hs]) => hs.map((h) => [h, f])));
// Headings that usually hold the place's name in a table of one's own (place, Site, town), but say
// less than those above: one is read as the name only when no column has a heading above for it, and
// its values are words. With such a column (name, town), "town" is something about the place, a note.
const WEAK_NAME = new Set(['place', 'places', 'placenames', 'site', 'sitename', 'town', 'village', 'settlement', 'city', 'locality', 'location', 'ort', 'lieu', 'nom', 'nombre', 'nome', 'orte', 'stadt', 'siedlung', 'ville', 'localite', 'ciudad', 'lugar', 'localidad', 'citta', 'luogo', 'localita']);
// A gazetteer's name at the start of a heading (wikidata_uri, pleiades_url, geonames_id) reads as an address column.
// GeoNames' own heading for its id is geonameid (geoname_id), without the s.
const GAZETTEER_PREFIX = /^(wikidata|pleiades|geonames?|whg|tgn|gazetteer)/;
const ADDRESS_SUFFIX = /(uri|url|iri)$/;
// A heading, normalised, that names a gazetteer or a web address: every address heading but "link".
const namesGazetteer = (n) => GAZETTEER_PREFIX.test(n) || ADDRESS_SUFFIX.test(n);
// A heading that only ends like an address (my_url), or "link", may hold the place's own address or that
// of something else: it is guessed to be the place's only on the evidence of its values (guessColumns).
const weakAddress = (n) => n === 'link' || (ADDRESS_SUFFIX.test(n) && !GAZETTEER_PREFIX.test(n) && !BY_HEADING.has(n));
// What stands before uri, url or iri in a heading that says whose address it is, and it is not the
// place's (source_url, image_url…), with the words for it. One value often serves many rows, which would
// all become one place (#42). A word that is part of others is matched whole: not prototype, subtitle,
// resource nor authority.
const OTHER_THINGS = [
  { words: 'a source', source: true, test: /(?<!re)source|reference|citation|bibliograph|^(bib)?ref$/ },
  { words: 'the source of a name or title', source: true, test: /^title$/ },
  { words: 'a picture', test: /image|photo|picture|thumbnail|facsimile|^(img|pic|thumb|logo|scan)$/ },
  { words: 'a IIIF image or its manifest', test: /manifest|^iiif$/ },
  { words: 'a recording', test: /^(media|video|audio)$/ },
  { words: 'a licence', test: /licen[cs]e|copyright|^rights$/ },
  { words: 'a website', test: /website|homepage|^web$/ },
  { words: 'a document or a file', source: true, test: /document|download|^(doc|file|pdf)$/ },
  { words: 'a map', test: /^map$/ },
  { words: 'a person or a publisher', test: /creator|author(?!ity)|contributor|publisher/ },
  { words: 'a kind of place', test: /^(place|feature)?types?$/ },
];
const otherThing = (n) => { const stem = n.replace(ADDRESS_SUFFIX, ''); return weakAddress(n) && n !== 'link' ? OTHER_THINGS.find((t) => t.test.test(stem)) : undefined; };
// One that may be the place's, but says less than any other: a page, or a region (county_uri, in a table
// of counties). It is the address only where no two rows share one and no other column could be it.
const regionOf = (n) => (weakAddress(n) && n !== 'link' ? regionKind(n.replace(ADDRESS_SUFFIX, '')) : undefined);
const weakest = (n) => !!regionOf(n) || /^(web)?page(uri|url|iri)$/.test(n);
/** The columns whose headings name a gazetteer or a web address (uri, wikidata, geonames_id…), which the page and the command line warn of when none is the address; not one named for the address of something else (source_url) or of a region (county_uri). */
export const gazetteerColumns = (headers, headerText = {}) => headers.filter((h) => { const n = normaliseHeader(Object.hasOwn(headerText, h) ? headerText[h] : h); return h !== FEATURE_ID && namesGazetteer(n) && !otherThing(n) && !regionOf(n); });

export const isWebAddress = (s) => typeof s === 'string' && /^https?:\/\/\S+$/i.test(s.trim()) && isAbsoluteIri(s.trim());
// A value that names a place's address: a web address, or a form addresses.js rewrites into one
// (WHG's place:<ns>:<id>). A bare number, or whg:<n>, is neither, and is never expanded.
const namesAddress = (s) => { const p = placeAddress(s); return isWebAddress(p.lost ? p.value : p.iri); };
// What placeAddress (addresses.js) says of an address that must not be carried, as a kind here.
const lostKind = (lost) => (lost === 'address-not-a-place' ? lost : lost === 'whg-staging' ? 'generic-whg-staging' : 'generic-whg-record');
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const isNumber = (s) => NUMBER.test(s);
/**
 * What a comma is in these latitudes and longitudes: 'decimal' where one of them has other than three digits
 * after it (51,38) or nothing but 0 before it; else 'thousands' where one is written with a point, or with two
 * commas; else 'unsure' where one has three digits after it, since "147,300" is 147300 metres or 147.3 degrees;
 * or undefined where none has a comma.
 */
export function commaIs(vs) {
  const cs = vs.map((v) => /^[+-]?(\d{1,3}),(\d+)$/.exec(v)).filter(Boolean);
  if (cs.some((m) => m[2].length !== 3 || /^0+$/.test(m[1]))) return 'decimal';
  if (vs.some((v) => (isNumber(v) && v.includes('.')) || /^[+-]?\d{1,3}(,\d{3})+(\.\d+|,\d{3})$/.test(v))) return 'thousands';
  return cs.length ? 'unsure' : undefined;
}
/**
 * A latitude's or longitude's text with its decimal comma made a point ("51,5413" is 51.5413), as German,
 * French or Spanish spreadsheets write them; any other text as it is. Three digits after the comma are
 * read so only where the column's others say what it is (`comma`, of commaIs), or the user has chosen the column.
 */
export function decimalPoint(s, comma) {
  const m = /^[+-]?(\d{1,3}),(\d+)$/.exec(s);
  return m && (m[2].length !== 3 || /^0+$/.test(m[1]) || comma === 'decimal' || comma === 'unsure') ? s.replace(',', '.') : s;
}
/** The first of these values written with a decimal comma, or undefined. */
export const decimalComma = (vs, comma = commaIs(vs)) => vs.find((v) => decimalPoint(v, comma) !== v);
// A latitude or longitude: a number in degrees. A map grid's metres (an "x" of 533760) are not.
const LIMIT = { latitude: 90, longitude: 180 };
const isDegrees = (s, field, comma) => isNumber(decimalPoint(s, comma)) && Math.abs(Number(decimalPoint(s, comma))) <= LIMIT[field];
/** Whether none of a column's values (some given) can be read as a latitude or longitude: read as one, it would give no location. */
export const noDegrees = (vs, field, comma = commaIs(vs)) => vs.length > 0 && Object.hasOwn(LIMIT, field) && !vs.some((v) => isDegrees(v, field, comma));
// Values that read as names: at least half of them have a letter and are neither numbers nor web addresses.
const wordy = (vs) => 2 * vs.filter((v) => /\p{L}/u.test(v) && !isNumber(v) && !isWebAddress(v)).length >= vs.length;
// A column that could hold the places' names though its heading says nothing: words (each value has
// a letter, and at least half a run of three, which a code such as A1, NY or SW1A 1AA has not), none
// of them long (a description is not a name), and mostly distinct (three in four, where a county repeats).
const nameLike = (vs) => vs.length > 0 && vs.every((v) => /\p{L}/u.test(v) && !isNumber(v) && !isWebAddress(v) && v.length <= 100)
  && 2 * vs.filter((v) => /\p{L}{3}/u.test(v)).length >= vs.length && 4 * new Set(vs).size >= 3 * vs.length;
const FIELD_WORDS = {
  name: "the place's name", alternativeNames: 'other names', latitude: 'latitude', longitude: 'longitude', wkt: 'Well-Known Text', geometry: 'a geometry',
  gridref: 'a grid reference',
  id: 'an identifier', address: "the place's web address", type: 'a type', language: 'a language', source: 'a source', locator: 'where in the source', date: 'a date', start: 'a start date', end: 'an end date',
  within: 'a region the place lies in', split: 'several regions in one cell',
  featureClass: 'a class of feature', aatType: 'a type, as an identifier of the Getty Art & Architecture Thesaurus', matches: "the same place's web addresses in gazetteers", countryCodes: 'country codes', description: 'a description of the place',
  period: 'the period of the figures', dimension: 'a coordinate of the figures', value: 'a figure', figure: 'a figure',
};

// ---- containing regions ("within") ------------------------------------------------------------------
// The kind of region a heading names, ranked widest first by World Historical Gazetteer's own ranks
// (whg3's reconciliation.js, ADMIN_RANK: country 0, region 10, county 20, district 30, hundred 40,
// diocese 42, deanery 43, parish 45), so that a district sits above a hundred. The rank only orders
// the guess: the levels are positional (within.js), the "within" columns numbered 1 (the widest) to n.
// A country column is the widest region; it stays a "within" level here. Its value is ALSO read as a
// country hint for a gazetteer lookup (applyColumns, `countryHint`; Stephen, 18 November 2026): where it
// names one present-day country (countries.js), that country's code rides on the reader's event beside
// `within`, for Krisis to rank a lookup's candidates by. It is a hint and not an attested fact: it is
// never written as the place's `ccodes` (a "Country" column often gives the present-day country of a
// historical place, and `ccodes` is the role of a column of codes), and Krisis never sends it as a filter.
const REGION_KINDS = [
  { rank: 0, words: 'a country', test: /^(country|nation)(name|label)?$/ },
  // A country under its heading in German, French, Spanish or Italian: a region, but no country hint, since
  // its values are then most often in that language, which countries.js does not read.
  { rank: 0, words: 'a country', test: /^(staat|pays|pais|nazione|nacion)$/ },
  { rank: 10, words: 'a region, state or province', test: /^(region|state|province|land|bundesland|provinz|regione|comunidadautonoma)(name|label)?$/ },
  { rank: 20, words: 'a county, shire or department', test: /^(county|shire|department|departement|dept|oblast|landkreis|kreis|provincia)(name|label)?$/ },
  { rank: 30, words: 'a district', test: /^(district|arrondissement|bezirk|distrito|distretto|comarca)(name|label)?$/ },
  { rank: 40, words: 'a hundred or wapentake', test: /^(hundred|wapentake)(name|label)?$/ },
  { rank: 42, words: 'a diocese', test: /^(diocese|bistum|diozese|dioezese|diocesis|diocesi)(name|label)?$/ },
  { rank: 43, words: 'a deanery', test: /^deanery(name|label)?$/ },
  { rank: 45, words: 'a parish, township or commune', test: /^(parish|civilparish|ecclesiasticalparish|township|commune|municipality|gemeinde|kirchspiel|pfarrei|paroisse|parroquia|municipio|parrocchia|comune)(name|label)?$/ },
  // The region the place lies in, of no named kind: the narrowest, after every named kind.
  { rank: 50, words: 'the region the place lies in', test: /^(containedin|within|partof|parent|parentplace|broader|locatedin|isin)(name|label)?$/ },
];
// GeoNames' and gazetteers' administrative levels (admin1, adm2): level 0 is the country, each next
// level one narrower, on the same ranks (adm1 a region, adm2 a county, adm3 a district, adm4 a hundred).
const ADMIN_LEVEL = /^adm(?:in)?([0-4])(name|label)?$/;
/**
 * Whether a heading names a country by its name, unambiguously: country, nation, country_name, Country
 * label. Not adm0 (a code as often as a name), nor a heading that only may hold one (state, land): only
 * such a column's values are read as a lookup's country hint.
 */
export const isCountryHeading = (h) => REGION_KINDS[0].test.test(normaliseHeader(h));
/** The kind of region a normalised heading names, as { rank, words }, or undefined. */
function regionKind(n) {
  const a = ADMIN_LEVEL.exec(n);
  if (a) return { rank: Number(a[1]) * 10, words: `administrative level ${a[1]}` };
  return REGION_KINDS.find((k) => k.test.test(n));
}
/**
 * Whether a heading is one these tools know: a field's (name, lat, id…), one that usually holds the
 * name (place, Site), a kind of region, or a gazetteer's. A one-column file whose first row is none
 * of these may have no heading row at all (input.js, headingDoubt).
 */
export const knownHeading = (h) => { const n = normaliseHeader(h); return BY_HEADING.has(n) || WEAK_NAME.has(n) || !!regionKind(n) || namesGazetteer(n) || n === 'pid'; };
// Headings that are words of a table's own as often as headings: "title", "long" (a road), "label".
const WORDS_TOO = new Set(['title', 'label', 'long', 'names', 'alias', 'breite', 'lange', 'laenge']);
/** Whether a heading is hardly ever a value: one for a name or a coordinate, in full ("latitude", "place name", "Ortsname"), never "town", "x" or "to". */
export const plainHeading = (h) => { const n = normaliseHeader(h); return n.length > 3 && !WORDS_TOO.has(n) && ['name', 'alternativeNames', 'latitude', 'longitude', 'gridref'].includes(BY_HEADING.get(n)); };
/** Whether a heading says that its column names the place: its name (name, toponym; place, Site), or its web address. */
export const namesPlace = (h) => { const n = normaliseHeader(h); return ['name', 'address'].includes(BY_HEADING.get(n)) || WEAK_NAME.has(n) || (namesGazetteer(n) && !otherThing(n)); };
const isLevel = (l) => Number.isInteger(l) && l >= 1;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

/** A cell as text: '' for nothing; a number or true/false as written; a list or object as JSON. */
export function cellText(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}
/** A cell as a list of values: a JSON list's items, or the text split on ; or |. */
function cellList(v) {
  if (Array.isArray(v)) return v.map(cellText).filter(Boolean);
  return cellText(v).split(/[;|]/).map((s) => s.trim()).filter(Boolean);
}

// ---- the World Historical Gazetteer's LP-TSV columns (#42) -------------------------------------------
// fclasses: Linked Places Format's seven classes, written as the LPF reader writes them (a type whose
// identifier is the GeoNames ontology's, lpf.js), so that the LPF writer puts them back in fclasses.
/** A cell's value as one of LPF's feature classes (A, H, L, P, R, S, T; in either case), or undefined: no class is made up. */
export const featureClass = (v) => { const c = cellText(v).toUpperCase(); return Object.hasOwn(FCLASS, c) ? c : undefined; };
/** The PLATO type a feature class is, as the LPF reader makes it. */
const classType = (c) => ({ identifier: GN_CLASS + c, label: FCLASS[c] });
// aat_types: an AAT identifier as the template gives it (300008347), with Linked Places Format's
// prefix (aat:300008347), or as the Getty's own address.
const AAT = /^(?:aat:\s*|https?:\/\/vocab\.getty\.edu\/(?:page\/)?aat\/)?(\d+)$/i;
/** The digits of an AAT identifier in a cell's value, or undefined. */
export const aatId = (v) => AAT.exec(cellText(v))?.[1];
/** The address of an AAT concept, as the LPF reader expands aat:<n>. */
const aatAddress = (n) => expandLpf(`aat:${n}`);
// matches: the prefixes of Linked Places Format's alias table for links (the README's; lpf.js holds
// them beside the vocabulary prefixes, which name no place and are not expanded here).
const LINK_PREFIXES = new Set(['bnf', 'cerl', 'dbp', 'gn', 'gnd', 'gov', 'loc', 'pl', 'tgn', 'viaf', 'wd', 'wp']);
/**
 * The web address a value of a "matches" column names, or undefined when none can be made of it: a
 * full address, an id with a prefix of LPF's alias table (wd:Q90, gn:2988507, tgn:7008038; the prefix
 * in either case), or a World Historical Gazetteer record id (place:gn:2988507), each then put into
 * the form `about` carries (addresses.js, placeAddress: GeoNames and Wikidata each have one form).
 * A bare number, an unknown prefix, an address that is not a place's, and a web page that is not a
 * gazetteer's record (Wikipedia, as for a TEI place's addresses) make none.
 */
export function matchAddress(v) {
  const t = cellText(v);
  const m = /^([A-Za-z]+):(?!\/\/)(\S+)$/.exec(t);
  const full = m && LINK_PREFIXES.has(m[1].toLowerCase()) ? LPF_PREFIXES[m[1].toLowerCase()] + m[2] : t;
  const p = placeAddress(full);
  return p.lost || p.page || !isWebAddress(p.iri) ? undefined : p.iri.trim();
}
/** The basis written on each match a table gives: the table's own statement, not a reviewer's decision. */
export const matchBasis = (fileName, column) => `Given by the table ${fileName} in its column "${column}": the table's own statement, not a reviewer's decision`;
const CCODE = /^[A-Za-z]{2}$/;
// What the values of each LP-TSV field must be for a heading to be read as it, and the words for one that is not.
const LPTSV_FORM = {
  featureClass: { fits: (x) => featureClass(x) !== undefined, words: 'feature classes (A, H, L, P, R, S or T)' },
  aatType: { fits: (x) => aatId(x) !== undefined, words: 'identifiers of the Art & Architecture Thesaurus (such as 300008347)' },
  matches: { fits: (x) => matchAddress(x) !== undefined, words: 'web addresses, or ids with a prefix such as wd: or gn:' },
  countryCodes: { fits: (x) => CCODE.test(x), words: 'two-letter country codes (such as GB)' },
};

function geometryLike(s) {
  try { const g = JSON.parse(s); return !!g && typeof g === 'object' && typeof g.type === 'string'; } catch { return false; }
}

const isField = (f) => typeof f === 'string' && (Object.hasOwn(FIELDS, f) || Object.hasOwn(OTHER, f));
const single = (f) => Object.hasOwn(FIELDS, f) && FIELDS[f].single;

// A heading, normalised, that names one of the gazetteers whose addresses are made from ids.
const PATTERN_GAZETTEER = /^(pleiades|geonames?|wikidata)/;
const gazetteerNamed = (n) => { const g = PATTERN_GAZETTEER.exec(n)?.[1]; return g === 'geoname' ? 'geonames' : g; };
// An id of a gazetteer in a value: its ids' shape, or (Pleiades) its path, /places/<n> (patternId).
const fitsGazetteer = (g, v) => GAZETTEER_PATTERNS[g].shape.test(patternId(v, GAZETTEER_PATTERNS[g].pattern));
const GAZETTEER_WORDS = { pleiades: 'Pleiades', geonames: 'GeoNames', wikidata: 'Wikidata' };

/** The reason shown for the column of row numbers. */
export const ROW_NUMBER_REASON = "made up at your asking: each row's number in the file, so rows added or moved later change the ids";
const UNRECOGNISED = 'the heading is not one these tools recognise, so it is kept in the notes';
/** The reason shown for a column taken as the name because no heading says which column holds the names. */
export const NAME_FALLBACK = 'no heading says which column holds the names, so the first column of words is taken: change it if that is wrong';
/**
 * Guess which column holds what, from the headings and a few rows. Returns { mapping, patterns,
 * suggested, reasons, gazetteer }: the mapping as described at the top of this file (fields as
 * strings), `patterns` (none: a guess never makes an address from an id), and for each column a
 * reason in words, which the page shows beside its guess and the command line prints, and the
 * columns whose headings name a gazetteer (gazetteerColumns). `suggested[column]` is
 * { field: 'address', pattern, gazetteer, fit, sampled } for a column whose heading names Pleiades,
 * GeoNames or Wikidata and at least half of whose sampled values (`fit` of `sampled`) have the shape
 * of that gazetteer's ids, when no column is the address: the column stays a note until the user
 * confirms the pattern, and its reason says so. `headerText` gives, for a column known
 * by its heading and place ("name (column 3)", where two columns share a heading), the heading itself.
 */
export function guessColumns(headers, sampleRows = [], headerText = {}, { ownGeometry = false } = {}) {
  const mapping = Object.create(null), reasons = Object.create(null), taken = new Map();
  const suggested = Object.create(null), levels = Object.create(null), regions = [];
  const values = (h) => sampleRows.map((r) => cellText(r?.[h])).filter(Boolean);
  const norm = (h) => normaliseHeader(Object.hasOwn(headerText, h) ? headerText[h] : h);
  // The column whose heading says outright that it holds the name, if there is one.
  const named = headers.find((h) => h !== FEATURE_ID && BY_HEADING.get(norm(h)) === 'name');
  // A table with a column of ids names its places already: a heading that only ENDS in uri/url/iri
  // (title_uri, source_url: WHG's LP-TSV gives where the NAME was found there, one value for many
  // places) is then not the place's address, which would make every row sharing it one place.
  const hasIdColumn = headers.some((h) => h === FEATURE_ID || BY_HEADING.get(norm(h)) === 'id');
  // Which column is the place's address, where several could be. One whose heading plainly names it (uri,
  // place_url, wikidata) is, unless it names one on fewer rows than a column that only may be it
  // (weakAddress), and on fewer than half: every row without one would be lost (a wikidata column filled
  // on 3 rows of 20, beside a full record_url). Of those that only may, the fullest, a page or a region last.
  const given = Object.create(null);   // column -> how many of the sampled rows give an address in it
  // What a comma is in the latitude and the longitude, by the values of both; and the columns headed so and not read so.
  const comma = commaIs(headers.filter((h) => ['latitude', 'longitude'].includes(BY_HEADING.get(norm(h)))).flatMap(values)), demoted = Object.create(null);
  for (const h of headers) given[h] = values(h).filter(namesAddress).length;
  const plain = headers.filter((h) => { const n = norm(h); return h !== FEATURE_ID && !weakAddress(n) && (BY_HEADING.get(n) === 'address' || GAZETTEER_PREFIX.test(n)) && given[h] > 0 && (2 * given[h] >= values(h).length || namesGazetteer(n)); });
  // The address two rows share, which says that a column is about something else, unless they are a gazetteer's: then the rows are about one place.
  const sharedIn = (h) => { const web = values(h).filter(namesAddress); return web.every((v) => isGazetteerAddress(placeAddress(v).iri)) && !regionOf(norm(h)) ? undefined : web.find((v, i) => web.indexOf(v) !== i); };
  const weak = headers.filter((h) => { const n = norm(h); return weakAddress(n) && given[h] > 0 && (n === 'link' ? 2 * given[h] >= values(h).length : !hasIdColumn) && !otherThing(n) && sharedIn(h) === undefined; })
    .sort((a, b) => weakest(norm(a)) - weakest(norm(b)) || given[b] - given[a]);
  const most = Math.max(0, ...plain.map((h) => given[h]));
  const weakWins = weak.length > 0 && (!plain.length || (!weakest(norm(weak[0])) && most < given[weak[0]] && 2 * most < sampleRows.length));
  const addressColumn = weakWins ? weak[0] : plain[0];
  const byChronos = headers.some((h) => /^chronos_version(_\d+)?$/.test(h));
  for (const h of headers) {
    const n = norm(h);
    let field = h === FEATURE_ID ? 'id' : BY_HEADING.get(n);
    let reason = h === FEATURE_ID ? "the GeoJSON feature's own id" : field ? `the heading "${h}" reads as ${FIELD_WORDS[field]}` : undefined;
    const chronos = byChronos && chronosColumn(h);
    if (chronos) { mapping[h] = chronos.field; reasons[h] = chronos.reason; continue; }
    // "place", "Site", "town": the name, unless another column's heading says it is, or its values are not words.
    if (!field && h !== FEATURE_ID && WEAK_NAME.has(n)) {
      if (named !== undefined) { field = 'note'; reason = `the heading "${h}" could be the place's name, but the column "${named}" is read as the name, so it is kept in the notes`; }
      else if (wordy(values(h))) { field = 'name'; reason = `the heading "${h}" reads as ${FIELD_WORDS.name}`; }
    }
    if (!field && ADDRESS_SUFFIX.test(n) && !GAZETTEER_PREFIX.test(n) && hasIdColumn) { field = 'note'; reason = `the heading "${h}" ends like a web address, but the table has a column of ids, so it is kept in the notes (it is probably where something was found, not the place's own address; to read it as the address, name the column "uri" or "url")`; }
    if ((!field || field === 'address') && weakAddress(n)) {
      const other = otherThing(n), region = regionOf(n), shared = sharedIn(h);
      const could = `the heading "${h}" ${region ? `reads as the web address of ${region.words}` : "could be the place's web address"}`;
      if (other) { field = 'note'; reason = `the heading "${h}" reads as the web address of ${other.words}, not of the place itself, so it is kept in the notes${other.source ? "; if it says where the row's information comes from, it can be read as the source instead" : ''}`; }
      else if (given[h] && addressColumn !== undefined && addressColumn !== h) { field = 'note'; reason = `${could}, but the column "${addressColumn}" is read as the place's, so it is kept in the notes`; }
      else if (shared !== undefined) { field = 'note'; reason = `${could}, but several of the rows looked at give the same one (${shared}), and would all be read as one place, so it is kept in the notes; if those rows are about one place, read it as the place's web address`; }
    } else if (weakWins && plain.includes(h)) { field = 'note'; reason = `the heading "${h}" reads as a web address, but only ${given[h]} of the ${sampleRows.length} rows looked at ${given[h] === 1 ? 'gives' : 'give'} one, and the column "${addressColumn}" gives one in ${given[addressColumn]}, so that is read as the place's web address and this is kept in the notes; to keep these as links, read it as the same place elsewhere`; }
    if (!field && (GAZETTEER_PREFIX.test(n) || ADDRESS_SUFFIX.test(n))) { field = 'address'; reason = `the heading "${h}" reads as a web address`; }
    const vs = values(h);
    const kind = !field && h !== FEATURE_ID ? regionKind(n) : undefined;
    if (kind) {
      // A column of codes (admin1 = 12) is not a region's name: kept in the notes.
      if (vs.length && vs.every(isNumber)) { field = 'note'; reason = `the heading "${h}" reads as ${kind.words}, but its values are numbers, not names, so it is kept in the notes`; }
      else { field = 'within'; reason = `the heading "${h}" reads as ${kind.words}`; regions.push({ h, rank: kind.rank, at: regions.length }); }
    }
    if (field === 'address' || field === 'id') {
      // A column of web addresses is the place's address, whatever it is called (an id column of
      // Pleiades addresses included): at least half of its values must name one, or, when its heading
      // names a gazetteer, one. A stray value then affects only its own row, which becomes a place of
      // its own or is reported (generic.js), where a gazetteer column read as a note would silently
      // make every row one. A column named for an address that holds none is only a note.
      const k = vs.filter(namesAddress).length;
      if (k && (2 * k >= vs.length || (field === 'address' && namesGazetteer(n)))) { field = 'address'; reason = `${reason}, and ${webAddresses(k, vs.length)}`; }
      else if (field === 'address') {
        field = 'note'; reason = vs.length ? `the heading "${h}" reads as a web address, but ${k ? `only ${webAddresses(k, vs.length)}` : `${vs.length === 1 ? 'its one sampled value is not a web address' : `none of its ${vs.length} sampled values is a web address`}`} (http or https), so it is kept in the notes` : `the heading "${h}" reads as a web address, but it is empty in the rows looked at, so it is kept in the notes`;
      }
      // A gazetteer's ids (pleiades_id: 579885): the address can be made from each, once the user
      // confirms the pattern; a bare number is never taken for an address unasked. Web addresses in
      // the column count with the ids, as they are read as addresses, not through the pattern.
      const g = gazetteerNamed(n);
      const fit = g && (field === 'note' || field === 'address') ? vs.filter((v) => fitsGazetteer(g, v)).length : 0;
      if (fit && 2 * (fit + k) >= vs.length) suggested[h] = { field: 'address', pattern: GAZETTEER_PATTERNS[g].pattern, gazetteer: g, fit, sampled: vs.length };
    } else if (!field && n === 'pid') {
      // Pleiades' names.csv and locations.csv give the place each row is about as "pid", its path
      // (/places/579885): at least half of the sampled values must be one for the pattern to be suggested.
      const fit = vs.filter((v) => /^\/places\/\d+$/.test(v)).length;
      if (fit && 2 * fit >= vs.length) { field = 'note'; reason = `the heading "${h}" is Pleiades' for the place a row is about`; suggested[h] = { field: 'address', pattern: GAZETTEER_PATTERNS.pleiades.pattern, gazetteer: 'pleiades', fit, sampled: vs.length }; }
    } else if (field && Object.hasOwn(LPTSV_FORM, field)) {
      // An LP-TSV heading (fclasses, aat_types, matches, ccodes) is read as its field while at least
      // half of the sampled values have its form (a column empty in the sample is read by its heading):
      // a stray value is then reported with its own row, and "matches: yes" or a country's name under
      // "country_code" stays a note.
      const parts = vs.flatMap(cellList), k = parts.filter(LPTSV_FORM[field].fits).length;
      if (parts.length && 2 * k < parts.length) { reason = `the heading "${h}" reads as ${FIELD_WORDS[field]}, but ${k ? `only ${k}` : 'none'} of its ${parts.length} sampled values ${k === 1 ? 'is' : 'are'} ${LPTSV_FORM[field].words}, so it is kept in the notes`; field = 'note'; }
    } else if ((field === 'latitude' || field === 'longitude') && ownGeometry) {
      // GeoJSON features with a geometry of their own: that is the place's location, and a latitude
      // and longitude beside it would give each place a second one.
      reason = `the heading "${h}" reads as ${field}, but the features have a geometry of their own, which is the place's location, so it is kept in the notes`; field = 'note';
    } else if (field === 'latitude' || field === 'longitude') {
      // One number in degrees is enough: a stray value that is not one ("north") is then reported, row by row.
      if (PAIRED[n] && !headers.some((o) => BY_HEADING.get(norm(o)) === PAIRED[n])) { reason = `the heading "${h}" could be a ${field}, but no column is the ${PAIRED[n]}, so it is kept in the notes`; field = 'note'; }
      else if ((comma === 'unsure' || n === 'x' || n === 'y') && decimalComma(vs, comma) && !noDegrees(vs, field, comma)) {
        const v = decimalComma(vs, comma);
        reason = `the heading "${h}" reads as ${field}, but the comma in ${v} may be a decimal comma (${decimalPoint(v, 'decimal')}) or ${comma === 'unsure' ? 'separate thousands' : 'part of a map grid\'s number'}, so it is kept in the notes`; field = 'note'; demoted[h] = reason;
      } else if (noDegrees(vs, field, comma) && vs.some((v) => isNumber(decimalPoint(v, comma)))) { reason = `the heading "${h}" reads as ${field}, but its numbers (such as ${vs.find((v) => isNumber(decimalPoint(v, comma)))}) are too large to be degrees: they may be metres on a map grid, so it is kept in the notes`; field = 'note'; demoted[h] = reason; }
      else if (!vs.some((v) => isDegrees(v, field, comma))) { const was = field; reason = `the heading "${h}" reads as ${field}, but ${vs.length ? 'none of its values is a number in decimal degrees' : 'it is empty in the rows looked at'}, so it is kept in the notes`; field = 'note'; if (vs.length && n.length > 1 && was) demoted[h] = reason; }
      else if (decimalComma(vs, comma)) reason += `; ${commaWords(vs, comma)}`;
    } else if (field === 'wkt') {
      // At least half of its values must be Well-Known Text of a shape on the earth (wktFault): a
      // "coord" column of "48.39,4.52" is not, and neither is Wikidata's Point on the Moon.
      const k = vs.filter((v) => !wktFault(v)).length;
      if (vs.length && (!k || 2 * k < vs.length)) { reason = `the heading "${h}" reads as ${FIELD_WORDS.wkt}, but ${k ? `only ${k}` : 'none'} of its ${vs.length} sampled values ${k === 1 ? 'is' : 'are'} Well-Known Text of a shape on the earth (such as POINT(12.5 41.9)), so it is kept in the notes`; field = 'note'; }
      else if (vs.length) reason = `${reason}, and ${k === vs.length ? `all ${k} of its sampled values are` : `${k} of its ${vs.length} sampled values are`} Well-Known Text`;
    } else if (field === 'geometry') {
      if (!vs.length || !vs.every(geometryLike)) { reason = `the heading "${h}" reads as a geometry, but its values are not GeoJSON geometries, so it is kept in the notes`; field = 'note'; }
    } else if (field === 'gridref') {
      // At least half of its values must be grid references (gridref.js); letters alone count here,
      // and a missing value's marker (NA, N/A, NULL) is not a value.
      const gv = vs.filter((v) => !isMissingMarker(v)), k = gv.filter((v) => !parseGridRef(v).error).length;
      if (gv.length && 2 * k < gv.length) { reason = `the heading "${h}" reads as ${FIELD_WORDS.gridref}, but ${k ? `only ${k}` : 'none'} of its ${gv.length} sampled values ${k === 1 ? 'is' : 'are'} a grid reference (such as TQ 33760 80560, or O 15 34), so it is kept in the notes`; field = 'note'; }
    }
    // A column whose heading says nothing, at least half of whose values are grid references with digits.
    if (!field && vs.length && 2 * vs.filter(looksLikeGridRef).length >= vs.length) {
      const k = vs.filter(looksLikeGridRef).length;
      field = 'gridref'; reason = `${k === vs.length ? (k === 1 ? 'its one sampled value is a grid reference' : `all ${k} of its sampled values are grid references`) : `${k} of its ${vs.length} sampled values ${k === 1 ? 'is a grid reference' : 'are grid references'}`} (such as TQ 33760 80560, or O 15 34)`;
    }
    if (field && single(field) && taken.has(field)) { reason = `${reason}, but ${FIELD_WORDS[field]} is already column "${taken.get(field)}", so it is kept in the notes`; field = 'note'; }
    if (!field) { field = 'note'; reason = UNRECOGNISED; }
    if (single(field)) taken.set(field, h);
    mapping[h] = field; reasons[h] = reason;
  }
  // The containing regions, widest first by the kind their headings name (in the file's order where
  // two are of one kind), numbered 1 to n.
  regions.sort((a, b) => a.rank - b.rank || a.at - b.at).forEach(({ h }, i) => {
    levels[h] = i + 1;
    reasons[h] += regions.length === 1 ? ', at level 1' : `, the ${i === 0 ? 'widest' : i === regions.length - 1 ? 'narrowest' : ordinal(i + 1)} of the ${regions.length} regions, so at level ${i + 1} (1 is the widest)`;
  });
  // A suggestion only when no other column is the address already: one column only can be.
  for (const h of Object.keys(suggested)) if (Object.keys(mapping).some((c) => c !== h && mapping[c] === 'address')) delete suggested[h];
  // No heading says which column holds the names, and none holds the places' addresses: the first
  // column of words no heading claimed is taken as the name, and its reason says it is a guess.
  const read = Object.values(mapping);
  if (!read.includes('name') && !read.includes('address')) {
    const h = headers.find((c) => c !== FEATURE_ID && mapping[c] === 'note' && reasons[c] === UNRECOGNISED && !Object.hasOwn(suggested, c) && nameLike(values(c)));
    if (h !== undefined) { mapping[h] = 'name'; reasons[h] = NAME_FALLBACK; }
  }
  for (const [h, s] of Object.entries(suggested)) {
    const have = s.fit === s.sampled ? (s.sampled === 1 ? 'its one sampled value has' : `all ${s.sampled} of its sampled values have`) : `${s.fit} of its ${s.sampled} sampled values have`;
    reasons[h] += mapping[h] === 'address'
      ? `; ${have} the form of ${GAZETTEER_WORDS[s.gazetteer]} ids, which are made into web addresses with the pattern ${s.pattern} once you confirm that pattern, and are kept in the notes until then`
      : `; but ${have} the form of ${GAZETTEER_WORDS[s.gazetteer]} ids, so it can be read as the place's web address, made with the pattern ${s.pattern}, once you confirm that pattern`;
  }
  return { mapping, patterns: Object.create(null), levels, splits: Object.create(null), figures: Object.create(null), suggested, reasons, demoted, gazetteer: gazetteerColumns(headers, headerText) };
}
/** What a comma is in the latitude and longitude of a mapping (commaIs), by the sampled values of both. */
export const commaOf = (mapping, sampleRows = []) => commaIs(Object.keys(mapping).filter((h) => mapping[h] === 'latitude' || mapping[h] === 'longitude').flatMap((h) => sampleRows.map((r) => cellText(r?.[h])).filter(Boolean)));
const LOCATES = ['wkt', 'geometry', 'gridref'];
/**
 * The columns headed as a latitude or longitude whose values could not be read as one, and which the mapping keeps
 * as notes: { column: why }, none where another column gives the place's location. To be said: the table has
 * coordinates, and no place gets one.
 */
export function keptCoordinates(headers, sampleRows, headerText, mapping, options) {
  const out = Object.create(null), read = Object.values(mapping);
  if (LOCATES.some((f) => read.includes(f)) || (read.includes('latitude') && read.includes('longitude'))) return out;
  for (const [h, why] of Object.entries(guessColumns(headers, sampleRows, headerText, options).demoted)) if (mapping[h] === 'note') out[h] = why;
  return out;
}
/** What is said of a column of coordinates written with decimal commas: "numbers with a decimal comma: 51,5413 is read as 51.5413". */
export const commaWords = (vs, comma = commaIs(vs)) => { const v = decimalComma(vs, comma); return v === undefined ? '' : `numbers with a decimal comma: ${v} is read as ${decimalPoint(v, comma)}`; };
// ---- dates told by their values (plato-tools#42, "First mentioned") ---------------------------------------
const YEAR = /^-?\d{3,4}(\.0+)?$/;
const YEARS = /^(\d{3,4})\s*[-–—]\s*(\d{3,4})$/;
// A year from 500 to 2100, a range of them, an ISO date, a year said to be about, before or after, or a century.
const DATED = (v) => { const y = YEAR.test(v) ? Number(v) : NaN, r = YEARS.exec(v);
  return (y >= 500 && y <= 2100) || (r && Number(r[1]) <= Number(r[2])) || /^\d{4}-\d{2}-\d{2}$/.test(v)
    || /^(c\.?|ca\.?|circa|about|before|after|um|vor|nach|vers|avant|apr[eè]s)\s*\d{3,4}$/i.test(v) || /^\d{1,2}(st|nd|rd|th|\.|e|er|ème)?\s*(century|cent\.?|c\.?|jh\.?|jahrhundert|si[eè]cle)$/i.test(v); };
// Headings of plain numbers that are something else than years.
const COUNTED = /(pop|inhab|people|house|hearth|famil|taxpay|elev|alt|height|depth|dist|area|size|length|width|count|total|number|num|nr|qty|cost|price|value|sum|page|folio|sheet|map|code|id|ref|einwohner|hohe|seite|habit|pagina|nummer)|^nos?$/;
// Numbers that run on by one (1500, 1501, 1502) count the rows, and date nothing.
const running = (vs) => vs.length > 2 && vs.every((v, i) => /^\d+$/.test(v) && (!i || Number(v) === Number(vs[i - 1]) + 1));
/**
 * The columns kept as notes whose values look like dates although their heading does not say so ("First
 * mentioned": 1212, 1259…), as { column: { fit, sampled } }, for the user to be asked: never read as
 * dates unasked, since a column of years may date anything. At least three in four of the sampled
 * values must read as one, and none is suggested where a column is the date, the earliest or the latest.
 */
export function datedColumns(mapping, sampleRows = [], headerText = {}) {
  const out = Object.create(null);
  if (Object.values(mapping).some((f) => ['date', 'start', 'end'].includes(f))) return out;
  for (const [h, f] of Object.entries(mapping)) {
    if (f !== 'note' || COUNTED.test(normaliseHeader(Object.hasOwn(headerText, h) ? headerText[h] : h))) continue;
    const vs = sampleRows.map((r) => cellText(r?.[h])).filter(Boolean), fit = vs.filter(DATED).length;
    if (fit && 4 * fit >= 3 * vs.length && !running(vs)) out[h] = { fit, sampled: vs.length };
  }
  return out;
}
// "Modern name", "Old spellings", "Latin form": a heading of names other than the one the table gives first.
const OTHERWISE = /(modern|present|current|today|other|old|former|earlier|later|alternat|alt|variant|histor|latin|local|native|standard|official).*(names?|spellings?|forms?|toponyms?)$/;
/**
 * The columns kept as notes whose headings say they hold other names of the places ("Modern name?"), as
 * [column…], for the user to be asked, as for dates (datedColumns): never read so unasked, since a modern
 * name may be another place's. At least half of the sampled values must have letters in them, and none a web address.
 */
export function renamedColumns(mapping, sampleRows = [], headerText = {}) {
  if (!Object.values(mapping).includes('name')) return [];
  return Object.keys(mapping).filter((h) => {
    if (mapping[h] !== 'note' || !OTHERWISE.test(normaliseHeader(Object.hasOwn(headerText, h) ? headerText[h] : h))) return false;
    const vs = sampleRows.map((r) => cellText(r?.[h])).filter(Boolean);
    return vs.length > 0 && 2 * vs.filter((v) => /\p{L}/u.test(v)).length >= vs.length && !vs.some((v) => /^https?:/i.test(v));
  });
}
// A row that sums the table up and is no place: "Total", "Grand total", "Total: 12", or a count of the table's own ("12 places").
const SUMS = /^((grand |sub-? ?)?totals?|sum|summe|gesamt(summe)?|totale|totaal|somme|suma)\s*[:.]?$|^(grand )?total\s*[:=(]?\s*\d[\d,. ]*\)?$/i, COUNTS = /^\d[\d,]* (places?|rows?|records?|entries|items?|names?|sites?|settlements?)\.?$/i;
/** Whether the last row of a table looks like its total, and no place: its cells with something in them, or null. For the user to be asked; never left out unasked. */
export function totalRow(cells) {
  const filled = cells.filter(Boolean);
  return filled.length && filled.length <= Math.max(3, cells.length / 2) && (SUMS.test(filled[0]) || filled.some((v) => COUNTS.test(v))) ? filled : null;
}
/**
 * The years a date written as nothing but a year, two years, or a day gives: "1212" is from 1212 to 1212
 * and "1212–1259" from the one to the other (as the LPF reader reads a citation's year); any other date
 * ("c. 1212", "13th century") gives none, and is carried as written alone.
 */
export function yearsOf(v) {
  if (YEAR.test(v)) return { startEarliest: pad(v), endLatest: pad(v) };
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) return { startEarliest: v, endLatest: v };
  const r = YEARS.exec(v);
  return r && Number(r[1]) <= Number(r[2]) ? { startEarliest: pad(r[1]), endLatest: pad(r[2]) } : {};
}
/** Each column's first sampled value that yearsOf reads nothing from: were the column the date, what Chronos could work out the days of (src/page/column-dates.js). */
export function wordedDates(headers, sampleRows = []) {
  const out = Object.create(null);
  for (const h of headers) { const v = sampleRows.map((r) => cellText(r?.[h])).find((x) => x && yearsOf(x).startEarliest === undefined); if (v !== undefined) out[h] = v; }
  return out;
}
// What Chronos adds to a table (src/engine/chronos/column.js, ADDED; plato-tools dates), told by its version's column. The earliest and
// latest are read as such by their headings; why, and what stopped a date, are kept as notes; the rest say the same again, and are left out.
const CHRONOS_KEPT = /^(date_explanation|date_assumptions|date_problem|chronos_version)(_\d+)?$/, CHRONOS_AGAIN = /^(date_as_written|date_in_full|date_calendar|date_status|date_readings)(_\d+)?$/;
/** How a column that Chronos added is read, but the earliest and latest: { field, reason }; or null. */
export const chronosColumn = (h) => (CHRONOS_KEPT.test(h) ? { field: 'note', reason: 'added by Chronos, which worked out the days: how it read the date, kept in the notes' }
  : CHRONOS_AGAIN.test(h) ? { field: 'skip', reason: 'added by Chronos, which worked out the days: it says again what other columns give, so it is left out' } : null);
/**
 * The column a mapping reads as the address only because its heading ends like one (my_url, link): the
 * guess, whether made here or given back unchanged (as the page gives every mapping). A plain heading
 * (uri, wikidata), a pattern, or a column the guess would not have taken is not one: undefined.
 */
export function guessedAddress(headers, sampleRows, headerText = {}, mapping = {}, patterns = {}, options) {
  const h = headers.find((c) => mapping[c] === 'address');
  if (h === undefined || h === FEATURE_ID || Object.hasOwn(patterns, h) || !weakAddress(normaliseHeader(Object.hasOwn(headerText, h) ? headerText[h] : h))) return undefined;
  return guessColumns(headers, sampleRows, headerText, options).mapping[h] === 'address' ? h : undefined;
}
// How many of a column's sampled values are web addresses: "49 of its 50 sampled values are web addresses".
const webAddresses = (k, n) => (n === 1 ? 'its one sampled value is a web address' : k === n ? `all ${n} of its sampled values are web addresses` : `${k} of its ${n} sampled values ${k === 1 ? 'is a web address' : 'are web addresses'}`);

/**
 * The mapping to use: `saved` (a mapping given, from --columns or the page), checked against the
 * columns there are, else the guess. Returns { mapping, patterns, suggested, reasons, problems,
 * gazetteer } (guessColumns), each problem { kind, example } of a kind in GENERIC_KINDS. A column
 * the saved mapping leaves out, or maps to something that is not a field, or to a pattern that
 * cannot be used (addresses.js, patternProblem: a World Historical Gazetteer pattern among them), is
 * kept in the notes, so that nothing is lost or claimed. With a saved mapping, `suggested` holds the
 * guess's suggestions for the columns it keeps as notes, when it has no address column.
 */
export function resolveColumns(headers, sampleRows, saved, headerText, options) {
  // A table of figures: its columns are the mapping, and its description (`table`) goes back beside it.
  const spec = figuresSpec(saved);
  if (spec) return { ...resolveColumns(headers, sampleRows, spec.columns, headerText, options), table: spec.table };
  if (saved === undefined || saved === null) return { ...guessColumns(headers, sampleRows, headerText, options), problems: [] };
  const problems = [];
  if (typeof saved !== 'object' || Array.isArray(saved)) {
    problems.push({ kind: 'generic-mapping', example: 'the mapping given is not a JSON object of column names and fields; the guess is used instead' });
    return { ...guessColumns(headers, sampleRows, headerText, options), problems };
  }
  const mapping = Object.create(null), patterns = Object.create(null), reasons = Object.create(null), taken = new Map();
  const levels = Object.create(null), splits = Object.create(null), figures = Object.create(null), usedLevels = new Map(), unlevelled = [];
  const values = (h) => (sampleRows || []).map((r) => cellText(r?.[h])).filter(Boolean);
  for (const h of headers) {
    if (!Object.hasOwn(saved, h)) {
      mapping[h] = 'note'; reasons[h] = 'the mapping given does not name this column, so it is kept in the notes';
      problems.push({ kind: 'generic-mapping-missing-column', example: h });
      continue;
    }
    // A field, or { field, pattern }: the pattern only for the address.
    const given = saved[h];
    const entry = given !== null && typeof given === 'object' && !Array.isArray(given);
    const f = entry ? given.field : given, pattern = entry && Object.hasOwn(given, 'pattern') ? given.pattern : undefined;
    if (!isField(f)) {
      mapping[h] = 'note'; reasons[h] = `the mapping given says ${JSON.stringify(f)}, which is not a field, so it is kept in the notes`;
      problems.push({ kind: 'generic-mapping', example: `${h}: ${JSON.stringify(f)} is not one of ${[...Object.keys(FIELDS), ...Object.keys(OTHER)].join(', ')}` });
      continue;
    }
    if (pattern !== undefined) {
      const why = f !== 'address' ? `a pattern makes the place's web address, so it goes with "address", not "${f}"` : patternProblem(pattern);
      if (why) {
        mapping[h] = 'note'; reasons[h] = `the mapping given has a pattern for it that cannot be used (${why}), so it is kept in the notes`;
        problems.push({ kind: 'generic-mapping', example: `${h}: ${why}` });
        continue;
      }
    }
    if (single(f) && taken.has(f)) {
      mapping[h] = 'note'; reasons[h] = `the mapping given also maps column "${taken.get(f)}" to ${f}, which one column only can be, so this one is kept in the notes`;
      problems.push({ kind: 'generic-mapping', example: `${h}: ${f} is already column "${taken.get(f)}"` });
      continue;
    }
    // A level goes with "within"; a separator, levels and firstIsName with "split".
    const misplaced = entry ? Object.keys(given).filter((k) => (k === 'level' && f !== 'within') || ((k === 'separator' && f !== 'split' && f !== 'attribute') || ((k === 'levels' || k === 'firstIsName') && f !== 'split'))) : [];
    const bad = misplaced.length ? `${misplaced.map((k) => `"${k}"`).join(' and ')} ${misplaced.length === 1 ? 'goes' : 'go'} with ${misplaced.includes('level') ? '"within"' : '"split"'}, not "${f}"`
      : f === 'within' && entry && Object.hasOwn(given, 'level') && !isLevel(given.level) ? `the level ${JSON.stringify(given.level)} is not a whole number of 1 or more (1 is the widest)`
        : f === 'split' ? splitProblem(given) : null;
    const wrong = bad || (entry ? figureEntryProblem(f, given) : null);
    if (wrong) {
      mapping[h] = 'note'; reasons[h] = `the mapping given cannot be used for it (${wrong}), so it is kept in the notes`;
      problems.push({ kind: 'generic-mapping', example: `${h}: ${wrong}` });
      continue;
    }
    if (entry && FIGURE_FIELDS.has(f)) {
      const { dimension, measure, coordinates, totalOf, attribute, separator } = given;
      figures[h] = Object.assign(Object.create(null), dimension !== undefined ? { dimension } : {}, attribute !== undefined ? { attribute } : {}, f === 'attribute' && separator !== undefined ? { separator } : {}, measure !== undefined ? { measure } : {}, coordinates !== undefined ? { coordinates: { ...coordinates } } : {}, totalOf !== undefined ? { totalOf: [...totalOf] } : {});
    }
    if (f === 'within' && entry && Object.hasOwn(given, 'level')) {
      // Two columns cannot be one level: the second is kept in the notes.
      if (usedLevels.has(given.level)) {
        mapping[h] = 'note'; reasons[h] = `the mapping given puts it at level ${given.level}, which is already the column "${usedLevels.get(given.level)}", so it is kept in the notes`;
        problems.push({ kind: 'generic-within-same-level', example: `${h}: level ${given.level} is already the column "${usedLevels.get(given.level)}"` });
        continue;
      }
      usedLevels.set(given.level, h); levels[h] = given.level;
    } else if (f === 'within') unlevelled.push(h);
    if (f === 'split') {
      const s = { separator: given.separator, levels: given.levels, firstIsName: given.firstIsName === true };
      // No levels given: as many as the most parts a sampled value has, numbered widest (the last part) first.
      if (s.levels === undefined) { const most = Math.max(0, ...values(h).map((v) => splitParts(v, s.separator).length - (s.firstIsName ? 1 : 0))); s.levels = Array.from({ length: most }, (_, i) => most - i); }
      const clash = s.levels.find((l) => usedLevels.has(l));
      if (clash !== undefined) {
        mapping[h] = 'note'; reasons[h] = `the mapping given splits it into level ${clash}, which is already the column "${usedLevels.get(clash)}", so it is kept in the notes`;
        problems.push({ kind: 'generic-within-same-level', example: `${h}: level ${clash} is already the column "${usedLevels.get(clash)}"` });
        continue;
      }
      for (const l of s.levels) usedLevels.set(l, h);
      splits[h] = s;
    }
    if (single(f)) taken.set(f, h);
    mapping[h] = f; reasons[h] = h === ROW_NUMBER && f === 'id' && numbersRows(saved) ? ROW_NUMBER_REASON : pattern === undefined ? 'as the mapping given says' : `as the mapping given says, with each address made from the column's value through the pattern ${pattern}`;
    if (pattern !== undefined) patterns[h] = pattern;
  }
  // A "within" column given no level: the next level free, in the file's order, after those given.
  for (const h of unlevelled) {
    const l = Math.max(0, ...usedLevels.keys()) + 1;
    usedLevels.set(l, h); levels[h] = l;
    reasons[h] = `as the mapping given says; it gives no level, so it is at level ${l}, the next free (1 is the widest)`;
  }
  for (const k of Object.keys(saved)) if (!headers.includes(k)) problems.push({ kind: 'generic-mapping-unknown-column', example: k });
  const suggested = Object.create(null);
  if (!Object.values(mapping).includes('address')) {
    const guess = guessColumns(headers, sampleRows, headerText, options);
    for (const [h, s] of Object.entries(guess.suggested)) if (mapping[h] === 'note') suggested[h] = s;
  }
  return { mapping, patterns, levels, splits, figures, suggested, reasons, problems, gazetteer: gazetteerColumns(headers, headerText) };
}

// The keys a figure role takes in its entry, and what is wrong with an entry that has others or has them wrongly.
const FIGURE_KEYS = { dimension: ['dimension'], value: ['measure'], figure: ['coordinates', 'measure', 'totalOf'], attribute: ['attribute', 'separator'] };
const text = (v) => typeof v === 'string' && v.trim() !== '';
/** What is wrong with the figure keys of an entry of a saved mapping ("dimension", "measure", "coordinates", "totalOf"), in words, or null. */
function figureEntryProblem(f, given) {
  const own = FIGURE_KEYS[f] || [];
  if (f === 'attribute') {
    if (!text(given.attribute)) return 'an attribute column needs the attribute\'s name as text: {"field": "attribute", "attribute": "status"}';
    if (Object.hasOwn(given, 'separator') && (typeof given.separator !== 'string' || given.separator === '')) return 'the separator must be text, such as ";"';
  }
  for (const k of ['dimension', 'measure', 'coordinates', 'totalOf', 'attribute']) {
    if (!Object.hasOwn(given, k)) continue;
    if (!own.includes(k)) return `"${k}" goes with ${k === 'dimension' ? '"dimension"' : k === 'attribute' ? '"attribute"' : k === 'measure' ? '"value" or "figure"' : '"figure"'}, not "${f}"`;
  }
  if (Object.hasOwn(given, 'dimension') && !text(given.dimension)) return 'the dimension\'s name must be text, such as "occupation"';
  if (Object.hasOwn(given, 'measure') && !text(given.measure)) return 'the measure\'s name must be text, such as "persons"';
  if (Object.hasOwn(given, 'coordinates')) {
    const c = given.coordinates;
    if (!isObject(c) || !Object.keys(c).length) return 'its coordinates must be an object naming a code for each dimension, {"occupation": "Farmers"}';
    for (const [d, v] of Object.entries(c)) if (!text(d) || !(text(v) || typeof v === 'number')) return `the coordinate ${JSON.stringify(d)} must be given a code as text, such as "Farmers"`;
  }
  if (Object.hasOwn(given, 'totalOf')) {
    const t = given.totalOf;
    if (!Array.isArray(t) || !t.length || !t.every(text) || new Set(t).size !== t.length) return 'totalOf must be a list of the columns this one is the printed total of, each once, such as ["Farmers", "Miners"]';
  }
  return null;
}

/** What is wrong with a "split" entry of a saved mapping, in words, or null when nothing is. */
function splitProblem(given) {
  if (given === null || typeof given !== 'object') return 'a split needs a separator: {"field": "split", "separator": ", ", "levels": [3, 2, 1]}';
  if (typeof given.separator !== 'string' || given.separator === '') return 'a split needs a separator, such as ", "';
  if (given.levels !== undefined && (!Array.isArray(given.levels) || !given.levels.length || !given.levels.every(isLevel))) return `its levels ${JSON.stringify(given.levels)} are not a list of whole numbers of 1 or more, narrowest first, such as [3, 2, 1]`;
  if (given.levels !== undefined && new Set(given.levels).size !== given.levels.length) return `its levels ${JSON.stringify(given.levels)} name one level twice`;
  if (given.firstIsName !== undefined && typeof given.firstIsName !== 'boolean') return 'firstIsName is true or false';
  return null;
}

/**
 * The levels the page's selector offers a "within" column at `level`, given every level in use
 * (`used`, a split's included): 1 to the highest in use, or one for each, whichever is more, so a
 * gapped mapping ({1, 3, 6}) reaches its highest (6) from any column.
 */
export function levelChoices(level, used = []) {
  const top = Math.max(level, ...used, used.length);
  return Array.from({ length: top }, (_, k) => k + 1);
}
/**
 * A mapping and its patterns (resolveColumns) as the one JSON object to save and give back (with
 * --columns, or on the page): each column's field, or { field: 'address', pattern } for a column
 * whose addresses are made through a pattern.
 */
export function mappingToSave(mapping, patterns = {}, levels = {}, splits = {}, figures = {}) {
  const out = Object.create(null);
  for (const [h, f] of Object.entries(mapping)) {
    if (f === 'address' && Object.hasOwn(patterns, h)) out[h] = { field: f, pattern: patterns[h] };
    else if (FIGURE_FIELDS.has(f) && Object.hasOwn(figures, h) && Object.keys(figures[h]).length) out[h] = { field: f, ...figures[h] };
    else if (f === 'within' && Object.hasOwn(levels, h)) out[h] = { field: f, level: levels[h] };
    // No levels (no sampled cell had a part): left out, as --columns refuses an empty list and guesses them again.
    else if (f === 'split' && Object.hasOwn(splits, h)) out[h] = { field: f, separator: splits[h].separator, ...(splits[h].levels.length ? { levels: [...splits[h].levels] } : {}), firstIsName: !!splits[h].firstIsName };
    else out[h] = f;
  }
  return out;
}

// ---- splitting a column into levels -------------------------------------------------------------
// A column such as "Rotherhithe, Surrey, England" (narrowest first, as such columns usually are),
// mapped as { field: 'split', separator, levels, firstIsName }: each row's cell is split on the
// separator, the first part taken as the place's name if firstIsName, and the rest given, narrowest
// first, to the levels (positional, 1 the widest: [3, 2, 1] for parish, county, country). It is a
// transform of the mapping and of each row, made before applyColumns: expandSplits makes, once, a
// mapping in which each part is a column of its own (a "within" column at its level, the name part a
// "name" column), and splitRow fills those columns from each row. Parts beyond the levels given are
// reported (generic-split-extra-parts), naming them. A row with fewer parts leaves the widest levels
// empty for that row.
const PART = '\u0000';   // joins a split column's name and its part's, in a name no file's heading has
/** A cell's parts, split on the separator (spaces around it not counting, unless it is all space), each trimmed. */
function splitParts(v, separator) {
  const text = cellText(v);
  if (!text) return [];
  const sep = separator.trim() || separator;
  return text.split(sep).map((x) => x.trim());
}
/** One cell split: { name, parts: [{ level, value }] (empty parts left out), extra: [the parts beyond the levels] }. */
export function splitCell(v, { separator, levels, firstIsName = false }) {
  const all = splitParts(v, separator);
  const name = firstIsName ? all.shift() : undefined;
  return {
    ...(name ? { name } : {}),
    parts: levels.slice(0, all.length).map((level, i) => ({ level, value: all[i] })).filter((p) => p.value !== ''),
    extra: all.slice(levels.length).filter(Boolean),
  };
}
/**
 * The mapping applyColumns reads, with each split column made into its parts: { mapping, levels, from },
 * `levels` the level of each "within" column (a split's parts included), `from` the column each
 * part came from. The name part is the place's name, or one of its other names when another column
 * (or an earlier split) is the name.
 */
export function expandSplits(mapping, levels = {}, splits = {}) {
  const m = Object.create(null), lv = Object.create(null), from = Object.create(null);
  let named = Object.values(mapping).includes('name');
  for (const [h, f] of Object.entries(mapping)) {
    if (f !== 'split' || !Object.hasOwn(splits, h)) { m[h] = f; if (f === 'within' && Object.hasOwn(levels, h)) lv[h] = levels[h]; continue; }
    const s = splits[h];
    if (s.firstIsName) { const k = h + PART + 'name'; m[k] = named ? 'alternativeNames' : 'name'; named = true; from[k] = h; }
    for (const l of s.levels) { const k = h + PART + l; m[k] = 'within'; lv[k] = l; from[k] = h; }
  }
  return { mapping: m, levels: lv, from };
}
/** A row with each split column's parts as the columns expandSplits makes; parts beyond the levels are reported. */
export function splitRow(row, splits = {}, { report = () => {}, where = '' } = {}) {
  const cols = Object.keys(splits);
  if (!cols.length) return row;
  const out = Object.assign(Object.create(null), row);
  for (const h of cols) {
    const { name, parts, extra } = splitCell(row[h], splits[h]);
    if (name !== undefined) out[h + PART + 'name'] = name;
    for (const p of parts) out[h + PART + p.level] = p.value;
    if (extra.length) report('generic-split-extra-parts', `${where}, ${h}: ${extra.map((x) => `"${x}"`).join(', ')} (${splits[h].levels.length} ${splits[h].levels.length === 1 ? 'level' : 'levels'} given)`);
  }
  return out;
}

// ---- one row through the mapping ------------------------------------------------------------------
const ISO_OR_YEAR = /^-?\d{4,}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2})?Z?)?)?)?$/;
const LANGUAGE = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{1,8})*$/;
const GEOJSON_TYPES = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);
// A year of fewer than four digits is padded to four ('921' -> '0921', '-50' -> '-0050'), as the
// LPF reader does; anything else must already be a year of four or more digits or an ISO date.
// One written with .0 (1300.0), as pandas and the like write a column of years with a gap in it, is the year.
const pad = (given) => { const s = given.replace(/^(-?\d+)\.0+$/, '$1'); return /^-?\d{1,3}$/.test(s) ? (s.startsWith('-') ? '-' + s.slice(1).padStart(4, '0') : s.padStart(4, '0')) : s; };
/** Whether a start (a year or an ISO date, as ISO_OR_YEAR takes it) is after an end, as far as both say: 1300-06 is not after 1300. */
function isAfter(start, end) {
  const parts = (d) => { const m = /^(-?\d+)(.*)$/.exec(d); return [Number(m[1]), m[2]]; };
  const [y1, rest1] = parts(start), [y2, rest2] = parts(end), n = Math.min(rest1.length, rest2.length);
  return y1 !== y2 ? y1 > y2 : rest1.slice(0, n) > rest2.slice(0, n);
}
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };
const inRange = (lon, lat) => Number.isFinite(lon) && Number.isFinite(lat) && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90;

/**
 * What is wrong with a GeoJSON geometry's coordinates, in words, or null when nothing is (RFC 7946):
 * every position is two or three finite numbers, a longitude from -180 to 180 and a latitude from
 * -90 to 90; a LineString has at least two positions; a Polygon's rings each have at least four
 * and end where they begin; a Multi form is a list of these. { range: true } when the only fault
 * is a position off the earth.
 */
export function geometryFault(type, coordinates) {
  const position = (p, at) => {
    if (!Array.isArray(p) || (p.length !== 2 && p.length !== 3)) return { why: `${at} is ${Array.isArray(p) ? `${p.length} numbers, not two or three` : `not a list of numbers (${cellText(p).slice(0, 40)})`}` };
    if (!p.every((x) => typeof x === 'number' && Number.isFinite(x))) return { why: `${at} is not all numbers (${JSON.stringify(p).slice(0, 60)})` };
    const [lon, lat] = p;
    if (lon < -180 || lon > 180) return { why: `${at} has longitude ${lon}, outside -180 to 180`, range: true };
    if (lat < -90 || lat > 90) return { why: `${at} has latitude ${lat}, outside -90 to 90`, range: true };
    return null;
  };
  const list = (a, at, min, what, each) => {
    if (!Array.isArray(a)) return { why: `${at} is not a list` };
    if (a.length < min) return { why: `${at} has ${a.length} ${what}, fewer than ${min}` };
    for (const [i, x] of a.entries()) { const f = each(x, `${what.replace(/s$/, '')} ${i + 1}${at === 'the geometry' ? '' : ` of ${at}`}`); if (f) return f; }
    return null;
  };
  const line = (a, at) => list(a, at, 2, 'positions', position);
  const ring = (a, at) => list(a, at, 4, 'positions', position)
    || (JSON.stringify(a[0]) !== JSON.stringify(a[a.length - 1]) ? { why: `${at} does not end where it begins, so it is not closed` } : null);
  const polygon = (a, at) => list(a, at, 1, 'rings', ring);
  const top = 'the geometry';
  switch (type) {
    case 'Point': return position(coordinates, 'the point');
    case 'MultiPoint': return list(coordinates, top, 1, 'positions', position);
    case 'LineString': return line(coordinates, top);
    case 'MultiLineString': return list(coordinates, top, 1, 'lines', line);
    case 'Polygon': return polygon(coordinates, top);
    case 'MultiPolygon': return list(coordinates, top, 1, 'polygons', polygon);
    default: return { why: `type ${JSON.stringify(type)}` };
  }
}

/**
 * What is wrong with a cell of Well-Known Text, in words, or null when nothing is: it must be a
 * POINT, MULTIPOINT, LINESTRING, MULTILINESTRING, POLYGON or MULTIPOLYGON (with Z, M or ZM, or
 * EMPTY; after SRID=4326; if EWKT names one; in any case, as Wikidata writes "Point(12.5 41.9)"),
 * of well-formed coordinates on the earth, longitude first, as for GeoJSON (geometryFault, whose
 * `range` it passes on). A GEOMETRYCOLLECTION is refused as a GeoJSON one is; so is a point on
 * another globe (Wikidata writes the globe's address first).
 */
export function wktFault(text) {
  let t = String(text).trim();
  if (/^<[^>]*>/.test(t)) return { why: `it names another globe (${t.match(/^<([^>]*)>/)[1]}), not the earth` };
  const srid = /^SRID=(\d+);/i.exec(t);
  if (srid) { if (srid[1] !== '4326') return { why: `it is in the reference system SRID ${srid[1]}, not WGS 84 longitude and latitude (4326)` }; t = t.slice(srid[0].length); }
  const head = /^([A-Za-z]+)\s*(ZM|Z|M)?\s*/i.exec(t);
  if (!head) return { why: 'it is not Well-Known Text (such as POINT(12.5 41.9))' };
  const type = head[1].toUpperCase(), dims = (head[2] || '').toUpperCase();
  const GEO = { POINT: 'Point', MULTIPOINT: 'MultiPoint', LINESTRING: 'LineString', MULTILINESTRING: 'MultiLineString', POLYGON: 'Polygon', MULTIPOLYGON: 'MultiPolygon' };
  if (type === 'GEOMETRYCOLLECTION') return { why: 'a GEOMETRYCOLLECTION, which PLATO does not take' };
  if (!GEO[type]) return { why: 'it is not Well-Known Text (such as POINT(12.5 41.9))' };
  let rest = t.slice(head[0].length);
  if (/^EMPTY$/i.test(rest)) return { why: `an empty ${type}` };
  // Nested lists of positions, each position two to four numbers separated by spaces.
  let i = 0;
  const bad = () => { throw new Error(); };
  const space = () => { while (i < rest.length && /\s/.test(rest[i])) i++; };
  const number = () => { space(); const m = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(rest.slice(i)); if (!m) bad(); i += m[0].length; return Number(m[0]); };
  const position = () => { const p = [number(), number()]; space(); while (i < rest.length && /[\d+.-]/.test(rest[i])) { p.push(number()); space(); } return p; };
  const list = (item) => {
    space(); if (rest[i] !== '(') bad(); i++;
    const out = [item()];
    for (space(); rest[i] === ','; space()) { i++; out.push(item()); }
    if (rest[i] !== ')') bad(); i++;
    return out;
  };
  // A MULTIPOINT's points may be written with or without brackets of their own.
  const point = () => { space(); if (rest[i] === '(') { i++; const p = position(); space(); if (rest[i] !== ')') bad(); i++; return p; } return position(); };
  let coords;
  try {
    const line = () => list(position), poly = () => list(line);
    coords = { POINT: () => { const l = list(position); if (l.length !== 1) bad(); return l[0]; }, MULTIPOINT: () => list(point), LINESTRING: line, MULTILINESTRING: () => list(line), POLYGON: poly, MULTIPOLYGON: () => list(poly) }[type]();
    space(); if (i !== rest.length) bad();
  } catch { return { why: `its ${type} is not written as Well-Known Text writes one (such as POINT(12.5 41.9), longitude first)` }; }
  // The dimensions said (Z, M, ZM) must be the numbers each position has; only the first two are the place's.
  const want = dims === 'ZM' ? 4 : dims ? 3 : null;
  const positions = [];
  const walk = (c) => (typeof c[0] === 'number' ? positions.push(c) : c.forEach(walk));
  walk(coords);
  if (positions.some((p) => p.length > 4 || (want ? p.length !== want : p.length > 3))) return { why: `a position has ${positions.find((p) => p.length > 4 || (want ? p.length !== want : p.length > 3)).length} numbers${want ? `, where ${dims} means ${want}` : ''}` };
  const flat = (c) => (typeof c[0] === 'number' ? c.slice(0, 2) : c.map(flat));
  return geometryFault(GEO[type], flat(coords));
}

/**
 * A GeoJSON geometry -> PLATO geometries: [] for none, or one with its geojson (and, for a point,
 * its reprPoint, as the LPF reader gives it). A GeometryCollection is refused, as PLATO's schema
 * refuses it, and so is anything that is not a GeoJSON geometry, or whose coordinates are not well
 * formed or not on the earth (geometryFault); each is reported, with why, and the rest of the row
 * is kept.
 */
export function geometryToPlato(g, report = () => {}, where = '') {
  if (g === undefined || g === null) return [];
  if (typeof g !== 'object' || Array.isArray(g)) { report('generic-geometry-invalid', `${where}: ${cellText(g).slice(0, 80)}`); return []; }
  if (g.type === 'GeometryCollection') { report('generic-geometry-collection', where); return []; }
  if (!GEOJSON_TYPES.has(g.type) || !Array.isArray(g.coordinates)) { report('generic-geometry-invalid', `${where}: ${g.type === undefined ? 'no type' : `type ${JSON.stringify(g.type)}`}${GEOJSON_TYPES.has(g.type) ? ' with no coordinates' : ''}`); return []; }
  const fault = geometryFault(g.type, g.coordinates);
  if (fault) { report(fault.range ? 'generic-coordinate-range' : 'generic-geometry-invalid', `${where}: ${g.type}: ${fault.why}`); return []; }
  if (g.type === 'Point') {
    const [lon, lat] = g.coordinates;
    return [{ reprPoint: [lon, lat], geojson: { type: 'Point', coordinates: g.coordinates } }];
  }
  return [{ geojson: { type: g.type, coordinates: g.coordinates } }];
}

/**
 * One row (an object keyed by column) through the mapping. Returns
 *   { label, name, id, address, addressText, addressLost, attestation, skipped }
 * where `attestation` is the row's one PLATO attestation (without `about`), `label` the place's
 * label (the name, else the first other name), `address` the place's web address when the address
 * column holds one (`addressText` what it holds, if it is not; `addressLost` when it held one that must
 * not be carried, which is reported here), and `skipped` the skipped columns
 * that had a value; `matches` ([{ iri, column }]) the web addresses a "matches" column gives for the
 * same place, for the caller to write as identities of the place once it has its address (a row with
 * neither an address nor an id keeps them in its notes, and that is reported), and
 * `countryHint` ({ code, name }: the one present-day country its country column names, `name` as the
 * table writes it; a lookup's hint, never written into PLATO; a value that names no one country is
 * reported and gives none), and
 * `ccodes` its country codes, for the place's record (kept in the notes instead, and reported, for
 * a row about an address: `idAsNote`). `where` says which row, for the report; `fileName` is the file, cited as the
 * source when no source column gives one; `geometry` is a GeoJSON feature's own geometry.
 * `idAsNote` keeps the id in the notes, for rows that are attestations about an address.
 * `patterns` (resolveColumns) gives the pattern an address column's ids are made into addresses by;
 * a value that is already a web address is read as one, not through the pattern.
 */
export function applyColumns(row, mapping, { where = '', report = () => {}, fileName = 'the file', geometry, idAsNote = false, patterns = {}, levels = {}, from = {}, withinNote: noteWithin = true, comma } = {}) {
  let name, id, idCol, address, addressFrom, addressText, addressLost = false, language, languageCol, locator, date, start, end, wkt, lat = '', lon = '', geomCell;
  const alternatives = [], types = [], sources = [], notes = [], skipped = [], within = [], countries = [];
  const classes = [], aats = [], matches = [], ccodes = [], ccodeCells = [], descriptions = [], variantsSeen = new Set();
  let gridCell, wktCell;
  const note = (col, v) => notes.push(`${col}: ${v}`);
  for (const [col, field] of Object.entries(mapping)) {
    const raw = row[col];
    const v = cellText(raw);
    if (v === '') continue;
    switch (field) {
      case 'name': name = v; break;
      // Another name; one written name@language, as WHG's delimited format writes it (Livorno@it), is
      // the name and its language, and one left with the "@" alone (Qanawat@) the name, which is said
      // (nameAndLanguage, lpf.js: what the LPF writers did on the way out, done here on the way in, so
      // that no "@" is left in a toponym). A tail that is no language tag is part of the name.
      case 'alternativeNames': for (const x of cellList(raw)) {
        if (variantsSeen.has(x)) continue;
        variantsSeen.add(x);
        const { toponym, lang } = nameAndLanguage({ toponym: x }, (l) => { if (l.kind === 'lpf-name-at-no-language') report(l.kind, `${where}, ${col}: ${x}`); });
        if (!alternatives.some((a) => a.toponym === toponym && a.language === lang)) alternatives.push(clean({ toponym, language: lang }));
      } break;
      case 'description': if (!descriptions.includes(v)) descriptions.push(v); break;
      // A decimal comma (51,5413) is read as the point it is, and said once.
      // One with three digits after it, in a column where nothing says it is not thousands, is read on the word of whoever chose the column, with a warning.
      case 'latitude': case 'longitude': {
        const d = decimalPoint(v, comma);
        if (d !== v) report(comma === 'unsure' ? 'generic-comma-three-digits' : 'generic-decimal-comma', `${where}, ${col}: ${v}, read as ${d}`);
        if (field === 'latitude') lat = d; else lon = d;
        break;
      }
      case 'wkt': {
        // Carried as written only when it is Well-Known Text of a shape on the earth (wktFault).
        const f = wktFault(v);
        wktCell = v;
        if (f) report(f.range ? 'generic-coordinate-range' : 'generic-wkt-invalid', `${where}, ${col}: ${f.why} (${v.length > 60 ? v.slice(0, 59) + '…' : v})`);
        else wkt = v;
        break;
      }
      case 'geometry': geomCell = { col, v }; break;
      case 'gridref': if (!isMissingMarker(v)) gridCell = { col, v }; break;   // NA, N/A, NULL, - are empty cells
      case 'id': id = v; idCol = col; break;
      case 'address': {
        // Put into the form `about` should carry (addresses.js): a gazetteer's forms of an address
        // become its one form, WHG's reconciliation ids and entity pages its persistent addresses;
        // one that must not be carried is reported.
        const pattern = Object.hasOwn(patterns, col) ? patterns[col] : undefined;
        if (pattern !== undefined && !/^https?:\/\//i.test(v)) {
          // An id, made into the address through the pattern the user confirmed; one of the wrong
          // shape (whg:<n> always) makes none, and is kept in the notes should the row become a place of its own.
          const p = addressFromPattern(v, pattern);
          if (p.lost === 'shape') { addressLost = true; report('generic-id-shape', `${where}, ${col}: ${v} (the pattern ${pattern})`); note(col, v); }
          else if (p.lost) { addressLost = true; report(lostKind(p.lost), `${where}: ${p.value}`); }
          else if (isWebAddress(p.iri)) {
            address = p.iri.trim(); addressFrom = p.from ? p : undefined;
            notes.push(`Place address made from the value ${v} in the column "${col}" with the pattern ${pattern}`);
            if (p.part) report('address-pleiades-part', `${where}: ${p.iri}`);
            if (p.page) report('address-web-page', `${where}: ${p.iri}`);
          } else { addressText = v; note(col, v); }
          break;
        }
        const p = placeAddress(v);
        if (p.lost) { addressLost = true; report(lostKind(p.lost), `${where}: ${p.value}`); }
        else if (isWebAddress(p.iri)) { address = p.iri.trim(); addressFrom = p.from ? p : undefined; if (p.part) report('address-pleiades-part', `${where}: ${p.iri}`); if (p.page) report('address-web-page', `${where}: ${p.iri}`); }
        else { addressText = v; note(col, v); }   // kept, should the row become a place of its own
        break;
      }
      case 'type': for (const x of cellList(raw)) types.push(isWebAddress(x) ? { identifier: x, label: x } : { label: x }); break;
      case 'language': language = v; languageCol = col; break;
      case 'locator': locator = v; break;
      // A class of feature: one of LPF's seven; anything else is kept in the notes, and said.
      case 'featureClass': for (const x of cellList(raw)) {
        const c = featureClass(x);
        if (c === undefined) { report('generic-fclass-invalid', `${where}, ${col}: ${x}`); note(col, x); } else if (!classes.includes(c)) classes.push(c);
      } break;
      case 'aatType': for (const x of cellList(raw)) {
        const n = aatId(x);
        if (n === undefined) { report('generic-aat-invalid', `${where}, ${col}: ${x}`); note(col, x); } else if (!aats.includes(n)) aats.push(n);
      } break;
      // The same place elsewhere, as the table gives it: a value no address can be made of is kept in the notes, and said.
      case 'matches': for (const x of cellList(raw)) {
        const iri = matchAddress(x);
        if (iri === undefined) { report('generic-match-not-address', `${where}, ${col}: ${x}`); note(col, x); } else if (!matches.some((m) => m.iri === iri)) matches.push({ iri, column: col, given: x });
      } break;
      case 'countryCodes': {
        const good = [];
        for (const x of cellList(raw)) {
          if (!CCODE.test(x)) { report('generic-ccode-invalid', `${where}, ${col}: ${x}`); note(col, x); } else if (!good.includes(x.toUpperCase())) good.push(x.toUpperCase());
        }
        for (const c of good) if (!ccodes.includes(c)) ccodes.push(c);
        if (good.length) ccodeCells.push({ col, text: good.join(';') });
        break;
      }
      case 'source': sources.push(isWebAddress(v) ? { '@id': v, title: v, authorityType: 'source' } : { title: v, authorityType: 'source' }); break;
      case 'date': date = v; break;
      case 'start': if (ISO_OR_YEAR.test(pad(v))) start = pad(v); else report('generic-date-invalid', `${where}, ${col}: ${v}`); break;
      case 'end': if (ISO_OR_YEAR.test(pad(v))) end = pad(v); else report('generic-date-invalid', `${where}, ${col}: ${v}`); break;
      case 'skip': skipped.push(col); break;
      // A region the place lies in, at its level (a split column's part names the column it came from).
      case 'within':
        if (!Object.hasOwn(levels, col)) { note(col, v); break; }
        within.push({ level: levels[col], value: v, column: Object.hasOwn(from, col) ? from[col] : col });
        // A country column's value, as a lookup's country hint (not a part of a split cell: its heading names no country).
        if (!Object.hasOwn(from, col) && isCountryHeading(col)) {
          const c = countryOf(v);
          if (c) countries.push({ code: c.code, name: v, column: col }); else report('generic-country-unresolved', `${where}, ${col}: ${v}`);
        }
        break;
      default: note(col, v);
    }
  }
  // Carried as the table gives them: which of the two is wrong, or whether they are the wrong way round, only the user can say.
  if (start && end && isAfter(start, end)) report('generic-dates-reversed', `${where}: from ${start} to ${end}`);
  // The name, in the language the language column gives; a language with no name to be the language
  // of is kept in the notes rather than lost.
  const names = [];
  if (name) {
    const n = { toponym: name };
    if (language && LANGUAGE.test(language)) n.language = language;
    else if (language) report('generic-language-invalid', `${where}: ${language}`);
    names.push(n);
  } else if (language) note(languageCol, language);
  // Another name that is the name itself says nothing more, unless it gives a language the name has not.
  for (const a of alternatives) if (a.toponym !== name || (a.language && a.language.toLowerCase() !== names[0]?.language?.toLowerCase())) names.push(a);
  // A row about an address keeps its id in the notes, since the place is not the file's to name.
  if (idAsNote && address && id !== undefined) note(idCol, id);
  // Country codes are a finding aid of a place of the dataset's own (PLATO's ccodes, on the record): a
  // row that is evidence about a place at an address elsewhere has no record to hold them, so they
  // are kept in its notes, and that is said.
  const carriesCcodes = !(idAsNote && address);
  if (!carriesCcodes) for (const c of ccodeCells) { note(c.col, c.text); report('generic-ccodes-not-carried', `${where}, ${c.col}: ${c.text}`); }
  // A match is about a place with an address: a row that is neither about one nor has an id to make
  // one from has none, so its matches are kept in the notes, and that is said.
  const linksMatches = !!address || id !== undefined;
  if (!linksMatches) for (const m of matches) { note(m.column, m.given); report('generic-match-no-place-address', `${where}, ${m.column}: ${m.given}`); }
  // An AAT identifier goes with the type beside it (settlement, 300008347) when the row has as many
  // of each and no type has an identifier already, as the two columns of the LP-TSV template are
  // filled; otherwise each is a type of its own, labelled with what the table wrote. Then the classes.
  if (aats.length && aats.length === types.length && types.every((t) => !t.identifier)) types.forEach((t, i) => { types[i] = { identifier: aatAddress(aats[i]), label: t.label }; });
  else for (const n of aats) types.push({ identifier: aatAddress(n), label: `aat:${n}` });
  for (const c of classes) types.push(classType(c));
  // The regions it lies in, widest first, kept in the notes as the source gives them (PLATO has no
  // place for them yet; the reader's event carries them, within.js).
  // `withinNote` false: the reader writes them as ContainedIn attestations instead (generic.js).
  within.sort((a, b) => a.level - b.level);
  // The country hint: the one country the row's country columns name. Two that name different countries give none.
  const hintCodes = new Set(countries.map((c) => c.code));
  if (hintCodes.size > 1) report('generic-country-unresolved', `${where}: ${countries.map((c) => `${c.column}: ${c.name}`).join(', ')}`);
  const countryHint = hintCodes.size === 1 ? { code: countries[0].code, name: countries[0].name } : undefined;
  if (within.length && noteWithin) notes.push(withinNote(within, name || alternatives[0]?.toponym));
  if (address && addressFrom) notes.push(addressNote(addressFrom));

  // What the row gives for a location (its first cell of one, as written), for the reader to count the rows whose location was lost.
  const placeGiven = [lat, lon].filter(Boolean).join(', ') || gridCell?.v || geomCell?.v || wktCell || undefined;
  const geometries = [];
  // A latitude and longitude: a location exactly as the locations sheet makes one, with the WKT beside it.
  if (lat !== '' || lon !== '') {
    if (lat === '' || lon === '') report('generic-coordinate-missing', `${where}: ${lat === '' ? `longitude ${lon} with no latitude` : `latitude ${lat} with no longitude`}`);
    else if (!isNumber(lat) || !isNumber(lon)) report('generic-coordinate-not-number', `${where}: ${lat}, ${lon}`);
    else if (!inRange(Number(lon), Number(lat))) report('generic-coordinate-range', `${where}: latitude ${lat}, longitude ${lon}`);
    else {
      const [x, y] = [Number(lon), Number(lat)];
      geometries.push(clean({ reprPoint: [x, y], geojson: { type: 'Point', coordinates: [x, y] }, wkt }));
      wkt = undefined;
    }
  }
  // A grid reference (gridref.js): the centre of its square in WGS 84, unless the latitude and longitude
  // gave the row a location, which then wins, the reference kept in the notes.
  if (gridCell) {
    const g = gridRefToWgs84(gridCell.v);
    const shown = gridCell.v.length > 60 ? gridCell.v.slice(0, 59) + '…' : gridCell.v;
    if (g.error) report('generic-gridref-invalid', `${where}, ${gridCell.col}: ${g.error} (${shown})`);
    else if (g.sizeM === 100000) report('generic-gridref-square-only', `${where}, ${gridCell.col}: ${shown}, letters only, read as a 100 km square`);
    // A POINT in the WKT or GeoJSON geometry column wins as a latitude and longitude do (cellPoint);
    // a shape that is not a point (a polygon) is kept beside the reference's point.
    const own = geometries.length ? undefined : cellPoint(wkt, geomCell);
    if (geometries.length || own) {
      note(gridCell.col, gridCell.v);
      const [x, y] = own ? own.at : geometries[0].reprPoint;
      const allowed = g.error ? 0 : g.precisionKm + (own ? own.km : decimalsKm(lat, lon));
      const km = g.error ? 0 : groundKm([x, y], [g.lon, g.lat]);
      const from = own ? own.words : `latitude ${lat}, longitude ${lon}`, used = own ? `${own.what} is used` : 'the latitude and longitude are used';
      if (km > allowed) report('generic-gridref-disagrees', `${where}: the grid reference ${shown} (column "${gridCell.col}") is ${round3(km)} km from ${from}, more than the ${round3(allowed)} km the two allow together; ${used}`);
    } else if (!g.error) {
      geometries.push(clean({ reprPoint: [g.lon, g.lat], geojson: { type: 'Point', coordinates: [g.lon, g.lat] }, spatialPrecision: g.approximate ? ['approximate'] : undefined, precisionKm: [g.precisionKm], sourceLabel: gridCell.v }));
      notes.push(g.note);
    }
  }
  if (wkt) geometries.push({ wkt });
  if (geomCell) {
    let g;
    try { g = JSON.parse(geomCell.v); } catch { g = geomCell.v; }
    geometries.push(...geometryToPlato(g, report, `${where}, ${geomCell.col}`));
  }
  if (geometry !== undefined) geometries.push(...geometryToPlato(geometry, report, where));

  // The file is the source, and the row its locator, unless a source column names the source.
  // A locator column says where in that source the statement is found; with no source column the file is the source, and it is added to the row's place in the file.
  const cited = sources.length ? sources.map((s) => ({ source: s, ...(locator ? { locator } : {}) })) : [{ source: { title: fileName, authorityType: 'source' }, locator: locator ? `${where}, ${locator}` : where }];
  const attestation = clean({
    names, geometries, types,
    // A description, as the LPF reader writes one (lpf.js), so that the LPF writers put it back in `descriptions`.
    properties: descriptions.map((value) => ({ property: DCT_DESCRIPTION, label: 'description', value })),
    // A date that is only a year or two gives those years too, unless columns of years do (yearsOf).
    timespans: date || start || end ? [clean({ sourceLabel: date, ...(date && !start && !end ? yearsOf(date) : { startEarliest: start, endLatest: end }) })] : undefined,
    sources: cited.map((c) => c.source),
    citations: cited.map((c) => clean({ ...c })),
    notes: notes.join('\n') || undefined,
  });
  return { label: name || alternatives[0]?.toponym, name, id, address, addressText, addressLost, attestation, skipped, ...(placeGiven !== undefined ? { placeGiven } : {}), ...(within.length ? { within } : {}), ...(countryHint ? { countryHint } : {}),
    ...(linksMatches && matches.length ? { matches: matches.map(({ iri, column }) => ({ iri, column })) } : {}), ...(carriesCcodes && ccodes.length ? { ccodes } : {}) };
}

// ---- a grid reference beside a latitude and longitude -----------------------------------------------
const round3 = (x) => Math.round(x * 1000) / 1000;
/** The ground distance in km between two [longitude, latitude] points (haversine, mean radius). */
function groundKm([x1, y1], [x2, y2]) {
  const r = Math.PI / 180, a = Math.sin((y2 - y1) * r / 2) ** 2 + Math.cos(y1 * r) * Math.cos(y2 * r) * Math.sin((x2 - x1) * r / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** How far a latitude and longitude may be from the place, in km, from their decimals: half the last place of each. */
function decimalsKm(lat, lon) {
  const half = (s) => 0.5 * 10 ** -((/\.(\d+)/.exec(s) || ['', ''])[1].length);
  return Math.hypot(half(lat) * 111.32, half(lon) * 111.32 * Math.cos(Number(lat) * Math.PI / 180));
}

const GRIDREF_NUM = '([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)';
const GRIDREF_WKT_POINT = new RegExp(`^(?:SRID=4326;)?\\s*POINT\\s*(?:ZM|Z|M)?\\s*\\(\\s*${GRIDREF_NUM}\\s+${GRIDREF_NUM}`, 'i');
/**
 * The point a row's Well-Known Text (already found good by wktFault) or GeoJSON geometry cell gives,
 * when it is a POINT: { at: [lon, lat], km (half the last decimal place of each), words, what }; else
 * undefined, as for a polygon or a line.
 */
function cellPoint(wkt, geomCell) {
  const m = wkt && GRIDREF_WKT_POINT.exec(wkt.trim());
  if (m) return { at: [Number(m[1]), Number(m[2])], km: decimalsKm(m[2], m[1]), words: `the Well-Known Text ${wkt.length > 60 ? wkt.slice(0, 59) + '…' : wkt}`, what: 'the Well-Known Text' };
  if (!geomCell) return undefined;
  let g;
  try { g = JSON.parse(geomCell.v); } catch { return undefined; }
  if (!g || g.type !== 'Point' || geometryFault('Point', g.coordinates)) return undefined;
  const [x, y] = g.coordinates;
  return { at: [x, y], km: decimalsKm(String(y), String(x)), words: `the GeoJSON point ${x} ${y} (column "${geomCell.col}")`, what: 'the GeoJSON point' };
}
