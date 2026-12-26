**English**　 · 　[简体中文](MODEL.zh-CN.md)　 · 　[日本語](MODEL.ja.md)

# Motion 6.3 · Synthetic reconstruction model

The supplied model helps interpolate upper-body trajectories between sparse poses. The surrounding solver applies the skeleton and leg constraints. The model has 636,118 parameters. Browser inference uses runtime/sparse.js. The reconstruction CLI uses Node. The curated viewer plays the selected tracks directly and requires no network weights. Gait controllers and recorded project examples have their own playback paths.

## Provenance

This build uses weights trained from synthetic trajectories created by learning/synthetic.py. It ships no third-party motion library or private research checkpoint. This checkpoint has different training inputs from the internal experiments. Treat visual comparisons with a previous private build as a separate test.

The recorded training run uses seed 6413 and a batch of 96 for 2,400 steps. Its split contains 12,288 training examples, 768 validation examples and 1,024 held-out synthetic examples. See [metrics](metrics.json). The error columns use arm lengths, and arm lengths per tick for velocity. The included test rows for 3, 5 and 7 poses cover the training evaluation procedure. They do not measure a human preference for the CLI’s 7, 13 or 21 settings.

## Reproduce locally

From the program folder with Python, NumPy and PyTorch installed, run `python learning/train.py local/trained`. Use a new destination. Training can use CPU or an available CUDA device. Floating point results may vary. Keep the supplied checkpoint intact while comparing results. For an alternate build use a separate checkout, substitute its model/synthetic.json, then run `python build_viewer.py` and `python tests/smoke.py`.

No character file is needed for training. The included model and generated training code are covered by the program's MIT license. See [the license map](../NOTICE.md).


---

[Ajian Motion](../README.md)
