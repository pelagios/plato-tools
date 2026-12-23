// The version check: given two versions of a dataset, confirm PLATO's append-only rule. Once a
// gazetteer's status is 'published' its attestations are never deleted or changed; a correction is a
// new attestation that retracts or replaces the old one (plato:Retracts, plato:Supersedes), which
// stays (see plato:Gazetteer in the ontology).
//
// Each version is read by the engine that checks and converts (run() in pipeline.js), which hands
// every input over as place-centric records, whatever format it came in. Each record is turned into
// its RDF statements, and what is compared is what each attestation SAYS, not how the file writes it:
// the order of keys, a source written out in full or cited by its address, JSON or RDF make no
// difference. An attestation's content is its own statements and those of the nodes under it that
// have no address of their own (its names, dates, citations). A node with an address (a source, a
// place, a shared name) is only referred to: what the dataset says about it is compared separately.
// There the kind of thing decides. A name, location, date, type, property or citation that an
// earlier attestation points to is part of what that attestation says, address or no, so losing a
// statement about it breaks the rule as changing the attestation would. A place or a source may be
// corrected and enriched (plato:Gazetteer says so), so a change to one is a warning.
//
// When something has changed, both versions are read once more, for the few examples the report
// shows, to say WHAT changed: the statements found in one version only.
//
// A candidate set (PLATO 05cf78a) is compared the same way, candidate by candidate, but it is frozen
// as a whole once issued: its address is minted from its candidates' texts, so no candidate is
// changed, deleted or added, whatever became of it (what became of it is read from the attestations
// that answer it, never from its status), and its date of issue and its dataset do not change. New
// suggestions go in a new set, under a new address, so two sets under different addresses are not
// compared, nor a set with a dataset.
//
// Nothing is held in memory but the record in hand: a digest of each attestation goes into a working
// database, where the two versions are compared, so the check runs at any size, like the rest.
import { run, halt, Aborted } from './pipeline.js';
import { RUN_TEXT } from './words.js';
import { Report } from './report.js';
import { Json2Rdf, jcs } from '../formats/json2rdf.js';
import { termNT } from '../lib/ntriples.js';
import { PLATO } from '../lib/context.js';
import { collectWithdrawn, resolveWithdrawn } from '../formats/shared.js';
import { contributorKey } from './krisis/withdraw.js';
import { sha256 } from '../lib/sha256.js';
import { aYearLater, wasUnconverted } from '../lib/years.js';
import { expectMissingWords } from './words.js';

/** A licence as its two versions are compared: a web address the same whether http or https, whatever its host's capitals, with or without its last slash. */
const licenceKey = (v) => (typeof v === 'string' ? v.trim().replace(/^https?:\/\/([^/]*)/i, (_, host) => `https://${host.toLowerCase()}`).replace(/\/+$/, '') : jcs(v ?? null));

const ABOUT = PLATO + 'attests_about', META_ABOUT = PLATO + 'meta_attestation_about', CREATED = PLATO + 'created';
const CANDIDATE_SOURCE = PLATO + 'candidate_source', CANDIDATES_FOR = PLATO + 'candidates_for';
const IDENTITY_SUBJECT = PLATO + 'identity_subject', ATTESTS_IDENTITY = PLATO + 'attests_identity', HAS_CITATION = PLATO + 'has_citation';
// What an attestation bundles: its facets (plato:attests_name, attests_geometry, …) and its citations.
const isFacetLink = (p) => p === HAS_CITATION || (p.startsWith(PLATO + 'attests_') && p !== ABOUT);
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const EARLIER = 0, LATER = 1, ATTESTATION = 0, IDENTITY = 1, CANDIDATE = 2;
const KIND_NAMES = ['attestation', 'identity', 'candidate'];
const nodeKey = (t) => (t.termType === 'BlankNode' ? '_:' + t.value : t.value);
const isBlank = (key) => key.startsWith('_:');
// 128 bits of SHA-256: the digests guard against accident, not attack, and half the length halves
// the working database.
const digest = (text) => sha256(text).slice(0, 32);
const n = (x) => (x || 0).toLocaleString('en-GB');

// A problem of a version's own that stops part of it being read: the comparison is then of less
// than the whole, so it cannot pass. Other problems (a record the JSON Schema rejects) are the
// check's to list; the record was still read.
export const NOT_READ = new Set(['json-syntax', 'rdf-syntax', 'record-failed', 'late-header', 'not-a-list', 'lpf-v2', 'lpf-not-a-feature', 'jsonl-not-an-object']);
// What a version holds that has no place in PLATO's RDF: it is not among the statements compared.
const NOT_IN_RDF = new Set(['unmapped-key', 'relative-iri', 'unconvertible', 'not-in-rdf']);
// How many changed things of each kind are explained: as many as a report shows examples of.
const EXPLAINED = 5;

