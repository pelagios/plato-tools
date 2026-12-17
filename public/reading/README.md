# The label-reading model

`inference.onnx` (8,041,927 bytes) is not in the repository: it is the asset of the release `map-reading-v1`, put here by
`scripts/fetch-reading-model.mjs` when the site is built and checked against `inference.onnx.sha256`.

It is the PP-OCRv5 Latin mobile text recogniser (PaddlePaddle; Apache-2.0 code and weights) fine-tuned for three epochs on 464 label
boxes of Saxton's Dorset sheet taken from the Viae Regiae annotations (CC BY 4.0), exported to ONNX. The tool reads one box at a time
in the page with onnxruntime-web (MIT). How it was made and measured: section 15 of `docs/plans/georeference-a-map.md`.
