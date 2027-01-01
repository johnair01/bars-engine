# Animation bench: Booca motions on village bodies

An interactive bench for the **Animation manufacturing** exhibit in the Commons Village world.
The visitor picks a Commons Village body, picks a motion from Booca All Sports, tunes it live, and
swaps the body in place between the 78-bone Commons character and Booca's own 66-bone figure doing
the same tuned motion.

- Page (after merge to `main`): `https://bars-engine.vercel.app/booca-animation-bench-001/index.html`
- Files: `public/booca-animation-bench-001/` (this page needs no build step; three.js comes from jsDelivr)
- Exhibit: world `commons-shared-foundation-001`, entity `animation-desk` (title "Animation manufacturing",
  at `[5.8, 0, -8.4]`, the factory courts), in `interact.benches` beside the weapons bench.
  The bench entry to add is in `live/bench-entry.json`.

## Where the bench sits in the exhibit

The live world composition (`commons-shared-foundation-001/composition.json` in the Board store) holds
the exhibit as entity `animation-desk`. Its `interact.benches` array lists the bench panels that the
world's talk sheet shows as `.bench` links:

```json
"benches": [
  { "title": "How the weapons are animated", "text": "...", "url": "https://bars-engine.vercel.app/live/dao-bench-001/index.html" },
  { "title": "Animation bench: Booca motions on village bodies", "text": "Pick a village body. Pick a motion from Booca All Sports (1,928 motions, trust label shown). Tune speed, size, start and loop. Swap the body in place from the 78-bone village character to the 66-bone Booca figure on the same tuned motion. Motions and muscle data: Booca All Sports, booca.org, CC BY 4.0.", "url": "https://bars-engine.vercel.app/booca-animation-bench-001/index.html" }
]
```

`live/bench-entry.json` holds that second object on its own. To put it live, read
`commons-shared-foundation-001/composition.json` from the Board store, append the entry to
`entities[id=animation-desk].interact.benches`, keep the existing weapons bench, and publish the file
with `put_live_files` (needs a Council Board key with write access; the bench page itself is served
from `public/` and needs no live publish).

## Open it locally

```bash
python3 -m http.server 3000 --bind 0.0.0.0 --directory public
# http://localhost:3000/booca-animation-bench-001/index.html
```

The page loads the Commons Village characters from
`https://bars-engine.vercel.app/live/sect-courts/foundry/characters/*.glb` and Wendell from
`https://bars-engine.vercel.app/live/wendell-gm-figure-001/wendell.glb`. Those paths send
`Access-Control-Allow-Origin: *`, so localhost works.

## Where the Booca assets come from

The repo does not carry Booca's binary files (figure 2.4 MB, texture 0.9 MB, 12 clips 0.6 MB). The
page reads them from the Booca All Sports repo at one pinned commit, which sends
`Access-Control-Allow-Origin: *`:

```
https://raw.githubusercontent.com/marcohildebrandmh-ops/booca-all-sports/4ec5f4f528a3f688fd6c84f0b18520c9e5e98cc6/app/a/
muskel/muskel.glb, muskel/muskel_c.webp, clips/<key>.bin
```

`BOOCA_UPSTREAM` in `bench.js` holds that base. For an offline copy or a self-hosted copy, run
`python3 tools/booca-bench/prepare.py /path/to/booca-all-sports`. It writes `booca/muskel.glb`,
`booca/muskel_c.webp` and `data/clips/*.bin` next to the page. `assetUrl()` in `bench.js` uses a
local copy when it exists and the pinned URL otherwise, so both layouts behave the same. The licence
files (`booca/LICENSE`, `booca/LICENSE-DATA`, `booca/NOTICE`) are always in the repo; do not remove
them when an asset is copied or published elsewhere.

## Controls (one tap at a time)

| Control | What it does |
| --- | --- |
| Character chips | Load a body and show it in the current motion. A new body keeps the motion and the tuning. |
| Motion grid (2 columns) | 12 curated Booca motions. Each button shows the trust label and the sport. The header shows motion name, sport, trust label, and time. |
| Show Booca figure / Show &lt;name&gt; · Commons rig | Swaps the body in place at the same clip time, on the same tuned motion. |
| Pause / Play, Loop: on/off | Playback. With Loop off, the motion stops at its end and Play restarts it. |
| Speed (0.25× to 2×) | Playback speed. |
| Size (0.4× to 1.5×) | Motion amplitude: 1× is the motion as authored. Smaller and larger values scale the source rotations about rest and the root travel about the rest hip. The clip is re-baked on input, so both bodies change at once. |
| Start (0% to 100%) | Start offset into the motion. |
| Drag / pinch on the stage | Orbit and zoom. |

On a phone the stage is on top and the sheet below it scrolls; on wide screens the sheet is a side
panel. Buttons are at least 44 px tall.

## Characters

All characters use the same 78-bone Tripo rig (`BoneRoot → Hip → Pelvis → L_Thigh …`, `Hip → Waist →
Spine01 → Spine02 → NeckTwist01 → NeckTwist02 → Head`, fingers `L_Index1..3` and so on). Height and
yaw follow the live character manifest and the role-clips bench (`people.js`).

