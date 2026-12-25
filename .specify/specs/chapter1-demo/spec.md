# Spec: Chapter 1 demo, the route into the Heaven sect

> **Composted 2026-12-25. Do not build from this spec.** Wendell, in chat: "We're not doing the walk to the haven sect anymore." The Chapter 1 route now runs Patreon door, commons, village: the commons is where a player gets oriented and explores, and it links to the village where they plant. Ruling record: `chapter1-route-through-commons-ruling-001`. The Heaven sect as a place is unaffected. FR-004 below also names the deprecated cultivation figure.

game: yes
intake: council/callsheets/chapter1-demo.md (experience intake signed by Shaman and Diplomat, store record records/chapter1-demo)
assets: none - the spec names a route, a registry line and tests; every figure, hall and prop on it is already built (Arcade, `/calrunia/arrive`, `public/between/`, `public/sect/`)

## The ask

> "We'll be able to do a kickstarter for the Allyship game when we have a working demo of a gamified chapter 1 which should use the game ontology I'm working on with codex AND the blender pipeline the story skills and character and NPC generation based on player blockages." (Wendell, 2026-10-14)

> cd-end-look-1, C: "Inside the sect after a trainee walk" (Wendell, 2026-11-14, council board). cd-walk-look-1, his steer: "Probably starting with the elders and then the chore and then assignment to a team" (2026-11-14).

**Who it is for:** a stranger who has not read the book, on a phone, who meets Chapter 1 through play and is asked to back the Kickstarter.
**What they feel now, and what should change:** today the route stops aboard the ship, and a bare arrival link leaves a stranger with no next step. The player should walk on, feel their own want handed back by the Elders, and finish with a team of three.

## Purpose

Carry the Chapter 1 route from Tam's field to the Heaven sect's heart stone as one walk in about twenty minutes. This spec fixes the stops in order, the one card each stop hands to the next, what the player sees at each stop, the world.yaml line that makes the Heaven sect a place, and what done looks like.

## The route, stop by stop

| # | Stop | Beats | Where it runs | What the player sees | Card it hands on |
|---|---|---|---|---|---|
| 1 | Sprout, Tam | A1 to A2 | sprout `prototype/ch1-arcade.html` | Tam's field; carry a sack; two counters | the sack's count |
| 2 | Root, Yun | A3 to A5 | the same Arcade page | the feeling burned through; a stance on empty | the first vibeulon, naming Yun |
| 3 | The between, Pip's warden | A6 | the same page | a kneel at a small door | the warden's small door |
| 4 | Sprout, the oath | A7 | the same page | seven lines said aloud; the player picks a line | the chosen line |
| 5 | The vessel, the hollow | A8 to A9 | the same page, then `/calrunia/arrive` | a spirit made from the player's charge; push hands; the ship at its dock | the spirit and the hand of Allyship Deck cards |
| 6 | The Hollow walk | after A9 | `public/between/walk-hollow.js` | the nook, the four lands, the Hollow table; one want and one wall (`walk-own`) | the want |
| 7 | The Heaven sect, the great court | CLIMB bell to crown | `/sect/heaven.html?from=hollow`, `public/sect/heaven/trainee.js` | the player arrives in a cultivation character; a guided climb of waymarks (bell, stair, landing, gate, bridge, road, crown) | the climb's progress |
| 8 | The Heaven sect, the founder's hall | Elders | same page | six Elders in the hall; the Shaman Elder reads the want back and names the rank Initiate | the rank, citing the want |
| 9 | The Heaven sect, the heart stone | chore, scan, team | same page | the player carries a bucket from the Elder to the heart stone; a four-sensation scan; the stone answers once; two students make a team of three; an end card | the team and the end card |

Nothing is fought (cd-battles-look-1 A). No model sits in the path. The player types the charge, the line and the want; every card can be put down.

## User stories

### Walk from the field to the stone

**As a stranger on a phone**, I want one link that carries me from Tam's field to the sect's heart stone, so I feel the book's practice instead of reading about it.
**Acceptance:** from the first Arcade tap to the end card the player never meets a dead page, a blank screen or a sign-in wall, and the median cold run on a 390 px phone is under 25 minutes.

