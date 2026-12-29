# A Go stone, placed by hand

## First person: the player's own hands

Wendell, 2026-12-25: "This can also be first person so you can see your own hands but we don't need to render the players character aside from their hands". Open `/go/stone-lab.html?view=eyes&at=E5` (`&crowd` fills the four points beside it).

`first-hand.js` draws the hands and a plain sleeve; the body is loaded for its arm and hidden.

### The reference

Wendell, 2026-12-25, on the first film: "the movement looks quite unnatural we need to tune this against reference photos of people playing chess and go". The photos are linked, not copied here:

- A professional Go player's hands, by Pakutaso: [reaching into the bowl](https://www.pakutaso.com/en/20250133031post-53689.html), [carrying the stone](https://www.pakutaso.com/en/20250123029post-53602.html), [just before placing, the stone sliding over the fingernail](https://www.pakutaso.com/en/20250112031post-53682.html), [the stone just placed](https://www.pakutaso.com/en/20250120031post-53684.html).
- The Nihon Ki-in's page on [how to play a stone](https://archive.nihonkiin.or.jp/lesson/knowledge-e/uchikata-e.htm): take it with the thumb and index or middle finger, pass it to between the index and middle fingers, middle on top, fingertips stretched out straight.

Reference only: no photo is in this repo. Read 2026-12-25: [Pakutaso's terms](https://www.pakutaso.com/userpolicy.html) (in Japanese) allow free use, commercial use included, with no credit needed except for redistribution and book covers. They forbid selling a photo nearly as it is. No reuse terms were found on the Nihon Ki-in page, so treat it as read-only.

Still open: his note names chess too, and no chess photo has been studied. Unsplash and Uppbeat refused automated access, and a search of Pakutaso found no chess hands. A chess piece is lifted by its head, so its grip would be a different one; the reach and the way the hand leaves could still be compared.

What the photos changed: the fingers are long and nearly straight, in line with a low hand; the free fingers ride along loose; the stone is carried 29 degrees from level (it was 52); the index comes to rest just behind the placed stone; and the stone leaves the bowl in a pinch from a hanging hand and changes hold on the way over.

### How it is made

| Part | Table in `first-hand.js` | Found by |
| --- | --- | --- |
| the pinch at the bowl | `PINCH` | `bakeStone` in `stone-bake.js` (seed 424, pitch 34 to 42, roll -14 to 20, lift -15 to 12, over -0.003) |
| the change of hold in the air | `SWAP` | `bakeSwap` in `clamp-bake.js`: where the stone lies, and how far the fingers swing out of its way |
| the two-finger hold, half tipped, and down | `CLAMP` | `bakeClamp` in `clamp-bake.js` (seed 21) |

The hand turns to fit between the stones already down (`crowd` in `first-hand.js`).

### Measured 2026-12-25, Sect Woman B's hands at 1.68 m, 10 frames a second, all 81 points, empty board

- Lands on the named point 81 of 81, held in every carrying frame, first as a pinch (`stoneHold`), then as the clamp (`clampHold`).
- During the change of hold the stone never leaves the skin; the deepest skin in it is 1.05 mm, a hair over the 1 mm rule, for one frame.
- Nearest other things: stones 1.2 mm (in the bowl), board 2.7 mm, bowl 3.4 mm, the other hand 31 mm. Wrist bend up to 66 degrees, at the bowl (before the change below).
- Every other point filled, 20 frames a second round the landing: clear at all 81, nearest 0.1 mm.

These numbers show contact and position. Whether it looks natural is judged by eye.

### The wrist at the bowl

Wendell, 2026-12-25: "Wrist bends down unnaturally before picking up the stones". The hand hung 33 degrees down off a forearm climbing 33. `TIP` in `first-hand.js` now tips the pinch and the stone 25 degrees up together, and the elbow may swing out. Measured on all 81 points at 10 frames a second: worst bend before the pickup 36 degrees (was 66), 48 just after the lift (was 64), 61 over the whole turn (was 66), 81 of 81 landed and held, nearest stone 0.32 mm (was 1.17), deepest skin 1.05 mm. At 30 degrees the bend was 32 but a finger went 0.8 mm into a stone. The crowded-board measure was not run again. The numbers above and in the list are from before this change where they differ.

Not yet: at the bowl the sleeve hides part of the hand from the player's eyes. Not checked: a phone, other people's hands, the sleeve against the bowl or board, white's side, a floor board with the player cross-legged.

## Third person: a seated body

A seated person takes one stone from the bowl and sets it on a named point. Wendell, 2026-12-25: "We can use handcraft for creating the go hand moves". Ticket `cmy292qz40rjm9o99bkwqzyu8`; one body so far, Sect Woman B.

Open `/go/stone-lab.html?at=E5` (any point A1 to J9, no I; `&cam=seat|hand|side|front|over`; `&t=2.1` holds a moment).

| File | What |
| --- | --- |
| `stone.js` | sizes of the stone, board and bowl, the stone's exact surface, and the point names |
| `stone-black.glb`, `stone-white.glb`, `bowl.glb`, `board-9x9.glb` | the models, written by `node scripts/handcraft/go-props.mjs` from `stone.js` |
| `contact.js` | how a hand touches a thing, read on the skin's surface; `stoneHold` is the rule for "held" |
| `first-hand.js`, `clamp-bake.js` | the first-person turn, and the search that found its hold |
| `stone-bake.js` | the pinch: the search that found the hold, starting on handcraft's Token at "Take token" |
| `stone-hand.js` | the runtime: the baked hold, the arm, the timing. `seatGo(...).pose(t)` is a function of time |
| `stone-check.js` | `measureTurn`: contact, landing point and clearances for a whole turn |

## The measure came first

`grip.js` reads the skin's points. These hands have about 20 points on a fingertip, so a small stone fits between them. `contact.js` reads the surface. On this body at 1.68 m, the height the grips were baked at, `grip.js`'s own points repeat its cup, brush and sword numbers, and the surface reads those holds as seated (deepest 0.95 mm). At 1.62 m the same tables sink 2 to 3 mm in, and it says so. A contact table is good at its own height only. Handcraft's takes as authored are refused too: the thumb is 4.5 mm inside the stone in Pinch and 4 mm in Token.

## What was measured (2026-12-25, all 81 points, empty board, 10 frames a second)

- The stone lands on the named point 81 times of 81, its foot on the board.
- Held in every carrying frame: thumb and index pads 0.15 mm into the stone, on opposite sides. Deepest skin in the stone over the whole turn, 0.43 mm.
- Nearest the hand comes to other things: other stones 1.1 mm, board 0.6 mm, bowl 6.9 mm, table 20 mm, the other hand 34 mm (skin points).

## What is not right yet

- With a stone on the next point, a fingertip goes into it: up to 2.7 mm (right), 1.7 (near), 0.9 (left), 0.7 (a diagonal); the far side clears. A pinch needs room on both sides. Players clamp the stone between the index nail and the middle pad for this reason.
- The wrist bends up to 59 degrees and the forearm turns up to 86.
- The forearm ends in an open cuff at the wrist. That is the body's hand swap (`handswap.js`), seen in her sitting clip too.
- The arm against the braid and the body is not measured.

## The page you play on: `play.html`

Wendell, 2026-12-25: "Camera movement should have the player be able to inspect the board", "They can choose to pick up their
game (if they are playing with a computer) and restart whenever", "there should be a way for players to know where they are
putting their stones on the board" (his spelling corrected here; the ticket holds his exact words).

- Two places to look from. The seat shows the table and the hands. Close shows the whole board as large as the free screen allows. Tap the board, pinch, turn the wheel, or press Look closer and Sit back.
- Aim, then place. Touching the board shows a see-through stone, a line each way to the edge, the lit letter and number, and the name on the button. Nothing is placed until the button, a second tap on the same point, or Enter. A point the rules refuse says why.
- One game is kept with each opponent on this device after every turn (`localStorage`, keys `go-9x9-game:<who>`). Choosing them again carries it on. New game asks first.
- The count takes dead stones off first (`src/lib/go/alive.ts`): the final board is played out 240 times with random turns, and a chain that mostly ends as the other color's is dead. The end screen shows them faded. Wendell, 2026-12-26: "Sect brother shouldn't have won its game. It didn't have any alive stones".
- The rules and White's moves are `src/lib/go`, bundled into `rules.js` by `npm run go:rules`; a test fails when the two differ.
- The panel, card and buttons are `/ui/bible.css`, and each file cites the UI Bible rule it follows.

Driven in a browser on 2026-12-25 at 390x844, 390x664 (touch), 844x390, 900x700 (reduced motion) and 1280x800: aiming, placing,
refusals, captures, the score after two passes, keyboard, pinch, coming back and restarting. Points are 36 by 39 px apart at 390 wide,
under the 44 px target, so a finger aims first and the button commits. Not tried on a real phone.

## The opponent: `opponent.js` and `room.js`

Wendell, 2026-12-25: "we should start with a minigame where you can pick your opponent from a list of NPCs sitting in front of a board
cross legged beckoning the player closer".

- `room.js` is the row: a mat floor, a low table and cushion each, and `CAST`, the list. Adding a person takes a body in the people library and a handcraft bank.
- `opponent.js` seats them. No library clip sits cross-legged, so the legs are solved from each body's own leg lengths. The trunk is the library's idle, so it breathes.
- The beckon is the whole hand, palm up and fingers together. The elbow stays put, the forearm draws in, the wrist follows and the fingers fold last: two or three quick pulls at each person's own pace (`manner` in `CAST`), with a small nod and lean, then the hand goes back to the knee (`CALL`). One crooked finger is rude in many places where Go is played.
- Elbows swing out from the body, never in. The trunk's outline is read from the skin, and each elbow swings as far as it needs to stay outside it. The swing is found once for each beat of a turn and eased between beats. The upper arm rolls at the shoulder so the elbow folds the right way.
- They take white from their own bowl and set it on the point. The lean is the least that lets the arm reach, found once for each place.
- Test page: `opponent-lab.html?who=sect-man-a&set=1`.

Measured on all 81 points for each of the three, at the moment the stone is set (skin points, one pose for each point):

| | reach left over | skin into the stone | hand over the board | wrist bend, at most |
| --- | --- | --- | --- | --- |
| sect-woman-c | 0 mm short | 2.4 mm | 0.6 mm into it | 47 degrees |
| vsix-joiner | 0 mm short | 0.3 mm | 7.8 mm | 38 degrees |
| sect-man-a | 0 mm short | 3.4 mm | 4.8 mm | 41 degrees |

This is a plain pinch, not the player's measured two-finger hold. It is not checked against stones already down. Trouser cloth dips up to
2 cm under the floor on two of them. All three play at the same strength.

### The arms, second pass

Wendell, 2026-12-25, on the first film: "The arms on the models are unnatural the wave is off and the arms are colliding with their torsos".
The cause was a sign: the turn meant to swing the elbow out swung it in, against the chest. Deepest arm skin inside the trunk (a trunk
outline in 4 cm slices, so good to about a centimetre), over a whole beckon, over all 81 points mid-carry and as the stone is set, and over the whole turn at E5, A1 and J9:

| | beckon | placing a stone |
| --- | --- | --- |
| sect-woman-c | 3 mm | 21 mm, in passing on the way to J9 |
| vsix-joiner | 0 mm | 0 mm |
| sect-man-a | 0 mm | 69 mm, his bunched sleeve at the armpit, J9 |

Before, the Joiner's forearm went 156 mm in while beckoning. The hand and sleeve stay out of the table and board through a beckon and those three turns, but for 3 mm of the Sect Sister's cuff at E5. The
forearm now turns 76 degrees at most while placing (it was 147), and the elbow tops out at
about 3 m/s at the points timed (it jumped at up to 18 in an earlier pass).

Photos looked at, linked and not copied: [a beckoning hand](https://commons.wikimedia.org/wiki/File:Beckoning_hand_(6884592914).jpg) (fingers together, lightly curled) and
[an arm held palm up](https://www.pakutaso.com/en/20250807232post-33511.html) (elbow just off the ribs, forearm out and up). No film of a real beckon was studied, so the timing is judged by eye.

## The place around the row (`places.js`)

The row sits in the Commons square, looking north to the two arches with the World and Factory houses either side. The place is built from the live
composition (`/live/commons-shared-foundation-001/composition.json`) through the Commons' own asset layer, at its pinned revisions. Nothing is copied, so
the game's Commons changes when the Commons does. `PLACES` lists the places; `?place=<key>` picks one, and `commons-door` is the default. A village, homestead
or sect is a new entry with its live folder, the point the middle table stands on, and which way to face.

- The plain matted room shows first, and stays if the place cannot be read. The game never waits for the place.
- Left out: what is inside the houses, what stands behind the player or between them and the row (two planters), and the residents (the Joiner lives there and may be your opponent).
- Pieces that share a material are joined: 627 meshes became 32, 94 thousand triangles. Ground shadows are one drawn texture; the sun's own stay sharp for the table.
- Download: the shared registry is 1.6 MB (212 KB zipped) and the pieces are 147 KB before zipping.

### Three other ways to be there, and a light that follows the game

Wendell, 2026-12-25, on go-commons-look-1: "Show me other ways: From apathy to triumph; A place I am inside."

- `?place=commons-house` is inside the Commons house, `?place=commons-door` is the same room facing its open door, and `?place=commons-circle` is the square at dusk with four residents standing round the row. Wendell, 2026-12-25: "Go with inside the house by the open door", so `commons-door` is the setting and the others stay in the list.
- `quiet` is the light on arrival and `lit` is the light when the player wins. It warms with each turn, up to three quarters. A loss settles at a dim glow.
- `eye` and `sit` are where the player looks from in that place.

### The wave, corrected

Wendell, 2026-12-25: "The joiners hand looks weird here". The hand was turned in the room's directions while the forearm swung, so the wrist folded to 51 degrees on the way. Now the forearm leads: the hand's lean and roll are blended on the arm itself. Going up and coming down the wrist bends 23 degrees at most; the call itself still curls to 31.

## Meeting someone: `ground.html`

Wendell, 2026-12-26, on go-ground-look-1: "What I'm imagining is not unlike a pokemon battle screen. These people will ask the NPCs to play go the screen will cut to black and open on a separate screen at the end of the game they return to where they met the NPC. Right now it seems like the room will be crowded with NPCs sitting a go boards in the room". And in chat: "I don't have a link to being able to walk around them".

- You walk about the Commons house and its courtyard in first person: the stick or the arrow keys walk, a drag looks. Nobody sits at a board. Three people stand about (`SPOTS` in `ground.js`) and turn to you as you come near.
- Ask the one in front of you to play: a nod, a cut to black, and `play.html?met=<key>` opens over the room in a frame with only that opponent. The room keeps your place underneath, so leaving or finishing puts you back where you stood.
- The two pages talk by `postMessage`: `ready` lifts the black, `leave` carries the result, or the unfinished game, which comes back in the address after `#` when you ask again.
- `play.html` on its own goes to the room. `play.html?row` still opens the earlier row of tables.
- Walls, furniture and people stop you. The floor is a 10 cm grid read from the place itself (`close`), so another entry in `PLACES` needs no hand-made map. `loadPlace(key, { whole: true })` also draws what the seated game leaves out behind the player.

## Asking someone in the real Commons: `commons.html`

Wendell, 2026-12-25 and 26: "Play Go with any NPC", "at the end of the game they return to where they met the NPC".

- `commons.js` boots the Commons' own kernel and composition from `/live/commons-shared-foundation-001/`, unchanged. `ask.js` adds one button to its talk sheet; a story quest on the same kernel imports `mountGo` from it (the page needs `#game` and `#black`, as in `commons.html`).
- All six residents play. `VILLAGE` in `room.js` holds their names and pace; each has a bank of finger motions in `../handcraft/banks`. `play.html?met=<key>` opens with only that person.
- `duel.js` is the cut to black and the way back, shared with `ground.html`. The world stops drawing while the game is open. The talk is still open when you return, on the same spot, and they say how it went.
- An unfinished game waits with each person until the page closes.

Driven on 2026-12-26 at 390x780 with the Road traveler: walked to them, talked, asked, one stone each, left, continued at move 2,
finished, returned to the same spot, walked on. The other five were each asked for one stone on the game page. No real phone yet.

The Tea keeper's right sleeve is joined to the skirt in the model file, so thin dark slivers show between them on a reach.
Cutting stretched triangles at load was tried twice and tore the clothes; it needs the model repaired.
