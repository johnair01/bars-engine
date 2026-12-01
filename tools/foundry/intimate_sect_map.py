#!/usr/bin/env python3
"""Intimate Sect courtyards: the dimensioned map (the fresh-agent test of the Calrunian Environment Art Bible v1.0).

Writes public/foundry/intimate-sect/map.json. The greybox, the walker and the checks all read that one file (Map Before
Scene). A change to the place is a change here, with a new version number, and every view is made again from it.

This agent read only BIBLE_v1_0.md and the Bible's art sheets (source/lib). The pattern is tools/foundry/bare_mountain_map.py;
nothing here edits Bare Mountain.

Units are metres. x runs east, z runs south, y is up. The origin is the centre of the practice ring on its floor.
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
LC = round(4 * RISER, 4)    # map 1.3.0: the courts, four risers over the ring floor (0.686 m), as 1E.1D steps down into its ring
L1 = round(9 * RISER, 4)    # the shrine: five risers over the courts (1.543 m)
L3 = round(16 * RISER, 4)   # the pavilion terrace: 16 risers over the ring floor (2.743 m), twelve over the courts
LEVELS = [
    {'id': 'L0', 'y': 0.0, 'basis': 'interpreted', 'note': 'the practice ring floor, sunk four risers under the courts (map 1.3.0)'},
    {'id': 'LC', 'y': LC, 'basis': 'interpreted', 'note': 'courts: forecourt, gate court, tea, study'},
    {'id': 'L1', 'y': L1, 'basis': 'interpreted', 'note': 'the shrine nook, five risers over the tea court, as 1E.1D raises its alcove shrine on a short stair'},
    {'id': 'L3', 'y': L3, 'basis': 'interpreted', 'note': 'the pavilion terrace, the arcade over the ring floor, as 1E.1D sets its pavilion on an arcade over the practice floor'},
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
# map 1.3.0 (his B on efx-sect-dressed-look-1, "Pull the courts together"): the courts close in toward 1E.1D's scale. The
# practice court is a sunken ring with steps down into it from three sides (south, west, east), the pavilion stands on the
# arcade at the ring's north edge, and the shrine sits on its steps at the ring's north-west. Map 1.2.0 spread the same
# rooms over 48 m by 52 m; 1.3.0 holds them in 25.8 m by 30 m, with the shrine, the ring and the pavilion inside about 18 m.
# Levels: the ring floor is the ground (y 0); the courts round it stand four risers up (LC), as 1E.1D steps down to its ring.
BOUNDS = {'x0': -12.4, 'z0': -12.0, 'x1': 13.4, 'z1': 18.0}   # 25.8 m by 30 m (map 1.2.0: 48 m by 52 m)
slab('ground', BOUNDS['x0'], BOUNDS['z0'], BOUNDS['x1'], BOUNDS['z1'], 0.0, 'floor', level='L0')

# the practice ring (L0): a sunken court, 10 m by 9 m, with the sparring circle on its floor (Arena, Circle)
PIT = (-5.0, -4.5, 5.0, 4.5)
NB = 3                                     # three treads down from the courts to the ring floor, the fourth riser is the court edge
OUTER = (PIT[0] - NB * TREAD, PIT[1], PIT[2] + NB * TREAD, PIT[3] + NB * TREAD)
disc('practice', 0, 0, 4.0, 0.01, 'arena_floor')
# R0: the ring's stair-free way in, from the gate court down to the ring floor at 1:8, east of the axis
R0X = (2.3, 5.0)
R0Z1 = round(PIT[3] + LC * RAMP, 4)        # 9.986
ramp('R0', R0X[0], PIT[3], R0X[1], R0Z1, '+z', 0.0, LC)
# the steps down into the ring on three sides: concentric bands, tread k one riser over tread k - 1
for k in range(1, NB + 1):
    o0, o1, top = (k - 1) * TREAD, k * TREAD, k * RISER
    slab(f'S0-w{k}', round(PIT[0] - o1, 4), PIT[1], round(PIT[0] - o0, 4), round(PIT[3] + o1, 4), top, 'stair', stair='S0w')
    slab(f'S0-e{k}', round(PIT[2] + o0, 4), PIT[1], round(PIT[2] + o1, 4), round(PIT[3] + o1, 4), top, 'stair', stair='S0e')
    slab(f'S0-s{k}a', round(PIT[0] - o1, 4), round(PIT[3] + o0, 4), R0X[0], round(PIT[3] + o1, 4), top, 'stair', stair='S0s')
    slab(f'S0-s{k}b', R0X[1], round(PIT[3] + o0, 4), round(PIT[2] + o1, 4), round(PIT[3] + o1, 4), top, 'stair', stair='S0s')
# the courts (LC) round the ring: tea court west, study court east, gate court south
X0, X1 = -12.0, 13.0                       # inside the perimeter walls
slab('C-west', X0, PIT[1], OUTER[0], BOUNDS['z1'], LC, 'floor', level='LC')
slab('C-east', OUTER[2], PIT[1], X1, BOUNDS['z1'], LC, 'floor', level='LC')
slab('C-south-a', OUTER[0], OUTER[3], R0X[0], R0Z1, LC, 'floor', level='LC')
slab('C-south-b', R0X[1], OUTER[3], OUTER[2], R0Z1, LC, 'floor', level='LC')
slab('C-south', OUTER[0], R0Z1, OUTER[2], BOUNDS['z1'], LC, 'floor', level='LC')

# the shrine (L1, north-west, at the ring's corner): a refuge (Nook) five risers over the tea court, as 1E.1D's alcove shrine
SH = (X0, -11.6, -6.0, PIT[1])
slab('T-shrine', SH[0], SH[1], SH[2], SH[3], L1, 'terrace', level='L1')
# the pavilion terrace (L3): the arcade along the ring's north edge, the pavilion on it (map 1.2.0 set the pavilion 9 m back)
PV = (-5.6, -11.6, X1, PIT[1])
slab('T-pavilion', PV[0], PV[1], PV[2], PV[3], L3, 'terrace', level='L3')

# ---- stairs and ramps (connector zones) ------------------------------------------------------------------------------
# S1: the study court up to the pavilion terrace, climbing north, 12 risers in one flight, 3 m wide
S1X = (6.6, 9.6)
S1Z0 = round(PIT[1] + 12 * TREAD, 4)       # first riser at z -1.14
end = stair('S1', S1X, S1Z0, '-z', LC, 12)
assert abs(end - PIT[1]) < 1e-6, end
# R2: the pavilion's stair-free route, along the east wall, climbing north 16.46 m at 1:8 straight onto the terrace
RW = 2.7
R2X = (X1 - RW, X1)
R2Z1 = round(PIT[1] + (L3 - LC) * RAMP, 4)  # 11.957
ramp('R2', R2X[0], PIT[1], R2X[1], R2Z1, '-z', LC, L3)
# S2: the shrine stair, 5 risers climbing north from the tea court
S2X = (-9.0, SH[2])
end = stair('S2', S2X, round(SH[3] + 5 * TREAD, 4), '-z', LC, 5)
assert abs(end - SH[3]) < 1e-6, end
# R1: the shrine's stair-free route, 6.86 m at 1:8 along the west wall, climbing north
R1X = (X0, X0 + RW)
R1Z1 = round(SH[3] + (L1 - LC) * RAMP, 4)  # 2.357
ramp('R1', R1X[0], SH[3], R1X[1], R1Z1, '-z', LC, L1)

# ---- walls: the perimeter, the gate ----------------------------------------------------------------------------------
TOP = 5.0
blocker('W-west', BOUNDS['x0'], BOUNDS['z0'], X0, BOUNDS['z1'], 0.0, TOP, 'wall')
blocker('W-east', X1, BOUNDS['z0'], BOUNDS['x1'], BOUNDS['z1'], 0.0, TOP, 'wall')
# map 1.4.0 (his A on efx-sect-dressed-look-3): the north wall opens behind the pavilion onto the gorge, a balustrade between the
# shrine's upper storey (west) and the east hall (east); the wall stays whole where an upper storey stands on it
UF = round(L3 + 3.2, 4)    # interpreted: the upper-storey floor, one arcade height over the pavilion terrace (5.943 m), as 1E.1D's balconies stand a storey over its arcade
UH = 3.0                   # interpreted: an upper storey's height to its eaves
HALL_X0 = 9.6              # the east hall's west face on the pavilion terrace (CAM-07 stands 1.1 m west of it)
blocker('W-north-w', BOUNDS['x0'], BOUNDS['z0'], PV[0], SH[1], 0.0, UF, 'wall')
blocker('W-north-e', HALL_X0, BOUNDS['z0'], BOUNDS['x1'], SH[1], 0.0, UF, 'wall')
blocker('W-north-bal', PV[0], BOUNDS['z0'], HALL_X0, SH[1], 0.0, L3 + P, 'balustrade', note='the gorge rail: 1 m, the drop beyond is the gorge, seen from no walkable place below')
blocker('W-north-bal-guard', PV[0], BOUNDS['z0'], HALL_X0, SH[1], L3 + P, L3 + GUARD, 'fall_guard', draw=False)
# the moon gate wall: the forecourt (approach) meets the gate court through one opening (Threshold)
GZ = (14.2, 14.6)
wall('W-gate', X0, GZ[0], X1, GZ[1], LC + ARCADE, gaps=[(-OPEN / 2, OPEN / 2)])
blocker('gate-post-w', -OPEN / 2 - 0.8, GZ[0] - 0.2, -OPEN / 2, GZ[1] + 0.2, 0.0, LC + 4.4, 'gate_post')
blocker('gate-post-e', OPEN / 2, GZ[0] - 0.2, OPEN / 2 + 0.8, GZ[1] + 0.2, 0.0, LC + 4.4, 'gate_post')
# the shrine's east wall, between the shrine and the pavilion terrace
blocker('W-shrine-e', SH[2], SH[1], PV[0], SH[3], 0.0, L3 + 1.2, 'wall')
# a seat wall between the tea court and the gate court, with one opening (watch, join, decline)
wall('W-tea-gate', X0, 11.0, OUTER[0], 11.4, LC + SEAT_WALL, gaps=[(-9.6, -6.6)], role='seat_wall')

# ---- map 1.4.0: upper storeys, balconies and bridges, read from 1E.1D (its left wing rises a storey over the shrine alcove, a
# railed balcony runs along it, and an arched bridge crosses toward the pavilion with the falls seen under it). None is walkable:
# every piece is a blocker whose underside stands over the reach of any body on the ground below (feet + 1.7 m), so the walk is
# unchanged and no fall guard is needed (Bible v1.1 asks guards only of walkable edges).
US_Z = (-13.6, -9.4)       # the shrine's upper storey runs from over the gorge rim to 2.2 m over the shrine terrace (the altar's alcove under it)
blocker('U-shrine', BOUNDS['x0'], US_Z[0], PV[0], US_Z[1], UF, UF + UH, 'upper_storey', level='U', note='over the shrine alcove; not walkable')
for i, x in enumerate((X0 + 0.1, PV[0] - 0.4)):   # two piers carry its front, one on the shrine terrace by the west wall, one on the shrine's east wall
    blocker(f'U-shrine-pier-{i + 1}', round(x, 4), US_Z[1] - 0.4, round(x + 0.4, 4), US_Z[1], L1 if i == 0 else 0.0, UF, 'pier')
blocker('U-shrine-bal', X0 + 0.5, US_Z[1], PV[0], US_Z[1] + 0.8, UF - 0.3, UF, 'balcony', note='a balcony with a rail over the shrine')
blocker('U-shrine-bal-rail', X0 + 0.5, US_Z[1] + 0.7, PV[0], US_Z[1] + 0.8, UF, UF + P, 'balcony_rail')
# the gallery: a narrow upper storey along the shrine's east wall, from the shrine's upper storey south toward the courts
GL = (PV[0] - 0.8, US_Z[1], PV[0] + 0.4, -5.2)
blocker('U-gallery', GL[0], GL[1], GL[2], GL[3], UF, UF + UH - 0.4, 'upper_storey', level='U', note='over the shrine wall; not walkable')
blocker('U-gallery-pier', GL[0] + 0.4, GL[3] - 0.4, GL[2] - 0.4, GL[3], 0.0, UF, 'pier')
blocker('U-gallery-bal', GL[0], GL[3], GL[2], GL[3] + 0.8, UF - 0.3, UF, 'balcony')
blocker('U-gallery-bal-rail', GL[0], GL[3] + 0.7, GL[2], GL[3] + 0.8, UF, UF + P, 'balcony_rail')
# the east hall: two storeys in the pavilion terrace's north-east corner, its upper storey reaching out over the gorge rim
blocker('U-hall-lower', HALL_X0, SH[1], X1, -9.8, L3, UF, 'wall', note='the east hall, its ground storey on the pavilion terrace')
blocker('U-hall', HALL_X0, US_Z[0], BOUNDS['x1'], -9.8, UF, UF + UH, 'upper_storey', level='U', note='not walkable')
blocker('U-hall-bal', HALL_X0 - 0.8, -11.6, HALL_X0, -9.8, UF - 0.3, UF, 'balcony')
blocker('U-hall-bal-rail', HALL_X0 - 0.8, -11.6, HALL_X0 - 0.7, -9.8, UF, UF + P, 'balcony_rail')
# the bridge: from the shrine's upper storey to the east hall's, behind the pavilion and over the gorge rim, deck at the upper floor
BR = (-12.95, -12.15)      # 0.8 m out from the north wall's face, so the falls show under its arch from the courts
blocker('B-gorge', PV[0], BR[0] - 0.45, HALL_X0, BR[1] + 0.45, UF - 0.3, UF, 'bridge', note='an arched bridge between upper storeys; not walkable')
blocker('B-gorge-rail-n', PV[0], BR[0] - 0.45, HALL_X0, BR[0] - 0.35, UF, UF + P, 'balcony_rail')
blocker('B-gorge-rail-s', PV[0], BR[1] + 0.35, HALL_X0, BR[1] + 0.45, UF, UF + P, 'balcony_rail')

# ---- map 1.4.0: the waterfall gorge beyond the pavilion (north-east), outside the walls and the map bounds, never ground -----
GD = -14.0                 # interpreted: the gorge floor 14 m under the courts, deep enough that its falls read tall from the tea court
GX = (-5.6, 30.0)          # the gorge's width, from behind the pavilion's west end to the north-east
blocker('G-rim', BOUNDS['x0'], -14.4, GX[1], BOUNDS['z0'], GD, 0.0, 'cliff', note='the sect stands on this face; the gorge drops from it')
blocker('G-river', GX[0], -50.0, GX[1], -14.4, GD - 0.4, GD, 'water', note='the river on the gorge floor')
blocker('G-west', -40.0, -70.0, GX[0], -14.4, GD, 6.0, 'cliff', note='low behind the shrine, so the upper storey holds the sky line as in 1E.1D')
blocker('G-east', GX[1], -70.0, 60.0, -14.4, GD, 18.0, 'cliff')
blocker('G-back', GX[0], -66.0, GX[1], -50.0, GD, 32.0, 'cliff', note='the gorge head, 38 m behind the north wall, so its falls read tall over the pavilion rail from the tea court')
for i, (x, w, top) in enumerate(((2.0, 4.0, 32.0), (11.0, 3.2, 30.0), (20.5, 2.6, 27.0))):
    blocker(f'G-falls-{i + 1}', x - w / 2, -50.0, x + w / 2, -49.6, GD, top, 'falls', note='a waterfall down the gorge head')
blocker('G-falls-4', GX[1] - 0.4, -34.0, GX[1], -30.0, GD, 17.0, 'falls', note='a fall down the east wall of the gorge')

# ---- edges: the pavilion's south edge is seen from below, so a kerb with posts and the unseen guard (Bible v1.1) -------
def kerb(id, x0, x1, z0, z1, base):
    blocker(id, x0, z0, x1, z1, 0.0, base + KERB, 'kerb')
    # Bible v1.1 (map 1.2.0): the kerb is for the eye, the guard is for the body. A running jump cleared the bare kerb and dropped
    # 3.09 m; a walking jump landed inside it (tools/foundry/intimate_sect_kerb.mjs). Collision only: draw false, so nothing shows.
    blocker(f'{id}-guard', x0, z0, x1, z1, base + KERB, base + GUARD, 'fall_guard', draw=False)
    n = max(1, int((x1 - x0) // 2.4))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        blocker(f'{id}-post{i}', max(x0, x - 0.2), z0, min(x1, x + 0.2), z1, 0.0, base + P, 'post')
kerb('k-pav-s1', PV[0], S1X[0] - 0.3, PIT[1] - 0.3, PIT[1], L3)    # on the terrace top, just inside its edge
# S1's cheek walls, stepped, each 1 m over the highest tread beside it
for i in range(2):
    za, zb = S1Z0 - i * 6 * TREAD, S1Z0 - (i + 1) * 6 * TREAD
    top = LC + (i + 1) * 6 * RISER + P
    blocker(f'p-S1-w{i}', S1X[0] - 0.3, zb, S1X[0], za, 0.0, top, 'parapet')
    blocker(f'p-S1-e{i}', S1X[1], zb, S1X[1] + 0.3, za, 0.0, top, 'parapet')
blocker('p-S1-gap', S1X[1] + 0.3, PIT[1] - 0.3, R2X[0] - 0.3, PIT[1], 0.0, L3 + P, 'parapet')  # closes the head between S1 and R2's rail
# R2's inner rail, stepped with the ramp
ramp_rail('p-R2-w', R2X[0] - 0.3, R2X[0], R2Z1, PIT[1], LC, L3, 6)
# R0's rails: it runs down between the south steps and the court
ramp_rail('p-R0-w', R0X[0] - 0.3, R0X[0], PIT[3], R0Z1, 0.0, LC, 2)
ramp_rail('p-R0-e', R0X[1], R0X[1] + 0.3, PIT[3], R0Z1, 0.0, LC, 2)
# R1's rail and S2's east cheek (a 0.86 m drop is over step_down)
ramp_rail('p-R1-e', R1X[1], R1X[1] + 0.3, R1Z1, SH[3], LC, L1, 2)
blocker('p-S2-e', SH[2], SH[3], OUTER[0], SH[3] + 5 * TREAD, 0.0, L1 + P, 'parapet')
# the shrine's south edge between R1's rail and S2 is closed by them; S2 runs from R1's rail to the shrine's east wall
assert abs(S2X[0] - (R1X[1] + 0.3)) < 1e-6

# ---- functional objects (only what blocks is a solid) ----------------------------------------------------------------
TEA = [(-7.9, 3.6), (-10.4, 6.4), (-7.9, 8.8)]
for i, (x, z) in enumerate(TEA):
    blocker(f'tea-table-{i + 1}', x - 0.7, z - 0.7, x + 0.7, z + 0.7, 0.0, LC + 0.75, 'table')
blocker('study-table', 6.8, 3.5, 9.3, 4.4, 0.0, LC + 0.75, 'table')
blocker('study-shelf', 9.4, 0.4, 10.0, 3.0, 0.0, LC + 2.2, 'shelf')
blocker('shrine-altar', -10.0, SH[1], -7.6, SH[1] + 1.2, L1, L1 + 1.2, 'altar')
blocker('pool', -10.6, 12.2, -7.6, 13.6, 0.0, LC + 0.45, 'water', note='a pool, never ground (1E.2C)')
blocker('tree-tea', -11.8, 12.6, -11.0, 13.4, LC, LC + 3.0, 'tree_trunk')
blocker('tree-shrine', -11.8, -8.4, -11.0, -7.6, L1, L1 + 3.0, 'tree_trunk', note='map 1.4.0: moved 2.6 m forward, out from under the upper storey')
PAV = (3.4, -7.8)  # the pavilion roof on four posts, 5.4 m square, its front posts at the arcade's edge
for i, (dx, dz) in enumerate(((-2.7, -2.7), (2.7, -2.7), (-2.7, 2.7), (2.7, 2.7))):
    x, z = PAV[0] + dx, PAV[1] + dz
    blocker(f'pav-post-{i + 1}', round(x - 0.2, 4), round(z - 0.2, 4), round(x + 0.2, 4), round(z + 0.2, 4), L3, L3 + 3.0, 'post')

# ---- anchors ----------------------------------------------------------------------------------------------------------
def anchor(id, kind, x, z, facing, zone, r=0.6, **k):
    anchors.append({'id': id, 'kind': kind, 'x': x, 'z': z, 'facing_deg': facing, 'zone': zone, 'radius_m': r, **k})
anchor('A-spawn', 'spawn', 0, 16.3, 0, 'forecourt')
anchor('A-orient', 'orient', 0, 11.6, 0, 'gate_court', r=1.0, note='the ring shows below, the pavilion over it')
for i, (x, z) in enumerate(TEA):
    anchor(f'A-tea-{i + 1}', 'sit', round(x + 1.3, 2), z, 270, 'tea_court', r=0.5, note='a seat at the table')
anchor('A-tea-watch', 'watch', -6.6, -2.2, 90, 'tea_court', r=0.6, note='at the top of the west steps, watching the sparring (decline or wait)')
anchor('A-practice', 'practice', 0, 0, 0, 'practice_court', r=1.2)
anchor('A-spar-a', 'partner', -1.8, 0, 90, 'practice_court', pair='A-spar-b')
anchor('A-spar-b', 'partner', 1.8, 0, 270, 'practice_court', pair='A-spar-a')
anchor('A-gate-watch', 'watch', -3.5, 6.6, 0, 'gate_court', r=0.6, note='at the top of the south steps')
SC = (-8.8, -7.4)  # the shrine's sitting circle
for i, a in enumerate((90, 210, 330)):
    anchor(f'A-shrine-{i + 1}', 'sit', round(SC[0] + 1.8 * math.cos(math.radians(a)), 2), round(SC[1] + 1.8 * math.sin(math.radians(a)), 2), (a + 180) % 360, 'shrine', r=0.6)
anchor('A-study-1', 'make', 8.05, 2.6, 180, 'study_court', r=0.6)
anchor('A-study-2', 'make', 8.05, 5.3, 0, 'study_court', r=0.6)
anchor('A-pav-vista', 'vista', -3.0, -6.6, 180, 'pavilion', r=0.8, note='over the kerb onto the ring')
for i, (dx, dz) in enumerate(((0, -1.5), (-1.5, 1.2), (1.5, 1.2))):
    anchor(f'A-pav-{i + 1}', 'sit', PAV[0] + dx, PAV[1] + dz, 0, 'pavilion', r=0.5)

ZONES = [
    {'id': 'forecourt', 'name': 'Forecourt', 'pattern': ['Passage'], 'level': 'LC', 'bounds': [X0, GZ[1], X1, BOUNDS['z1']], 'affordances': ['approach', 'return'], 'basis': 'interpreted'},
    {'id': 'gate_court', 'name': 'Gate Court', 'pattern': ['Threshold', 'Junction'], 'level': 'LC', 'bounds': [OUTER[0], OUTER[3], X1, GZ[0]], 'affordances': ['arrive', 'choose a court', 'watch from the top of the steps'], 'basis': 'interpreted'},
    {'id': 'tea_court', 'name': 'Tea Court', 'pattern': ['Circle'], 'level': 'LC', 'bounds': [X0, SH[3], OUTER[0], GZ[0]], 'affordances': ['sit together', 'watch', 'decline'], 'basis': 'interpreted', 'source': '1E.1D foreground tea tables over the ring steps'},
    {'id': 'practice_court', 'name': 'Practice Ring', 'pattern': ['Arena', 'Circle'], 'level': 'L0', 'bounds': [OUTER[0], PIT[1], OUTER[2], OUTER[3]], 'affordances': ['spar', 'join', 'be watched'], 'basis': 'interpreted', 'source': '1E.1D sunken sparring circle, steps on three sides'},
    {'id': 'shrine', 'name': 'Shrine Nook', 'pattern': ['Nook'], 'level': 'L1', 'bounds': [SH[0], SH[1], SH[2], SH[3]], 'affordances': ['sit', 'withdraw'], 'basis': 'interpreted', 'source': '1E.1D alcove shrine on steps'},
    {'id': 'study_court', 'name': 'Study Court', 'pattern': ['Workshop'], 'level': 'LC', 'bounds': [OUTER[2], PIT[1], R2X[0], OUTER[3]], 'affordances': ['make', 'read', 'work side by side'], 'basis': 'interpreted', 'source': '1E.1D scroll room by the arcade'},
    {'id': 'pavilion', 'name': 'Pavilion Terrace', 'pattern': ['Vista', 'Circle'], 'level': 'L3', 'bounds': [PV[0], PV[1], PV[2], PV[3]], 'affordances': ['gather', 'look out', 'watch from above'], 'basis': 'interpreted', 'source': '1E.1D pavilion on the arcade over the ring'},
    {'id': 'shrine_way', 'name': 'Shrine Way', 'pattern': ['Passage'], 'level': 'LC-L1', 'bounds': [X0, SH[3], OUTER[0], R1Z1], 'affordances': ['climb by stair or ramp'], 'kind': 'connector', 'basis': 'bible'},
    {'id': 'pavilion_stair', 'name': 'Pavilion Stair', 'pattern': ['Passage'], 'level': 'LC-L3', 'bounds': [S1X[0], PIT[1], S1X[1], S1Z0], 'affordances': ['climb'], 'kind': 'connector', 'basis': 'bible'},
    {'id': 'pavilion_ramp', 'name': 'Pavilion Ramp', 'pattern': ['Passage'], 'level': 'LC-L3', 'bounds': [R2X[0], PIT[1], R2X[1], R2Z1], 'affordances': ['climb without stairs'], 'kind': 'connector', 'basis': 'bible'},
    {'id': 'ring_ramp', 'name': 'Ring Ramp', 'pattern': ['Passage'], 'level': 'LC-L0', 'bounds': [R0X[0], PIT[3], R0X[1], R0Z1], 'affordances': ['go down without stairs'], 'kind': 'connector', 'basis': 'bible'},
]
NODES = [{'id': z['id'], 'zone': z['id']} for z in ZONES if z.get('kind') != 'connector']
EDGES = [
    {'id': 'e1', 'from': 'forecourt', 'to': 'gate_court', 'kind': 'flat', 'route': 'primary', 'basis': 'interpreted', 'note': 'the moon gate (Threshold)'},
    {'id': 'e2', 'from': 'gate_court', 'to': 'practice_court', 'kind': 'stair', 'via': ['S0s'], 'route': 'primary', 'basis': 'interpreted', 'note': 'the south steps down into the ring'},
    {'id': 'e2r', 'from': 'gate_court', 'to': 'practice_court', 'kind': 'ramp', 'via': ['R0'], 'route': 'loop', 'basis': 'bible', 'note': 'stair-free rule'},
    {'id': 'e3', 'from': 'gate_court', 'to': 'tea_court', 'kind': 'flat', 'route': 'loop', 'basis': 'interpreted'},
    {'id': 'e4', 'from': 'gate_court', 'to': 'study_court', 'kind': 'flat', 'route': 'loop', 'basis': 'interpreted'},
    {'id': 'e5', 'from': 'tea_court', 'to': 'practice_court', 'kind': 'stair', 'via': ['S0w'], 'route': 'loop', 'basis': 'interpreted', 'note': 'the west steps'},
    {'id': 'e6', 'from': 'study_court', 'to': 'practice_court', 'kind': 'stair', 'via': ['S0e'], 'route': 'loop', 'basis': 'interpreted', 'note': 'the east steps'},
    {'id': 'e7', 'from': 'tea_court', 'to': 'shrine', 'kind': 'ramp', 'via': ['R1'], 'route': 'loop', 'basis': 'bible', 'note': 'stair-free rule'},
    {'id': 'e8', 'from': 'tea_court', 'to': 'shrine', 'kind': 'stair', 'via': ['S2'], 'route': 'secondary', 'basis': 'interpreted'},
    {'id': 'e9', 'from': 'study_court', 'to': 'pavilion', 'kind': 'stair', 'via': ['S1'], 'route': 'primary', 'basis': 'interpreted'},
    {'id': 'e10', 'from': 'gate_court', 'to': 'pavilion', 'kind': 'ramp', 'via': ['R2'], 'route': 'loop', 'basis': 'bible', 'note': 'stair-free rule'},
]
ZONE_ANCHOR = {'forecourt': 'A-spawn', 'gate_court': 'A-orient', 'tea_court': 'A-tea-1', 'practice_court': 'A-practice', 'shrine': 'A-shrine-1',
               'study_court': 'A-study-2', 'pavilion': 'A-pav-1'}
LOOP = ['A-spawn', 'A-orient', 'A-tea-watch', 'A-shrine-1', 'A-practice', 'A-pav-vista', 'A-pav-1', 'A-study-1', 'A-orient', 'A-spawn']

CAMERAS = [
    {'id': 'CAM-00', 'purpose': 'plan: the whole map from above', 'ortho': True, 'position': [0.5, 120, 3.01], 'target': [0.5, 0, 3.0], 'fov': 50},
    {'id': 'CAM-01', 'purpose': 'arrival: the ring and the pavilion seen through the moon gate', 'position': [0, LC + 1.6, 17.4], 'target': [0, 0.8, -2.0], 'fov': 60, 'must_see': ['A-orient', 'practice']},
    {'id': 'CAM-02', 'purpose': 'tea court: the three tables from the shrine edge', 'position': [-7.0, L1 + 2.2, -6.0], 'target': [-8.8, LC, 6.5], 'fov': 60, 'must_see': ['A-tea-1', 'A-tea-2', 'A-tea-3']},
    {'id': 'CAM-03', 'purpose': 'practice: the sparring pair from the pavilion', 'position': [-4.6, L3 + 3.4, -6.4], 'target': [0.3, 0.0, 0.6], 'fov': 60, 'must_see': ['practice', 'A-spar-a', 'A-spar-b']},
    {'id': 'CAM-04', 'purpose': 'watch: the sparring from the top of the west steps', 'position': [-8.3, LC + 2.0, -2.8], 'target': [0, -1.6, 0], 'fov': 60, 'must_see': ['A-spar-a', 'A-spar-b', 'A-tea-watch']},
    {'id': 'CAM-05', 'purpose': 'shrine: the sitting circle from the shrine stair', 'position': [-8.8, L1 + 2.6, -1.0], 'target': [-8.8, L1 + 0.2, -8.0], 'fov': 60, 'must_see': ['A-shrine-1', 'A-shrine-2', 'A-shrine-3']},
    {'id': 'CAM-06', 'purpose': 'study: both sides of the table from above its east end', 'position': [9.6, LC + 3.4, 8.6], 'target': [8.0, LC + 0.3, 3.9], 'fov': 60, 'must_see': ['A-study-1', 'A-study-2', 'study-table']},
    {'id': 'CAM-07', 'purpose': 'pavilion: the gathering under the roof, from beside the ramp head', 'position': [10.5, L3 + 2.4, -9.0], 'target': [3.4, L3 + 0.6, -7.8], 'fov': 60, 'must_see': ['A-pav-1', 'A-pav-2', 'A-pav-3']},
    {'id': 'CAM-09', 'purpose': 'gorge: the bridge and the falls beyond it, from the pavilion terrace', 'position': [-3.6, L3 + 1.6, -6.0], 'target': [7.0, 8.0, -50.0], 'fov': 60, 'must_see': ['G-falls-1', 'G-falls-2'], 'note': 'the bridge deck is seen from below here, so its top-surface points cannot count; the landscape frame sees it'},
    # map 1.4.1 (his note on efx-sect-dressed-look-5, "As well as a Camera among the tea drinkers"): the newcomer's place at the
    # first tea table, the open south side, at a seated person's eye height 2 m back (the camera stop rule: no solid within 2 m
    # covers a fifth of the picture; at 0.8 m the table covered 39%), looking across the table to the faces turned to it
    # and on to the ring. V-1D (the compare view standing behind the table) stays as it was.
    {'id': 'CAM-10', 'purpose': 'tea drinkers: a seat at the first tea table, among the people drinking', 'position': [-7.9, LC + 1.17, 6.3], 'target': [-7.3, 1.25, 1.0], 'fov': 54, 'must_see': ['tea-table-1']},
    {'id': 'CAM-08', 'purpose': 'ramp: the pavilion ramp from its foot', 'position': [11.65, LC + 2.8, 14.0], 'target': [11.65, 2.2, -4.5], 'fov': 60, 'must_see': ['R2']},
]

doc = {
    'id': 'intimate-sect-courtyards',
    'version': '1.4.1',
    'supersedes': 'map 1.4.0 (his note on efx-sect-dressed-look-5): one camera stop added, CAM-10, a seat among the tea drinkers; no solid or anchor changed. Map 1.4.0, after map 1.3.0 (his A on efx-sect-dressed-look-3, upper storeys and gorge): an upper storey over the shrine and a gallery along its east wall, the east hall in the pavilion terrace corner, railed balconies on all three, an arched bridge between them behind the pavilion, and the waterfall gorge beyond the north wall, which opens to a 1 m balustrade behind the pavilion; the shrine tree moves 2.6 m forward. Map 1.3.0, map 1.2.0 (his B on efx-sect-dressed-look-1, pull the courts together): 48 m by 52 m became 25.8 m by 30 m; the practice court is a ring sunk four risers with steps on three sides and a 1:8 ramp; the pavilion stands on the arcade at the ring edge. Map 1.2.0, after 1.1.0: the pavilion kerb gains an unseen fall guard (Bible v1.1); 1.1.0 moved five camera stops and stepped the ramp rails',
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
