import { FIGURES_TEXT } from './hermes/figures-text.js';
import { WHG_PROBLEMS } from '../formats/whg-lpf-check.js';
// Collects problems and losses without letting them grow with the data: each kind keeps a count
// and a handful of examples, however many times it occurs.
export class Report {
  constructor({ examples = 5 } = {}) { this.examples = examples; this.kinds = new Map(); this.counts = {}; }
  add(severity, kind, message, example, n = 1) {
    const key = severity + '\u0001' + kind + '\u0001' + message;
    let k = this.kinds.get(key);
    if (!k) { k = { severity, kind, message, count: 0, examples: [] }; this.kinds.set(key, k); }
    k.count += n;
    if (example !== undefined && k.examples.length < this.examples) k.examples.push(example);
  }
  error(kind, message, example) { this.add('error', kind, message, example); }
  warning(kind, message, example) { this.add('warning', kind, message, example); }
  loss(kind, message, example) { this.add('loss', kind, message, example); }
  // Not a problem, and nothing to fix: something the check could not do as given, and how to let it.
  note(kind, message, example) { this.add('note', kind, message, example); }
  count(name, n = 1) { this.counts[name] = (this.counts[name] || 0) + n; }
  /**
   * Say what changed in one of a kind's examples (the version check): the statements the earlier
   * version makes of it that the later does not, and the other way round.
   */
  explain(kind, example, earlier, later) {
    for (const k of this.kinds.values()) if (k.kind === kind) (k.explained ||= []).push({ example, earlier, later });
  }
  toJSON() {
    const order = ['error', 'warning', 'loss', 'note'];
    const items = [...this.kinds.values()].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || b.count - a.count);
    return { counts: this.counts, errors: items.filter((i) => i.severity === 'error').reduce((n, i) => n + i.count, 0), items };
  }
}

