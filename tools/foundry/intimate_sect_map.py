#!/usr/bin/env python3
"""Intimate Sect courtyards: the dimensioned map (the fresh-agent test of the Calrunian Environment Art Bible v1.0).

Writes public/foundry/intimate-sect/map.json. The greybox, the walker and the checks all read that one file (Map Before
Scene). A change to the place is a change here, with a new version number, and every view is made again from it.

This agent read only BIBLE_v1_0.md and the Bible's art sheets (source/lib). The pattern is tools/foundry/bare_mountain_map.py;
nothing here edits Bare Mountain.

Units are metres. x runs east, z runs south, y is up. The origin is the centre of the practice court on the ground.
Every number carries its basis:
  bible        - stated in Bible v1.0 (the measured figure table, the level rule, the stair-free rule, his three rulings)
  controller   - read from the movement code the Bible's table cites
  interpreted  - this agent's reading of 1E.1D, 1E.2C and the pattern library (1C.3) where the Bible leaves room

Step 1, intention and play (Diplomat leads, 1E.1D "social richness"): a small walled sect where a player can arrive, watch
sparring from a tea table, join it, decline it, withdraw to a shrine, make something at a study table, climb to a
pavilion with friends, and come back. The Bible's six social verbs (approach, watch, join, decline, withdraw, return)
each have a named place below (ZONES, 'affordances').
"""
import json, math, pathlib

OUT = pathlib.Path(__file__).resolve().parents[2] / 'public/foundry/intimate-sect/map.json'

RISER = 6.0 / 35          # bible: 0.1714 m
TREAD = 0.28              # bible: his ruling efx-bible-v1-tread-q-2
RAMP = 8.0                # bible: 1:8 on the stair-free route
P = 1.0                   # bible: a drop guard of 1 m where no view from below needs the edge open
KERB = 2 * RISER          # bible: a terrace edge seen from below is a two-riser kerb with stone posts (his ruling, parapet-q-2)
WALL_T = 0.4              # interpreted: courtyard wall thickness
ARCADE = 3.2              # interpreted: courtyard wall height, under the 1E.1D arcade springing
SEAT_WALL = 0.9           # interpreted: a wall a watcher sits on and sees over (eye 1.55 m)
OPEN = 3.2                # interpreted: an opening between courts, over the Bible's 2.7 m narrowest lane
GUARD = 1.2               # Bible v1.1: an unseen fall guard over a kerb, to 1.2 m over the terrace (jump apex 0.74 m + the walker's 0.3 m foot margin, rounded up)

