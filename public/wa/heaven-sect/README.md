# Heaven Sect 2D maps (WorkAdventure)

Two design-language files drive every map here:

- `sect-base.json` is shared by all sect maps: tiles, wall colours, named pieces, plaque style, the walk rules and
  the room grammar (what an assembly hall, an Elder's circle, the dojo, the tea library, the altar and a court hold).
- `levels/<map>.json` is one level: its rooms (kind, box, doors, seats), its paved walks and its labelled exits to
  other maps. A level may override any base piece. Changing a level file redraws only that level.

`python3 gen_sect.py --level levels/heaven-sect-court.json [--seed N]` writes `<map>.tmj`, `tiles/` (including the
plaque sheet) and `<map>-render.png`. It refuses to write a map whose rooms are under the meeting-room minimum, whose
doors or walks are under the rule widths, whose seat count differs from the level, or where any seat, door or exit
cannot be reached from the start.

Rooms are meeting zones (`jitsiRoom`, `focusable`). Exits are `exitUrl` areas: the Lantern Walk exists; the Forest
Edge and the Inner Island maps are not built yet.

## The Elders and the lantern rail

No line a player reads lists the six Elders or uses any other word for them. The Steward hands a new player one lantern
from the Elder of the north-west hall (`elder-shaman`'s room); walking into that hall opens her sheet and gives the
first chore (`elder_meet` in `guide.ink`). The player's state is two `WA.player.state` keys, `elders_met` (hall ids)
and `elder_waiting` (`{hall, line}`). The level file's `rail` block draws six lanterns by the gate (`rail-<id>-dark` and
`rail-<id>-lit` layers, one `Rail <id>` area each); `heaven-sect-court.js` (its Gate Steward section) lights the ones that wait or have been met and shows a
line on standing at one. Only the first Elder's order and chore are held by the record (council `sect-elders-meet-1`);
the five dark lanterns' "lights when" lines are drafts, and nothing lights them yet. The map's hall labels still carry
role names (`Shaman Elder` ...), a second change.

## The Gate Steward (ink dialogue)

A guide stands in the Gate Court for new players. `guide.ink` holds her lines (all Claude drafts, Wendell's to edit):
a greeting, "Where am I?", "Show me the halls", "Who are the Elders?" and one knot per hall in the level file. The
generator checks that every room has a `hall_<id>` knot carrying a `# path: <id>` tag, then runs `compile_ink.mjs`,
which compiles the ink with inkjs 2.4.0 (MIT, a devDependency) to `guide.json` and copies the `ink.js` runtime beside
it. It also writes `guide-halls.json` (each hall's path layer and the pixel square its door opens on) and one hidden
tile layer per hall, `path-<id>`, a line of lanterns from the Steward to that door.

Standing in the Steward's area and pressing space opens `guide.html` beside the map. Picking a hall shows its
`path-<id>` layer and, if the box's WorkAdventure has `WA.player.moveTo`, walks the player there. `guide_visits` and
`guide_last_hall` are saved with `WA.player.state`, so a returning player is greeted by name of the last hall. Her
figure is the `pyrakanth/still-point` Woka frame drawn as a tile. `python3 gen_sect.py --lit <hall id>` draws one
path into the render for a picture.

Art: Ninja Adventure Asset Pack by Pixel-boy and AAA, CC0 (`../calrunian-dojo/src16/LICENSE-CC0.txt`).

## The Oddboro office (first room: the Mote Well)

`levels/oddboro-mote-well.json` is the agent office's first level, on the same base (new room kind `mote_well`, new
pieces `mote` and `mote_well`). 40x30 tiles, a 16x15 room (interior 14x13, 30% over the 10x9 office minimum), a 3-wide
door and hall, six seats round the well, the ladder plate on the north wall, the Cloister Round as a named exit that is
not built. A level with a `walk` also writes `<map>-walk.gif`: a visitor walks in and spirits rise over the well.
The `motes` sheet is drawn by `gen_sect.py`, not taken from the pack. The well rim is a placeholder statue until the
WizardGenie tiles land (`/mnt/project-files/calrunian-dojo/round-3/`).

### The Cloister Round (second room)

`levels/oddboro-cloister.json`: new room kind `cloister` (a planted garden at the centre, a covered round about it, four
seats on the outer edge, the round's plate on the north wall). Interior 13x12, so a 15x14 box, at the scale Wendell
answered on odb-mote-well-look-3. The west exit goes back to the Mote Well; the Staff Hall exit is named, not built.
Its `walk` block has a `daemon` loop: one daemon (the walker redrawn in water-teal, with a glow under it) walks the
round once in `oddboro-cloister-walk.gif`. The walk code now works with or without a well.

### The whole office on one map (the Staff Hall, and the three rooms joined)

`levels/oddboro-office.json` puts the Mote Well, the Cloister Round and the Staff Hall on one 58x30 map along one 4-wide
hall, west to east in the order a worker climbs. Each room keeps the box and plan Wendell answered on (Mote Well
16x15, Cloister 15x14, Staff Hall 15x14 with a 13x12 inside). New room kind `staff_hall`: six named desks in two rows of
three, each person standing behind a desk, an empty desk with its chair pushed back, name plates drawn through the plaque
system, a 3-row aisle. New pieces `desk` (drawn by `gen_sect.py`, added by a level with `"sheets": {"desks": "@desks"}`
so the other maps' output does not change) and `chair`. The generator now checks that each person has
`rules.clear_round_npc` (2) squares clear round them and that every desk can be reached from the hall. The walk GIF can
start the daemon when the visitor reaches a named square (`daemon.starts_when_visitor_at`).
The standalone Staff Hall sketch (`/mnt/project-files/oddboro-office/staff-hall-1/gen_staffhall.py`) is replaced by this.