// Plain-language explanations for the kinds the converters report.
export const LOSS_TEXT = {
  'value-is-node': "A value is given as a blank node rather than a literal (a structured value written without plato:value_json leaves this), so there is no value to carry and it is left out; the node's label is not a value.",
  'value-json-invalid': 'A structured value (plato:value_json) is not a JSON object, so it cannot be read back and is left out.',
  'type-not-carried': "A type the input states for a node is neither one PLATO JSON carries nor one the tools would derive from the node's own statements, so it is left out; the example names the node and the type.",
  'lpf-licence-text': "The collection's licence is written in words, not as a web address, and PLATO's licence must be an address, so it is left out; give the licence's address (for example https://creativecommons.org/licenses/by-nc/4.0/) to keep it.",
  'bundled-attestation': 'Attestations that bundle several kinds of fact are split into one row or element per fact; that they came from one attestation is lost.',
  'extra-sources': 'Only the first source of an attestation fits; the others are dropped.',
  'extra-timespans': 'Only the first date of an attestation fits; the others are dropped.',
  'four-date-bounds': 'Only the earliest start and latest end fit; the latest start and earliest end are dropped.',
  'attestation-without-source': 'An attestation has no source; the tables require one, so it is given the source "No source given".',
  'attestation-without-facet': 'An attestation with no name, location, type, relation or property has no row to go in and is dropped.',
  retracted: 'An attestation that has been withdrawn (plato:Retracts) is left out: this file shows only the current state, and written here the withdrawn claim would read as current.',
  superseded: 'An attestation that has been replaced by a later one (plato:Supersedes) is left out: this file shows only the current state, of which the replaced claim is no longer part.',
  'about-value': "A value of the gazetteer is not in the form its column in the about sheet takes (a web address, 'draft' or 'published', a date of at least four digits, or a list item without ';'), so it is left out; the example names the key and the value.",
  'creator-name': "An author's name that the about sheet's creator column cannot hold (it contains '<', '>' or ';', or is not text) is left out, and the author's web address is kept.",
  'gazetteer-version': "The gazetteer's version and status (version, status, isVersionOf, previousVersion) have no place here and are dropped, so this file does not say which state of the gazetteer it holds.",
  'figure-literal': 'A coordinate or attribute of a statistical figure whose datatype PLATO JSON cannot carry (a year typed xsd:gYear, a language tag) keeps its text; the datatype is dropped.',
  'figure-blank-value': 'A coordinate or attribute of a statistical figure that is a node with no web address cannot be written in PLATO JSON, which needs a code or a literal, and is dropped.',
  'component-address': "The web address of a component of a table's structure has no place in PLATO JSON and is dropped; the component itself is kept.",
  'statistical-figure': 'A figure from a statistical table cannot go here: without its coordinates it would be stated of the place as a whole (a county does not have "persons: 280", its male agricultural labourers do), so it is left out.',
  'relation-types': "The relation types the document declares for its own use (relationTypes: their names and the PLATO types they narrow) have no place here and are dropped; relations that use them keep their addresses where the format can hold them.",
  'statistical-tables': "The document's statistical tables (dataSets: their titles, scope and structure) have no place here and are dropped.",
  'meta-attestation': 'Comments on other attestations (contradicts, supports…) have no place here and are dropped.',
  denial: 'A denial (the source says that this is not so) cannot be expressed here, so that attestation is left out: written, it would assert what its source denies.',
  'denial-bundled': 'A denial of several things at once is left out: a row denies one thing, and split into rows it would deny each thing on its own, which the source did not say.',
  'alternative-readings': 'Alternative readings of one piece of evidence (at most one of them right) cannot be marked as alternatives here: each reading is written as a claim of its own, so one piece of evidence counts as several.',
  qualification: 'Fuzziness, relative positions and per-value certainty have no place here and are dropped.',
  'transcription-judgement': 'Judgements of how well a value was read (transcription accuracy and completeness) have no place here and are dropped; the spreadsheet tables hold them for names only.',
  'transcription-value': 'A transcription judgement that is not one of PLATO\'s own (Accurate, Inaccurate, False; Complete, Reconstructable, NonReconstructable) cannot go in the names sheet and is dropped.',
  'citation-function': 'Why a source is cited (its CiTO citation function, such as citesAsEvidence) has no LPF slot and is dropped.',
  'citation-function-not-cito': 'A citation function that is not one of the CiTO terms the tables list cannot go in the citation_function column and is dropped.',
  'point-derived-from-shape': 'A shape without a point is given the centre of its bounding box as latitude and longitude.',
  'geometry-without-coordinates': 'A geometry with neither coordinates nor a shape is dropped.',
  'relation-type-not-in-plato': 'A relation whose type is not in PLATO\'s vocabulary cannot go in the tables and is dropped.',
  'relation-label': 'Relation labels are dropped.',
  'relation-without-target': 'Linked Places Format needs a target address for a relation; a relation named only by its label (relatedLabel, with no relatesTo: "in the Delta") is left out.',
  'region-match-no-score': "A region matched to a gazetteer is written as LPF's gvp:broaderPartitive with no whg_match_score: the match's promotedFrom names a suggestion that is not in the candidate sets given (give the dataset's candidate set with --candidates, or on the page), or one for another pair of places. No score is made up; the example names the suggestion.",
  'region-match-unscored': "A region matched to a gazetteer is written as LPF's gvp:broaderPartitive with no whg_match_score: the suggestion its match answers was found, but gives no similarityScore. The example names the suggestion.",
  'region-match-score-conflict': "A region matched to a gazetteer is written as LPF's gvp:broaderPartitive with no whg_match_score: the suggestion its match answers is in two of the candidate sets given with different scores, so which is right cannot be told. The example names the suggestion.",
  'lpf-match-score': "A gazetteer match's score on an LPF relation (whg_match_score) has no place on a PLATO relation, and is dropped: in PLATO it belongs to the suggestion, in a candidate set. The example names the relation's target.",
  'region-match-several': "A region has several current matches to different places in a gazetteer, so which one its gvp:broaderPartitive should point at cannot be told: it points at the region's own address, and the matches are not written there. The example names the region.",
  'region-match-certainty': "A region's current matches to one gazetteer place disagree on their certainty, so the gvp:broaderPartitive is written with none.",
  'region-containment-certainty': "In LPF's gvp:broaderPartitive, the certainty is the reviewer's certainty that the region is the gazetteer's; the containment's own certainty level, which differs, has no place there and is dropped.",
  'evidence-span': "The span of the evidence for a place (timespanRole EvidenceSpan: the earliest and latest documents that mention it) is not the dates of the place, and cannot be marked as such here, so those dates are left out: written here they would read as the dates of the place.",
  computed: "A value worked out by software rather than taken from a source (computed), such as an itinerary's span from its stops, is left out: it is not evidence, and written here it would read as a source's statement.",
  'source-label': 'A value as the source wrote it (a name, location or type, before it was normalised) has no column or field here, so it is dropped; the normalised value is kept.',
  'period-label': 'A timespan with both a period name and the date as written keeps only the date as written.',
  'certainty-level': 'A certainty level that cannot be expressed here (not one of Certain, LessCertain, Uncertain, or on a kind of fact that has no certainty) is dropped.',
  'identity-bundle': "Identity matches that an attestation makes together (its identities, such as the matches made in accepting a cluster) cannot go here: written as separate matches they would lose the source, date and certainty they share, and could no longer be withdrawn together. They are left out; the example names the attestation.",
  'identity-denied': 'A statement that places are NOT the same (an attestation that denies the identity matches it bundles) cannot be expressed here, so it is left out: written as a match, it would say the opposite. The example names the attestation.',
  'identity-provenance': 'Who made an identity match, and the candidate it answers, have no place here and are dropped.',
  'place-without-address': 'A place has no web address (@id), so it is written as a place of its own, with a place_id of its own (place, place-2 and so on), and reading the tables back gives it an address under the base address it did not have.',
  'place-address': "A place's web address is not kept: its place_id is only the last part of it, and reading the tables back makes a new address from the base address you choose.",
  'source-address': "A source's web address is not kept: its source_id is only the last part of it, and reading the tables back makes a new address from the base address you choose.",
  'lpf-undated': "A date with no years (a date as the source wrote it, or a period's name, alone) cannot be an LPF when, which needs a timespan, so it is dropped.",
  'literal-language': 'A value has a language tag (as in "Londres"@fr), which PLATO JSON has no place for: the text is kept and the tag is lost. A tag on a name is no loss when the name\'s "language" key says the same language, or when the name has no "language" key and the tag can be one (it then becomes the key); it is reported here when the key says another language, when PLATO\'s pattern for a language tag cannot hold it, and on any other text (labels, notes, titles). The example names the node, the property and the value.',
  'literal-datatype': 'A value has a datatype other than the one PLATO JSON gives its key (as in "1086"^^xsd:gYear where PLATO writes a plain string): the value is kept, as text or a number, and the datatype is lost; written back to RDF it takes PLATO\'s own. (A year BCE typed xsd:gYear is turned to PLATO\'s numbering as it is read: "-0499"^^xsd:gYear is 500 BCE, PLATO\'s -0500.) A number is reported only when it may not be exactly the same number afterwards (as in "0.1"^^xsd:decimal, read as the nearest binary fraction); "1.0"^^xsd:decimal, written back as "1"^^xsd:integer, loses nothing. The example names the node, the property and the value with its datatype.',
  'candidate-set-not-written': 'Candidates (matches suggested by software) in this graph are not written: a candidate set is published apart from the dataset whose places it matches, and this output holds the dataset. Write the candidate set from a graph of its own, as PLATO JSON or RDF; the example names the candidate set, or a candidate in none.',
  'attestation-centric': 'An attestation given on its own (saying what it is about), in input whose header says it is place-centric, has no place to go here, where attestations are written under their place, so it is left out; the example names it. Put it under its place, or give the document the attestation-centric profile, to keep it.',
  'identity-without-place': 'An identity match whose place is not in the file has no feature to go on in Linked Places Format, so it is dropped.',
  'identity-type-missing': 'An identity match does not say what kind of match it is; the tables require match_type, so these rows must be completed before the tables are valid.',
  'form-status': 'Form status (headword, normalised…) has no LPF slot and is dropped.',
  'occurrence-context': 'Occurrence context (in a personal name…) has no LPF slot and is dropped.',
  'occurrence-count': 'Occurrence counts have no LPF slot and are dropped.',
  'numeric-certainty': 'LPF certainty is a word, not a number; numeric certainty is dropped.',
  'attribution-status': 'Inferred attributions ("ibid.") have no LPF slot; the fact is dropped.',
  'source-derivation': 'That one source is a copy of another has no LPF slot and is dropped.',
  'geometry-role': 'What a geometry depicts (extent, feature point…) has no LPF slot and is dropped.',
  'property-value': 'Properties other than descriptions and depictions have no LPF slot and are dropped.',
  'identity-type': 'LPF links are exact or close matches; "related" becomes a close match.',
  'identity-certainty-or-basis': 'The certainty and basis of identity matches have no LPF slot and are dropped.',
  'authority-link': "A match with a record WHG holds from Pleiades, Wikidata, GeoNames or Getty TGN is linked at that gazetteer's own address, not WHG's (the id is the same one).",
  'lpf-fclasses-missing': 'LPF requires feature classes (A, H, L, P, R, S, T); none could be derived for some places.',
  'lpf-duration': 'LPF durations (such as P100Y) have no PLATO equivalent and are dropped.',
  'lpf-extra-source-labels': 'Only the first source label of an LPF type fits.',
  'lpf-not-a-list': 'A member that Linked Places Format gives as a list is not one, so nothing in it is read; the example names the member.',
  'lpf-description-language': 'The language of LPF descriptions is dropped.',
  'lpf-depiction-licence': 'The licence of LPF depictions is dropped.',
  'lpf-link-type': 'An LPF link type PLATO does not know is dropped.',
  // W3C Web Annotations (src/formats/annotations.js): what an annotation holds that is not carried,
  // and what is carried but worth a look. The severity of each is ANNOTATION_KINDS's.
  'annotation-no-place': 'An annotation that links to no place (only comments, tags or transcriptions) has nothing for an attestation to be about, so it is not converted.',
  'annotation-place-unlinked': 'A mention marked as a place but never linked to one in a gazetteer (Recogito\'s "PLACE" with no match, or a geotag flagged as having none) has nothing for an attestation to be about, so it is not converted; link it to a gazetteer and export again to keep it. The example gives the words marked.',
  'annotation-not-place': 'An annotation of a person or an event, with no place, is not converted: a PLATO attestation is about a place.',
  'annotation-unidentified': 'An annotation that marks an entity without saying what kind or which one (an "identifying" body with nothing in it, as older Recogito exports write an unlinked mention) has nothing for an attestation to be about, so it is not converted.',
  'annotation-unverified': 'A place link suggested by software (Recogito\'s named-entity recognition and gazetteer matching) and never confirmed by a person is not converted: it is a suggestion, not anyone\'s statement, and PLATO has no way to mark a suggested link from a passage to a place. Confirm or correct it in Recogito and export again to keep it. The example gives the annotation and the suggested place.',
  'annotation-place-not-address': 'A place link whose identifier is not a web address (a gazetteer\'s own id, such as a Core Data record or a feature of an uploaded GeoJSON file) cannot say what the attestation is about, so it is not converted.',
  'annotation-gazetteer-copy': 'What the export copies from the gazetteer about a linked place (its coordinates, its title) is not carried: it is the gazetteer\'s description of the place, not evidence from the annotated document, and the place\'s web address leads to it.',
  'annotation-body': 'A part of an annotation (a body) of a kind PLATO has no place for (a classification, grouping or ordering, or a person or event beside a place link) is not carried; the example says what kind.',
  'annotation-selector': 'A way of pointing into the document that cannot be written as a locator in words (the shape of an area drawn on an image, or a selector of an unknown kind) is not carried; where it can, the locator says what kind of area it was.',
  'annotation-quote-context': 'The words before and after a marked passage (prefix and suffix) are not carried; the passage itself is the name, and its position the locator.',
  'annotation-key': 'A key of an annotation that PLATO has no place for is not carried; the example names it.',
  'annotation-creator-not-address': "A creator identified by the annotation tool's own internal id, not a web address, keeps only the name; the id is not carried.",
  'annotation-date': 'A date that is not a full date and time (such as 2024-06-01T16:48:39Z) cannot be the date an attestation was made or changed, so it is not carried.',
  'annotation-whg-record': "A World Historical Gazetteer address of the form /places/<number>/portal with a number below 12,345,678 names one of WHG's database records in the place of a place cluster, and WHG answers it with the wrong place or an error, so the link is not carried. Recogito Studio writes these for some search results: link the place again, or give its address in the form https://w3id.org/whg/id/place:….",
  'annotation-whg-staging': "An address on dev.whgazetteer.org is WHG's staging copy, which has its own records and changes without notice, so the link is not carried. Link the place on whgazetteer.org instead.",
  'annotation-source-not-address': "The annotated document is identified by something that is not a web address, so its source has no address and keeps that identifier as its title. Recogito Studio writes its project's id here, so the documents of one project cannot be told apart: convert one document's export at a time, and give the source its address.",
  'annotation-target-no-source': "An annotation's target gives a position (a region, say) but not the document it is in. Recogito Studio does not write the address of an image that is not part of a IIIF manifest, so the document is named only by the export itself (its file, and the Studio project it came from): the source is given a title and no address. Convert one document's export at a time, and give the source the document's address. With georeferences, a region on such an image cannot be matched to a map. The example names the annotation.",
  'annotation-several-places': 'An annotation links one passage to several places: each link becomes an attestation of its own, with a note naming the others, and none takes the annotation\'s address.',
  'annotation-verification-unknown': "Recogito's export does not say whether a person confirmed a place link. A link with no creator was made by software and is left out (see above); a link a person added with Recogito's automatic match and never confirmed looks the same as a confirmed one, so these links are converted as the annotators' statements. Check them in Recogito if some may be unconfirmed.",
  'annotation-none-linked': 'No annotation in this file links a passage to a place in a gazetteer, so there is nothing to convert.',
  'annotation-more-pages': 'The annotations continue on another page, elsewhere on the web, which is not read: download every page and convert each.',
  'annotation-malformed': 'An annotation could not be read: it is not an object, or it has no target saying what document it is in. It is not converted; the rest of the file was.',
  // Georeferenced regions (src/formats/regions.js): only when georeferences are given with the export.
  'annotation-region-shape': 'A region drawn on a georeferenced map is carried as its centre, with a radius that holds all of it; the outline is not carried. The example names the annotation and the shape.',
  'annotation-region-no-georef': "A region on an image that none of the georeferences given is for, or on a cropped, rotated or resized picture of one (whose pixels are not the image's), cannot be placed in the world; it is kept only as the locator in words. The example names the image and, where there is one, why the picture does not match.",
  'annotation-region-outside-map': "A region whose centre lies outside the georeferenced part of its image (the map's mask, which leaves out margins, titles and insets) is not placed: a position there would stretch the georeference beyond its evidence. It is kept as the locator in words; the example says whether part of it is inside.",
  'annotation-region-beyond-control-points': "A region lies beyond the map's control points, where the georeference can only guess, so no position in the world is given for it. Its centre is inside the georeferenced part of the image, but outside the area the control points enclose (by more than 1% of the diagonal of the box round them); it is kept as the locator in words. The example names the region and the map.",
  'annotation-region-crosses-map-edge': "A region whose centre is inside the georeferenced part of its image, but which reaches beyond it (into a margin, a title or an inset), is placed at its centre; its radius holds the whole region, the part outside the map included, where the georeference is stretched beyond its evidence. The example names the region and the map.",
  'annotation-region-ambiguous': 'A region inside more than one georeferenced map on the same image is not placed, since the maps would place it differently; the example names the maps. It is kept as the locator in words.',
  'annotation-region-not-iiif': 'A region on a Recogito v1 document (recogito.pelagios.org) is not on a IIIF image, so no georeference can be for it, and it is not placed; it is kept as the locator in words.',
  'annotation-region-unplaced': 'A region could not be placed through its georeference (a shape that cannot be transformed, such as a curve, or a position the georeference cannot give); the example gives the reason. It is kept as the locator in words, and the rest of the file was converted. Where the reason is "an unexpected error", that is a fault in these tools: please report it.',
  'annotation-region-image-url': 'A region drawn on a picture of the image (a IIIF picture address, such as …/full/max/0/default.jpg) rather than on its canvas or image service is placed as though the picture\'s pixels were the image\'s, which holds only for the whole image, unrotated, at full size. Where the size is "max" the server may give a smaller picture, and the example says that full size was assumed.',
  'annotation-region-no-label-evidence': 'A region placed on a georeferenced map is given no role, because nothing in the annotation says it marks the map\'s label for the place: it has no transcription, no quoted name and no tag "label". Its centre is still carried, with a note saying so. To mark a region as a label, tag it "label". (A region tagged "symbol" is not reported here: it is a representative point.)',
  'annotation-georef-unreadable': 'A georeference or IIIF manifest given with the annotations could not be read, so it is not used; the example gives the file and the reason. The regions it would have placed are reported as having no georeference, and the rest of the file was converted.',
  'annotation-georef-unused': 'A georeference given with the annotations placed no region: no region in the file is inside its map. The example names it.',
  'annotation-georef-duplicate': "The same map's georeference was given twice (by its annotation's address: a single annotation and a page holding it, say, or one file given twice), so it is used once, rather than making every region on the map ambiguous between it and itself. Of two versions of it, the later modified is used. The example names the map and both files.",
  'annotation-manifest-matched-by-image': "A georeference names a manifest that was not given, but a IIIF manifest given shows the georeferenced image, so it is used as the map's manifest (its id may be the same address written another way, such as http for https). The record names the manifest given. The example gives both ids.",
  'annotation-manifest-mismatch': "A IIIF manifest given has the id that a georeference names, but none of its canvases shows the georeferenced image, so it does not describe this map, and is not used for it: the map is placed without it. Check that the right manifest was given. The example names the manifest and the map.",
  'annotation-manifest-unused': 'A IIIF manifest given with the annotations belongs to none of the georeferences given, so it is not used. The example names it.',
  // TEI XML (src/engine/hermes/tei.js): what an edition's place names hold that is not carried.
  'tei-place-no-ref': 'A place name in the text with no ref points to no place, so it has nothing for an attestation to be about and is not converted; the example gives the words, and its key where it has one. Give it a ref to a gazetteer to keep it.',
  'tei-place-in-record': 'A place name in a description of a person, an organisation, an event or a book (such as a birthplace in a listPerson) describes that person, organisation, event or book, not a passage of the text that names the place, so it is not converted. The example gives where it stands, the words and the ref.',
  'tei-place-empty': 'A place name in the text with a ref but no words (such as <placeName ref="…"/>) gives no name for an attestation to attest, so it is not converted. The example gives the element, its ref and its line.',
  'tei-place-ethnic': 'A place name of the type "ethnic" (such as Σελινόντιοι, the people of Selinous) names a people, not a place, so it is not converted as a name of the place. The example gives the words, the ref and the line.',
  'tei-place-outside-text': "A place name outside the text (in the teiHeader, such as where an inscription was found, or in a standOff or facsimile) is the edition's description of the document, not a name the text attests, so it is not converted. The example says where it is, the words and the ref. To convert a findspot or a place of origin in the header, marked as the editors' words (form status Editorial), choose it in the Reading options, or give --header-places.",
  'tei-ref-prefix': 'A ref written with a prefix (such as pl:579885) that the header does not expand to a web address, with a prefixDef whose pattern matches it, cannot say what place is meant, so it is not converted. Add a prefixDef to the header, or write the full web address.',
  'tei-ref-local': 'A ref that points within the file (such as #athens) is converted only where it points to a place in a list of places in the same file that gives one web address for the place (an idno). This one points to no such place, or to a place with no web address, so it is not converted.',
  'tei-ref-ambiguous': 'A ref gives two different web addresses from the same gazetteer (itself, or through the place in a list of places it points to), so which place is meant cannot be told, and nothing is converted from it. Addresses from different gazetteers are one place, about the preferred one (tei-several-ids). Several web pages that are not gazetteer records (such as two Wikipedia articles) and nothing else are ambiguous too. The example lists them: keep one, or point the ref at the address you mean.',
  'tei-ref-relative': 'A ref that points into another file (such as places.xml#athens), or is only a word, cannot be followed from here, so it is not converted. Write the place\'s web address in the ref.',
  'tei-ref-not-web': 'A ref that is an address but not a web address (such as a urn:), or a prefix that expands to one, cannot say what place is meant in PLATO, which identifies places by web address, so it is not converted.',
  'tei-listplace-names': "The names a list of places gives for a place are not converted: they are the edition's description of the place, not a passage of the text that names it. A place name in the text that points to the place is converted, with the words it uses. To convert a listed place's first name as the edition's headword for it, choose it in Reading options or give --list-places.",
  'tei-listplace-geo': "The location a list of places gives for a place (its coordinates) is not converted: it is the edition's description of the place, not evidence from the text, and the place's web address leads to the gazetteer's. To convert the coordinates of a place whose address is on the edition's own site, choose it in Reading options or give --list-places.",
  'tei-listplace-variant': "A place in a list of places becomes one attestation, its first name the edition's headword for the place; its other names are not converted, as one attestation has one form status for all its names and the others may be variants, translations or modern forms. The example gives the place and the names not converted.",
  'tei-listplace-no-address': 'A place in a list of places with no web address (an idno such as https://pleiades.stoa.org/places/579885) has nothing for an attestation to be about, so it is not converted. The example gives the place and its names.',
  'tei-listplace-ambiguous': "A place in a list of places gives two different web addresses (idnos) from the same gazetteer, so which place is meant cannot be told, as a ref to it cannot, and nothing is converted from it. Two forms of one address (such as http and https for Pleiades) count as one, and addresses from different gazetteers are one place, about the preferred one (tei-several-ids). Several web pages that are not gazetteer records (such as two Wikipedia articles) and nothing else are ambiguous too. The example lists them: keep one.",
  'tei-listplace-geo-gazetteer': "The coordinates (<geo>) a list of places gives for a place whose address is another gazetteer's are most likely that gazetteer's coordinates copied, not the editors' own, so they are not converted; the place's address leads to the gazetteer's. Coordinates are converted only for a place whose address is on the edition's own site (the host of its idno of type URI), so an edition known only by a DOI never has its coordinates converted. The example gives the place, the coordinates and the address.",
  'tei-listplace-geo-datum': "The header declares its coordinates in a datum other than WGS84 (a geoDecl with another datum), and PLATO's coordinates are longitude and latitude in WGS84, so they are not converted. The example gives the place, the coordinates and the datum.",
  'tei-place-geo': "Coordinates (<geo>) inside a place name in the text are not part of the name, and are not carried: PLATO takes a place's coordinates from the place's own record, not from a passage that names it. The example gives the coordinates and the line.",
  'tei-listplace-geo-other-place': "A <location> in a listed place whose type says it is another place's (type=\"located_in_place\": the district or street the place is in) is not this place's location, so its coordinates and names are not read as this place's. The example gives the place, the type and the location's words.",
  'tei-listplace-geo-invalid': 'Coordinates (<geo>) that are not one latitude and one longitude in degrees, in range (such as 37.97 23.72, or 37.97, 23.72, or with a comma for each decimal point, 48,1776 16,3297), are not converted. The example gives the place and what its geo says.',
  'tei-lang-not-tag': "A language (xml:lang) that is not a language tag (such as grc or en) cannot be carried, so the name is converted without a language. In TEI P4, lang names one of the header's <language> elements: its ident, or else its id, must be a language tag; the example gives the <language> (<language id=\"greek\">Greek</language> gives no tag).",
  'tei-p4': "The file is TEI P4 (<TEI.2> or <teiCorpus.2>), which is read as P5 would be, with P4's own names: id is read as xml:id; lang as xml:lang, through the header's <language> elements; a place name's reg, the editors' regularised form, is reported, not carried; a Greek name written in Beta Code is reported, not converted. P4's divisions are numbered (div1, div2), and such a file has no div of type \"edition\", so its notes are read as the source's words unless marked as the editors'.",
  'tei-no-namespace': "The file's root is <TEI> (or <teiCorpus>) with no namespace: it is read as TEI P5 written without its xmlns, with xml:id and xml:lang as in P5. Add xmlns=\"http://www.tei-c.org/ns/1.0\" to its root to make it TEI P5 as written.",
  'tei-entity-iso': "The file names an outside DTD (TEI P4's, or an ISO entity set such as ISOgrk1) and uses entities it does not declare itself, which were read from the ISO entity sets (the W3C's XML Entity Definitions for Characters; the DTD itself is never fetched). A few ISO names have stood for different characters over the years (ISOgrk3's phiv and epsiv), so check the characters read. The example gives the set, and each name read with how many times.",
  'tei-reg': "A place name's reg (TEI P4: the editors' regularised form of the name, such as reg=\"Roma\" on Romae) is the editors' words, not the text's, so it is not carried; the name is converted as the text gives it. The example gives the name, its reg and its line.",
  'tei-p4-beta-code': "A Greek place name written in Beta Code (Greek in Latin letters, as Perseus's TEI P4 files write it: *)aqh=nai) is not converted to Greek letters, so the attestation carries no name: the place, the citation and the locator are kept. The example gives the Beta Code as written, the element and its line.",
  'tei-p4-maybe-beta-code': "A TEI P4 place name whose language is Greek is written in plain Latin letters, with none of Beta Code's signs (* ( ) / \\ = | + or a digit): it may be Greek in Beta Code with no accents or capitals (Rwmh), or a name in another language whose element only inherits Greek (an English note in a Greek passage that does not give its own lang). It is carried as written, not converted to Greek letters, and with no language, since which it is cannot be told. The example gives the name and its line: check it, and give the note or name its own lang where it is not Greek.",
  'tei-licence-not-address': "The edition's licence is given only in words, with no web address (a licence's target), so the source is converted without a licence. The example gives the words.",
  'tei-sourcedesc-several': "The header names several originals the edition was made from; only the first is carried, as the source the edition is derived from. The example gives one that is not carried.",
  'tei-entity-unknown': "The file names an outside DTD (TEI P4's, or a project's own) and uses entities that neither the file itself nor the ISO entity sets declare, such as a digital library's own boilerplate (&responsibility;, &fund.NEH;). The DTD that may declare them is never fetched or read, so each was left out, with nothing put in its place: words in the header (who funded or published the edition) may be missing. A place name holding one is not converted, and is reported on its own; a title or edition address holding one stops the file. The example gives each name, with how many times it was used.",
  'tei-place-entity-unknown': "A place name (its words, its ref or its key), or the address or name of a place in a list of places, uses an entity that neither the file nor the ISO entity sets declare (the file names an outside DTD, which is never read). What the entity stands for is not known, so the name, or the address, would be incomplete: it is not converted. Declare the entity in the file's DOCTYPE, or write its text in its place. The example gives the entity, the name as read without it, and its line.",
  'tei-locator-entity-unknown': "The number (n) of a division, milestone, page, line or verse line uses an entity that neither the file nor the ISO entity sets declare (the file names an outside DTD, which is never read). What the entity stands for is not known, so that number is left out of the locators of the place names under it, rather than given incomplete: they say less about where in the text the name stands. Declare the entity in the file's DOCTYPE, or write its text in its place. The example gives the entity, the element and its line.",
  'tei-several-ids': "A place is given several web addresses, each from a different gazetteer (a list of places' idnos, or a ref's addresses). It becomes one attestation about the preferred address (gazetteers of places first, then authority files such as GND, then a project's own, in the order DEVELOPERS.md gives as hermes-preferred 1), with an identity relation (unspecified: the edition links them, without saying how strongly) to each of the others, and a note. The example gives the preferred address and the others, once for each place.",
  'tei-source-no-address': "The edition has no web address in its header (an idno of type URI or DOI in the publicationStmt), so its source is known only by its title. Give the edition's address in the header, so that the attestations can be traced to it.",
  'tei-editorial-undecided': "No edition part was found among the first 10,000 place names, so the text was read as having none: names in its other parts are converted as the source's words. If the file has an edition part further on, names before it were not treated as the editors'.",
  'tei-editorial-late-edition': "An edition part began after more than 10,000 place names in the text's other parts (its translation, commentary, notes or other divs) had been read and converted as the source's words. Those names were the editors', not the source's: they are in the output as the source's words. The example gives the line the edition part began on, how many names were converted so, and the parts they were in.",
  'tei-none-linked': 'No place name in the text of this file has a ref that points to a place, so there is nothing to convert.',
  'tei-whg-record': "A World Historical Gazetteer address of the form /places/<number>/portal with a number below 12,345,678 names one of WHG's database records in the place of a place cluster, and WHG answers it with the wrong place or an error, so the place name is not converted with it. Give the place's address in the form https://w3id.org/whg/id/place:… instead.",
  'tei-whg-staging': "An address on dev.whgazetteer.org is WHG's staging copy, which has its own records and changes without notice, so the place name is not converted with it. Use the place's address on whgazetteer.org instead.",
  'tei-attribute': 'An attribute of a place name that PLATO has no place for (such as cert, type or resp) is not carried; the example gives the element, the attribute and its value. TEI\'s cert does not say what it is certain of (the reading, or which place is meant), so it is not taken for the certainty of the attestation.',
  'tei-place-content': 'A part of a place in a list of places that PLATO has no place for (a description, a note, an idno that is not a web address) is not carried; the example names the place and the part.',
  'tei-variant': "A place name in a variant reading (an rdg in an app), or in the part of a choice that is not taken (an orig, abbr or sic beside a reg, expan or corr), is not converted: the edition's text at that point is the lemma or the edited form, and a variant is not what the text says. Where the part taken names the same place, the form not taken is kept as the name's form in the source (its sourceLabel), and is not reported. The example gives the part, the words, the element and its line.",
  'tei-place-editorial': "A place name in the editors' own words, not the source's, so it is not converted: in the editors' part of an edition that has a div of type \"edition\" (its commentary, translation, apparatus or bibliography, or a note anywhere), or, in any file, in a note marked as someone's (resp, unless it names the work's own author) or as the editors' (type editorial, commentary or translator). The example gives the part (the note's resp or type), the words, the ref and the line. To convert it, marked as the editors' words (form status Editorial), choose it in the Reading options, or give --commentary-places.",
  'tei-header-origin': "A place name in the header's origin (origPlace) gives the place where the object was made, or the text composed or inscribed. PLATO has no relation for a place of origin, so that is kept only in the notes, and the name is converted as an attestation of the place. The example gives the words and the ref.",
  'tei-key-no-pattern': "Place names with no ref but a key (such as key=\"pleiades:579885\", or Perseus's key=\"tgn,7011179\") are converted only with a pattern that makes the place's web address from the key, and none was given for the keys with this prefix (what comes before the key's first : or ,). The example gives the prefix, how many keys have it, a few of them, and a pattern to try: choose one in Reading options, or give --key-pattern PREFIX=PATTERN (--key-pattern PATTERN for keys with no prefix).",
  'tei-key-shape': "A key whose part after the prefix does not have the shape its pattern takes (digits for Pleiades or GeoNames, Q and digits for Wikidata, otherwise only letters, digits and . _ ~ -), or that is a WHG code (whg:…), is not made into an address, so the place name is not converted. The example gives the key and the pattern.",
  'tei-provenance-other': "A place name in a provenance of type found whose subtype does not mean found (first-seen, first-recorded, observed, transferred…) says where the object was seen or kept, not where it was found. With header places, it is converted as a plain attestation with a note naming the subtype, not as the object's findspot. The example gives the words, the ref and the subtype.",
  'tei-header-geo': "Coordinates (<geo>) for where the object was found or made, in the edition's header, are not carried: PLATO takes a place's coordinates from the place's own record, not from a description of an object. The example gives where in the header, the coordinates and the line.",
  'tei-findspot-no-object': "A findspot in the header (a place name in a provenance of type found) is converted with the relation FindspotOf to the object only where the object has a web address: an idno of type URI in its msIdentifier, else the edition's own idno of type URI (never its DOI, which names a deposit of the edition, not the object). This header gives neither, so the place name is converted without the relation. The example gives the words and the ref.",
  'not-in-rdf': 'The PLATO RDF model has no property for this key, so its values are dropped in RDF.',
  'unmapped-predicate': 'A predicate that has no place in PLATO JSON is dropped.',
  'unmapped-type': 'A class that has no place in PLATO JSON is dropped.',
};
// A place's address, in any reader that passes it through src/engine/hermes/addresses.js (Recogito's
// annotations, TEI, and tables of places). The severity is each reader's kinds map's.
Object.assign(LOSS_TEXT, {
  'address-pleiades-part': "A Pleiades address that names part of a place's record (a location, a name, or a format such as /json), not the place itself, is carried as it is, not changed to the place's address. Check that it is the place you mean. An address ending #this is not a part: it is the place in Pleiades' own data, written differently from its plain address, and it too is carried as it is.",
  'address-not-a-place': "The address names a gazetteer's list, search or map page, or is garbled, not a place's record, so it is not carried over (on Pleiades, a place's address is https://pleiades.stoa.org/places/ and its number; on GeoNames, the place's number follows the host). The example gives the address as written.",
  'address-web-page': 'The address is a web page, not a gazetteer record (a Wikipedia article, a Google Maps page or short link): it is carried as given, but check it names the place you mean. Beside a gazetteer address for the same place (the idnos of a place in a TEI list of places, the addresses of a ref), it is not used as an identifier: the attestation is about the gazetteer address, and its note names the page.',
});
// The flat table, one row for each place (src/formats/flat.js): what it is, and what it leaves out.
// The first three are notes (nothing is wrong, and nothing can be fixed); the rest are losses.
Object.assign(LOSS_TEXT, {
  'flat-summary': 'The flat table is a summary for reading in a spreadsheet, one row for each place: its names, kind, dates, one location, its matches and its sources. It is not the whole dataset (it leaves out how certain each statement is, the language of each name, and which source and date go with which statement), and it cannot be read back as a dataset. Keep the PLATO JSON, or the ten spreadsheet tables, as the dataset itself.',
  'flat-no-match-recorded': 'These places have "no match recorded" in match_status. That is all the dataset says of them: it records the matches made, and nothing of how a place came to have none. So these include places never looked up, places a reviewer skipped or left for later, and places looked up for which no candidate was found or none was accepted. Which is which is in the review\'s work file, not in the dataset.',
  'flat-own-columns': 'Your own columns come first, under your headings, in your order and with your cells as they were (the example names them). What the dataset adds comes after them: what each place was matched to, its location, and then anything else it says.',
  'flat-notes-columns': "The columns of your table that were kept in the notes (as \"column: value\") are columns again, under their own headings, and so is a place's description, under \"description\" (the example names them). A heading that is also one of the flat table's own is followed by \"(note)\". A note that is not in that form is in the notes column, whole.",
  'flat-formula-guard': 'A cell that begins with = or @, or with + or - and is not simply a number, would be run as a formula by a spreadsheet, so it is written with an apostrophe before it. The example gives the first such cell.',
  'flat-gazetteer': "The dataset's own description (its title, licence, authors and version) has no place in the flat table, which holds the places alone.",
  'flat-facet-not-carried': "A place's relations to other places (the region it lies in, a route it is on) and its property values (all but a description, which has a column) have no columns in the flat table and are left out. The example names the place and which.",
  'flat-more-locations': 'A place has more than one location in the dataset; the flat table has one row for each place, so it shows the first, and geometry_note says how many more there are. The example names the place.',
  'flat-more-dates': 'A place has more than one date in the dataset (statements dated differently); the flat table shows the first in start and end. The example names the place.',
  'flat-date-in-words': "A date given only in words (a date as the source wrote it, or a period's name), with no years, has no place in start and end, and is left out. The example names the place and the date.",
  'flat-denied': 'A statement the source denies (that a place did not have a name, a location or a type) has no column here, so it is left out: written here, it would say the opposite. The example names it.',
  'flat-match-without-place': 'An identity match whose place is not in the file has no row to go on in the flat table, so it is left out. The example gives the place and the record.',
});
// Dates and other things that reading or writing Linked Places Format, the flat table and the ten
// spreadsheet tables used to change or leave out without saying so (src/formats/lpf.js, flat.js, tables.js).
Object.assign(LOSS_TEXT, {
  'lpf-year-zero': "A date in the year 0 is left out of Linked Places Format: PLATO has no year 0 (1 BCE is -0001), and in Linked Places Format, which counts as ISO 8601 does, 0000 is 1 BCE, which may not be the year meant. Any other date beside it is written. The example gives the date.",
  'lpf-date-open': "A date that says only that something began no later than a year, or ended no earlier than one, cannot be written in Linked Places Format, which needs a start and reads a missing end as the start's own date: it would say more than the data does, so it is left out. The example gives the date. Give the start's earliest date, or the end's latest, to keep it.",
  'lpf-when-certainty': "A date in Linked Places Format has one certainty for all the years in it. These dates of one place differ in how certain they are (or some do not say), so they are written with none. The example gives the dates in the source's words, where it has them.",
  'lpf-part-date': "Linked Places Format has no date on a place's descriptions, depictions, links or feature classes (fclasses), so the date given for one is left out where nothing else from the same statement carries it; the thing itself is kept. The example names the place and which.",
  'lpf-part-source': "Linked Places Format has no citations on a place's own dates (when), depictions, links or feature classes (fclasses), and on a description only the address of one source; so the rest of what the data says of the sources of these (their titles and dates, where in them, and any further source) is left out. The example names the place and which.",
  'lpf-member': "The Linked Places Format file holds something these tools have no place for (a property of your own, such as a population; a member the format does not define; or a date on a whole collection of geometries), so it is not read. The example names the feature and what was left out. To keep a column of your own, convert the table it came from.",
  'lpf-prefix-unknown': "An identifier is written with a prefix that Linked Places Format does not define, so the web address it stands for is not known: it is kept as it is written, and leads nowhere. Write the full web address in the file to mend it. The example gives the identifier.",
  'flat-date-open': "A date that says only that something began no later than a year, or ended no earlier than one, has no place in the flat table, where start is the earliest start and end the latest end: the cell is left empty. The example names the place and the date.",
  'tables-date-exact': "A start or an end that is known exactly keeps its date in the from or to column, but not that it is exact: from is the earliest the start can be, and to the latest the end can be. Read back, it is no longer exact. The example names the place.",
  'tables-formula': "A cell that begins with = or @, or with + or - and is not simply a number, is run as a formula by a spreadsheet. Nothing is lost: it is written as it stands, since the tables are read back as the dataset. But open the file by importing it, with its columns as text, and do not open one you do not trust. The example names the sheet, the column and the cell.",
});
// A table of places, CSV or plain GeoJSON (src/engine/hermes/columns.js, generic.js): what a row holds
// that is not carried, and what is carried but worth a look. The severity of each is GENERIC_KINDS's.
Object.assign(LOSS_TEXT, {
  'generic-column-skipped': 'A column marked "skip" in the matching of columns is not carried over. The example names the column; match it to a field, or to "note" to keep it in the notes.',
  'generic-coordinate-missing': 'A row gives a latitude with no longitude, or a longitude with no latitude, so it has no location; the rest of the row is carried.',
  'generic-coordinate-not-number': 'A latitude or longitude is not a number in decimal degrees (such as 51.75 or -1.25), so the row has no location; the rest of the row is carried. Degrees, minutes and seconds must be converted first.',
  'generic-decimal-comma': 'A latitude or longitude is written with a decimal comma (51,5413), and is read as the number it is (51.5413).',
  'generic-comma-three-digits': 'A latitude or longitude has three digits after its comma (51,381), and nothing in the column says whether the comma is a decimal one or separates thousands. The column was chosen as a latitude or longitude, so it is read as 51.381. If the numbers are metres, keep the column as a note.',
  'generic-coordinates-kept': 'A column is headed as a latitude or longitude, but its values could not be read as one, so it is kept as a note and no place has a location from it. The example gives the column and its first value. If they are metres on a map grid, turn them into degrees first; if the comma in them is a decimal comma, choose the column as the latitude or the longitude.',
  'generic-no-location-read': 'Not one place has a location, although the table gives coordinates: none of them could be read. The example is the first. Read the columns as what they hold, or put the coordinates into decimal degrees (such as 51.75 and -1.25), or keep the columns as notes.',
  'generic-heading-row': 'The headings of the table are not in its first row: what stands above them (a title, a note) is not read as places. If the first row holds the headings after all, say so (the row the headings are in, or --heading-row).',
  'generic-heading-row-doubt': 'The headings were read from the first row, but a later row looks more like them, as where a title stands above the table. If it holds the headings, say so (the row the headings are in, or --heading-row): read as it is, that row is a place.',
  'generic-row-left-out': 'A row of the table is left out, as you said it is no place (a total at the foot of the table): the example gives its number in the file.',
  'generic-row-not-left-out': 'A row you had left out as no place is read, because the row of that number now holds something else: the file has changed since. If the table still ends in a total, choose the file again and say to leave it out.',
  'generic-coordinate-range': 'A latitude outside -90 to 90, or a longitude outside -180 to 180, is not a place on the earth (the two may be the wrong way round, or the coordinates not in degrees), so the row has no location from it; the rest of the row is carried. In a geometry, one such position is enough for the whole geometry to be left out; the example says which.',
  'generic-geometry-collection': "A feature's geometry is a GeometryCollection, which PLATO does not accept, so it is not carried; the rest of the feature is. Give each of its geometries as a feature of its own.",
  'generic-geometry-invalid': 'A geometry that is not a GeoJSON Point, LineString, Polygon or one of their Multi forms with well-formed coordinates is not carried; the rest of the row is. Each position must be two or three numbers, a line must have at least two positions, and each ring of a polygon at least four, ending where it begins. The example says what is wrong.',
  'generic-date-invalid': 'A start or end date that is not a year (such as 1066 or -0500) or an ISO date (such as 1066-10-14) is not carried; the example names the column. Match the column to "date" instead to keep it as the date the source writes.',
  'generic-language-invalid': 'A language that is not a language code (such as en, la or grc) is not carried, so the name has no language.',
  'generic-wkt-invalid': 'A cell read as Well-Known Text (WKT) is not WKT of a shape PLATO takes (a POINT, LINESTRING, POLYGON or one of their MULTI forms, longitude first), so it is not carried; the rest of the row is. The example says what is wrong.',
  'generic-gridref-invalid': 'A cell read as a grid reference is not one of the Ordnance Survey National Grid (two letters and an even number of digits, such as TQ 33760 80560 or SU1234) or of the Irish Grid (one letter and an even number of digits, such as O 15 34), so no location is made from it; the rest of the row is carried. Letters that name no 100 km square, the letter I, an odd number of digits, more than ten, or two groups of digits of different lengths are each refused. The example gives the row, the column, why, and the value.',
  'generic-gridref-disagrees': 'A row gives both a latitude and longitude and a grid reference, and they are farther apart than the two allow together (the grid reference\'s square and transformation, and the last decimal place of the latitude and longitude). The latitude and longitude are used for the location, and the grid reference is kept in the notes; check which is right. The example gives the row, both, and the distance.',
  'generic-gridref-square-only': 'A grid reference is letters only (such as SU, or O for the Irish Grid), with no digits, so it is read as a 100 km square: its location is the centre of that square, to within about 71 km, and is marked approximate. Check whether the digits were lost, or whether the column is something else (a code or an abbreviation). The example gives the row, the column and the value.',
  'generic-features-not-list': "The FeatureCollection's features are not a list, so no feature can be read from them. The example says what they are instead.",
  'generic-nothing-converted': "Not one row became a place or an attestation, so nothing was converted. Check which column holds what (on the page, or with --columns): a row needs a name, or a web address in the column of places' addresses.",
  'generic-empty': 'The file holds no rows, or no features, so there is nothing in it to check or convert.',
  'generic-row-empty': "A row with neither a name nor a web address in the column of places' addresses is not carried: with no address it is about no place, and with no name it cannot be a place of its own. Give it the address of its place in a gazetteer, or a name.",
  'generic-row-no-name': 'A row with no name (in the column of names or of other names) is not carried, even with an id, as a place needs a name for its label. Give it a name.',
  'generic-no-address': "A row with no web address in the column of places' addresses, and no id to make it a place of its own, has no place to be about, so it is not carried, though it has a name. Give it the address of its place in a gazetteer, or an id.",
  'generic-address-not-web': "A value in the column of places' addresses is not a web address (http or https), and the row has no id to make it a place of its own, so it has no place to be about and is not carried. A bare number, or whg: followed by one, is not taken for an address.",
  'generic-whg-record': "A World Historical Gazetteer address of the form /places/<number>/portal with a number below 12,345,678 names one of WHG's database records in the place of a place cluster, and WHG answers it with the wrong place or an error, so the address is not carried. The row is read without it: with an id it becomes a place of its own, and otherwise it is not carried. Give the place's address in the form https://w3id.org/whg/id/place:….",
  'generic-whg-staging': "An address on dev.whgazetteer.org is WHG's staging copy, which has its own records and changes without notice, so the address is not carried. The row is read without it: with an id it becomes a place of its own, and otherwise it is not carried. Give the place's address on whgazetteer.org instead.",
  'generic-feature-key': 'A member of a GeoJSON feature besides its type, id, geometry and properties (a bbox, or one of the file\'s own) is not carried; the example names it.',
  'generic-not-feature': 'An item in the FeatureCollection that is not a GeoJSON Feature is not carried.',
  'generic-csv-extra-cells': 'A row has more cells than the header has columns; the cells with no column are not carried. The example gives them.',
  'generic-csv-row': 'A row of the CSV file has fewer cells than the header has columns, so it may have been read wrongly; it is read as far as it goes. Check it.',
  'generic-csv-duplicate-header': 'More than one column has the same heading, so each is known by its heading and its place (such as "name (column 3)") in the matching of columns and in the notes. The example gives the heading and the columns. Give each column a heading of its own to be sure which is which.',
  'generic-no-ids': 'No column is matched as the places\' id, so the places have no web address, and cannot be published or linked to until they have one. Add a column of ids that will not change (one for each place), or match an existing column as the id.',
  'generic-id-empty': 'A row has no id in the id column, so its place has no web address, and cannot be published or linked to until it has one.',
  'generic-stand-in-base': 'The places, and any regions made from the table, have temporary web addresses for now (the example gives the temporary base address they are made under, from their ids). They are replaced by your own when you publish: the web address your places will live under is asked for then, and every temporary address is moved to it. Nothing temporary can be published. To use your own from the start, give a base address you control (--base, or the field on the page).',
  'stand-in-written': 'The file written has temporary web addresses in it (the example gives the first found; the count is of the places and other records that hold one). It is for your own work, not for publishing, nor for sending to a gazetteer. When you publish, the web address your places will live under is asked for, and every temporary address is moved to it (the step that gives every place a permanent address); write this file again from the dataset that step makes.',
  'generic-mapping-missing-column': 'The matching of columns given does not name this column, so it is kept in the notes. The example names the column.',
  'generic-mapping-unknown-column': 'The matching of columns given names a column this file does not have, so that part of it is not used. The example names the column.',
  'generic-mapping': 'Part of the matching of columns given cannot be used (a field that does not exist, a second column for a field that takes one, or a pattern that cannot be used: one without {id} exactly once, one that does not make a web address, one given for a field other than the address, or one for the World Historical Gazetteer, whose addresses are never made from an id; or a region\'s level, or a split, given wrongly), so that column is kept in the notes. The example says which, and why.',
  'generic-within-same-level': 'Two columns of the matching given are regions at the same level, and each level is one column, so the second is kept in the notes. The example names the column and the level; give it a level of its own (1 is the widest).',
  'generic-within-no-base': 'The regions the places lie in are kept in each place\'s notes ("Within (as the source gives it): England > Surrey > Rotherhithe"), not written as places each contained in the next: a region is made a place only under a web address of your own, from which its address is made, and none is given. Give one (in Options, or with --base) to write them as places.',
  'generic-split-extra-parts': 'A cell split into levels has more parts than the levels given, so the parts beyond them (the widest) are left out of the regions the place lies in. The example names the row, the column and the parts left out; give as many levels as the cells have parts.',
  'generic-id-shape': "A value in the column whose ids are made into the place's web address through a pattern does not have the form that pattern takes (digits for Pleiades and GeoNames, Q and digits for Wikidata, and for a pattern of your own only letters, digits and . _ ~ -), so no address is made from it. The row is read without it: with an id it becomes a place of its own, keeping the value in its notes, and otherwise it is not carried. whg: followed by a number is never made into an address. The example gives the row, the value and the pattern.",
  'generic-fclass-invalid': 'A value in a column of feature classes is not one of the seven that Linked Places Format and GeoNames share (A, H, L, P, R, S, T), so no class is made of it: it is kept in the notes, as "column: value". The rest of the row is carried.',
  'generic-aat-invalid': 'A value in a column of Art & Architecture Thesaurus identifiers is not one (digits, such as 300008347, or aat:300008347), so no type is made of it: it is kept in the notes, as "column: value". The rest of the row is carried.',
  'generic-match-not-address': "A value in a column of matches is not a web address and cannot be made into one, or is a web page that is not a gazetteer's record, so the place is not linked to it: it is kept in the notes, as \"column: value\". A full address is read as it is, and an id with a prefix of Linked Places Format (wd:, gn:, tgn:, pl:, viaf:, loc:, gnd:, bnf:, cerl:, dbp:, gov:) is made into one; a bare number names no gazetteer.",
  'generic-match-no-place-address': "A row gives matches for its place, but the place has no web address for them to be about (the table has no column of ids, or the row's id is empty), so they are kept in the notes, as \"column: value\", and the place is not linked. Give the table a column of ids (or number its rows) to carry them.",
  'generic-country-unresolved': "A value in a country column was not recognised as one present-day country (by its English name, or its two-letter code in capitals), or two country columns of a row name different countries. Nothing is lost: the value is still carried as the region the place lies in. But a gazetteer lookup is given no country for that place, so its candidates are not ordered by country.",
  'generic-ccode-invalid': 'A value in a column of country codes is not a two-letter code (ISO 3166-1 alpha-2, such as GB), so it is not carried as one: it is kept in the notes, as "column: value". The rest of the row is carried.',
  'generic-ccodes-not-carried': "Country codes are kept on a place of the dataset's own. A row read as evidence about a place at a web address elsewhere (a gazetteer's) has no such place to hold them, so its country codes are not carried as codes: they are kept in the row's notes, as \"column: value\".",
  'generic-address-merges-ids': "Rows that give the same web address are read as evidence about ONE place, even where their ids differ, so these rows were merged into one place each. If the column is not the places' own address (a source's page, say), read it as a note instead (change its role in the columns, or name it differently), and the rows stay separate places.",
  'generic-same-id-empty': 'Rows with the same id are read as one place, so each row is evidence about the place its id names; a row with no id names no place, so it is not carried. Give it the id of its place.',
  'generic-sheets-not-read': 'Only one sheet of a workbook is read, as a table of places, and the workbook has others, which are not read. The example names the sheet read and those not read. To read another, choose it above the matching of columns (or give --sheet NAME); to read several, read each in turn, or put their rows on one sheet.',
  'generic-sheet-hidden': "A sheet of the workbook is hidden, so it may not be what you expect to be read, or you may not know it is there: a hidden sheet is not read unless it is chosen. The example names it and says whether it is the sheet read. (Only an Excel workbook's hidden sheets are known: an ODS workbook's are not marked as hidden when it is read.)",
  'generic-sheet-empty': 'The sheet chosen holds nothing, not even a row naming its columns, so there is nothing on it to check or convert. Choose the sheet that holds the table (above the matching of columns, or --sheet NAME).',
  'generic-sheet-formula-no-value': 'A cell holds a formula that was saved without its value (the workbook was written by a program that does not calculate, or saved before it was calculated), so the cell is read as empty and its value is not carried. The example gives the cell and its formula. Open the workbook in a spreadsheet program, let it calculate, and save it again.',
  'generic-sheet-error-cell': 'A cell holds an error (such as #DIV/0!, #N/A or #REF!) where a value should be, most often a formula that could not be calculated, so the cell carries nothing: it is read as empty. The example gives the row, the column, the cell and the error. Correct the formula, or the cells it uses, in a spreadsheet program, and save the workbook again.',
  // A preview's notice (src/engine/hermes/preview.js): reported as a warning, the report having no notice severity.
  'preview-partial': 'This is a preview of the first records only: the rest of the file was not read, and nothing was checked as a whole or written. The example says why the records shown may not be all there are, or not in the order a conversion writes them. Check or convert the file to read all of it.',
  'workbook-whole': 'A workbook is read whole into memory, so a very large one may not fit: save the sheet as CSV (UTF-8) and choose the CSV file, which is read a row at a time.',
  'generic-same-id-label': "The rows read as one place, as they share an id, give different names, so none is picked as the place's label: the label is the id, and every name stays in its own row's attestation. The example gives the id and the names. If the rows are not one place, give them ids of their own.",
  // A table of figures (src/engine/hermes/figures.js): the words are in figures-text.js, beside the kinds.
  ...FIGURES_TEXT,
  // Hermes, place names in a text (src/engine/hermes/text/validate.js, TEXT_KINDS): what a language model's reply had that the tools did not take.
  'text-reply-not-json': "The model's reply to a part of the text is not JSON, so nothing was taken from it. That part has no result, and is sent again if the run is resumed.",
  'text-reply-not-mentions': "The model's reply to a part of the text is JSON, but not the list of place names asked for, so nothing was taken from it. That part has no result, and is sent again if the run is resumed. The example says what was wrong.",
  'text-reply-too-large': "The model's reply to a part of the text was far longer than any list of place names could be, so it was not read. That part has no result, and is sent again if the run is resumed.",
  'text-reply-cut-off': "The model's reply to a part of the text was cut off at the most it may write, so it was not read: the part was cut in two and each half sent instead. A reply still cut off for a part too short to cut again leaves that part with no result.",
  'text-reply-refused': 'The model declined to answer for a part of the text, so that part has no result. The example gives what the provider said.',
  'text-mention-invalid': "A name in the model's reply is not given as asked (the name, the words before and after it, its position and its kind), is empty, or is not whole characters of the text (it begins or ends inside one, such as the base letter of a letter with a mark that has no composed form), so it is not suggested. The example says what was wrong.",
  'text-mention-too-long': 'A name in the reply is longer than any place name (more than 200 characters), so it is not suggested.',
  'text-not-in-text': "A name in the reply does not occur in that part of the text, character for character (the text is read composed, in NFC, with line feeds, as the model is sent it), so it is not suggested: only words actually in the text are ever suggested, and the reviewer decides whether each is a place. The example gives the name.",
  'text-mention-repeated': "A name in the reply is a second answer for an occurrence already given, so it is not suggested twice. The example gives the name.",
  'text-too-many': 'The reply lists more than 2,000 names for one part of the text, more than it could hold; those after the first 2,000 are not suggested.',
  'text-kind-unknown': "A name's kind of place in the reply is not one of those asked for, so it is suggested as \"other\". The kind is only the model's guess in any case, until the reviewer confirms one. The example gives the kind.",
});
// A table of places: rows made one place, dates the wrong way round, and ids shown otherwise than stored
// (src/engine/hermes/columns.js, generic.js). The severity of each is GENERIC_KINDS's.
Object.assign(LOSS_TEXT, {
  'generic-address-merges-names': "Rows with different names give the same web address, so they are read as ONE place, and the column was only guessed to hold the places' own addresses. If they are one place under several names, nothing is wrong. If they are different places, the column does not hold each place's own web address (it may say where the information came from): choose \"Source\" or \"Keep as a note\" for that column, and each row stays a place of its own. The example gives two of the rows, their names and the address.",
  'generic-address-shared': 'Several rows give the same web address, so they are read as one place, each row adding what it says about it. If they are different places, the column does not hold each place\'s own web address: choose "Source" or "Keep as a note" for it. The example gives two of the rows (and their names, where they differ) and the address.',
  'generic-dates-reversed': 'A row starts later than it ends (from 1300 to 1200, say). Both dates are kept as the table gives them. Check them: they may be the wrong way round, or one may be mistyped, or years BC may need a minus sign (-0300 for 300 BC). The example gives the row and its dates.',
  'generic-id-shown-otherwise': "An id looks different in the spreadsheet from what is stored in the cell: it is shown as 007, say, but the cell holds the number 7. The place's id, and the web address made from it, use what is stored (7). To use the id as you see it, format the column as text in your spreadsheet, type the ids again as they should be, and save. If you have already published these places, keep the ids as they are, so that their addresses do not change. The example gives the cell, what it shows, and the id used.",
});

