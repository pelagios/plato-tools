// Chora's own markup: what it puts into the element it is mounted in (mountChora, app.js).
import { esc } from './card.js';
import { CARD_SAID } from '../engine/plain-panels.js';
import * as ov from './overlays.js';

// What Chora puts into its root: the panel (the dataset, the historical maps, the places, the card, the
// adoption and the save), beside the map with its tools. The dataset is the page's, chosen in its step 1.
export const html = () => `<div class="chora-panel" id="chora-panel">
    <section id="chora-data" class="chora-data" aria-label="The dataset on the map">
      <p id="chora-phase" aria-live="polite"></p>
      <p id="chora-no-map" class="warn" role="status" hidden></p>
      <p id="chora-storage-warning" class="warn" hidden></p>
      <div id="chora-dataset" hidden></div>
    </section>

    <section id="chora-maps" aria-labelledby="chora-maps-h">
      <h2 id="chora-maps-h">Historical maps</h2>
      <p class="muted">Lay a scanned historical map over the background map, and trace places from it. The map needs a georeference: a record of where it sits on the modern map. What you trace cites the map, and that georeference.</p>
      ${ov.pickerForm('chora')}
      <div id="chora-map-needs"></div>
      <div id="chora-map-status" role="status" aria-live="polite"></div>
      <ul id="chora-overlay-list" class="overlays"></ul>
      <section id="chora-trace" class="chora-trace" aria-labelledby="chora-trace-h">
        <h3 id="chora-trace-h">Trace into a new dataset</h3>
        <div id="chora-trace-body"></div>
      </section>
    </section>

    <section id="chora-traced" aria-labelledby="chora-traced-h" hidden>
      <h2 id="chora-traced-h">Traced from the map</h2>
      <p id="chora-traced-count" class="muted"></p>
      <ul id="chora-traced-list" class="pending traced"></ul>
      <p class="pager"><button id="chora-traced-prev" type="button">Previous</button> <button id="chora-traced-next" type="button">Next</button></p>
    </section>

    <section id="chora-places" aria-labelledby="chora-places-h" hidden>
      <h2 id="chora-places-h"><span class="step">2</span> Places</h2>
      <label for="chora-q" class="visually-hidden">Find a place by name</label>
      <input id="chora-q" type="search" placeholder="Find a place by name" autocomplete="off">
      <p id="chora-found" class="muted"></p>
      <ul id="chora-list" class="place-list"></ul>
      <p class="pager"><button id="chora-prev" type="button">Previous</button> <button id="chora-next" type="button">Next</button></p>
    </section>

    <section id="chora-card" aria-labelledby="chora-card-h" hidden></section>

    <section id="chora-adopt" class="adopt" aria-labelledby="adopt-h" hidden></section>

    <section id="chora-export" class="chora-export" aria-labelledby="chora-export-h" hidden></section>

    <!-- At the step "See your places on a map" of Map your data, the parts that are not for looking are put in here, closed (lookOnly). -->
    <details id="chora-more" class="chora-more" hidden><summary></summary></details>
    <section id="chora-saving" aria-labelledby="chora-saving-h" hidden>
      <h2 id="chora-saving-h"><span class="step">3</span> Save</h2>
      <p id="chora-pending-total"></p>
      <form id="chora-contributor-form" hidden>
        <p id="chora-c-who">${esc(CARD_SAID.who)}</p>
        <label for="chora-c-name">Your name</label>
        <input id="chora-c-name" required autocomplete="name">
        <label for="chora-c-orcid">ORCID iD <small>(optional)</small></label>
        <input id="chora-c-orcid" placeholder="0000-0002-1825-0097" autocomplete="off">
        <p id="chora-c-error" class="warn" hidden></p>
        <p><button class="primary" type="submit">Continue</button> <button type="button" id="chora-c-cancel">Cancel</button></p>
      </form>
      <p id="chora-contributor-line" hidden></p>
      <p><button id="chora-save" class="primary" type="button">Save as PLATO JSON</button></p>
      <p id="chora-save-progress" aria-live="polite" hidden></p>
      <p id="chora-save-storage-warning" class="warn" hidden></p>
      <div id="chora-save-result"></div>
    </section>
  </div>

  <div class="chora-mapwrap">
    <div id="chora-map" class="chora-map" aria-label="Map"></div>
    <!-- The map made of this view, as it will be written (src/chora/export-ui.js): over the map, closed at first. -->
    <div class="export-preview" id="chora-export-preview" role="region" aria-label="The map made of this view" hidden></div>
    <div class="map-tools" id="chora-draw-tools" role="toolbar" aria-label="Draw" hidden>
      <button type="button" data-mode="point" data-tip="Draw a point">Point</button>
      <button type="button" data-mode="linestring" data-tip="Draw a line: click each point along it, and click the last one again to finish">Line</button>
      <button type="button" data-mode="polygon" data-tip="Draw an area: click each corner, and click the first one again to finish">Area</button>
      <button type="button" data-mode="select" data-tip="Select a drawing to move or reshape it">Edit</button>
      <button type="button" data-mode="static" data-tip="Stop drawing">Stop</button>
      <button type="button" data-trace="area" aria-disabled="true" data-tip="Show a historical map to trace from it">Trace area</button>
      <button type="button" data-trace="line" aria-disabled="true" data-tip="Show a historical map to trace from it">Trace line</button>
      <label class="snap-ink" id="chora-snap-ink-label" hidden><input type="checkbox" id="chora-snap-ink" data-tip="A point placed very close to the map's ink (within 10 pixels on the screen) goes onto it (hold Alt not to)"> Snap to ink</label>
    </div>
    <div class="ink-panel" id="chora-ink-panel" role="group" aria-label="Tracing from the map's ink" hidden></div>
    <!-- Naming a place traced into a new dataset (src/chora/traced.js): draw, name, Enter. -->
    <div class="ink-panel name-panel" id="chora-name-panel" role="group" aria-labelledby="chora-name-what" hidden></div>
    <!-- How well each location of the place chosen is known (src/chora/vague.js): shown with a place. -->
    <details class="map-key" id="chora-map-key" hidden>
      <summary>Key: how well a location is known</summary>
      <ul id="chora-map-key-list"></ul>
    </details>
    <details class="basemaps" id="chora-basemaps">
      <summary>Background map: <span id="chora-basemap-name">Natural Earth (this site)</span></summary>
      <div id="chora-basemap-options"></div>
    </details>
  </div>`;
