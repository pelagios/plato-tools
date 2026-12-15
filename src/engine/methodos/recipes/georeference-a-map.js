// A map image placed on the world map (docs/plans/georeference-a-map.md, 4.8 and 13.3, slice 1): a scan or a
// photograph of a map, chosen in the map-image tool (src/georef/app.js, at #georef), its control points placed
// there by clicking both maps or by a place's name, and the georeference saved from there as text files.
//
// It begins from no file: the image is chosen in the tool, which keeps it and its points in this browser. Its
// two steps hand nothing on (no hand-off type until something takes a georeference): the first is done by
// saying so once the image is fitted, the second by a file saved in the tool. It asks nothing, so the interview
// goes straight to it. The tool's own name is kept in one place (src/engine/georef/author.js) and is not
// written here: the workflow is titled by what it does.
export default {
  key: 'georeference-a-map',
  title: 'Place a map image on the world map',
  version: 1,
  files: {},
  cannot: [
    'The image is fitted by turning, scaling and moving it (or also stretching it): a map whose own drawing is uneven keeps its unevenness, and each control point says how far it is missed. The image itself is not written again: what is saved is text (the control points, a record, a world file, the four corners).',
    'A place found by its name is put where the gazetteer puts it, which may be a few hundred metres from where the map draws it; on a map of a small area the name is kept and the position is clicked.',
  ],
  asks: {},
  before: [
    { words: "Placing a point by its name asks the World Historical Gazetteer, with your token, within a Scope you set (countries, a containing place, or an area drawn): its cap is 5,000 requests a day per token, a name takes a few of them, and the tool counts those it sends. Clicking both maps asks nothing of anyone." },
  ],
  steps: [
    { id: 'place', op: 'georeference', title: 'Choose the map image, and place its control points', from: {} },
    { id: 'save', op: 'georeference.save', title: 'Save the georeference', from: {} },
  ],
};