// ---- a key a format has no place for, in words ------------------------------------------------------
// The writers report such a key as 'where.key' (src/formats/shared.js, dropKeys); these are the words
// for each. A key with no entry here (one PLATO adds later) is still reported, by its name.
const KEY_WORDS = {
  'gazetteer.@id': "the gazetteer's own web address",
  'gazetteer.title': "the gazetteer's title",
  'gazetteer.description': "the gazetteer's description",
  'gazetteer.contributor': 'who made the gazetteer (its contributor)',
  'gazetteer.licence': "the gazetteer's licence",
  'gazetteer.creator': "the gazetteer's authors, by whom it is cited (creator)",
  'gazetteer.keywords': 'the words a catalogue finds the gazetteer by (keywords)',
  'gazetteer.spatial': 'the area the gazetteer covers (spatial)',
  'gazetteer.temporal': 'the years the gazetteer covers (temporal)',
  'gazetteer.landingPage': 'the web page where the gazetteer is found and downloaded (landingPage)',
  'gazetteer.uriSpace': "the base of the addresses of the gazetteer's places and sources (uriSpace)",
  'gazetteer.isVersionOf': 'the gazetteer this one is a version of (isVersionOf)',
  'gazetteer.previousVersion': "the gazetteer's previous version (previousVersion)",
  'gazetteer.candidateSets': 'the candidate sets that suggest matches for the gazetteer\'s places (candidateSets): suggestions made by software, which are claims by no one, published apart from the dataset',
  'source.licence': "a source's licence",
  'spatialEntity.@id': "a place's web address",
  'spatialEntity.entityIdentifier': "a place's own identifier in its project (entityIdentifier)",
  'spatialEntity.namespace': "the namespace of a place's own identifier",
  'attestation.@id': "an attestation's web address, by which a later comment, retraction or supersession can point at it",
  'attestation.certaintyNote': 'the note on how certain an attestation is (certaintyNote)',
  'attestation.sequence': "an attestation's place in a sequence, such as a stop on a route (sequence)",
  'relation.relatedLabel': 'the name of something a place is related to that is not itself a place, such as a person (relatedLabel)',
  'attestation.notes': 'the notes on an attestation',
  'attestation.timespanRole': 'what an attestation\'s dates are dates of (timespanRole: the span of the evidence that mentions the place, rather than when what it records held)',
  'attestation.sourceStance': 'how firmly the source itself says it (its stance: reported, tentative or doubted), so the claim reads as if the source simply asserted it',
  'attestation.contributor': 'who made an attestation (its contributor)',
  'attestation.created': 'when an attestation was made (created)',
  'attestation.modified': 'when an attestation was last changed (modified)',
  'attestation.formStatus': 'the form status of a name (headword, normalised…) on an attestation with no name, or one not in PLATO\'s vocabulary',
  'attestation.occurrenceContext': 'the occurrence context of a name (in a personal name…) on an attestation with no name, or one not in PLATO\'s vocabulary',
  'attestation.occurrenceCount': 'the number of occurrences of a name, on an attestation with no name',
  'name.@id': "a name's web address",
  'name.script': 'the script a name is written in (script)',
  'name.nameType': 'what a name denotes (nameType: toponym, hydronym…)',
  'name.romanized': 'the romanised form of a name',
  'name.transliterationSystem': 'the system a name was romanised by (transliterationSystem)',
  'name.ipa': 'the pronunciation of a name in the International Phonetic Alphabet (ipa)',
  'name.nameEmbedding': "a name's vector embedding (nameEmbedding)",
  'geometry.@id': "a location's web address",
  'geometry.reprPoint': "a location's representative point, beside its shape (reprPoint)",
  'geometry.geojson': "a location's GeoJSON point, where it differs from its representative point",
  'geometry.role': "what a location depicts (role), where it is not one of PLATO's own",
  'geometry.bbox': "a location's bounding box (bbox)",
  'geometry.hull': "a location's convex hull (hull)",
  'geometry.spatialPrecision': 'how precisely a location is known, in words (spatialPrecision)',
  'geometry.precisionKm': "a location's uncertainty radius beyond the first (precisionKm)",
  'geometry.sourceCrs': 'the coordinate reference system a location was given in (sourceCrs)',
  'timespan.@id': "a timespan's web address",
  'timespan.startPrecision': 'how precise the start of a date is (startPrecision)',
  'timespan.endPrecision': 'how precise the end of a date is (endPrecision)',
  'timespan.precisionValue': "a date's precision in years (precisionValue)",
  'timespan.openStart': 'that a date deliberately has no start (openStart)',
  'timespan.openEnd': 'that a date deliberately has no end (openEnd)',
  'timespan.duration': 'how long something lasted, such as a stay on a journey (duration)',
  'timespan.periodoUri': "a date's PeriodO period (periodoUri)",
  'timespan.edtfString': 'a date in Extended Date/Time Format (edtfString)',
  'timespan.label': "a period's name, beside the date as the source wrote it",
  'timespan.sourceLabel': 'a date as the source wrote it, with no years to place it',
  'timespan.certaintyLevel': 'how certain a date is, where an attestation has several dates of differing certainty',
  'type.@id': "a type's web address",
  'type.scheme': 'the vocabulary a type comes from (scheme)',
  'type.schemeVersion': 'the version of the vocabulary a type comes from (schemeVersion)',
  'attestation.identities': 'the identity matches an attestation makes together (identities)',
  'type.sourceLabel': 'a type as the source words it, beside its label (sourceLabel)',
  'propertyValue.@id': "a property value's web address",
  'propertyValue.label': "a property's label",
  'propertyValue.sourceLabel': 'a property value as the source words it (sourceLabel)',
  'propertyValue.datatype': 'the datatype of a property value',
  'propertyValue.unit': 'the unit of a property value',
  'propertyValue.valueType': 'the shape of a structured property value (valueType)',
  'source.@id': "a source's web address",
  'source.uri': "a source's resolvable address, beside its identifier (uri)",
  'source.citation': "a source's bibliographic citation",
  'source.authorityType': 'that a cited authority is a dataset, period or other kind rather than a source (authorityType)',
  'source.timespan': "part of a source's date that a citation's one year cannot give",
  'citation.@id': "a citation's web address",
  'citation.attributionStatus': "how a source's attribution was made (attributionStatus), where it is not one of PLATO's own",
  'identityRelation.@id': "an identity match's web address",
  'identityRelation.assertedBy': 'who made an identity match (assertedBy)',
  'identityRelation.assertedAt': 'when an identity match was made (assertedAt)',
  'identityRelation.source': 'the source of an identity match',
  'identityRelation.promotedFrom': 'the candidate an identity match or a denial answers (promotedFrom)',
};
const OBJECT_WORDS = { gazetteer: 'the gazetteer', spatialEntity: 'a place', attestation: 'an attestation', name: 'a name', geometry: 'a location', timespan: 'a date', type: 'a type', propertyValue: 'a property value', source: 'a source', citation: 'a citation', identityRelation: 'an identity match', relation: 'a relation' };
// Linked Places Format v2 for the World Historical Gazetteer (convert --to lpf2, check --whg): what WHG's
// schema would refuse a place for (src/formats/whg-lpf-check.js, one kind for each of its problems), how
// many places it would accept, and what is changed in a name on its way to LPF, either version.
const WHG_ADVICE = {
  'no-kind': ' Nothing is made up for them: to have them accepted, give each a kind of place (in a table, a column of types, in words or as Getty AAT identifiers, or of GeoNames feature classes), and convert again.',
  'no-date': ' Nothing is made up for them: to have them accepted, give each a date (in a table, a column of start years, and of end years where there are any), and convert again.',
  'when-no-years': " A period's name, or a date as the source wrote it, is kept, but WHG reads years: give the years it stands for.",
  geometry: ' The location is kept as the data gives it; the examples say what WHG does not read in it.',
};
Object.assign(LOSS_TEXT, Object.fromEntries(Object.entries(WHG_PROBLEMS).map(([code, w]) => [`whg-${code}`,
  `The World Historical Gazetteer (WHG) would not accept these places: each ${w.each}. Nothing in them is changed to make them pass; the examples name the first few, by title and id.${WHG_ADVICE[code] || ''}`])));