### Be heard at the sect

**As the player**, I want the Elders to say back what I wanted, so the end of the demo is about me.
**Acceptance:** the rank card shows the want the player typed in the Hollow; with no want typed it still reads "We heard you."

## Requirements

- **FR-001** Every stop in the table hands one card to the next stop; a card that is missing (a new tab, a cleared store) lets the player continue with the blank form of the card and never blocks.
- **FR-002** The Hollow's last card opens the sect at `/sect/heaven.html?from=hollow` (`SECT_HREF` in `public/between/walk-hollow.js`), and `heaven.html` greets `from=hollow` on the road.
- **FR-003** The sect leg runs in this order: the guided climb, the Elders in the founder's hall, the Shaman Elder's read-back naming the rank Initiate and citing the want, the chore (a bucket), the heart stone scan, the stone's one answer, the team of three, the end card. The order is his steer on cd-walk-look-1.
- **FR-004** From the arrival on, the player's body is a cultivation character (`public/between/cult/`, `public/sect/cult/`), never `average-dusk.glb` (his cd-figure-look-1 steer; bars-engine CLAUDE.md, "Character model").
- **FR-005** `calrunia/world.yaml` lists the Heaven sect as a place with an id, `is`, `family`, `code` and `shared`, and the `chapter1` route's last beat after A8 names it as the route's end (the line is in "Contracts").
- **FR-006** The bare `/calrunia/arrive` link, opened with no passport, shows one next step (the way on to the Hollow) instead of only the ship scene, fixing the dead end found in link test 2 (2026-11-14).
- **FR-007** The whole route runs on one local stack (cd-merge-look-1 C): `scripts/local/dev.sh dev` serves `/calrunia/arrive`, `/between/walk`, `/between/walk/hollow` and `/sect/heaven.html`, with `npm run build:ontology-game` run first.
- **FR-008** Words on screen use the replacement for the nations that cd-words-look-1 B ruled ("Replace the nations"); no new line is written by an agent as if it were his.
- **FR-009** The route's timing is measured by three cold runs on a 390 px phone viewport; the median is written in the build's report.

## Design decisions

| Decision | Choice | Whose |
|---|---|---|
| The route ends inside the Heaven sect, not aboard the ship | the ship becomes stop 5, the sect stop 7 to 9 | Wendell, cd-end-look-1 C (2026-11-14) |
| Sect order | elders, then chore, then team | Wendell, cd-walk-look-1 steer (2026-11-14) |
| Player body after the arrival | cultivation characters; the Arcade keeps its 2D figure | Wendell, cd-figure-look-1 steer |
| No fights in the demo | out until art direction | Wendell, cd-battles-look-1 A |
| Merge order | whole route on one local stack | Wendell, cd-merge-look-1 C |
| Read-back wording | "We heard you" and the rank Initiate | Wendell, tw-readback-look-1 C; ch1-last-card-oix-1 A |
| Open date | aim at 9 December | Wendell, ch1-open-date-1 A |
| Crag road from its foot is cut from the route | the walk starts at the great court; the road from the foot would add about 7.5 minutes | council, from the 2026-11-14 timing pass; marked as the council's, undone by moving the start |
| The sect's world.yaml id | `heaven-sect` | council, matching the repo's `public/sect/heaven` and the heaven-sect game frame; undone by renaming one line |
| `vessel` stays the player's home and `/calrunia/arrive` its dock | unchanged | Wendell, cw-front-door A |

## Contracts

The registry line for `calrunia/world.yaml` (a council pull request; the registry lives in the council repo):

```yaml
  - id: heaven-sect
    is: the first sect land of 3D Calrunia; the chapter1 route ends here, at the heart stone, after a trainee walk
    family: training
    code: bars-engine public/sect/heaven.html with public/sect/heaven/trainee.js; entered from the Hollow at /sect/heaven.html?from=hollow
    shared: no
```

and, under the `chapter1` route's `beats`, one more:

