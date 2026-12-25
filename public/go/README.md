# A Go stone, placed by hand

A seated person takes one stone from the bowl and sets it on a named point. Wendell, 2026-12-25: "We can use handcraft for creating the go hand moves". Ticket `cmy292qz40rjm9o99bkwqzyu8`; one body so far, Sect Woman B.

Open `/go/stone-lab.html?at=E5` (any point A1 to J9, no I; `&cam=seat|hand|side|front|over`; `&t=2.1` holds a moment).

| File | What |
| --- | --- |
| `stone.js` | sizes of the stone, board and bowl, the stone's exact surface, and the point names |
| `stone-black.glb`, `stone-white.glb`, `bowl.glb`, `board-9x9.glb` | the models, written by `node scripts/handcraft/go-props.mjs` from `stone.js` |
| `contact.js` | how a hand touches a thing, read on the skin's surface; `stoneHold` is the rule for "held" |
| `stone-bake.js` | the search that found the hold, starting on handcraft's Token at "Take token" |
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