Object.assign(LOSS_TEXT, {
  'whg-temporary-ids': "The places' ids (@id) are temporary web addresses (the example gives the first; the count is of the places). WHG's schema accepts them as they are, and WHG keeps a place's @id as its id in your dataset there, beside the number WHG gives it: so a temporary address would stay with the place in WHG, and lead nowhere. Before sending the file to WHG, give the web address your places will live under (--base, or the field on the page) and convert again, or publish first and write this file from the published dataset.",
  'whg-not-checked': 'A place could not be made into a Linked Places Format feature, so what WHG would say of it is not known; the example names it, and why.',
  'whg-not-places': 'This is a candidate set, which holds no places, so there is nothing WHG would be sent: it is checked by PLATO\'s rules only.',
  'lpf-v2': 'This is Linked Places Format v2, which these tools write (convert --to lpf2) and do not yet read: it is not checked by PLATO\'s rules, nor converted. What the World Historical Gazetteer would accept of it can be checked on the command line: check --whg.',
  'lpf-v2-whg-only': "This is Linked Places Format v2, which these tools do not yet read as PLATO: it was checked against WHG's schema only, feature by feature, and not by PLATO's rules.",
  'lpf-name-at-no-language': 'A name ending with "@" and no language (as WHG\'s delimited format writes a name whose language was left empty) is written without the "@", and with no language. The example gives the name as it was.',
  'lpf-name-at-language': 'A name written as name@language (as WHG\'s delimited format writes it), with no language of its own in the data, is written as the name and its language: Livorno@it as Livorno, in Italian. The example gives the name as it was. If the "@" belongs to the name, give the name a language of its own.',
});
/** How many of the places WHG's schema would accept: the summary of the kinds above. */
export function whgVerdictText(valid, total) {
  const n = (k) => k.toLocaleString('en-GB');
  const scope = "This is WHG's schema for Linked Places Format v2, as copied into these tools on 18 November 2026; WHG also tests the shape of each location, which is not done here.";
  if (!total) return `There are no places, and WHG needs at least one. ${scope}`;
  if (valid === total) return `${total === 1 ? 'The one place' : `All ${n(total)} places`} would be accepted by WHG. ${scope}`;
  if (!valid) return `${total === 1 ? 'The one place would be refused by WHG' : `None of the ${n(total)} places would be accepted by WHG`}, for the reasons given here. ${scope}`;
  return `${n(valid)} of ${n(total)} places would be accepted by WHG; ${n(total - valid)} would be refused, for the reasons given with them here. ${scope}`;
}
/** Words for a dropped key: "The notes on an attestation: Linked Places Format has no place for this, so it is left out." */
export function droppedText(key, format) {
  const [where, ...rest] = key.split('.');
  const words = KEY_WORDS[key] || (where === 'source' && rest[0] === 'timespan' ? KEY_WORDS['source.timespan'] + ` (${rest.slice(1).join('.')})` : `the key "${rest.join('.')}" of ${OBJECT_WORDS[where] || where}`);
  return `${words[0].toUpperCase()}${words.slice(1)}: ${format[0].toUpperCase()}${format.slice(1)} no place for this, so it is left out.`;
}
// Each format with its verb, so that "the spreadsheet tables have" agrees.
export const FORMAT_WORDS = { lpf: 'Linked Places Format has', 'lpf-seq': 'Linked Places Format has', lpf2: 'Linked Places Format has', 'lpf2-seq': 'Linked Places Format has', 'table-flat': 'the flat table has', tables: 'the spreadsheet tables have', ntriples: 'RDF has', 'plato-json': 'PLATO JSON has', 'plato-jsonl': 'PLATO JSON has' };