| Chip | Role | Source | Yaw | Height | Bones |
| --- | --- | --- | --- | --- | --- |
| Joiner | Village joiner | `/live/sect-courts/foundry/characters/vsix-joiner.glb` | 270 | 1.72 | 78 |
| Tea keeper | Village tea keeper | `vsix-tea.glb` | 270 | 1.62 | 78 |
| Seed keeper | Village seed keeper | `vsix-seed.glb` | 270 | 1.68 | 78 |
| Lamp keeper | Village lamp keeper | `vsix-lamp.glb` | 270 | 1.78 | 78 |
| Gate keeper | Village gate keeper | `vsix-gate.glb` | 270 | 1.70 | 78 |
| Road traveler | Village road traveler | `vsix-road.glb` | 270 | 1.66 | 79 (one extra `neutral_bone`) |
| Warrior | Player body | `warrior_character_3d_model_v2.glb` | 0 | 1.70 | 78 |
| Wendell | Game Master | `/live/wendell-gm-figure-001/wendell.glb` | 0 | 1.74 | 78 |
| Sect woman B | Sect cultivator | `sect-woman-b.glb` | 270 | 1.66 | 78 |
| Yun | Door body | `door-lean-man.glb` | 270 | 1.74 | 78 |
| Booca figure | Swap target | `booca/muskel.glb` (66 bones) | 0 | 1.85 | 66 |

Wendell's `.glb` also ships its own clips; the bench plays only retargeted Booca motions on it.

The brief named "Ike" and "Regis" as cast members. Those two names appear in no file of this repo, no
character manifest, no identity record, and no live world registry. The six village residents above
are the cast that stands in the live world.

## Motions (first slice: 12 of 1,928)

Booca All Sports holds 1,928 motions across 414 sports: 90 Verified, 487 Partly backed, 1,351
Calculated. The bench ships 4 of each label, 0.5 s to 4.2 s each, none with equipment. English names
come from Booca's `app/a/en.json`, the sport from `app/a/daten.json`, the trust label from the
`stufe()` rule in `app/js/stand.js`.

| Key | Motion | Sport | Trust label | Seconds |
| --- | --- | --- | --- | --- |
| `sprint` | Sprint Stride | Sprint | Verified | 0.47 |
| `fit_knielauf` | High Knees | Fitness | Verified | 0.72 |
| `tk_dollyo` | Dollyo-Chagi to the Head | Taekwondo | Verified | 2.32 |
| `la_wende` | Running Turn | Football | Verified | 2.32 |
| `ka_gedan` | Gedan-Barai and Counter | Karate | Partly backed | 3.02 |
| `judo` | Shoulder Throw | Judo | Partly backed | 2.72 |
| `kf_schmetterling` | Butterfly Kick | Kung Fu | Partly backed | 2.92 |
| `fit_burpee` | Burpee | Fitness | Partly backed | 3.30 |
| `ta_salsa` | Salsa Basic Step | Dance | Calculated | 2.90 |
| `ta_pirouette` | Double Pirouette | Dance | Calculated | 3.72 |
| `ju_rad` | Cartwheel | Football | Calculated | 2.65 |
| `ba_jete` | Grand Jeté | Ballet | Calculated | 4.22 |

To grow the slice, add keys to `MOTIONS` in `tools/booca-bench/prepare.py`, rerun
`python3 tools/booca-bench/prepare.py /path/to/booca-all-sports`, and commit the new files.

## Retarget

`retarget.js` decodes a Booca clip (Int16 joint quaternions per frame plus the root position), then
bakes it into a three.js `AnimationClip` for the Commons rig (`bakeTarget`) or for Booca's own figure
(`bakeSource`). The map, the rest-pose alignment and the limits are in [BONE-MAP.md](BONE-MAP.md).
In short:

1. Read both rigs at rest (Booca: T-pose, identity rest rotations; Commons: A-pose, rest rotations from
   each GLB).
2. For each mapped bone, compute a rest swing `align` that turns its rest bone direction onto the
   source bone direction, parents first.
3. Per frame: `W_target = yaw · (W_src · restW_src⁻¹) · yaw⁻¹ · align · restW_target`. The target local
   rotation is `W_target` under the target parent's actual world rotation.
4. Root: the source hips offset from rest, yawed by the rigs' forward yaw and scaled by the hip-height
   ratio, goes on `Hip`. The whole clip then shifts vertically so its lowest foot touches the ground
   at the rest contact height.
5. Size scales source rotations about rest (slerp to identity) and the root offset about the rest hip
   position, then re-bakes. Unmapped target bones stay at rest.

## Files

| Path | What |
| --- | --- |
| `index.html` | Page shell, styles, controls markup, three.js import map |
| `bench.js` | Stage, loading, playback, swap, HUD, tuning controls |
| `retarget.js` | Clip decode, rig rest analysis, `bakeTarget`, `bakeSource` |
| `bone-map.json` | The 66 → 78 map plus the unmapped bone lists |
| `data/motions.json` | The 12 motions: key, English name, German name, sport, trust label, seconds, file |
| `booca/LICENSE`, `booca/LICENSE-DATA`, `booca/NOTICE` | Booca's licences and notice, kept in the repo |
| `booca/muskel.glb`, `booca/muskel_c.webp`, `data/clips/*.bin` | Not in the repo. Written by `prepare.py` for a local copy; otherwise read from the pinned Booca commit (see above) |
| `live/bench-entry.json` | The bench entry for the live world composition |
| `BONE-MAP.md` | The bone map and the rest-pose handling in detail |
| `tools/booca-bench/prepare.py` | Writes `motions.json` and `bone-map.json` and copies the assets from a clone of the Booca repo |

Screenshots and browser checks are kept out of the PR (`evidence/booca-animation-bench-001/`, not committed).

## Licences and credit

- Booca All Sports code: Apache License 2.0 (`booca/LICENSE`).
- Booca motions, muscle data and figure: CC BY 4.0 (`booca/LICENSE-DATA`), see `booca/NOTICE`.
- Credit line, shown at the bottom of the bench: **Motions and muscle data: Booca All Sports,
  booca.org, CC BY 4.0**.
- The Booca name and logo are not used as branding for this bench. The page title is "Animation
  bench · Commons Village"; the credit names Booca only as the source of the motion data.
- Commons Village characters belong to their existing sources in this repo and are loaded from the
  live world, not copied here.