METRICS = {
    'figure_height_m': {'value': 1.70, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'capsule_radius_m': {'value': 0.35, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'step_up_m': {'value': 0.36, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'step_down_m': {'value': 0.35, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'jump_apex_m': {'value': 0.74, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'walk_mps': {'value': 1.3, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'run_mps': {'value': 3.4, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'stair_mps': {'value': 0.55, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'riser_m': {'value': round(RISER, 4), 'basis': 'bible', 'source': 'Bible v1.0: 6 m in 35 risers'},
    'tread_m': {'value': TREAD, 'basis': 'bible', 'source': 'his ruling efx-bible-v1-tread-q-2'},
    'min_clear_width_m': {'value': 2.7, 'basis': 'bible', 'source': 'Bible v1.0 narrowest lane'},
    'accessible_ramp_grade': {'value': '1:8', 'basis': 'bible', 'source': 'Bible v1.0 stair-free rule'},
    'parapet_height_m': {'value': P, 'basis': 'bible', 'source': 'his ruling parapet-q-2: 1 m only where no view from below needs the edge open'},
    'kerb_height_m': {'value': round(KERB, 4), 'basis': 'bible', 'source': 'his ruling parapet-q-2: two risers with stone posts'},
    'eye_height_m': {'value': 1.55, 'basis': 'bible', 'source': 'Bible v1.0 measured figure'},
    'camera_near_clear_m': {'value': 2.0, 'basis': 'bible', 'source': 'Bible v1.0 camera stop rule 4'},
    'opening_m': {'value': OPEN, 'basis': 'interpreted', 'source': 'two figures pass in a doorway; over the 2.7 m lane'},
    'wall_height_m': {'value': ARCADE, 'basis': 'interpreted', 'source': '1E.1D arcade walls, read at about two figure heights'},
    'seat_wall_m': {'value': SEAT_WALL, 'basis': 'interpreted', 'source': '1E.1D tea table edge: a watcher sees the sparring over it'},
}
L1 = round(5 * RISER, 4)    # the shrine: 5 risers, 0.857 m
L3 = round(18 * RISER, 4)   # the pavilion terrace: 18 risers, 3.086 m (the same count as Bare Mountain's north terrace)
LEVELS = [
    {'id': 'L0', 'y': 0.0, 'basis': 'interpreted', 'note': 'courts: forecourt, gate court, tea, practice, study'},
    {'id': 'L1', 'y': L1, 'basis': 'interpreted', 'note': 'the shrine nook, five risers up as 1E.1D raises its alcove shrine on a short stair'},
    {'id': 'L3', 'y': L3, 'basis': 'interpreted', 'note': 'the pavilion terrace, 18 risers, as 1E.1D sets its pavilion on an arcade over the practice floor'},
]

solids, anchors = [], []

def slab(id, x0, z0, x1, z1, top, role, base=0.0, **k):
    solids.append({'id': id, 'kind': 'slab', 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'y0': base, 'top': round(top, 4), 'role': role, **k})

def disc(id, x, z, r, top, role, **k):
    solids.append({'id': id, 'kind': 'disc', 'x': x, 'z': z, 'r': r, 'y0': 0.0, 'top': round(top, 4), 'role': role, **k})

def ramp(id, x0, z0, x1, z1, axis, ya, yb, role='ramp', **k):
    solids.append({'id': id, 'kind': 'ramp', 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'axis': axis, 'ya': round(ya, 4), 'yb': round(yb, 4), 'y0': 0.0, 'role': role, **k})

def blocker(id, x0, z0, x1, z1, y0, y1, role, **k):
    solids.append({'id': id, 'kind': 'blocker', 'x0': round(x0, 4), 'z0': round(z0, 4), 'x1': round(x1, 4), 'z1': round(z1, 4), 'y0': y0, 'y1': round(y1, 4), 'role': role, **k})

def stair(id, across, start, axis, y0, n):
    """One flight of n treads (Bible: whole risers). across: (a0, a1) on the level axis; start: the first riser; returns the far end."""
    sgn = 1 if axis[0] == '+' else -1
    pos, y = start, y0
    for i in range(n):
        y += RISER
        lo, hi = sorted((pos, pos + sgn * TREAD))
        r = {'x0': lo, 'x1': hi, 'z0': across[0], 'z1': across[1]} if axis[1] == 'x' else {'x0': across[0], 'x1': across[1], 'z0': lo, 'z1': hi}
        solids.append({'id': f'{id}-t{i:02d}', 'kind': 'slab', **{q: round(v, 4) for q, v in r.items()}, 'y0': 0.0, 'top': round(y, 4), 'role': 'stair', 'stair': id})
        pos += sgn * TREAD
    return round(pos, 4)

# map 1.1.0: ramp rails step with the ramp (map 1.0.0 ran one 4.1 m rail its whole length, which hid the ramp from CAM-08)
def ramp_rail(id, x0, x1, za, zb, ya, yb, n):
    """A rail beside a ramp climbing from za (ya) to zb (yb), in n steps, each 1 m over the ramp's highest point beside it."""
    for i in range(n):
        a, b = za + (zb - za) * i / n, za + (zb - za) * (i + 1) / n
        blocker(f'{id}{i}', x0, min(a, b), x1, max(a, b), 0.0, ya + (yb - ya) * (i + 1) / n + P, 'parapet')

def wall(id, x0, z0, x1, z1, top, gaps=(), axis=None, role='wall'):
    """A wall along one axis, with openings (a0, a1) cut in it."""
    axis = axis or ('x' if x1 - x0 > z1 - z0 else 'z')
    a0, a1 = (x0, x1) if axis == 'x' else (z0, z1)
    cuts = sorted(gaps); spans, s = [], a0
    for g0, g1 in cuts: spans.append((s, g0)); s = g1
    spans.append((s, a1))
    for i, (p, q) in enumerate(s for s in spans if s[1] - s[0] > 0.05):
        if axis == 'x': blocker(f'{id}-{i}', p, z0, q, z1, 0.0, top, role)
        else: blocker(f'{id}-{i}', x0, p, x1, q, 0.0, top, role)

# ---- step 2, the spatial graph, and step 3, the dimensioned map ------------------------------------------------------
# Three columns (west x -24..-8, middle -8..8, east 8..24) and four rows (north z -26..-14, middle -14..6, south 6..18,
# forecourt 18..26). Hub topology (1C.4): the practice court is the hub every court opens onto; a loop runs round it.
BOUNDS = {'x0': -24, 'z0': -26, 'x1': 24, 'z1': 26}   # 48 m by 52 m: "small" read as about half Bare Mountain's side (interpreted)
slab('ground', -24, -26, 24, 26, 0.0, 'floor')

# the shrine nook (L1, west, north): a refuge (Nook), raised five risers, reached by a stair and a 1:8 ramp
SH = (-23.6, -25.6, -8.2, -12.0)
slab('T-shrine', SH[0], SH[1], SH[2], SH[3], L1, 'terrace', level='L1')
# the pavilion terrace (L3, middle and east, north): a vista and gathering place over the practice court
PV = (-7.8, -25.6, 23.6, -14.0)
slab('T-pavilion', PV[0], PV[1], PV[2], PV[3], L3, 'terrace', level='L3')

# the practice court's floor: a disc one riser up so its edge reads (Arena, Circle)
disc('practice', 0, -1.5, 5.5, RISER, 'arena_floor')

# ---- stairs and ramps (connector zones) ------------------------------------------------------------------------------
# S1: practice court up to the pavilion, climbing north, 18 risers in one flight, 4 m wide
S1X = (-2.0, 2.0)
S1Z0 = round(-14.0 + 18 * TREAD, 4)       # first riser at z -8.96
end = stair('S1', S1X, S1Z0, '-z', 0.0, 18)
assert abs(end - (-14.0)) < 1e-6, end
# R2: the pavilion's stair-free route, along the study court's east wall, climbing north 24.69 m at 1:8, then a landing
RW = 2.7
R2X = (23.6 - RW, 23.6)
R2Z1 = 14.0
R2Z0 = round(R2Z1 - L3 * RAMP, 4)        # -10.69
ramp('R2', R2X[0], R2Z0, R2X[1], R2Z1, '-z', 0.0, L3)
slab('L2', R2X[0], -14.0, R2X[1], R2Z0, L3, 'landing', ramp_route=True)
# S2: the shrine stair, 5 risers climbing north from the tea court's north end
S2X = (-20.0, -16.0)
end = stair('S2', S2X, round(SH[3] + 5 * TREAD, 4), '-z', 0.0, 5)
assert abs(end - SH[3]) < 1e-6, end
# R1: the shrine's stair-free route, 6.86 m at 1:8, climbing north
R1X = (-12.6, -12.6 + RW)
R1Z0 = SH[3]
R1Z1 = round(SH[3] + L1 * RAMP, 4)      # -5.14
ramp('R1', R1X[0], R1Z0, R1X[1], R1Z1, '-z', 0.0, L1)

# ---- walls: the perimeter, the courts, the gate ---------------------------------------------------------------------
TOP = 5.0
blocker('W-west', -24, -26, -23.6, 26, 0.0, TOP, 'wall')
blocker('W-east', 23.6, -26, 24, 26, 0.0, TOP, 'wall')
blocker('W-north', -24, -26, 24, -25.6, 0.0, L3 + 2.4, 'wall')
# the moon gate wall: the forecourt (approach) meets the gate court through one opening (Threshold)
wall('W-gate', -23.6, 17.8, 23.6, 18.2, ARCADE, gaps=[(-OPEN / 2, OPEN / 2)])
blocker('gate-post-w', -OPEN / 2 - 0.8, 17.6, -OPEN / 2, 18.4, 0.0, 4.4, 'gate_post')
blocker('gate-post-e', OPEN / 2, 17.6, OPEN / 2 + 0.8, 18.4, 0.0, 4.4, 'gate_post')
# gate court to tea court (west) and to study court (east): arcade walls with one opening each
wall('W-tea-gate', -8.2, 6.0, -7.8, 17.8, ARCADE, gaps=[(10.0, 10.0 + OPEN)])
wall('W-study-gate', 7.8, 6.0, 8.2, 17.8, ARCADE, gaps=[(10.0, 10.0 + OPEN)])
# gate court to practice court: a seat wall a figure sees over, with a 6 m opening on the axis
wall('W-practice-s', -7.8, 5.8, 7.8, 6.2, SEAT_WALL, gaps=[(-3.0, 3.0)], role='seat_wall')
# tea court to practice court: a seat wall with one opening (watch, join, decline)
wall('W-tea-practice', -8.2, -6.0, -7.8, 6.0, SEAT_WALL, gaps=[(-1.6, 1.6)], role='seat_wall')
# west column to the north: the shrine's side wall and the pavilion's west wall
blocker('W-shrine-e', -8.2, -25.6, -7.8, SH[3], 0.0, L3 + 1.2, 'wall')
# study court to practice court: arcade wall with one opening
wall('W-study-practice', 7.8, -14.0, 8.2, 6.0, ARCADE, gaps=[(-4.0, -4.0 + OPEN)])

# ---- edges: the pavilion's south edge is seen from below, so a kerb with posts (his ruling); the shrine's edge is a 1 m guard
def kerb(id, x0, x1, z0, z1, base):
    blocker(id, x0, z0, x1, z1, 0.0, base + KERB, 'kerb')
    # Bible v1.1 (map 1.2.0): the kerb is for the eye, the guard is for the body. A running jump cleared the bare kerb and dropped
    # 3.09 m; a walking jump landed inside it (tools/foundry/intimate_sect_kerb.mjs). Collision only: draw false, so nothing shows.
    blocker(f'{id}-guard', x0, z0, x1, z1, base + KERB, base + GUARD, 'fall_guard', draw=False)
    n = max(1, int((x1 - x0) // 2.4))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        blocker(f'{id}-post{i}', max(x0, x - 0.2), z0, min(x1, x + 0.2), z1, 0.0, base + P, 'post')
kerb('k-pav-s1', PV[0], S1X[0] - 0.3, -14.3, -14.0, L3)    # on the terrace top, just inside its edge
kerb('k-pav-s2', S1X[1] + 0.3, R2X[0] - 0.3, -14.3, -14.0, L3)
# S1's cheek walls, stepped, each 1 m over the highest tread beside it
for i in range(3):
    za, zb = S1Z0 - i * 6 * TREAD, S1Z0 - (i + 1) * 6 * TREAD
    top = (i + 1) * 6 * RISER + P
    blocker(f'p-S1-w{i}', S1X[0] - 0.3, zb, S1X[0], za, 0.0, top, 'parapet')
    blocker(f'p-S1-e{i}', S1X[1], zb, S1X[1] + 0.3, za, 0.0, top, 'parapet')
# R2's inner rail, and the landing's west rail
ramp_rail('p-R2-w', R2X[0] - 0.3, R2X[0], R2Z1, R2Z0, 0.0, L3, 6)  # map 1.1.0: stepped (see ramp_rail)
blocker('p-L2-w', R2X[0] - 0.3, -14.0, R2X[0], R2Z0, 0.0, L3 + P, 'parapet')
# the shrine's south edge: a 1 m guard except at S2 and R1 (no view from below needs it open: it is the refuge)
for i, (a, b) in enumerate(((SH[0], S2X[0]), (S2X[1], R1X[0] - 0.3), (R1X[1] + 0.3, SH[2]))):
    blocker(f'p-shrine-s{i}', a, SH[3], b, SH[3] + 0.3, 0.0, L1 + P, 'parapet')
# R1's side rails and S2's cheeks (a 0.86 m drop is over step_down)
ramp_rail('p-R1-w', R1X[0] - 0.3, R1X[0], R1Z1, R1Z0, 0.0, L1, 2)
ramp_rail('p-R1-e', R1X[1], R1X[1] + 0.3, R1Z1, R1Z0, 0.0, L1, 2)
blocker('p-S2-w', S2X[0] - 0.3, SH[3], S2X[0], SH[3] + 5 * TREAD, 0.0, L1 + P, 'parapet')
blocker('p-S2-e', S2X[1], SH[3], S2X[1] + 0.3, SH[3] + 5 * TREAD, 0.0, L1 + P, 'parapet')

# ---- functional objects (only what blocks is a solid) ----------------------------------------------------------------
TEA = [(-18.0, -1.0), (-13.0, 6.0), (-18.5, 12.5)]
for i, (x, z) in enumerate(TEA):
    blocker(f'tea-table-{i + 1}', x - 0.7, z - 0.7, x + 0.7, z + 0.7, 0.0, 0.75, 'table')
blocker('study-table', 12.0, 1.6, 18.0, 3.0, 0.0, 0.75, 'table')
blocker('study-shelf', 9.0, -13.6, 15.0, -13.0, 0.0, 2.2, 'shelf')
blocker('shrine-altar', -18.0, -25.6, -14.0, -24.4, L1, L1 + 1.2, 'altar')
blocker('pool', 3.6, 13.0, 6.8, 16.6, 0.0, 0.45, 'water', note='a pool, never ground (1E.2C)')
blocker('tree-tea', -22.4, 16.0, -21.6, 16.8, 0.0, 3.0, 'tree_trunk')
blocker('tree-shrine', -10.6, -24.4, -9.8, -23.6, L1, L1 + 3.0, 'tree_trunk')
PAV = (12.0, -20.0)  # the pavilion roof on four posts, 6 m square
for i, (dx, dz) in enumerate(((-3, -3), (3, -3), (-3, 3), (3, 3))):
    x, z = PAV[0] + dx, PAV[1] + dz
    blocker(f'pav-post-{i + 1}', x - 0.2, z - 0.2, x + 0.2, z + 0.2, L3, L3 + 3.0, 'post')

# ---- anchors ----------------------------------------------------------------------------------------------------------
def anchor(id, kind, x, z, facing, zone, r=0.6, **k):
    anchors.append({'id': id, 'kind': kind, 'x': x, 'z': z, 'facing_deg': facing, 'zone': zone, 'radius_m': r, **k})
anchor('A-spawn', 'spawn', 0, 23.5, 0, 'forecourt')
anchor('A-orient', 'orient', 0, 11.0, 0, 'gate_court', r=1.0, note='the practice court shows over the seat wall')
for i, (x, z) in enumerate(TEA):
    anchor(f'A-tea-{i + 1}', 'sit', x + 1.3, z, 270, 'tea_court', r=0.5, note='a seat at the table')
anchor('A-tea-watch', 'watch', -9.6, -3.5, 90, 'tea_court', r=0.6, note='at the seat wall, watching the sparring (decline or wait)')
anchor('A-practice', 'practice', 0, -1.5, 0, 'practice_court', r=1.2)
anchor('A-spar-a', 'partner', -1.8, -1.5, 90, 'practice_court', pair='A-spar-b')
anchor('A-spar-b', 'partner', 1.8, -1.5, 270, 'practice_court', pair='A-spar-a')
anchor('A-gate-watch', 'watch', -5.0, 7.4, 0, 'gate_court', r=0.6, note='behind the south seat wall')
for i, a in enumerate((90, 210, 330)):
    anchor(f'A-shrine-{i + 1}', 'sit', round(-16 + 2.0 * math.cos(math.radians(a)), 2), round(-19 + 2.0 * math.sin(math.radians(a)), 2), (a + 180) % 360, 'shrine', r=0.6)
anchor('A-study-1', 'make', 15.0, 0.6, 180, 'study_court', r=0.6)
anchor('A-study-2', 'make', 15.0, 4.0, 0, 'study_court', r=0.6)
anchor('A-pav-vista', 'vista', 2.6, -16.0, 180, 'pavilion', r=0.8, note='over the kerb onto the practice court')
for i, (dx, dz) in enumerate(((0, -1.5), (-1.5, 1.2), (1.5, 1.2))):
    anchor(f'A-pav-{i + 1}', 'sit', PAV[0] + dx, PAV[1] + dz, 0, 'pavilion', r=0.5)

ZONES = [
    {'id': 'forecourt', 'name': 'Forecourt', 'pattern': ['Passage'], 'level': 'L0', 'bounds': [-23.6, 18.2, 23.6, 26], 'affordances': ['approach', 'return'], 'basis': 'interpreted'},
    {'id': 'gate_court', 'name': 'Gate Court', 'pattern': ['Threshold', 'Junction'], 'level': 'L0', 'bounds': [-7.8, 6.2, 7.8, 17.8], 'affordances': ['arrive', 'choose a court', 'watch over the seat wall'], 'basis': 'interpreted'},
    {'id': 'tea_court', 'name': 'Tea Court', 'pattern': ['Circle'], 'level': 'L0', 'bounds': [-23.6, -12.0, -8.2, 17.8], 'affordances': ['sit together', 'watch', 'decline'], 'basis': 'interpreted', 'source': '1E.1D foreground tea tables'},
    {'id': 'practice_court', 'name': 'Practice Court', 'pattern': ['Arena', 'Circle'], 'level': 'L0', 'bounds': [-7.8, -14.0, 7.8, 5.8], 'affordances': ['spar', 'join', 'be watched'], 'basis': 'interpreted', 'source': '1E.1D sparring circle'},
    {'id': 'shrine', 'name': 'Shrine Nook', 'pattern': ['Nook'], 'level': 'L1', 'bounds': [SH[0], SH[1], SH[2], SH[3]], 'affordances': ['sit', 'withdraw'], 'basis': 'interpreted', 'source': '1E.1D alcove shrine on steps'},
    {'id': 'study_court', 'name': 'Study Court', 'pattern': ['Workshop'], 'level': 'L0', 'bounds': [8.2, -14.0, 23.6, 17.8], 'affordances': ['make', 'read', 'work side by side'], 'basis': 'interpreted', 'source': '1E.1D scroll room behind the arcade'},
    {'id': 'pavilion', 'name': 'Pavilion Terrace', 'pattern': ['Vista', 'Circle'], 'level': 'L3', 'bounds': [PV[0], PV[1], PV[2], PV[3]], 'affordances': ['gather', 'look out', 'watch from above'], 'basis': 'interpreted', 'source': '1E.1D pavilion on the arcade'},
    {'id': 'shrine_way', 'name': 'Shrine Way', 'pattern': ['Passage'], 'level': 'L0-L1', 'bounds': [-23.6, -12.0, -8.2, -5.1], 'affordances': ['climb by stair or ramp'], 'kind': 'connector', 'basis': 'bible'},
    {'id': 'pavilion_stair', 'name': 'Pavilion Stair', 'pattern': ['Passage'], 'level': 'L0-L3', 'bounds': [S1X[0], -14.0, S1X[1], S1Z0], 'affordances': ['climb'], 'kind': 'connector', 'basis': 'bible'},
    {'id': 'pavilion_ramp', 'name': 'Pavilion Ramp', 'pattern': ['Passage'], 'level': 'L0-L3', 'bounds': [R2X[0], -14.0, R2X[1], R2Z1], 'affordances': ['climb without stairs'], 'kind': 'connector', 'basis': 'bible'},
]
NODES = [{'id': z['id'], 'zone': z['id']} for z in ZONES if z.get('kind') != 'connector']
EDGES = [
    {'id': 'e1', 'from': 'forecourt', 'to': 'gate_court', 'kind': 'flat', 'route': 'primary', 'via': ['ground'], 'basis': 'interpreted', 'note': 'the moon gate (Threshold)'},
    {'id': 'e2', 'from': 'gate_court', 'to': 'practice_court', 'kind': 'flat', 'route': 'primary', 'basis': 'interpreted'},
    {'id': 'e3', 'from': 'gate_court', 'to': 'tea_court', 'kind': 'flat', 'route': 'loop', 'basis': 'interpreted'},
    {'id': 'e4', 'from': 'gate_court', 'to': 'study_court', 'kind': 'flat', 'route': 'loop', 'basis': 'interpreted'},
    {'id': 'e5', 'from': 'tea_court', 'to': 'practice_court', 'kind': 'flat', 'route': 'loop', 'basis': 'interpreted', 'note': 'the seat wall opening'},
    {'id': 'e6', 'from': 'study_court', 'to': 'practice_court', 'kind': 'flat', 'route': 'loop', 'basis': 'interpreted'},
    {'id': 'e7', 'from': 'tea_court', 'to': 'shrine', 'kind': 'ramp', 'via': ['R1'], 'route': 'loop', 'basis': 'bible', 'note': 'stair-free rule'},
    {'id': 'e8', 'from': 'tea_court', 'to': 'shrine', 'kind': 'stair', 'via': ['S2'], 'route': 'secondary', 'basis': 'interpreted'},
    {'id': 'e9', 'from': 'practice_court', 'to': 'pavilion', 'kind': 'stair', 'via': ['S1'], 'route': 'primary', 'basis': 'interpreted'},
    {'id': 'e10', 'from': 'study_court', 'to': 'pavilion', 'kind': 'ramp', 'via': ['R2'], 'route': 'loop', 'basis': 'bible', 'note': 'stair-free rule'},
]
ZONE_ANCHOR = {'forecourt': 'A-spawn', 'gate_court': 'A-orient', 'tea_court': 'A-tea-1', 'practice_court': 'A-practice', 'shrine': 'A-shrine-1',
               'study_court': 'A-study-2', 'pavilion': 'A-pav-1'}
LOOP = ['A-spawn', 'A-orient', 'A-tea-watch', 'A-shrine-1', 'A-practice', 'A-pav-vista', 'A-pav-1', 'A-study-1', 'A-orient', 'A-spawn']

CAMERAS = [
    {'id': 'CAM-00', 'purpose': 'plan: the whole map from above', 'ortho': True, 'position': [0, 120, 0.01], 'target': [0, 0, 0], 'fov': 50},
    {'id': 'CAM-01', 'purpose': 'arrival: the practice court seen through the moon gate', 'position': [0, 2.0, 21.0], 'target': [0, 0.6, -2.0], 'fov': 60, 'must_see': ['A-orient', 'practice']},
    {'id': 'CAM-02', 'purpose': 'tea court: the three tables from the shrine edge', 'position': [-14.0, 4.6, -12.6], 'target': [-15.5, 0.4, 7.0], 'fov': 60, 'moved': 'map 1.1.0: from the south-west corner, where the tea tree and two walls within 2 m hid A-tea-3', 'must_see': ['A-tea-1', 'A-tea-2', 'A-tea-3']},
    {'id': 'CAM-03', 'purpose': 'practice: the sparring pair from the pavilion', 'position': [0, 9.0, -20.0], 'target': [0, 0.3, -1.5], 'fov': 60, 'moved': 'map 1.1.0: from the terrace back, where the terrace edge hid the near half of the practice floor', 'must_see': ['practice', 'A-spar-a', 'A-spar-b']},
    {'id': 'CAM-04', 'purpose': 'watch: the sparring over the tea seat wall', 'position': [-14.0, 2.2, -5.0], 'target': [0, 0.9, -1.5], 'fov': 60, 'moved': 'map 1.1.0: from 1 m behind A-tea-watch at eye height, which stood inside its own mark', 'must_see': ['A-spar-a', 'A-spar-b', 'A-tea-watch']},
    {'id': 'CAM-05', 'purpose': 'shrine: the sitting circle from the shrine way', 'position': [-11.0, 3.4, -9.0], 'target': [-16.0, 1.0, -19.0], 'fov': 60, 'must_see': ['A-shrine-1', 'A-shrine-2', 'A-shrine-3']},
    {'id': 'CAM-06', 'purpose': 'study: both sides of the table from above its east end', 'position': [19.5, 4.5, 9.5], 'target': [14.0, 0.5, 2.3], 'fov': 60, 'moved': 'map 1.1.0: from the gate side, where the table hid the far seat', 'must_see': ['A-study-1', 'A-study-2', 'study-table']},
    {'id': 'CAM-07', 'purpose': 'pavilion: the gathering under the roof, from the stair head', 'position': [1.5, L3 + 2.4, -15.0], 'target': [12.0, L3 + 0.6, -20.0], 'fov': 60, 'must_see': ['A-pav-1', 'A-pav-2', 'A-pav-3']},
    {'id': 'CAM-08', 'purpose': 'ramp: the pavilion ramp from its foot', 'position': [22.25, 3.5, 17.2], 'target': [22.25, 2.0, -12.0], 'fov': 60, 'moved': 'map 1.1.0: from across the study court, where the ramp rail hid the ramp', 'must_see': ['R2', 'L2']},
]

doc = {
    'id': 'intimate-sect-courtyards',
    'version': '1.2.0',
    'supersedes': 'map 1.1.0: the pavilion kerb gains an unseen fall guard (Bible v1.1); 1.1.0 moved five camera stops and stepped the ramp rails',
    'bible': 'Calrunian Environment Art Bible v1.1',
    'status': 'greybox map; validated by validate.mjs, see report.json',
    'intent': 'a small walled sect of courtyards for social play: arrive, watch, join, decline, withdraw, make, gather, return',
    'references': {'1E.1D': 'inspiration: social richness; circulation and camera clearance need proof (manifest note)', '1E.2C': 'study: camera inspiration', '1C.3': 'pattern library'},
    'regional_context': 'Heaven Sect within Argyra; canonical placement undecided',
    'units': {'world': 'metres', 'axes': 'x east, z south, y up; origin at the practice court centre on the ground', 'facing_deg': '0 north (-z), 90 east, 180 south, 270 west'},
    'bounds': BOUNDS,
    'metrics': METRICS,
    'levels': LEVELS,
    'zones': ZONES,
    'graph': {'nodes': NODES, 'edges': EDGES, 'zone_anchor': ZONE_ANCHOR, 'primary_loop': LOOP, 'stair_only': []},
    'solids': solids,
    'anchors': anchors,
    'cameras': CAMERAS,
    'kinds': {
        'slab': 'a solid box from y0 to top; its top is ground',
        'disc': 'a solid cylinder from y0 to top; its top is ground',
        'ramp': 'a solid wedge; ground rises from ya to yb along axis',
        'blocker': 'a solid box from y0 to y1 that is never ground (walls, kerbs, posts, tables, water); draw false means collision only',
    },
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(doc, indent=1) + '\n')
print(OUT, len(solids), 'solids', len(anchors), 'anchors')
