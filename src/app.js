// The page: choose files, check or convert them, or compare them with an earlier version; show
// progress and the report, save the output.
// The work happens in a worker (src/engine/worker.js). The page publishes its own state on
// window.__plato for automated tests; nothing else reads it.
//
// The page's parts are in src/page/, each a module; what they share is in src/page/shared.js. None does anything to another as
// it is loaded: the page starts here, and in this order, which matters (listeners on one element are heard in the order
// they were added; the address is read before a workflow is taken up; the engine is started last).
import { listenForPresses } from './lib/press.js';
import { wireActions, startWorker } from './page/run.js';
import { wirePicker, wireDrop } from './page/files.js';
import { storageProbe } from './page/storage.js';
import { wireResults } from './page/results.js';
import { wireColumns } from './page/columns.js';
import { wireColumnOffers } from './page/column-offers.js';
import { wireReading } from './page/reading.js';
import { wirePreview } from './page/preview.js';
import { wireKept, wireWorkingData, keptAtStart } from './page/kept.js';
import { wireTools } from './page/tools.js';
import { wireChora } from './page/chora-panel.js';
import { wireGeoref } from './page/georef-panel.js';
import { wireChronos } from './page/chronos-panel.js';
import { mountWorkflows } from './page/methodos-host.js';
import { wireLayout } from './page/workflow-layout.js';
import { wireShareLink } from './page/share-link.js';
import { drawQualifierLists, reopenReview, wireReview } from './page/review.js';
import { wireReviewKept, reviewOfferAtStart } from './page/review-kept.js';
import { wireReviewPlace } from './page/review-place.js';
import { wireCandidates } from './page/review-candidates.js';
import { wireNotes } from './page/review-bulk.js';
import { wireLeaving } from './page/leaving.js';
import { wireLookup, wireLookupButtons } from './page/lookup.js';
import { wireToken } from './page/lookup-service.js';
import { mountWikidataPanel } from './page/wikidata.js';
import { wireRegions } from './page/regions.js';

// First, so that what is drawn again knows of a button held down.
listenForPresses();

// Step 1 and step 2: the table, the files and the buttons.
wireColumnOffers();
wireColumns();
wireReading();
wirePreview();
wirePicker();
wireKept();
wireDrop();
wireActions();

// The tool the address names is chosen, and the map or the map-image tool opened if it names one: before Methodos is there.
wireTools();
wireChora();
wireGeoref();
wireChronos();

// Methodos, and the page as a workflow lays it out.
mountWorkflows();
wireResults();
wireLayout();
wireShareLink();
wireWorkingData();

// What this browser kept from last time, offered.
keptAtStart();
wireReviewKept();
reviewOfferAtStart();

// Krisis: the match review, the lookup and the regions.
drawQualifierLists();
wireReviewPlace();
reopenReview();
wireReview();
wireCandidates();
wireNotes();
wireLeaving();
mountWikidataPanel();
wireLookup();
wireToken();
wireLookupButtons();
wireRegions();

// The engine, last: everything that hears of it is ready.
startWorker();
storageProbe();
