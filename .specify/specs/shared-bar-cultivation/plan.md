# Plan

1. P1 (this PR): contract JSON, pure resolver and session reducer in `src/lib/cultivation/contract/`, Workshop fixture,
   vitest suite that pins the contract to the live labels, word lists, Lantern STATE names and the move table.
2. P2: Gateway read tools in `src/app/api/mcp/route.ts` that return the contract, the applicable moves for a pair of
   element lists, and the fixture. Read scope; no player data.
3. P3: a playable page that runs the fixture through the reducer, with the no-shift path.
4. P4: Garden adapter beside `src/lib/garden/plant.ts` and Lantern adapter beside `src/lib/lantern/unpack-read.ts`, one
   test that plays the fixture through both. The Lantern "blissful" word moves from Water to Wood there.
5. P5: card styles from `src/styles/cultivation-cards.css` after its audit.