const TEXT = {
  'attestation-removed': 'An attestation of the earlier version is not in the later one. A published attestation is never deleted: put it back, and withdraw it with a new attestation that retracts it (plato:Retracts) or replaces it (plato:Supersedes).',
  'attestation-changed': 'An attestation of the earlier version says something different in the later one. A published attestation is never changed: put it back as it was, and record the correction as a new attestation that replaces it (plato:Supersedes).',
  'attestation-readdressed': 'An attestation of the earlier version is in the later one, saying the same, but without its web address (@id), or under another. Its address is how later attestations point to it, to replace or withdraw it: give it back its address.',
  'attestation-gone': 'An attestation of the earlier version that has no web address of its own (@id) is not in the later one as it was: it was deleted, or changed. Put it back as it was. Without an address the two cannot be told apart, and nothing can retract or replace it; the example names the place it is about.',
  'candidate-removed': 'A candidate of the earlier version of this candidate set is not in the later one. A published candidate is never deleted: identity relations answer it by its address (promotedFrom), and must keep their meaning. Put it back as it was; a new run of the software is a new candidate set.',
  'candidate-changed': 'A candidate of the earlier version of this candidate set says something different in the later one: its places, score, software, settings, time or status. A published candidate is never changed, whatever became of it: that is read from the attestations that answer it, not from the candidate. Put it back as it was; a new run of the software is a new candidate set.',
  'candidate-readdressed': 'A candidate of the earlier version of this candidate set is in the later one, saying the same, but without its web address (@id), or under another. Identity relations answer a candidate by its address (promotedFrom): give it back its address.',
  'candidate-gone': 'A candidate of the earlier version of this candidate set that has no web address of its own (@id) is not in the later one as it was: it was deleted, or changed. Put it back as it was.',
  'candidate-added': 'The later copy of this candidate set has a candidate the earlier one does not. A candidate set is frozen as a whole once issued (its address is made from its candidates), so nothing is added to it: new suggestions belong in a new candidate set, under a new address, which leaves out the candidates already published.',
  'different-kinds': 'One file is a dataset and the other a candidate set, so they are not two versions of one thing and were not compared. Give two versions of one dataset, or two copies of one candidate set.',
  'different-candidate-set': 'The two files are different candidate sets (their addresses, @id, differ), not two versions of one, so they were not compared. A candidate set is never revised: a later run of the software is a new set, under a new address, which leaves out every candidate an earlier set published. To check that a later set does leave them out, check the two together: plato-tools check --candidates <earlier> <later>.',
  'candidate-set-issued-changed': 'The two copies of this candidate set give different dates of issue (issued). A candidate set is frozen as a whole once issued, its date of issue with it: put the date back as it was.',
  'candidate-set-for-changed': 'The two copies of this candidate set say they were made for different datasets (candidatesFor). A candidate set is frozen as a whole once issued, the dataset it was made for with it: put it back as it was. Suggestions for another dataset belong in a new candidate set.',
  'candidate-set-described-changed': 'The two copies of this candidate set describe it differently (its title, description, creator or licence). This is allowed: a description may be corrected, as an Authority\'s may, and the candidates are what is frozen.',
  'candidate-set-listed': "A candidate set the earlier version does not list (candidateSets) is listed in the later one. This is allowed: the list is the dataset's description of itself, not an attestation, and a set is listed when attestations come to answer its candidates (promotedFrom).",
  'candidate-set-unlisted': "A candidate set the earlier version lists (candidateSets) is not listed in the later one. The list is the dataset's description of itself, not an attestation, so this does not break the rule; but the dataset's identity relations may still answer candidates in that set (promotedFrom), and a reader can no longer find it from here.",
  'nothing-to-compare-candidates': 'The earlier version holds no candidates, so there was nothing for the later one to have kept, and nothing was tested.',
  'identity-removed': 'An identity match of the earlier version is not in the later one. The append-only rule is about attestations, so this does not break it, but the match has gone with no record of why.',
  'identity-changed': 'An identity match of the earlier version says something different in the later one. The append-only rule is about attestations, so this does not break it, but nothing records the change.',
  'identity-gone': 'An identity match of the earlier version that has no web address of its own (@id) is not in the later one as it was: it was removed, or changed. The append-only rule is about attestations, so this does not break it; the example names the place it is about.',
  'facet-changed': 'A name, location, date, type, property or citation that attestations of the earlier version point to by its web address does not say in the later version all that it said. It is part of what those attestations say, so they have changed, though nothing in them has. Put it back as it was, and record the correction as a new attestation, with a name (or date, or location) of its own, that replaces the old one (plato:Supersedes).',
  'facet-removed': 'A name, location, date, type, property or citation that attestations of the earlier version point to by its web address is not described in the later version at all. It is part of what those attestations say, so they have changed, though nothing in them has. Put it back as it was.',
  'facet-added-to': 'A name, location, date, type, property or citation that attestations of the earlier version point to by its web address has more said of it in the later version. What those attestations said still holds, but they now say more than was published.',
  'description-removed': 'A place, a source or something else the earlier version describes under a web address of its own is not described in the later one. Places and sources may be corrected, so this does not break the rule, but the dataset no longer says what it is.',
  'description-changed': 'A place, a source or something else with a web address of its own is described differently: what the earlier version says of it is not all in the later one. Places and sources may be corrected, so this does not break the rule.',
  'description-left-out': expectMissingWords.describedWithin,
  'years-one-out': (word) => `The ${word} version has years before the common era that are each one year earlier than in the other version, and nothing else differs in what is counted here. It was probably written by these tools before 23 December 2026, when they left PLATO's years unconverted in RDF and in Linked Places Format (500 BCE is -0499 there): the dates have not changed, the file is a year out. Give that version as PLATO JSON or the spreadsheet tables, which never had the fault, or write it again from them; for a published site, the JSON download.`,
  'not-compared': 'has something that cannot be written as PLATO RDF, which is what is compared, so a difference there would not be seen',
  'added-without-created': 'An attestation added in the later version does not say when it was made (created). Without that, the state of the dataset at an earlier moment cannot be worked out from the data alone.',
  'earlier-unidentified': 'Attestations of the earlier version have no web address of their own (@id). They were compared by what they say, which cannot tell one that was changed from one deleted and another added, and no later attestation can retract or replace them. Give published attestations addresses.',
  'earlier-unaddressed-release': 'The earlier version is published, but none of its attestations has a web address of its own (@id), so it is not the release as published: nothing in a later version can retract or replace what it holds, and the two versions were not compared. A published release carries an address on every attestation. Give the copy with addresses that minting wrote (<name>-with-ids.jsonl), not the working copy before minting.',
  'earlier-not-published': "The earlier version does not say that it is published (status), so the append-only rule does not bind it yet. What would break the rule is listed here as warnings.",
  'later-not-published': 'The earlier version is published, but the later one does not say that it is (status). Published is published: a later version is published too.',
  'previous-version-differs': "The later version names another version as the one before it (previousVersion), not the earlier file's. If versions came between them, this comparison still holds: the rule runs through them all.",
  'different-gazetteer': 'The two files say they are versions of different gazetteers (isVersionOf).',
  'licence-changed': "The two versions give different licences. This is allowed, but everyone who uses the dataset must hear of it: what was published under the earlier licence stays under it, and the later version is under the new one. If the change was not meant, put the licence back; if it was, say so where the version is announced.",
  'same-version': 'Both files give the same version. A changed dataset needs a new one, or a citation of the version no longer says which state was meant.',
  'nothing-to-compare': 'The earlier version holds no attestations, so there was nothing for the later one to have kept, and nothing was tested.',
  'expected-removed-published': 'Attestations were to be taken out of a published version, which is never done: a published attestation is withdrawn, not removed. This is a fault in the tools; please report it.',
  'expected-removed-unknown': 'An attestation that was to be taken out of the earlier version is not in it, which is a fault in the tools; please report it. The example is its digest.',
  'answered-both-ways': 'In the later version, one contributor says both that two places are the same and that they are not, and both answers are current: a decision changed without withdrawing the earlier answer. Withdraw it with a new attestation that retracts it (plato:Retracts). Do not let the new answer replace it with plato:Supersedes: if that answer is ever withdrawn, the earlier one becomes current again. The example names the contributor and the two places.',
};

