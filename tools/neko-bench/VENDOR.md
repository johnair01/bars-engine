# Neko Animator, vendored for the Commons Animation bench

Upstream: https://github.com/neko-legends/neko-animator at `55d3d5fe547ad563016947c393b7f550a66cd360`, MIT
(`LICENSE.txt` beside this file). Council ticket `cmyd8ih0v05o234gpi2gf0rdo`.

`node tools/neko-bench/build.mjs` in johnair01/bars-engine writes this folder. To change it, edit the script or the
patch and run it again.

Changes from upstream:

- The Examples menu offers "Sect cultivator" where the ninja was (`commons.patch`, `src/app/editor.ts` and
  `src/app/main.ts`). The body is `uaf:glb-sect-man-a` revision
  `b6b28a7481b3dd717660b3d564ef18115b8f7900664be40b96f4b1c5feec52e4`, the one Wendell passed 7 of 7 in Casting 002.
  `sect-man-a.json` holds one empty 60-frame animation, written from Neko's own `ed.snapshot()`.
- `ninja.glb` (4.5 MB) and `ninja.json` stay upstream. The bench starts from Calrunian bodies; her model would add
  4.5 MB to this repo. Upstream still offers her, free to use.
- `index.html` carries the live store's storage shim, because `next.config.ts` serves this folder under the live
  store's sandbox header. That sandbox denies IndexedDB, which Neko uses to keep the last session, so a closed tab
  forgets unsaved work. Save and Export download as usual.
