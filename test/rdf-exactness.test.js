// What a graph and PLATO JSON must keep between them exactly, or say they do not: an address no RDF
// reader would take is never written (T2-E4), a whole number is not changed by being read (T2-E5), a
// source is described once however often it is cited (T2-E6), and an address standing in for a label
// a place has not got is not written as its label (E-D3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Parser } from 'n3';
import { go, textFile, outText, res } from './engine.js';
import { isAbsoluteIri } from '../src/lib/context.js';
import { SeenSet } from '../src/lib/seen.js';

const P = 'https://w3id.org/plato#', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const items = (r, kind) => r.report.items.filter((i) => i.kind === kind);
const kinds = (r) => r.report.items.map((i) => i.kind);
const SRC = (over = {}) => ({ '@id': 'https://ex.org/source/s', title: 'A roll', ...over });
const place = (n, atts, over = {}) => ({ '@id': `https://ex.org/place/${n}`, label: `Place ${n}`, attestations: atts, ...over });
const doc = (places) => textFile(JSON.stringify({ profile: 'place-centric', gazetteer: { '@id': 'https://ex.org/', title: 'T' }, spatialEntities: places }), 'd.json');
const att = (n, over = {}) => ({ '@id': `https://ex.org/a/${n}`, names: [{ toponym: `Name ${n}` }], sources: [SRC()], ...over });
const nt = async (files, options) => { const r = await go(files, 'convert', 'ntriples', options); const name = Object.keys(r.e.outs)[0]; return { r, text: outText(r.e, name) }; };

test('isAbsoluteIri takes what an N-Triples address may hold and no more', () => {
  for (const c of ['<', '>', '"', '{', '}', '|', '^', '`', '\\', ' ', '\u0001']) assert.equal(isAbsoluteIri(`https://ex.org/a${c}b`), false, JSON.stringify(c));
  for (const ok of ['https://ex.org/a%3Cb%3E', 'https://ex.org/#André-1980', 'urn:x:y', "https://ex.org/(a)'b,c;d=[e]"]) assert.equal(isAbsoluteIri(ok), true, ok);
});
test('an address with a character no address may have is left out of RDF and reported, and the file written is one our own reader takes', async () => {
  const { r, text } = await nt([doc([place('a', [att(1, { sources: [SRC({ uri: 'https://ex.org/ok', licence: 'https://ex.org/a<b>' })] })]), place('x|y', [att(2)])])]);
  const said = items(r, 'relative-iri');
  assert.equal(said.length, 2, JSON.stringify(r.report.items));
  assert.ok(said.every((i) => i.severity === 'loss' && /character/.test(i.message)), said.map((i) => i.message).join('\n'));
  assert.deepEqual(said.flatMap((i) => i.examples).sort(), ['https://ex.org/a<b>', 'https://ex.org/place/x|y']);
  assert.ok(new Parser({ format: 'N-Triples' }).parse(text).length > 5);
  const back = await go([textFile(text, 'd.nt')], 'check');
  assert.deepEqual(items(back, 'rdf-syntax'), []);
  assert.equal(back.report.counts.places, 1);
});
test('a name where an address belongs is still told to be an address, not a matter of characters', async () => {
  const { r } = await nt([doc([place('a', [att(1, { contributor: 'Jane Smith' })])])]);
  assert.match(items(r, 'relative-iri')[0].message, /Give a web address, not a name/);
});

const VALUE = (lex, dt = 'integer') => textFile(`<https://ex.org/> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <${P}Gazetteer> .
<https://ex.org/> <http://purl.org/dc/terms/title> "T" .
<https://ex.org/> <${P}contains_entity> <https://ex.org/place/a> .
<https://ex.org/place/a> <${LABEL}> "A" .
<https://ex.org/a/1> <${P}attests_about> <https://ex.org/place/a> .
<https://ex.org/a/1> <${P}attests_property> _:v .
_:v <${P}property_type> <https://ex.org/p> .
_:v <${P}value_literal> "${lex}"^^<http://www.w3.org/2001/XMLSchema#${dt}> .
`, 'v.nt');
const read = async (lex, dt) => {
  const r = await go([VALUE(lex, dt)], 'convert', 'plato-json');
  const [p] = JSON.parse(outText(r.e, 'v.json')).spatialEntities;
  return { r, value: p.attestations[0].properties[0].value };
};
test('a whole number JSON cannot hold exactly is kept as its text, and said', async () => {
  for (const [lex, dt] of [['12345678901234567890', 'integer'], ['9007199254740993', 'long'], ['-9007199254740993', 'integer'], ['12345678901234567890.5', 'decimal']]) {
    const { r, value } = await read(lex, dt);
    assert.equal(value, lex);
    assert.equal(items(r, 'literal-datatype').length, 1, `${lex}: ${kinds(r)}`);
  }
  // Controls: a number that is exactly itself in JSON's own text stays a number, in silence.
  for (const lex of ['42', '9007199254740991', '9007199254740992', '100000000000000000000', '-7']) {
    const { r, value } = await read(lex, 'integer');
    assert.equal(value, Number(lex));
    assert.deepEqual(items(r, 'literal-datatype'), [], lex);
  }
});
test('a whole number of JSON beyond what software holds exactly is warned of, since reading it has rounded it', async () => {
  const text = (v) => textFile(`{"profile":"place-centric","gazetteer":{"@id":"https://ex.org/","title":"T"},"spatialEntities":[{"@id":"https://ex.org/place/a","label":"A","attestations":[{"@id":"https://ex.org/a/1","properties":[{"property":"https://ex.org/p","value":${v}}],"sources":[{"title":"S"}]}]}]}`, 'n.json');
  const big = await go([text('12345678901234567890')], 'check');
  assert.equal(items(big, 'number-rounded').length, 1, JSON.stringify(big.report.items));
  assert.equal(items(big, 'number-rounded')[0].severity, 'warning');
  for (const v of ['9007199254740991', '1.5', '1e30', '"12345678901234567890"']) assert.deepEqual(items(await go([text(v)], 'check'), 'number-rounded'), [], v);
});

