# The label-reading model

`inference.onnx` (8,041,927 bytes) is not in the repository: it is the asset of the release `map-reading-v2`, put here by
`scripts/fetch-reading-model.mjs` when the site is built and checked against `inference.onnx.sha256`.

It is the PP-OCRv5 Latin mobile text recogniser (PaddlePaddle; Apache-2.0 code and weights) fine-tuned for the tool in one pass on:

- 464 label boxes of Saxton's Dorset sheet from the Viae Regiae annotations (CC BY 4.0);
- about 6,100 word boxes cut from Ordnance Survey County Series six-inch sheets (first and second editions, England and Wales), each with a
  transcription that at least two volunteers typed alike in the GB1900 final raw gazetteer data dump, made available by the GB1900 Project
  (CC0 1.0). The model is not the GB1900 gazetteer and is not endorsed by that project.

The map images are from the National Library of Scotland's georeferenced Ordnance Survey maps (CC BY 4.0): reproduced with the permission of the
National Library of Scotland, https://maps.nls.uk/. The model file holds no map image and no transcription; it is exported to ONNX with the same
836-character dictionary as the first model (`map-reading-v1`, Saxton only), so the page code did not change. The tool reads one box at a time
in the page with onnxruntime-web (MIT).

Tuned for, and measured on, the upright and italic mixed-case lettering that most place names are set in; names set in widely spaced capitals are
read poorly, and two-line, curved or steeply tilted names were not tested. The figures and what they leave out are in `docs/` (see the
changelog); every held-out box was one that a reader had helped to find, so they flatter. How it was made and measured: section 15 of `docs/plans/georeference-a-map.md`.