// What reading a workbook reports (pipeline.js, workbookSheetCsv).
export const WORKBOOK_TEXT = {
  'workbook-date-time': "A date in a column that takes a date alone (such as from and to) has a time of day in the workbook: the date is kept and the time dropped. A time of day can mean that a time zone moved the date to the day before or after, so check each date named.",
};
/** One date of 'workbook-date-time': where it is, what the workbook holds, and what it was read as. */
export const dateTimeWords = (sheet, row, column, given, date) => `${sheet} row ${row}, ${column}: ${given} was read as the date ${date}; check the date.`;

// ---- candidate sets, checked together and with their dataset (src/engine/candidates.js) -------------
// What the check says of each kind the candidate set rules raise (section 13.3 of the candidate set
// specification). The examples name the candidate, or the identity relation, and what is wrong with it.
export const CANDIDATE_CHECK_TEXT = {
  'duplicate-id': "Two candidates in one candidate set have the same web address (@id). A candidate's address is made from what it says, so two candidates with one address are one candidate listed twice, or one address given wrongly.",
  'same-candidate-twice': 'One candidate is listed twice in a candidate set: the same subject, object, algorithmVersion and matchParameters make the same candidate, whatever its score or time. List it once.',
  'id-not-under-set': "A candidate's web address is not under its candidate set's: a candidate's address is its candidate set's address, then #c- and the hash of what it says. An address under the place it is a match for, or under another set, is not one; the example names the candidate and its set.",
  'id-not-minted': "A candidate's address does not begin with the hash of what it says (the SHA-256 of [subject, object, algorithmVersion, matchParameters], in the JSON Canonicalization Scheme), so it was not made by PLATO's rule, or what the candidate says was changed after it was made. The example names the candidate and how its hash begins.",
  'subject-is-object': 'A candidate suggests that a place is the same as itself (its subject and object are one address).',
  'already-published': 'A candidate in a later candidate set was already published in an earlier one: the same subject, object, algorithmVersion and matchParameters. A candidate keeps the one address the first set gave it, and the answers to it point there, so a new set leaves it out. The example names it, and its address in the earlier set.',
  'described-differently': 'One candidate address is described two ways: two copies of one candidate set (the same set @id) disagree. A candidate set is frozen once issued, so one of the copies has been changed; publish a new set for a new run. The example names the candidate and the keys that differ.',
  'not-distinct': "A candidate's address is too short: its hex digits begin another candidate's hash, in its own set or in an earlier set under the same base address, and should have been lengthened by 4 until they did not. This may be wrong where the set was made without the earlier sets given here: only the software that made it knows which it was given.",
  'ends-disagree': "A candidate set that the dataset lists (candidateSets) says it is for another dataset (its candidatesFor is not the dataset's @id). The two ends of the link must agree; the example names the set and the dataset it says it is for.",
  'set-not-listed': "A candidate set given here is for this dataset (its candidatesFor is the dataset's @id), but the dataset's candidateSets does not list it.",
  'promoted-from-unresolved': 'An identity match or denial says it answers a candidate (promotedFrom) that is in none of the candidate sets given. Give the candidate set that holds it, or correct the address; the example names the identity relation and the candidate it names.',
  'promoted-from-other-pair': 'An identity match or denial answers a candidate (promotedFrom) that matches two other places: the relation\'s subject and object are not the candidate\'s, in either order. It is still an answer to that candidate; the example names the relation, the candidate, and the two places the candidate matches.',
  'candidates-not-a-candidate-set': 'A file given as a candidate set is not one (a PLATO JSON or JSON Lines document with the profile candidate-set), so it was not read; the example says what it is.',
};
/** The note for a dataset whose candidates were not checked, since no candidate set was given. */
export function candidatesNotGivenText(answers, listed) {
  const n = answers.toLocaleString('en-GB');
  if (answers) return `${answers === 1 ? 'One identity relation answers a candidate' : `${n} identity relations answer candidates`} (promotedFrom); give the candidate sets to check that ${answers === 1 ? 'it exists' : 'they exist'}${listed ? ': the dataset lists those in the examples (candidateSets)' : ''}. Nothing is fetched.`;
  return 'The dataset lists candidate sets (candidateSets); give them to check that they say they are for this dataset. Nothing is fetched.';
}