test('a source is described once, with one date, however many places cite it, and a round trip adds nothing', async () => {
  const dated = SRC({ timespan: { startEarliest: '1086', endLatest: '1086' }, derivedFrom: { '@id': 'https://ex.org/source/o', title: 'The original', timespan: { startEarliest: '1080' } } });
  const places = [1, 2, 3, 4].map((n) => place(n, [att(n, { sources: [dated] }), att(`${n}b`, { sources: [dated], citations: [{ source: dated, locator: 'f. 1' }] })]));
  const { text } = await nt([doc(places)]);
  const spans = (t) => (t.match(/#source_timespan>/g) || []).length;
  assert.equal(spans(text), 2);   // one for the source, one for the source it derives from
  const back = await go([textFile(text, 'd.nt')], 'convert', 'plato-json');
  const json = outText(back.e, 'd.json');
  assert.equal(JSON.parse(json).spatialEntities.at(-1).attestations[0].sources[0].timespan.startEarliest, '1086', 'the JSON still gives it everywhere it is cited');
  const again = await nt([textFile(json, 'd.json')]);
  assert.equal(again.text.split('\n').length, text.split('\n').length);
  assert.equal(spans(again.text), 2);
  // A second, fuller description under one address is not lost: both are written.
  const two = await nt([doc([place(1, [att(1, { sources: [SRC()] })]), place(2, [att(2, { sources: [SRC({ citation: 'Roll 7' })] })])])]);
  assert.match(two.text, /"Roll 7"/);
});
test('the contexts describe a source the same way wherever one is cited, which writing it once relies on', () => {
  const found = [];
  const walk = (o) => { for (const [k, v] of Object.entries(o || {})) { if (v && typeof v === 'object') { if ((k === 'sources' || k === 'source') && v['@context']?.title) found.push(v['@context']); walk(v); } } };
  walk(res.context);
  assert.ok(found.length >= 6, String(found.length));
  for (const c of found) assert.deepEqual(c, found[0]);
});

test('a place with no label has none in RDF: its address, which stands in for one in JSON, is not written as one', async () => {
  const bare = textFile(`<https://ex.org/a/1> <${P}attests_about> <https://ex.org/place/abingdon> .\n<https://ex.org/a/1> <${P}attests_name> _:n .\n_:n <${P}toponym> "Abingdon" .\n<https://ex.org/a/2> <${P}attests_about> <https://ex.org/place/b> .\n<https://ex.org/place/b> <${LABEL}> "Bampton" .\n`, 'b.nt');
  const { r, text } = await nt([bare]);
  assert.equal(items(r, 'no-label').length, 1);
  assert.doesNotMatch(items(r, 'no-label')[0].message, /used as its label/);
  assert.deepEqual(text.split('\n').filter((l) => l.includes(`<${LABEL}>`)), [`<https://ex.org/place/b> <${LABEL}> "Bampton" .`]);
  // PLATO JSON requires a label, so there the address stands in, and is taken out again on the way back.
  const j = await go([bare], 'convert', 'plato-json');
  const json = outText(j.e, 'b.json');
  assert.equal(JSON.parse(json).spatialEntities[0].label, 'https://ex.org/place/abingdon');
  assert.match(items(j, 'no-label')[0].message, /used as its label/);
  const back = await nt([textFile(json, 'b.json')]);
  assert.deepEqual(back.text.split('\n').filter((l) => l.includes(`<${LABEL}>`)), [`<https://ex.org/place/b> <${LABEL}> "Bampton" .`]);
  assert.equal(items(back.r, 'label-is-address').length, 1);
  assert.equal(items(back.r, 'label-is-address')[0].severity, 'note');
  // What goes through the graph though it is not RDF is told once of each place, not in two ways.
  const doc = textFile(JSON.stringify({ profile: 'attestation-centric', gazetteer: { '@id': 'https://ex.org/', title: 'T' }, attestations: [{ '@id': 'https://ex.org/a/1', about: 'https://ex.org/place/abingdon', names: [{ toponym: 'Abingdon' }], sources: [{ title: 'S' }] }] }), 'c.json');
  const c = await nt([doc]);
  assert.deepEqual([items(c.r, 'no-label').length, items(c.r, 'label-is-address').length], [1, 0]);
  assert.ok(!c.text.includes(`<${LABEL}> "https://`));
});

test('SeenSet tells new from seen as a Set does, for addresses that differ by a digit, across its growth', () => {
  const s = new SeenSet(), truth = new Set();
  const forms = [(i) => `https://ex.org/place/${i}`, (i) => `https://ex.org/place/${i}#a-1`, (i) => `https://ex.org/${i % 977}/${i}/`, (i) => String(i * 7919), (i) => `é${i}`];
  for (let i = 0; i < 40000; i++) for (const f of forms) { const t = f(i); if (s.add(t) === truth.has(t)) assert.fail(t); truth.add(t); }
  assert.equal(s.size, truth.size);
  assert.ok(s.has('é39999') && !s.has('é40000') && !s.has(''));
  const full = new SeenSet({ limit: 10 });
  for (let i = 0; i < 25; i++) full.add(`x${i}`);
  assert.equal(full.size, 10); assert.equal(full.full, true); assert.equal(full.add('x3'), false, 'what it holds it still knows');
});
