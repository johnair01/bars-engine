# A Go stone, placed by hand

## First person: the player's own hands

Wendell, 2026-12-25: "This can also be first person so you can see your own hands but we don't need to render the players character aside from their hands". Open `/go/stone-lab.html?view=eyes&at=E5` (`&crowd` fills the four points beside it).

`first-hand.js` draws the hands and a plain sleeve; the body is loaded for its arm and hidden. The hold is the Go player's: the stone between the middle fingertip (on top) and the back of the index fingertip (underneath). `clamp-bake.js` found it as three keys: held, half tipped, and flat with the index drawn out. The far edge touches the board first, the stone tips down, the index slides out. Played backwards, it takes a stone from the bowl.

Why not the pinch below: from the player's eyes the back of the pinching hand hides the stone and the point, and a pinch needs room on both sides.

Measured 2026-12-25 on Sect Woman B's hands at 1.68 m, 10 frames a second, all 81 points, empty board:

- Lands on the named point 81 of 81. Held in every carrying frame (`clampHold`): both fingertips 0.16 mm into the stone, deepest skin 0.29 mm over the whole turn.
- Nearest other things: stones 4.9 mm, board 7.7 mm, bowl 8.6 mm, the other hand 34 mm. Wrist bend up to 38 degrees.
- Every other point filled, 20 frames a second round the landing: the worst of the 81 has a fingertip 0.83 mm into a neighbour, inside the 1 mm skin rule. The pinch went 2.7 mm into a single neighbour.

Not yet: a phone, other people's hands, the sleeve against the bowl or the board, white's side, a floor board with the player cross-legged.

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