// ---- a table's figures (src/engine/figurecheck.js) and the Data Cube check (src/engine/cubecheck.js) -----
// What Elenchos says of each kind the figure rules raise. All are errors: the schema allows each of them,
// and each makes the cube wrong. The examples name the figure and what it names.
export const FIGURE_TEXT = {
  'figure-table-undeclared': "A figure belongs to a table (dataSet) that the document's dataSets does not describe, so its structure is not known and the cube made from it has a data set with no structure (IC-2). Describe the table in dataSets, or correct the figure's dataSet.",
  'figure-coordinate-undeclared': "A figure has a coordinate (a key of its dimensions) that its table's structure does not declare, so a cube made from it says something its structure does not. Declare the dimension among the structure's components, or take it off the figure.",
  'figure-universe-missing': 'A figure names as its universe (the whole it is a part or share of) an address that is no figure in the document. A universe is a figure; one is never inferred, and one that points nowhere is a mistake.',
  'figure-universe-other-table': 'A figure names as its universe a figure of another table. The whole a figure is a part of is in its own table.',
  'figure-universe-cycle': 'A figure is, through its universe, its own whole: following universe from figure to figure comes back to where it began (a figure that names itself is the shortest case). The example names a figure in the loop.',
  'figure-value-not-number': 'A figure has a value that is not a number (a string such as "280", a true or false, or an object). A measure is a number; a printed dash is a figure with no value and an obsStatus, not a value. PLATO\'s schema allows any of them, and the cube would carry it as text.',
};