// The comparison's queries. Each looks up, for every row of one version, its counterpart in the other,
// so each inner lookup must go by an index on more than the version, or the comparison takes time
// by the square of the data: SQLite once chose the index on addresses for a lookup by digest, and
// each of DEEP's identity matches then read every row of the other version. INDEXED BY says which
// index is meant, and test/compare.test.js reads SQLite's plan for each query.
export const QUERIES = {
  // Those with an address: is it in the later version, does it say the same there, does the later
  // version say anything else under that address, and is what it said there without it? (The same address twice, once unchanged
  // and once saying something new, is one node in RDF: a changed attestation.)
  addressed: `SELECT o.k, o.id,
      EXISTS(SELECT 1 FROM a n INDEXED BY ai WHERE n.v=1 AND n.id=o.id),
      EXISTS(SELECT 1 FROM a n INDEXED BY ai WHERE n.v=1 AND n.id=o.id AND n.h=o.h),
      EXISTS(SELECT 1 FROM a n INDEXED BY ai WHERE n.v=1 AND n.id=o.id AND NOT EXISTS(SELECT 1 FROM a x INDEXED BY ai WHERE x.v=0 AND x.id=n.id AND x.h=n.h)),
      EXISTS(SELECT 1 FROM a n INDEXED BY ah WHERE n.v=1 AND n.h=o.h AND (n.id IS NULL OR n.id<>o.id))
    FROM a o INDEXED BY ai WHERE o.v=0 AND o.id IS NOT NULL ORDER BY o.id`,
  // Those without, by what they say: how many there were, and how many saying the same the later
  // version has, not counting those under an address the earlier version already had.
  unaddressed: `SELECT o.k, COUNT(*), MIN(o.about),
      (SELECT COUNT(*) FROM a n INDEXED BY ah WHERE n.v=1 AND n.h=o.h AND (n.id IS NULL OR NOT EXISTS(SELECT 1 FROM a x INDEXED BY ai WHERE x.v=0 AND x.id=n.id)))
    FROM a o WHERE o.v=0 AND o.id IS NULL GROUP BY o.h, o.k`,
  // Attestations the later version adds that do not say when they were made. One that the earlier
  // version had without an address, and the later gives one, is not added.
  addedUndated: `SELECT n.id, n.about FROM a n WHERE n.v=1 AND n.k=0 AND n.c=0 AND
      CASE WHEN n.id IS NOT NULL THEN NOT EXISTS(SELECT 1 FROM a o INDEXED BY ai WHERE o.v=0 AND o.id=n.id)
             AND NOT EXISTS(SELECT 1 FROM a o INDEXED BY ah WHERE o.v=0 AND o.h=n.h AND o.id IS NULL)
           ELSE NOT EXISTS(SELECT 1 FROM a o INDEXED BY ah WHERE o.v=0 AND o.h=n.h) END`,
  // Things with addresses of their own: what the earlier version says of each that the later does
  // not; whether the later describes it at all; and whether an attestation points to it as a facet,
  // in the earlier version and in the later.
  described: `SELECT o.s, EXISTS(SELECT 1 FROM n x WHERE x.v=1 AND x.s=o.s), EXISTS(SELECT 1 FROM f WHERE f.v=0 AND f.s=o.s), EXISTS(SELECT 1 FROM f WHERE f.v=1 AND f.s=o.s)
    FROM n o WHERE o.v=0 AND NOT EXISTS(SELECT 1 FROM n x WHERE x.v=1 AND x.s=o.s AND x.h=o.h) GROUP BY o.s`,
  // Facets the earlier version describes, of which the later says something the earlier did not.
  // Facets the earlier version describes, of which the later says something the earlier did not,
  // and nothing less: one that also lost a statement has changed, which is reported as such.
  facetsAddedTo: `SELECT f.s FROM f WHERE f.v=0 AND EXISTS(SELECT 1 FROM n o WHERE o.v=0 AND o.s=f.s)
      AND EXISTS(SELECT 1 FROM n x WHERE x.v=1 AND x.s=f.s AND NOT EXISTS(SELECT 1 FROM n o WHERE o.v=0 AND o.s=x.s AND o.h=x.h))
      AND NOT EXISTS(SELECT 1 FROM n o WHERE o.v=0 AND o.s=f.s AND NOT EXISTS(SELECT 1 FROM n x WHERE x.v=1 AND x.s=o.s AND x.h=o.h))`,
  // Things with addresses of their own (a source, a contributor) that the earlier version describes
  // only within places left out on purpose, and the later version does not describe at all.
  leftOutDescribed: `SELECT d.s FROM d WHERE NOT EXISTS(SELECT 1 FROM x WHERE x.s=d.s)
      AND NOT EXISTS(SELECT 1 FROM d e WHERE e.s=d.s AND NOT EXISTS(SELECT 1 FROM x WHERE x.s=e.about))
      AND NOT EXISTS(SELECT 1 FROM n WHERE n.v=1 AND n.s=d.s) GROUP BY d.s ORDER BY d.s`,
  // An address the earlier version has, or one the later version gives an attestation the earlier
  // version had without one (Krisis gives an earlier answer the address its withdrawal points to).
  withAddress: `SELECT EXISTS(SELECT 1 FROM a INDEXED BY ai WHERE v=0 AND id=?1)
      OR EXISTS(SELECT 1 FROM a n INDEXED BY ai WHERE n.v=1 AND n.id=?1 AND EXISTS(SELECT 1 FROM a o INDEXED BY ah WHERE o.v=0 AND o.h=n.h AND o.id IS NULL))`,
  // What one version (?1, whose years BCE may be a year out) does not say of an attestation, a match or a named
  // thing, but would with them put right, and the other (?2) does.
  yearsOneOut: `SELECT m.s, (SELECT o.about FROM a o INDEXED BY ah WHERE o.v=?2 AND o.h=m.h) FROM m WHERE m.v=?1 AND m.n=0
      AND EXISTS(SELECT 1 FROM a o INDEXED BY ah WHERE o.v=?2 AND o.h=m.h AND (m.s IS NULL OR o.id IS NULL OR o.id=m.s))
      AND NOT EXISTS(SELECT 1 FROM a o INDEXED BY ah WHERE o.v=?1 AND o.h=m.h) GROUP BY m.s, m.h ORDER BY m.s`,
  namedOneOut: `SELECT DISTINCT m.s, NULL FROM m WHERE m.v=?1 AND m.n=1
      AND EXISTS(SELECT 1 FROM n o WHERE o.v=?2 AND o.s=m.s AND o.h=m.h)
      AND NOT EXISTS(SELECT 1 FROM n o WHERE o.v=?1 AND o.s=m.s AND o.h=m.h) ORDER BY m.s`,
  // Candidates the later copy of a candidate set has and the earlier does not: neither under its
  // address nor saying the same (one saying the same under another address is readdressed, which is
  // reported as such).
  addedCandidates: `SELECT n.id, n.about FROM a n WHERE n.v=1 AND n.k=2 AND
      NOT EXISTS(SELECT 1 FROM a o INDEXED BY ah WHERE o.v=0 AND o.h=n.h) AND
      (n.id IS NULL OR NOT EXISTS(SELECT 1 FROM a o INDEXED BY ai WHERE o.v=0 AND o.id=n.id))`,
};

