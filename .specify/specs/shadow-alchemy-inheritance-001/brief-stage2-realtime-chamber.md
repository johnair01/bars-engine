# Brief: Step 2 — one real-time chamber, feel only

Approved on board row `ld-stage-review` (answer A, 2026-12-04): "Build Step 1 after the Guardian proof, and brief Step 2
alongside it." This is that brief. It ends in a look on the Council Board; nothing ships to players.

spec: `amendment-living-dungeon.md` section 6, Stage 2; `store:records/living-dungeon-magical-combat-001` (MC-001 "Combat
Must Be Worth Playing", MC-010, MC-013).
game frame: the Gatekeeper's `gate` chamber from Step 1 (`src/lib/living-dungeon/fixtures/gatekeeper-dungeon-001.ts`),
played in real time. One player, one Latch Hound, one fight. Fiction only: no BAR, no audience, no summon.
roles: Challenger (is it worth playing for itself?), Architect (one shared contract for 2D and 3D), Diplomat (phone and
desktop controls; fleeing is a full ending).
job: real-time melee chamber with movement, a telegraphed enemy attack, dodge and hit feedback in three.js.
scout: uses ual-clips (walk, roll, sword and hit clips on the cultivation body), uses ual-retarget-web (plays those clips on our figure in the browser), uses three-mesh-bvh (ground and wall hits); passed over: recast-navigation-js (one chamber with one monster needs no navmesh), passed over: cmu-mocap (the UAL clips already hold roll, sword and hit).

## The question it answers

Is real-time fighting in the dungeon fun enough to carry it? Wendell answers that from a look with a playable link.

## Build

1. Copy the Embodied Harvest swing contract (`live:embodied-harvest-002/contract.js`: idle → ready → windup → strike →
   recover, one contact test per swing) into `src/lib/living-dungeon/strike.ts` as a pure function, with a vitest suite.
   Do not edit the live game.
2. Add the monster's side as the same shape: windup (its `telegraph`, "lowers its head before it lunges"), lunge,
   recover. A dodge during the lunge's active frames avoids the hit.
3. One chamber: a bare-mountain map (`public/foundry/bare-mountain/map.json` pattern) with one `arena_floor` anchor,
   `move.js` movement and camera (`public/sect/heaven/move.js:9-128`), touch stick on phones.
4. The cultivation figure (`public/between/cult/player-body.js`, `walker.js`) with UAL clips. Never the deprecated
   Average Dusk figure.
5. One weapon verb from `council:.specify/specs/weapon-verbs/spec.md`. Do not invent another.
6. The fight resolves to Step 1's `resolve` event: `subdued` when the hound is worn down, `fled` when the player leaves by
   the door. Subdued never means killed.
7. Publish to the live store as `/live/ld-gate-chamber/`, then post a look row with stills and the link.

## Acceptance

- The strike and monster contracts are pure and tested; the same inputs give the same frames.
- The hound always shows its warning before it lunges, and a dodge in time always avoids the hit.
- Fleeing is always possible and ends the fight as `fled`.
- Works with touch and with keyboard; 60 fps target on a mid phone, measured and reported.
- No BAR, mint, player data or server write. The page saves nothing.
- `scripts/local/check.sh --build` green for the `src/` part.

## Not in this step

BAR loot, the audience, joining, summons, spells (the Living Ward waits), more chambers, and joining this chamber to
Step 1's reducer. Those follow only after his look answers "worth playing".

Model: Sonnet for the build; Opus if the look fails twice (AGENTS.md "Short sessions").