// What the Data Cube check says of each constraint: one line, whether it passed, failed or was not tested,
// always with the count it evaluated (src/engine/cubecheck.js).
export const CUBE_CHECK_TEXT = {
  fail: (ic, what, n) => `${ic} fails: ${what} (${n.toLocaleString('en-GB')} ${n === 1 ? 'does not' : 'do not'}).`,
  warn: (ic, what, n) => `${ic} does not hold: ${what} (${n.toLocaleString('en-GB')} ${n === 1 ? 'family does not' : 'families do not'}). This is a warning, not a failure: a sum that fails is sometimes the source's own arithmetic, so you decide.`,
  notTested: (ic, what) => `${ic} was not tested: there was nothing to evaluate for "${what}", so it is not reported as passed.`,
  checked: (ic, what, status, evaluated, skipped) => `${ic} (${what}) ${status === 'pass' ? 'passes' : status === 'fail' ? 'fails' : 'was not tested'}, ${evaluated.toLocaleString('en-GB')} evaluated${skipped ? `; ${skipped.toLocaleString('en-GB')} not summed (a lone part, a part with no number, or parts that differ in more than one coordinate)` : ''}.`,
};

// ---- what a check says of values and addresses, and of what RDF can hold (December 2026) -------------
export const CHECK_TEXT = {
  badCharacter: (where) => `A web address has a character no address may have (a space, or one of < > " { } | \\ ^ \`), so RDF cannot hold it${where === '@id' ? ', nor what is said of the thing it names: that is left out' : ' and it is dropped'} (${where}). Correct the address; where the character belongs in it, write it percent-encoded, as its own site does (a space is %20, | is %7C).`,
  'number-rounded': 'A whole number is larger than JSON software can hold exactly (past 9,007,199,254,740,991), so reading it may have changed its last digits: the example is the number as it was read. If each digit matters (an identifier, say), give it in quotation marks, as text.',
  'no-label-rdf': 'A place has no label; the RDF gives it none.',
  'label-is-address': "A place's label is only its own web address, standing in for a label it has not got, so it is not written as a label in RDF.",
  // One address given to two things (src/engine/impossible.js).
  'duplicate-place-id': 'Two places have the same web address (@id). An address names one thing, so in RDF, and wherever the dataset is published, they become one place with the labels and the evidence of both. Give each its own address; or, if they are one place, make them one record.',
  'duplicate-attestation-id': 'Two attestations have the same web address (@id). An address names one thing, so in RDF they become one attestation that says what both say, and neither can be cited, replaced or withdrawn alone. Give each its own address; or, if one is a copy of the other, take it out.',
  'repeats-not-all': (n) => `The dataset has more than ${n.toLocaleString('en-GB')} addresses, so whether any is given to two things was checked for those only.`,
  // Values that cannot be true (src/engine/impossible.js).
  'date-impossible': 'A date is one no calendar has (a thirteenth month, a thirty-first of April). The example gives it.',
  'date-year-zero': "A date is in the year 0, which PLATO does not have: its years before the common era are historical, so 1 BCE is -0001, the year after it is 0001, and 500 BCE is -0500. ISO 8601 counts otherwise (its 0000 is 1 BCE, and its -0499 is 500 BCE): if your dates were written that way, every one before the common era is a year out, and needs one more. The example gives it.",
  'date-order': 'A date ends before it starts, its start may be later than its end may, or an earliest bound is later than its latest: the two may be the wrong way round. The example gives them.',
  'position-off-earth': 'A position is not on the earth: a longitude is from -180 to 180 and a latitude from -90 to 90 (a shape that crosses the 180th meridian is cut there). The coordinates may not be in degrees. The example gives it, longitude first.',
  'position-turned': 'A position is not on the earth as it stands (longitude first, then latitude), but would be the other way round: the two are probably swapped. The example gives it as it is.',
  'point-turned': "A location's representative point (reprPoint) is far from its shape, and would be in it with its two numbers the other way round: they are probably swapped. It is longitude first, then latitude.",
  'polygon-not-closed': 'A polygon is not closed: each of its rings must have at least four positions and end where it begins. Some software will draw it wrongly or refuse it.',
  'identity-with-itself': 'An identity match says that a place is the same as itself, or close to itself. The address of the other place was probably meant.',
  'contained-in-itself': 'A place is said to be inside itself (ContainedIn, with its own address). The address of the place it is in was probably meant.',
  'source-titles-differ': "One source's web address (@id) is given with two titles. In RDF it is one source with both. If they are two sources, give each its own address; if one, give it one title. The example gives the later of the two.",
};
