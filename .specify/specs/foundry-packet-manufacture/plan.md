# Plan: Foundry packet manufacture

1. **AF002.1** Write the manifest schema and a manifest validator (reject solution content, FR-001). Fill one manifest for the Adalaj stepwell using only the reference photo and tool names.
2. **AF002.2** Capture four registered views per recipe version from the real constructor; publish with `put_picture`; verify with `read_picture` (FR-002). Reuse the First Hearth hall@1 route as the first capture target.
3. **AF003** Load the output in `.specify/specs/foundry-playtest-harness`; confirm floor and collision; run Render Before Review.
4. **AF004** Run the two arms on one unfamiliar reference; log interventions; compare against AF001 numbers and the Intimate Sect control.

Reuse before building: foundry-playtest-harness, foundry-publication-bridge, AF001-A and AF001-B scripts, `put_picture`, `read_picture`, `asset_verify`.
Stop and rejoin: after AF002.1 passes its validator, post the manifest for review before AF002.2.
