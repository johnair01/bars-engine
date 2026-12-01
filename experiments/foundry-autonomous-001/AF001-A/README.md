# AF001-A: independent baseline environment manufacture (Condition A)

Reference only: https://commons.wikimedia.org/wiki/File:Adalaj_step_well.jpg
Pixels retrieved (HTTP 200 after two 429 rate-limit refusals, retried with 45 s waits): ref/Adalaj_step_well.jpg, 720x452.
SHA-256: 2f4a65fb7f0e8eebcc0f787a043ce572bcfa600e723234c9075c6e5f6b3a0026
Attribution (from the file page wikitext): author Notnarayan (User:Notnarayan), dated 2012-11-17, own work, CC BY-SA 3.0. Commons' own sha1 field was not retrieved (API rate-limited).

## Effort log
- Model: claude-sonnet-5-5 in a Claude Code cloud session. Tools: bash, python3, numpy, Pillow (no Blender, no trimesh, no scipy, no vision-grade verifier).
- Active manufacturing: about 25 minutes, 3 iterations (cap: 90 min or 3). Cost not metered in-session; one ticket on Sonnet.
- Blockers: Wikimedia 429s on the shared egress IP (about 3 min lost); no independent visual verifier, so visual acceptance is UNVERIFIED (I compared by eye and by two crude numeric checks).
- Accidental prior knowledge: none consulted. Repo checkout showed .specify/specs entries named foundry-*; I opened none and did not read any Bare Mountain, tracing or constraint files. I did not open any other run's directory.

## Five moves
- Wake Up (observe): read the photo; wrote observed pixel boxes in features.json by eye.
- Open Up (explore): chose a pinhole camera with inferred HFOV 70 deg, camera 2.6 m above the waterline, far wall at 14 m.
- Clean Up (compare/refine): rendered each iteration and compared to the photo (side_by_side PNGs, metrics JSON, discrepancy.md).
- Grow Up (harvest): kept what moved the numbers (arch cutouts, band, brick piers), logged what did not.
- Show Up (produce): out/it1..it3 as OBJ and GLB, plus renders.

## Files
- src/mk.py: the whole generator (python3 mk.py 1|2|3, run from src/).
- out/it1, it2, it3 (.obj, .glb, _render.png, _side_by_side.png, _metrics.json). it1 is the initial geometry, it3 the revised.
- features.json: observed vs inferred. discrepancy.md: numeric checks and misses. tools.md: concept/tool log.