// A statement as the report shows it: the well-known namespaces by their prefixes, and not so long
// that one citation fills the screen.
const PREFIXES = [[PLATO, 'plato:'], ['http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'rdf:'], ['http://www.w3.org/2000/01/rdf-schema#', 'rdfs:'], ['http://www.w3.org/2001/XMLSchema#', 'xsd:'],
  ['http://purl.org/dc/terms/', 'dcterms:'], ['http://www.w3.org/ns/prov#', 'prov:'], ['http://www.w3.org/2004/02/skos/core#', 'skos:'], ['http://purl.org/spar/cito/', 'cito:']];
const SHOWN = 600;
function plain(line) {
  let s = line;
  for (const [iri, prefix] of PREFIXES) s = s.replaceAll(`<${iri}`, '<' + prefix).replaceAll(iri, prefix);
  s = s.replace(/<((?:plato|rdf|rdfs|xsd|dcterms|prov|skos|cito):[^<>\s]*)>/g, '$1');
  return s.length > SHOWN ? s.slice(0, SHOWN) + ' …' : s;
}

/** The working database: one row per attestation or identity match, one per statement about a named thing. */
export class Ledger {
  constructor(db) {
    this.db = db;
    Ledger.tables(db);
    this.insItem = db.prepare('INSERT INTO a(v,k,id,about,h,c) VALUES (?,?,?,?,?,?)');
    this.insStatement = db.prepare('INSERT OR IGNORE INTO n(v,s,h) VALUES (?,?,?)');
    this.insFacet = db.prepare('INSERT OR IGNORE INTO f(v,s) VALUES (?,?)');
    this.insRighted = db.prepare('INSERT INTO m(v,n,s,h) VALUES (?,?,?,?)');
    this.insWithin = db.prepare('INSERT OR IGNORE INTO d(s,about) VALUES (?,?)');
  }
  static tables(db) {
    // v: which version; k: attestation or identity match; id: its address, if it has one; about: the
    // place it is about; h: the digest of what it says; c: whether it says when it was made.
    db.exec('CREATE TABLE a(v INTEGER NOT NULL, k INTEGER NOT NULL, id TEXT, about TEXT, h TEXT NOT NULL, c INTEGER NOT NULL)');
    db.exec('CREATE TABLE n(v INTEGER NOT NULL, s TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY(v, s, h)) WITHOUT ROWID');
    // The addresses each version's attestations point to as facets.
    db.exec('CREATE TABLE f(v INTEGER NOT NULL, s TEXT NOT NULL, PRIMARY KEY(v, s)) WITHOUT ROWID');
    // Only when places are left out on purpose (compare's options.expectMissing): the places expected
    // missing, and which record (place) of the earlier version describes each thing with an address
    // of its own ('' for none: the dataset's header, an identity relation).
    db.exec('CREATE TABLE x(s TEXT PRIMARY KEY) WITHOUT ROWID');
    // What a version that may have years BCE one out (yearsOneOut) would say with each put right: an attestation's
    // or match's address, if it has one, or a named thing's (n), and the digest.
    db.exec('CREATE TABLE m(v INTEGER NOT NULL, n INTEGER NOT NULL, s TEXT, h TEXT NOT NULL)');
    db.exec('CREATE TABLE d(s TEXT NOT NULL, about TEXT NOT NULL, PRIMARY KEY(s, about)) WITHOUT ROWID');
  }
  static indexes(db) {
    db.exec('CREATE INDEX ai ON a(v, id, h)');
    db.exec('CREATE INDEX ah ON a(v, h)');
  }
  /** What reader() writes one version to: a digest of each thing's statements, not the statements. */
  sink(v, within = false) {
    return {
      item: (kind, id, about, lines, created) => this.insItem.bind([v, kind, id, about, digest(lines.join('\n')), created ? 1 : 0]).stepReset(),
      statement: (s, line) => this.insStatement.bind([v, s, digest(line)]).stepReset(),
      facet: (s) => this.insFacet.bind([v, s]).stepReset(),
      ...(within ? { within: (s, record) => this.insWithin.bind([s, record]).stepReset() } : {}),
    };
  }
  /** What reader() writes the same version to again, its years BCE put right: digests to be looked for in the other. */
  righted(v) {
    const ins = (n, s, text) => this.insRighted.bind([v, n, s, digest(text)]).stepReset();
    return { item: (kind, id, about, lines) => ins(0, id, lines.join('\n')), statement: (s, line) => ins(1, s, line), facet: () => {} };
  }
  /** No more rows: build the indexes the comparison reads by. */
  index() {
    this.insItem.finalize(); this.insStatement.finalize(); this.insFacet.finalize(); this.insWithin.finalize(); this.insRighted.finalize();
    Ledger.indexes(this.db);
  }
  *rows(sql, params = []) {
    const q = this.db.prepare(sql);
    try { if (params.length) q.bind(params); while (q.step()) yield q; } finally { q.finalize(); }
  }
  one(sql, params = []) { for (const q of this.rows(sql, params)) return q.get(0); return null; }
}

/**
 * The places expected missing from the later version (compare's options.expectMissing): each one
 * the later version still has (an attestation or match about it, or a statement of it) is an error;
 * each one the earlier version never had is a warning ('expected-missing-unknown'), so that a stale
 * expectation is not met in silence; then the earlier version's rows about them are set aside. Returns how many attestations of the
 * earlier version were set aside.
 *
 * PLATO JSON describes a source (or a contributor, or anything else with an address of its own)
 * inside the attestation that cites it, so a source cited only by a place left out goes with that
 * place. Each thing the earlier version describes only within places left out, and the later
 * version does not describe at all, is said ('description-left-out', a warning naming it), and what
 * the earlier version says of it is set aside, so that it is not also reported as no longer
 * described. The test is of the thing, not of each statement: one that the later version still
 * describes, from a place kept or another way, is compared as usual, and a statement of it made
 * only within the place left out is then reported as a change to its description.
 */
function setAsideMissing(db, ledger, places, rep) {
  const ins = db.prepare('INSERT OR IGNORE INTO x(s) VALUES (?)');
  try { for (const s of places) if (typeof s === 'string') ins.bind([s]).stepReset(); } finally { ins.finalize(); }
  for (const q of ledger.rows('SELECT x.s FROM x WHERE EXISTS(SELECT 1 FROM a WHERE a.v=1 AND a.about=x.s) OR EXISTS(SELECT 1 FROM n WHERE n.v=1 AND n.s=x.s) ORDER BY x.s'))
    rep.error('expected-missing-present', expectMissingWords.present, q.get(0));
  for (const q of ledger.rows('SELECT x.s FROM x WHERE NOT EXISTS(SELECT 1 FROM a WHERE a.v=0 AND a.about=x.s) AND NOT EXISTS(SELECT 1 FROM n WHERE n.v=0 AND n.s=x.s) ORDER BY x.s'))
    rep.warning('expected-missing-unknown', expectMissingWords.unknown, q.get(0));
  const n = ledger.one('SELECT COUNT(*) FROM a WHERE v=0 AND k=0 AND about IN (SELECT s FROM x)');
  db.exec('DELETE FROM a WHERE v=0 AND about IN (SELECT s FROM x)');
  db.exec('DELETE FROM n WHERE v=0 AND s IN (SELECT s FROM x)');
  const went = [];
  for (const q of ledger.rows(QUERIES.leftOutDescribed)) went.push(q.get(0));
  const del = db.prepare('DELETE FROM n WHERE v=0 AND s=?');
  try { for (const s of went) { rep.warning('description-left-out', TEXT['description-left-out'], s); del.bind([s]).stepReset(); } } finally { del.finalize(); }
  return n;
}

/**
 * What the pipeline writes one version's records to (its options.sink): each record becomes RDF
 * statements, and `out` is given each attestation and identity match with what it says
 * (out.item), each statement about anything else with an address (out.statement), and each address
 * an attestation points to as a facet (out.facet).
 */
function reader(context, out, side = { withdrawals: new Map() }) {
  // The record in hand: the address of the place (or, an attestation alone, of the place it is about)
  // that describes what is read now, for out.within.
  let triples = [], doc = null, record = '';
  const j2r = new Json2Rdf(context, (s, p, o) => triples.push(s, p, o));
  const take = () => {
    // This record's statements, and only these: whatever happens below, none is left for the next.
    const batch = triples; triples = [];
    const by = new Map(), bundled = new Set(), docKey = doc && nodeKey(doc);
    for (let i = 0; i < batch.length; i += 3) {
      const k = nodeKey(batch[i]), p = batch[i + 1].value, o = batch[i + 2];
      // A place read with no label is given its address as a stand-in (pipeline.js), which is not a
      // statement of the data's, so it is not compared.
      if (p === RDFS_LABEL && o.termType === 'Literal' && o.value === batch[i].value) continue;
      // A dataset lists its candidate sets (gazetteer.candidateSets) by the reverse of
      // plato:candidates_for, so the statement is the set's, naming this version's own address: it
      // changes from version to version by design, like the rest of the dataset's description.
      if (p === CANDIDATES_FOR && docKey !== null && nodeKey(o) === docKey) continue;
      (by.get(k) || by.set(k, []).get(k)).push([p, o]);
      // An identity match an attestation bundles is part of what that attestation says.
      if (p === ATTESTS_IDENTITY && o.termType !== 'Literal') bundled.add(nodeKey(o));
    }
    // What a node says: its statements, sorted, with each node that has no address written out in
    // place, and each that has one named by it. Blank node labels, which differ from file to file,
    // never appear.
    const open = [];
    const term = (o) => {
      if (o.termType !== 'BlankNode') return termNT(o);
      const k = '_:' + o.value;
      if (open.includes(k)) return '_:loop';
      open.push(k);
      const text = '[' + said(k).join(' ; ') + ']';
      open.pop();
      return text;
    };
    const said = (k) => (by.get(k) || []).map(([p, o]) => p + ' ' + term(o)).sort();
    for (const [k, list] of by) {
      // The gazetteer's own description (its title, version, what it contains) changes from version
      // to version by design.
      if (k === docKey) continue;
      const about = list.find(([p]) => p === ABOUT), meta = list.find(([p]) => p === META_ABOUT);
      const subject = list.find(([p]) => p === IDENTITY_SUBJECT), source = list.find(([p]) => p === CANDIDATE_SOURCE);
      const kind = about || meta ? ATTESTATION : source ? CANDIDATE : subject && !bundled.has(k) ? IDENTITY : null;
      if (kind === null) {
        if (!isBlank(k)) {
          if (out.within) out.within(k, record);
          for (const [p, o] of list) out.statement(k, p + ' ' + term(o));
        }
        continue;
      }
      const of = nodeKey((about || meta || source || subject)[1]);
      open.push(k);
      out.item(kind, isBlank(k) ? null : k, isBlank(of) ? null : of, said(k), list.some(([p]) => p === CREATED));
      open.pop();
      if (kind === ATTESTATION) for (const [p, o] of list) if (o.termType === 'NamedNode' && isFacetLink(p)) out.facet(o.value);
    }
  };
  return {
    header(head) {
      // A dataset is described by its gazetteer, a candidate set by its candidateSet.
      side.kind = head && head.profile === 'candidate-set' ? 'candidate-set' : 'dataset';
      const own = head && (side.kind === 'candidate-set' ? head.candidateSet : head.gazetteer);
      side.gazetteer = (own && typeof own === 'object' && !Array.isArray(own) && own) || {};
      doc = j2r.header(head);
      record = '';
      take();
    },
    event(ev) {
      const atts = ev.type === 'attestation' ? [ev.value] : ev.type === 'record' && ev.value && Array.isArray(ev.value.attestations) ? ev.value.attestations : [];
      collectWithdrawn(atts, side.withdrawals);
      if (side.answers && atts.length) collectAnswers(atts, ev.type === 'record' ? ev.value['@id'] : null, side.answers);
      const own = ev.type === 'record' ? ev.value?.['@id'] : ev.type === 'attestation' ? ev.value?.about : null;
      record = typeof own === 'string' ? own : '';
      j2r.record(ev.type === 'idr' ? 'identityRelations' : ev.type === 'attestation' ? 'attestations' : ev.newEntity ? 'newSpatialEntities' : 'spatialEntities', ev.value);
      take();
    },
    // One candidate of a candidate set (the pipeline gives a sink with this method a candidate set).
    candidate(c) {
      record = '';
      j2r.record('candidates', c);
      take();
    },
    async close() {},
  };
}

/** `sink`, and beside it `righted`: given each record that has years BCE, with each of them a year later. */
const withRighted = (sink, righted) => ({ ...sink,
  header(head) { sink.header(head); righted.header(head); },
  event(ev) { sink.event(ev); const value = aYearLater(ev.value); if (value !== ev.value) righted.event({ ...ev, value }); },
});

/**
 * Each attestation of `atts` that answers whether places are the same (it bundles identity relations)
 * and says who made it, into `into`: { id, negated, who, pairs }, a pair being the two places in
 * order of their addresses. Only these are kept in memory, for the answered-both-ways check.
 */
function collectAnswers(atts, place, into) {
  for (const a of atts) {
    if (!a || typeof a !== 'object' || !Array.isArray(a.identities) || !a.identities.length) continue;
    const who = contributorKey(a.contributor);
    if (!who) continue;
    const pairs = [];
    for (const r of a.identities) {
      // Only an exact match is the opposite of a denial (a negated exactMatch, the one form PLATO gives
      // a denial): "not the same" beside "closely matches" is coherent, and is not counted.
      if (r?.identityType !== 'exactMatch') continue;
      const s = r?.subject ?? place ?? a.about, o = r?.object;
      if (typeof s === 'string' && typeof o === 'string' && s !== o) pairs.push(s < o ? `${s} and ${o}` : `${o} and ${s}`);
    }
    if (pairs.length) into.push({ id: typeof a['@id'] === 'string' ? a['@id'] : null, negated: !!a.negated, who, pairs });
  }
}
/**
 * The digest the version check gives `attestation` of `place` (`header`: its dataset's), as its ledger
 * keeps it: what compare()'s options.expectRemoved names an attestation taken out of a draft by.
 */
export function attestationDigest(context, place, attestation, header = {}) {
  let h = null;
  const r = reader(context, { item: (kind, id, about, lines) => { if (kind === ATTESTATION && h === null) h = digest(lines.join('\n')); }, statement: () => {}, facet: () => {} });
  r.header(header && typeof header === 'object' ? header : {});
  r.event({ type: 'record', value: { '@id': place, attestations: [attestation] } });
  return h;
}
/**
 * The attestations of the earlier version taken out on purpose (compare's options.expectRemoved, by
 * their digests: Krisis replacing an earlier answer in a draft, as its review chose). Each is set aside,
 * one row for each digest given; one not found is an error, as is any against a published version,
 * whose attestations are never taken out. Returns how many were set aside.
 */
function setAsideRemoved(db, ledger, digests, published, rep) {
  if (published) { rep.error('expected-removed-published', TEXT['expected-removed-published'], undefined); return 0; }
  let n = 0;
  for (const h of digests) {
    const row = ledger.one('SELECT rowid FROM a INDEXED BY ah WHERE v=0 AND h=? AND k=0 LIMIT 1', [h]);
    if (row === null) { rep.error('expected-removed-unknown', TEXT['expected-removed-unknown'], h); continue; }
    db.exec(`DELETE FROM a WHERE rowid=${Number(row)}`);
    n++;
  }
  return n;
}
/**
 * The pairs of places one contributor says both are and are not the same, both answers current
 * (the candidate set specification, 2.3: "answered both ways"), as "<contributor>: <a> and <b>".
 */
export function answeredBothWays(answers, withdrawn) {
  const yes = new Set(), no = new Set();
  for (const x of answers) {
    if (x.id && withdrawn.has(x.id)) continue;
    for (const p of x.pairs) (x.negated ? no : yes).add(`${x.who}: ${p}`);
  }
  return [...yes].filter((k) => no.has(k)).sort();
}

/**
 * What each attestation says, as the version check compares it, for Agora's minting of attestation
 * addresses (agora/mint.js), which hashes it: a sink like reader()'s, which calls out(id, lines)
 * for every attestation of the records it is given, with its address (null for one without) and
 * its statements as reader() writes them, sorted.
 */
export function attestationLines(context, out) {
  return reader(context, { item: (kind, id, about, lines) => { if (kind === ATTESTATION) out(id, lines); }, statement: () => {}, facet: () => {} });
}

/**
 * Compare two versions of a dataset. `earlier` and `later` are inputs as detect() describes them.
 * Returns { report, outputs: [] }, the report in the shape run() gives, with `incomplete` set when a
 * version could not be read to the end, so that nothing was compared.
 * options.expectMissing: the addresses of places left out of the later version on purpose (Krisis: a
 * place the reviewer leaves out of the dataset). Exactly those are expected missing: the earlier
 * version's attestations and identity matches about them, and what it says of them, are set aside
 * (counted as `leftOut`), and each one still found in the later version is an error
 * ('expected-missing-present'), and each one the earlier version never had is a warning
 * ('expected-missing-unknown'). A source, or anything else with an address of its own, that the
 * earlier version describes only within those places and the later version not at all went with
 * them: it is a warning ('description-left-out'), not a description removed. Any other loss is
 * reported as without it.
 * options.allowUnaddressed: a published earlier version none of whose attestations has an address is compared by
 * what they say (and warned of), not refused: for a tool adding to such a dataset (Krisis, Chora), never for the
 * version check a user runs, nor for Mneme's revision.
 * options.yearsRead: { later } the format the later version's content was read from, where it is not the file's own
 * (Mneme's revision, whose output is PLATO JSON whatever the new version came as).
 * options.countPlaces: the counts also say how many places each version's attestations are about
 * (counts.places: { earlier, later }), for a save that adds places (src/engine/chora/save.js, verify).
 */
export async function compare({ earlier, later, options = {} }, env) {
  try { return await comparing({ earlier, later, options }, env); }
  catch (e) {
    // Stopped by the caller (options.signal, which each reading by run() is given too): said as such,
    // not as a version that could not be read.
    if (!(e instanceof Aborted)) throw e;
    const rep = new Report();
    rep.error('stopped', RUN_TEXT.stopped);
    return { report: rep.toJSON(), outputs: [], incomplete: true, aborted: true };
  }
}
async function comparing({ earlier, later, options }, env) {
  const rep = new Report();
  const t0 = Date.now();
  const progress = env.progress || (() => {});
  const db = await env.openDb();
  try {
    const ledger = new Ledger(db);
    const sides = [];
    const oneOut = [];   // the versions whose format the tools once wrote with years BCE unconverted
    for (const [v, input, word] of [[EARLIER, earlier, 'earlier'], [LATER, later, 'later']]) {
      const side = { kind: null, gazetteer: {}, withdrawals: new Map(), answers: [] };
      db.exec('BEGIN');
      const suspect = wasUnconverted(options.yearsRead?.[word] ?? input.format);
      if (suspect) oneOut.push([v, word]);
      const sink = reader(env.resources.context, ledger.sink(v, v === EARLIER && !!options.expectMissing), side);
      const r = await run({ input, action: 'check', options: { ...options, sink: suspect ? withRighted(sink, reader(env.resources.context, ledger.righted(v))) : sink } },
        { ...env, progress: (p) => progress({ ...p, version: word, phase: p.phase === 'done' ? 'read' : p.phase }) });
      db.exec('COMMIT');
      if (r.aborted) throw new Aborted();
      if (r.incomplete) {
        rep.error('unreadable', `The ${word} version could not be read to the end, so the two versions were not compared`, r.report.items.find((i) => i.kind === 'unreadable')?.examples[0]);
        return { report: rep.toJSON(), outputs: [], incomplete: true };
      }
      let others = 0;
      for (const i of r.report.items) {
        // A key PLATO does not define, a name where RDF needs an address: no statement is made of it.
        if (NOT_IN_RDF.has(i.kind)) { rep.add('warning', 'not-compared', `The ${word} version ${TEXT['not-compared']}: ${i.message}`, i.examples[0], i.count); continue; }
        if (i.severity !== 'error') continue;
        if (NOT_READ.has(i.kind)) rep.add('error', 'version-not-read', `Part of the ${word} version could not be read, so the comparison is not of the whole of it: ${i.message}`, i.examples[0], i.count);
        else others += i.count;
      }
      if (others) rep.add('warning', 'version-has-problems', `The ${word} version has problems of its own, which a comparison does not list. Check it by itself to see them.`, undefined, others);
      sides.push(side);
    }
    const [old, neu] = sides.map((s) => s.gazetteer);
    // Two versions of one thing: a dataset and a candidate set are not, nor two candidate sets.
    const refuse = (kind, example) => { rep.error(kind, TEXT[kind], example); return { report: rep.toJSON(), outputs: [], incomplete: true }; };
    if (sides[EARLIER].kind !== sides[LATER].kind) return refuse('different-kinds', `the earlier version is a ${sides[EARLIER].kind === 'candidate-set' ? 'candidate set' : 'dataset'}, the later a ${sides[LATER].kind === 'candidate-set' ? 'candidate set' : 'dataset'}`);
    const isSet = sides[EARLIER].kind === 'candidate-set';
    if (isSet && old['@id'] !== neu['@id']) return refuse('different-candidate-set', `${old['@id'] ?? 'no @id'} and ${neu['@id'] ?? 'no @id'}`);
    progress({ phase: 'comparing', elapsedMs: Date.now() - t0 });
    ledger.index();
    db.exec('BEGIN');
    // What the comparison is of: a dataset's attestations, or a candidate set's candidates.
    const OF = isSet ? CANDIDATE : ATTESTATION;
    // Places left out on purpose (Krisis's exclude) are a dataset's; a candidate set has none.
    const leftOut = options.expectMissing && !isSet ? setAsideMissing(db, ledger, options.expectMissing, rep) : null;

    // The rule binds from publication. Before it, what would break it is worth knowing, not wrong.
    // A candidate set has no status: it is published when it is issued, and frozen from then on.
    const published = isSet || old.status === 'published';
    const replaced = options.expectRemoved?.length && !isSet ? setAsideRemoved(db, ledger, options.expectRemoved, published, rep) : null;
    const breach = published ? 'error' : 'warning';
    if (isSet) {
      // Frozen as a whole: its date of issue and its dataset with its candidates. Its description
      // (title, description, creator, licence) may be corrected, and a correction is reported.
      if (old.issued !== neu.issued) rep.error('candidate-set-issued-changed', TEXT['candidate-set-issued-changed'], `${old.issued ?? 'none'}, then ${neu.issued ?? 'none'}`);
      if (old.candidatesFor !== neu.candidatesFor) rep.error('candidate-set-for-changed', TEXT['candidate-set-for-changed'], `${old.candidatesFor ?? 'none'}, then ${neu.candidatesFor ?? 'none'}`);
      const described = ['title', 'description', 'creator', 'licence'].filter((k) => jcs(old[k] ?? null) !== jcs(neu[k] ?? null));
      if (described.length) rep.warning('candidate-set-described-changed', TEXT['candidate-set-described-changed'], described.join(', '));
    } else if (!published) rep.warning('earlier-not-published', TEXT['earlier-not-published'], old.status === undefined ? undefined : String(old.status));
    else if (neu.status !== 'published') rep.warning('later-not-published', TEXT['later-not-published'], neu.status === undefined ? undefined : String(neu.status));
    // A dataset's list of its candidate sets is its description of itself: a set added to it is
    // reported and allowed (the specification's section 13.4), as a corrected description of a
    // candidate set is; one gone from it is reported, as a place no longer described is.
    if (!isSet) {
      const listed = (g) => (Array.isArray(g.candidateSets) ? g.candidateSets : []).filter((x) => typeof x === 'string');
      const was = new Set(listed(old)), now = new Set(listed(neu));
      for (const set of was) if (!now.has(set)) rep.warning('candidate-set-unlisted', TEXT['candidate-set-unlisted'], set);
      for (const set of now) if (!was.has(set)) rep.warning('candidate-set-listed', TEXT['candidate-set-listed'], set);
    }
    if (typeof neu.previousVersion === 'string' && typeof old['@id'] === 'string' && neu.previousVersion !== old['@id']) rep.warning('previous-version-differs', TEXT['previous-version-differs'], `${neu.previousVersion}, not ${old['@id']}`);
    if (typeof old.isVersionOf === 'string' && typeof neu.isVersionOf === 'string' && old.isVersionOf !== neu.isVersionOf) rep.warning('different-gazetteer', TEXT['different-gazetteer'], `${old.isVersionOf} and ${neu.isVersionOf}`);
    // The one change to the dataset's description of itself that changes what a reader may do with it.
    // (A candidate set's is in candidate-set-described-changed.) Nobody was given anything under a draft's.
    if (!isSet && published && licenceKey(old.licence) !== licenceKey(neu.licence)) {
      const said = (g) => (g.licence === undefined || g.licence === null ? 'none' : typeof g.licence === 'string' ? g.licence : jcs(g.licence));
      rep.warning('licence-changed', TEXT['licence-changed'], `${said(old)}, then ${said(neu)}`);
    }
    if (old.version !== undefined && old.version !== null && old.version === neu.version) rep.warning('same-version', TEXT['same-version'], String(old.version));

    const count = (v, k = OF) => ledger.one('SELECT COUNT(*) FROM a WHERE v=? AND k=?', [v, k]);
    const had = count(EARLIER), has = count(LATER);
    if (!had) rep.error(isSet ? 'nothing-to-compare-candidates' : 'nothing-to-compare', TEXT[isSet ? 'nothing-to-compare-candidates' : 'nothing-to-compare']);
    // A published release carries an address on every attestation (Stephen, 17 October 2026): one with none at all
    // is the working copy before minting, not the release, and is refused in words rather than compared by what
    // its attestations say. One with some unaddressed is still compared, and warned of (earlier-unidentified, below).
    // options.allowUnaddressed: a caller adding to such a dataset (Krisis finishing a review on it, Chora drawing on
    // it) has it compared all the same, by what its attestations say, and warned of.
    const unidentified = ledger.one('SELECT COUNT(*) FROM a WHERE v=0 AND k=0 AND id IS NULL');
    if (!isSet && published && had && unidentified === had && !options.allowUnaddressed) { db.exec('COMMIT'); return refuse('earlier-unaddressed-release', `${n(had)} attestation${had === 1 ? '' : 's'}, none with an address`); }
    let lost = 0, changed = 0;
    // The first few changed things of each kind, to be looked at again for what changed in them.
    const toExplain = new Map();
    const explainLater = (name, address) => { const l = toExplain.get(name) || toExplain.set(name, []).get(name); if (l.length < EXPLAINED) l.push(address); };
    const found = (kind, what, example, n = 1) => {
      const name = `${KIND_NAMES[kind]}-${what}`;
      rep.add(kind === IDENTITY ? 'warning' : breach, name, TEXT[name], example, n);
      if (kind === OF) { if (what === 'changed') changed += n; else lost += n; }
      if (what === 'changed') explainLater(name, example);
    };
    // Those with an address: each must be in the later version under it, saying what it said and
    // nothing else. An address the earlier version uses twice is reported once.
    let last = null;
    for (const q of ledger.rows(QUERIES.addressed)) {
      if (q.get(1) === last) continue;
      if (!q.get(2) && q.get(5) && q.get(0) !== IDENTITY) { const name = `${KIND_NAMES[q.get(0)]}-readdressed`; rep.add(breach, name, TEXT[name], (last = q.get(1))); if (q.get(0) === OF) changed++; }
      else if (!q.get(2)) found(q.get(0), 'removed', (last = q.get(1)));
      else if (!q.get(3) || q.get(4)) found(q.get(0), 'changed', (last = q.get(1)));
    }
    // Those without: as many saying the same must be in the later version, not counting those that
    // are there under an address the earlier version already had (they are accounted for above).
    for (const q of ledger.rows(QUERIES.unaddressed)) {
      const missing = q.get(1) - q.get(3);
      if (missing > 0) found(q.get(0), 'gone', q.get(2) ?? undefined, missing);
    }
    // A candidate set is frozen as a whole: a candidate added is a breach, named by its address.
    if (isSet) for (const q of ledger.rows(QUERIES.addedCandidates)) {
      rep.error('candidate-added', TEXT['candidate-added'], q.get(0) ?? (q.get(1) ? `a candidate for ${q.get(1)}` : undefined));
    }
    if (unidentified) rep.add('warning', 'earlier-unidentified', TEXT['earlier-unidentified'], undefined, unidentified);

    // What the later version adds: each should say when it was made.
    for (const q of ledger.rows(QUERIES.addedUndated)) {
      rep.warning('added-without-created', TEXT['added-without-created'], q.get(0) ?? (q.get(1) ? `an attestation about ${q.get(1)}` : undefined));
    }
    // And what it withdraws or replaces of the earlier version, the way the rule asks.
    // Only what was still current in the earlier version counts: a retraction it already held is not news.
    let retracted = 0, superseded = 0;
    const before = resolveWithdrawn(sides[EARLIER].withdrawals).status, after = resolveWithdrawn(sides[LATER].withdrawals).status;
    // A changed answer must withdraw the one it changes: a pair one contributor now answers both ways,
    // and did not before, breaks that (the earlier answer is still current beside the new one).
    if (!isSet) {
      const was = new Set(answeredBothWays(sides[EARLIER].answers, before));
      for (const k of answeredBothWays(sides[LATER].answers, after)) if (!was.has(k)) rep.add(breach, 'answered-both-ways', TEXT['answered-both-ways'], k);
    }
    for (const [target, kind] of after) {
      if (before.has(target) || !ledger.one(QUERIES.withAddress, [target])) continue;
      if (kind === 'retracted') retracted++; else superseded++;
    }

    // Things with addresses of their own. One an earlier attestation points to as a facet is part of
    // what that attestation says; a place or a source may be corrected.
    for (const q of ledger.rows(QUERIES.described)) {
      // A facet no attestation of the later version points to went with the attestations that did,
      // whose deletion or change is reported already: reported again, one deletion would count twice.
      if (q.get(2) && !q.get(1) && !q.get(3)) continue;
      const kind = `${q.get(2) ? 'facet' : 'description'}-${q.get(1) ? 'changed' : 'removed'}`;
      rep.add(q.get(2) ? breach : 'warning', kind, TEXT[kind], q.get(0));
      if (q.get(1)) explainLater(kind, q.get(0));
    }
    for (const q of ledger.rows(QUERIES.facetsAddedTo)) { rep.warning('facet-added-to', TEXT['facet-added-to'], q.get(0)); explainLater('facet-added-to', q.get(0)); }
    // Of all that, what a version written with its years BCE unconverted accounts for: the cause, said once.
    for (const [v, word] of oneOut) for (const sql of [QUERIES.yearsOneOut, QUERIES.namedOneOut]) for (const q of ledger.rows(sql, [v, v === EARLIER ? LATER : EARLIER])) rep.warning('years-one-out', TEXT['years-one-out'](word), q.get(0) ?? q.get(1) ?? undefined);
    db.exec('COMMIT');

    // What changed, for the examples: both versions are read again, keeping the statements of those
    // few things only, and each is shown with what one version says of it and the other does not.
    halt(options.signal);
    if (toExplain.size) {
      const wanted = new Set([...toExplain.values()].flat());
      const says = [new Map(), new Map()];
      for (const [v, input, word] of [[EARLIER, earlier, 'earlier'], [LATER, later, 'later']]) {
        const keep = (address, lines) => { if (!wanted.has(address)) return; const s = says[v].get(address) || says[v].set(address, new Set()).get(address); for (const l of lines) s.add(l); };
        const again = await run({ input, action: 'check', options: { ...options, sink: reader(env.resources.context, { item: (kind, id, about, lines) => keep(id, lines), statement: (s, line) => keep(s, [line]), facet: () => {} }) } },
          { ...env, progress: (p) => progress({ ...p, version: word, again: true, phase: p.phase === 'done' ? 'read' : p.phase }) });
        if (again.aborted) throw new Aborted();
      }
      for (const [kind, addresses] of toExplain) for (const address of addresses) {
        const was = says[EARLIER].get(address) || new Set(), is = says[LATER].get(address) || new Set();
        rep.explain(kind, address, [...was].filter((l) => !is.has(l)).sort().map(plain), [...is].filter((l) => !was.has(l)).sort().map(plain));
      }
    }

    rep.counts = { ...(isSet ? { of: 'candidates' } : {}), earlier: had, later: has, unchanged: Math.max(0, had - lost - changed), changed, lost, added: Math.max(0, has - (had - lost)), retracted, superseded, ...(leftOut !== null ? { leftOut } : {}), ...(replaced !== null ? { replaced } : {}),
      // options.countPlaces: how many places each version's attestations are about (a save that adds places: save.js verify).
      ...(options.countPlaces && !isSet ? { places: { earlier: ledger.one('SELECT COUNT(DISTINCT about) FROM a WHERE v=? AND k=?', [EARLIER, ATTESTATION]), later: ledger.one('SELECT COUNT(DISTINCT about) FROM a WHERE v=? AND k=?', [LATER, ATTESTATION]) } } : {}) };
    progress({ phase: 'done', elapsedMs: Date.now() - t0 });
    return { report: rep.toJSON(), outputs: [], versions: { earlier: old, later: neu } };
  } finally {
    try { db.close(); } catch { /* closed already */ }
  }
}
