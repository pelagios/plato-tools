// Methodos: the operations a recipe's steps may name. Each is one call the tools already make
// (docs/plans/methodos.md, section 4.1), described here, not implemented again: the adapters in
// adapters.js make the calls. Every operation declares
//   kind        'automatic' (the runner calls it) or 'interactive' (the user does it, and the step
//               waits until they have); whether a step runs at all is the step's `when`, in the recipe;
//   takes       its inputs, each a list of the hand-off types it accepts (handoffs.js), and whether
//               it may be left out;
//   gives       its outputs, each of one type;
//   permissions the (category, subject) pairs of src/lib/permissions.js it may ask under, if any (a subject in <…> is
//               known only once the user has chosen it); a description: the tools' own "Needs permission" lines ask,
//               and nothing reads this list to allow anything;
//   cancel      'keeps-partial' when what it had done when cancelled is kept, else 'all-or-nothing':
//               the runner then names what it had written (`discarded`), and removing it is the
//               host's (the page's, as it removes a stopped conversion's file now); stopping the
//               engine's call is the host's too (the worker's run cancellation), as only the lookup
//               takes a signal;
//   available   true, or the reason it is not available yet: a step naming an operation that is
//               not available is skipped when the workflow starts (refused only if the runner is asked to), never run as something else.
const ANY = ['files', 'dataset'];
const op = (o) => ({ kind: 'automatic', networked: false, permissions: [], takes: {}, gives: {}, cancel: 'all-or-nothing', available: true, ...o });