```yaml
      - {beats: after A8, who: the six Elders and two students, practice: the want read back; a bucket carried; a team of three, place: heaven-sect}
```

The handoffs between places are links: the Arcade's end screen opens `/calrunia/arrive` (passport in the URL fragment `#p=<base64url>`, `schema/passport.schema.json`); the arrival's way on opens `/between/walk`; the Hollow's end card opens `SECT_HREF`. The want rides in the passport and is read at the sect by `readBack(want)` in `public/sect/heaven/trainee-words.js`.

## Ontology

- `design_intent`: Diplomat. One link takes a stranger from Tam's field to a team of three at the heart stone, in under 25 minutes, with no dead end.
- `intrinsic_pleasure`: Shaman. Carrying the sack, the spirit and the bucket from one place to the next, and being seen in your own words at the end.
- `ontology_objects`: Architect. Passport (charge, stance, line, want), Spirit, Vibeulon, Allyship Deck hand, Want, Rank (Initiate), Elder, Chore (bucket), HeartStone, Team, and the places sprout, root, between, vessel and heaven-sect.
- `mechanical_claims`: Architect. waymark-walk, card-turn and altitude-climb carry the player through every stop; each stop writes one card the next reads; nothing is scored or fought.
- `aqal_attention`: Shaman. I: the charge, the want and the four-sensation scan. We: Tam, Yun, the warden, the Elders and the team. It: the cultivation character, the bucket, the cards. Its: the passport, the link handoffs and the timing.
- `agency_and_consent`: Diplomat. The player types the charge, the line and the want; every card can be put down; the path has no model in it.
- `evidence_and_unknowns`: Sage. One phone play of the Arcade (2026-10-16, 3 of 6 card matches); the route was timed on paper at about 19.5 of 25 minutes and never on a stranger; the Hollow and the sect have no measured floor in `council/look/floors.json`.
- `provenance_effects`: Regent. Every kept card names its source: the vibeulon names Yun, the spirit names the charge, the rank names the want it read back.
- `risks_and_tests`: Challenger. A dead link between places; the want missing in a new tab; the timing.
- `implementation_translation`: Architect. sprout `prototype/ch1-arcade.html`; bars-engine `/calrunia/arrive`, `public/between/walk-hollow.js`, `public/sect/heaven.html` and `trainee.js`; the registry line in `calrunia/world.yaml`.
- `decision_or_open_authority`: Regent. Wendell has ruled the ending, the figure, the words, the battles, the sect order and the merge order. This spec asks him nothing new; the `heaven-sect` id is the council's and stands unless he flips it.

## Reserved items

None. The Kickstarter video (step 6 of the callsheet) stays outward-facing and waits on his go; this spec does not start it.

## How we will know it failed

- **The cheap test, run before building:** the private-window click test of each handoff (Arcade to arrive, arrive to Hollow, Hollow to sect) with the headless iPhone 13 profile in `/mnt/project-files/chapter1-demo/route-play.mjs`, then three cold timed runs. Each handoff must land on a page with one next step.
- **The result that stops the work:** a median over 25 minutes on a stranger-like cold run, or any run that stalls with no next step. Then the route is cut shorter before the sect is dressed further.

## Definition of done

- [ ] `scripts/local/check.sh --build` is green on the bars-engine branch.
- [ ] `python3 council/tools/contract_check.py .specify/specs/chapter1-demo --through spec` exits 0.
- [ ] The three handoff click tests pass and the timing median is written in the report.
- [ ] The council pull request for the `heaven-sect` line in `calrunia/world.yaml` is merged.
- [ ] Wendell's look at the whole route (the next step below) is answered; only he can confirm the feel.

## Next look-ready step

Run FR-007 and the click tests, take the phone-width pictures of stops 5 to 9 (`AS=test-admin OUT=/mnt/project-files/looks/chapter1-route scripts/local/dev.sh shot ...`), and post one look row "Pictures of the whole demo route" through `board/post_rows.py`, each option with a `then`.

## Signed

- intake: shaman, diplomat (2026-12-01)
- spec: architect, regent (2026-12-01)