export const OPERATIONS = Object.fromEntries([
  op({ key: 'detect', title: 'Recognise the files', tool: null, takes: { files: { types: ANY } } }),
  op({ key: 'read.columns', title: 'Match the columns to PLATO', tool: 'Hermes', kind: 'interactive',
    waitsFor: 'you to check that each column of the table, listed below, is read as what it holds',
    takes: { files: { types: ['files'] } }, gives: { mapping: 'mapping' } }),
  op({ key: 'check', title: 'Check the data', tool: 'Elenchos', takes: { files: { types: ANY }, mapping: { types: ['mapping'], optional: true } } }),
  // Check the Data Cube (Arithmos; plan #34, item 11; src/engine/cubecheck.js): the cube export's integrity constraints (IC-1, 2, 11,
  // 12, 14; 19 with a code file) and the checks on its figures (P-1 to P-4). A failure stops the step; the arithmetic of a universe's
  // parts only warns; a constraint over nothing is not tested. It takes the cube export or a dataset (converted to its cube in memory).
  op({ key: 'check.cube', title: 'Check the Data Cube', tool: 'Arithmos', takes: { dataset: { types: ANY }, codes: { types: ANY, optional: true } } }),
  op({ key: 'convert', title: 'Convert the data', tool: 'Metaphrasis',
    takes: { files: { types: ANY }, mapping: { types: ['mapping'], optional: true } }, gives: { dataset: 'dataset' } }),
  op({ key: 'compare', title: 'Compare two versions', tool: 'Mneme', takes: { earlier: { types: ANY }, later: { types: ANY } } }),
  // Release a new version (plan #34, item 10; src/engine/revise.js): the new version of a published dataset set
  // against its previous release, everything it deleted or changed put back and withdrawn (plato:Retracts,
  // plato:Supersedes), so that nothing published is lost; the retractions signed by the reviewer the page remembers.
  op({ key: 'revise', title: 'Withdraw or replace what the new version changed, so nothing published is lost', tool: 'Mneme',
    takes: { later: { types: ANY }, earlier: { types: ANY } }, gives: { dataset: 'dataset' } }),
  op({ key: 'publish.report', title: 'Write the FAIR report', tool: 'Agora',
    takes: { dataset: { types: ANY }, previous: { types: ANY, optional: true } }, gives: { deposit: 'deposit' } }),
  op({ key: 'publish.mint', title: 'Give every place and source a permanent address', tool: 'Agora',
    takes: { dataset: { types: ANY }, previous: { types: ANY, optional: true } }, gives: { dataset: 'dataset' } }),
  op({ key: 'publish.site', title: 'Build the web site', tool: 'Agora', takes: { dataset: { types: ANY } }, gives: { site: 'site' } }),
  op({ key: 'publish.w3id', title: 'Write the permanent-address rules', tool: 'Agora', takes: { dataset: { types: ANY } }, gives: { w3id: 'w3id' } }),
  op({ key: 'match', title: 'Find matching places in another dataset', tool: 'Krisis',
    takes: { subjects: { types: ANY }, others: { types: ANY } }, gives: { work: 'work.krisis' } }),
  op({ key: 'lookup', title: 'Look the places up in a gazetteer', tool: 'Krisis', networked: true, permissions: [['gazetteer', 'whg']],
    cancel: 'keeps-partial', takes: { subjects: { types: ANY }, work: { types: ['work.krisis'], optional: true } }, gives: { work: 'work.krisis' } }),
  op({ key: 'review', title: 'Decide which candidates are the same place', tool: 'Krisis', kind: 'interactive', cancel: 'keeps-partial',
    waitsFor: 'the candidates to be reviewed, in the review below', takes: { work: { types: ['work.krisis'] } }, gives: { work: 'work.krisis' } }),
  op({ key: 'apply', title: 'Record the decisions in the dataset', tool: 'Krisis',
    takes: { subjects: { types: ANY }, work: { types: ['work.krisis'] } }, gives: { dataset: 'dataset' } }),
  // Wikidata items for the places no gazetteer knows (Issue #36; src/engine/krisis/wikidata.js): in the review's
  // panel "Wikidata items", the user searches Wikidata for the places with no match (the hits go into the review),
  // writes the QuickStatements batch, runs it in QuickStatements with their own account, and brings the Q-ids back,
  // each checked and recorded in the review as a decision; the step is done with the review's work file, which the
  // step that records the decisions then takes. Optional: a review with no place to mint is handed on as it is.
  op({ key: 'wikidata.items', title: 'Create Wikidata items for the places no gazetteer knows', tool: 'Krisis', kind: 'interactive', networked: true, permissions: [['gazetteer', 'wikidata']],
    cancel: 'keeps-partial',
    waitsFor: 'the places with no match to be searched in Wikidata, the batch written and run by you in QuickStatements, and the new items\' Q-ids checked and recorded, in the review\'s panel "Wikidata items", below; then say the step is done',
    takes: { subjects: { types: ANY }, work: { types: ['work.krisis'] } }, gives: { work: 'work.krisis' } }),
  // Chora, in the page, gives the dataset its save wrote to this step (src/methodos/page.js, placed): the
  // step is done with it. "This step is done" takes the dataset chosen in step 1, as for any interactive step.
  op({ key: 'place', title: 'Draw or trace the places on a map', tool: 'Chora', kind: 'interactive',
    waitsFor: 'the places to be drawn or traced in Chora, and the dataset saved there, which does the step',
    takes: { dataset: { types: ANY } }, gives: { dataset: 'dataset' } }),
  // Tracing a historical map into a new dataset (the recipe "Trace a historical map"): in Chora, which makes the
  // dataset from the map (its seed), adds a place for each feature traced, and gives the dataset its save wrote
  // to this step (src/methodos/page.js, placed), as for "place". It begins from no file of the user's. Its
  // permissions are the map's server's (iiif:<site>, the site known only once the map's address is given) and,
  // only when a georeference is looked for, Allmaps's: each asked in Chora's own "Needs permission" line.
  op({ key: 'trace', title: 'Trace the places from a historical map, into a new dataset', tool: 'Chora', kind: 'interactive', networked: true,
    permissions: [['iiif', '<site>'], ['allmaps', 'allmaps']],
    waitsFor: 'the places to be traced from the map in Chora, into a new dataset, and that dataset saved there, which does the step',
    takes: {}, gives: { dataset: 'dataset' } }),
  // Making a map of the places to share (the recipe "Make an open map", #37): in Chora's "Make a map", the view
  // framed and the labels set, the map downloaded there, which does the step (src/methodos/page.js, mapped): what was
  // downloaded is the step's result, a hand-off of its own type, `map`. "This step is done" cannot do it, as the map is
  // made and downloaded in Chora, not chosen in step 1. Its permissions are only those of a background on another site,
  // asked in Chora as ever: on Natural Earth, nothing is asked of any other site.
  op({ key: 'map.export', title: 'Make the map, and download it', tool: 'Chora', kind: 'interactive',
    waitsFor: 'the map to be made in Chora ("Make a map") and downloaded there, which does the step',
    takes: { dataset: { types: ANY } }, gives: { map: 'map' } }),
  // A map image placed on the world map (the recipe "georeference-a-map"; src/georef/app.js, at #georef): the image is
  // chosen in that tool and kept by it, with its control points, in this browser; nothing is handed to this step and it hands
  // nothing on, since nothing yet takes a georeference (no hand-off type until something does). It is done by saying so, once
  // the image is fitted. Clicking both maps on a file of the user's own, over this site's own background, asks nothing of anyone.
  // `permissions` lists every other site the step CAN ask, each only if the user chooses what needs it, and each asked in the
  // tool's own "Needs permission" line, never by the workflow: the World Historical Gazetteer, for a point placed by its name;
  // Wikimedia Commons, for a map named there as the image (src/engine/georef/commons.js, PERMISSION); and the provider of a
  // background map chosen in place of this site's own (basemap:<provider>, known only once one is chosen, as Chora's is).
  // Nothing reads this list to ask or to allow anything: no code but the tests does (test/methodos-georeference.test.js holds
  // it to what the tool's modules really ask under). It is the operation's description of itself, as `trace`'s is.
  op({ key: 'georeference', title: 'Place a map image on the world map', tool: null, kind: 'interactive', networked: true,
    permissions: [['gazetteer', 'whg'], ['iiif', 'commons'], ['basemap', '<provider>']],
    waitsFor: 'you to choose the map image in the tool, and to mark places on it and on the world map (or find them by name) until the image is fitted',
    takes: {}, gives: {} }),
  // The georeference's files, saved from the tool to the user's own computer (the control points, the record, the world file
  // with its projection, the four corners): a save there does this step, as a download in Chora does the map's. They are the
  // user's from then on: the workflow keeps no copy and hands none on.
  op({ key: 'georeference.save', title: 'Save the georeference', tool: null, kind: 'interactive',
    waitsFor: 'you to save the files you want from the tool (“Save the georeference”, under the control points): the first one saved does this step',
    takes: {}, gives: {} }),
  // The regions a table's places lie in (Hermes's "within" columns, minted as regions of their own when
  // the table is converted under a base address), identified level by level, the widest first, each
  // level looked up within the match of the level above (Krisis's region review, src/engine/krisis/
  // regions.js). The reviewer settles every region; the step is done with the work file that holds them.
  op({ key: 'lookup.levels', title: 'Identify the containing regions, level by level', tool: 'Krisis', kind: 'interactive', networked: true, permissions: [['gazetteer', 'whg']],
    cancel: 'keeps-partial',
    waitsFor: 'the regions to be found in the gazetteer, the widest first: press "Review the regions level by level" below, and settle each one',
    takes: { subjects: { types: ANY } }, gives: { work: 'work.krisis' } }),
  // PLATO #23, option B: the source's half (each place ContainedIn the region minted from its row) is
  // Hermes's, written when the table is converted; this step writes the reviewer's half, an
  // IdentityRelation from each minted region to the authority's record, promotedFrom the candidate it
  // answers (so the review's candidates are exported first), with the places' own identities. On the
  // page it is Krisis's Finish run.
  op({ key: 'relate.containment', title: 'Record the decisions, with the region each place is in', tool: 'Krisis',
    takes: { subjects: { types: ANY }, work: { types: ['work.krisis'] } }, gives: { dataset: 'dataset' } }),
  // The locations of the places the review matched, taken together (src/engine/chora/locate.js): one geometry
  // attestation for each place whose accepted match has a location that may be copied, from the point the
  // gazetteer answered with (kept in the review's work file: no request is made), under the upstream source's
  // licence, which only the work file keeps (its lookups' attribution): so it takes the review beside the
  // dataset the decisions were recorded in. It writes no identity: a close match stays close. On the page it is
  // run from the tracker, which first says what it would do, in counts, and waits for one press (page.js).
  // Nothing to use, or declined: the dataset is handed on as it was.
  op({ key: 'locate', title: 'Use the locations of the places you matched', tool: 'Chora',
    takes: { dataset: { types: ANY }, work: { types: ['work.krisis'] } }, gives: { dataset: 'dataset' } }),
  // The places seen on the map before they are written out: the dataset shown in Chora (#chora). Said done, it is
  // handed on as it is; a dataset saved in Chora from it (a place put there by hand) is the step's instead (page.js, placed).
  op({ key: 'map.view', title: 'See your places on a map', tool: 'Chora', kind: 'interactive',
    waitsFor: 'you to look at your places on the map, and to say when you have',
    takes: { dataset: { types: ANY } }, gives: { dataset: 'dataset' } }),
  // Not yet: each declared, with its reason, so that a recipe can name it and the runner can say why
  // it cannot start, rather than doing something else under its name.
  op({ key: 'text.find', title: 'Find the places named in a text', tool: 'Hermes', networked: true, cancel: 'keeps-partial',
    takes: { files: { types: ['files'] } }, gives: { work: 'work.hermes-text' },
    available: 'Finding places in a text is deferred (the llm-extract branch).' }),
  op({ key: 'text.review', title: 'Confirm the places found in a text', tool: 'Hermes', kind: 'interactive', cancel: 'keeps-partial',
    takes: { work: { types: ['work.hermes-text'] } }, gives: { work: 'work.hermes-text' },
    available: 'Finding places in a text is deferred (the llm-extract branch).' }),
  // The names the reviewer confirmed in a text made into a dataset of places, one for each spelling (Places from a text,
  // plan #34 item 12; src/engine/hermes/text/dataset.js). The engine is built; no page finds and reviews the names yet.
  // The base address its places' addresses are made under is the workflow's, as for a table.
  op({ key: 'text.dataset', title: 'Make a dataset of the places confirmed in a text', tool: 'Hermes',
    takes: { work: { types: ['work.hermes-text'] } }, gives: { dataset: 'dataset' },
    available: 'Making a dataset of the places found in a text is built in the engine, but nothing on the page finds and reviews the places in a text yet (the places-from-a-text workflow, the llm-extract branch).' }),
].map((o) => [o.key, Object.freeze(o)]));

/** Whether an operation can be run now: its declaration says `available: true`. */
export const isAvailable = (key) => OPERATIONS[key]?.available === true;

/**
 * How the step running `op` in the recipe `key` takes one address given to two places, or to two attestations (run()'s
 * options.repeats): 'published', a warning where the dataset says it is published, whose addresses cannot change, as
 * publishing takes it (agora/index.js); 'warn', a warning whatever it says, for a new version of a published dataset,
 * commonly a draft until it is revised (and the revision, which has the previous release beside it, refuses a repeat that release had not); null, the error it is. Here, not in the recipes: a recipe's options are part of
 * what a saved workflow is held to (record.js), and one begun before this goes on.
 */
const REPEATS = { 'publish-a-dataset': 'published', 'release-a-new-version': 'warn' };
export const repeatsAt = (key, op) => (op === 'check' || op === 'convert' ? REPEATS[key] ?? null : null);
