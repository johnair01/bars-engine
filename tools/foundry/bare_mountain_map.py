#!/usr/bin/env python3
"""Bare Mountain Proving Grounds: the authoritative dimensioned map (Environment Foundry Experiment 001).

Writes public/foundry/bare-mountain/map.json. Map Before Scene: the greybox (greybox.js), the walker (page.js) and the
checks (validate.mjs) all read that one file, so a change to the place is a change here, versioned, and every view is
made again from it.

Units are metres. x runs east, z runs south, y is up (three.js and the Heaven sect's layout.js use the same axes).
The origin is the centre of the Practice Arena at ground level.

Every number carries its basis:
  bible       - stated in the Environment Art Bible v0.9 text, 1E.3 key metrics or bare_mountain_draft.json
  controller  - measured from the movement code already in bars-engine (public/sect/heaven/move.js, walk.js, crag.js,
                public/foundry/proving-grounds.js)
  interpreted - this agent's reading where the Bible leaves room or contradicts itself
"""
import json, math, pathlib

OUT = pathlib.Path(__file__).resolve().parents[2] / 'public/foundry/bare-mountain/map.json'

# ---- metrics: the controller's numbers win over the Bible's boards --------------------------------------------------
RISERS = 35                      # risers per 6 m level change
RISER = 6.0 / RISERS             # 0.1714 m: inside 1E.2B's 0.17-0.20 band, near the Heaven crag's 0.17 m
TREAD = 0.28                     # Heaven crag.js TREAD (1E.2B prints 0.30-0.34)
LANDING = 1.8                    # one landing per 6 m flight pair, deeper than one stride at walk pace
RAIL = 0.3                       # rail and parapet thickness

METRICS = {
    'figure_height_m': {'value': 1.70, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'public/foundry/proving-grounds.js HEIGHT 1.7; WAVE room player_height_m 1.7; cultivation figures 1.66 and 1.75 (cultwalk.js)', 'bible_says': '1.8 m (1E.3), 1.7 m (1E.2B), 1.0u with u undefined in metres (1B.1); text says 1.5-1.8 m is inconsistent'},
    'capsule_radius_m': {'value': 0.35, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'public/sect/heaven/walk.js RADIUS'},
    'step_up_m': {'value': 0.36, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'public/foundry/proving-grounds.js walkStep: a rise over 0.36 m blocks'},
    'step_down_m': {'value': 0.35, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'public/sect/heaven/move.js MOVE.stepDown: a drop over it starts a fall'},
    'jump_apex_m': {'value': round(4.0 ** 2 / (2 * 10.8), 3), 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'move.js jumpV 4.0, gravity 10.8: v0^2 / 2g'},
    'walk_mps': {'value': 1.3, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'move.js MOVE.walk'},
    'run_mps': {'value': 3.4, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'Heaven robe-gait run (move.js comment) and the Foundry baseline speed; MOVE.run 6.0 is the cultivation sprint, too fast for the Tripo jog clip'},
    'stair_mps': {'value': 0.55, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'move.js MOVE.stair'},
    'riser_m': {'value': round(RISER, 4), 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'crag.js 0.17 m risers; 35 risers make exactly 6 m', 'bible_says': '0.167u (1B.1; 0.28 m at u = 1.7 m), 0.17-0.20 m (1E.2B)'},
    'tread_m': {'value': TREAD, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'crag.js TREAD', 'bible_says': '0.30-0.34 m (1E.2B)'},
    'landing_m': {'value': LANDING, 'basis': 'interpreted'},
    'primary_width_m': {'value': 4.0, 'basis': 'interpreted', 'source': 'two figures pass with partner practice clearance'},
    'min_clear_width_m': {'value': 2.7, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': '1E.3 walking lanes >= 1.5 player heights (2.7 m)', 'bible_says': '2.7 m (1E.3), 2.6 m (1E.2B), 3.0 m (1E.2B checklist), 1.5u (1B.1)'},
    'accessible_ramp_grade': {'value': '1:8', 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': '1B.1 Ramp (1:8) gentle / accessible'},
    'parapet_height_m': {'value': 1.0, 'basis': 'interpreted'},
    'eye_height_m': {'value': 1.55, 'basis': 'bible', 'bible': 'v0.10 measured figure', 'source': 'Heaven follow camera (CAM.head)'},
    'camera_near_clear_m': {'value': 2.0, 'basis': 'bible', 'bible': 'v0.10 camera stop rule', 'source': 'no solid within 2 m of the lens covers more than one fifth of the picture; camera clearance 4.0 m (1E.2B) is retired'},
}
H = 6.0  # one level
NT = round(18 * RISER, 4)  # map 1.4.0 (Wendell's B on efx-dressed-look-10, "Lower the north terrace to 3 m"): 18 risers, 3.09 m

LEVELS = [
    {'id': 'L0', 'y': 0.0, 'basis': 'bible', 'note': '1E.3 main elevation 0 m: entrance, lineup, locomotion, arena'},
    {'id': 'L6', 'y': 6.0, 'basis': 'bible', 'note': '1E.3 +6 m: stillness, traversal base; north terrace added here (interpreted)'},
    {'id': 'L3', 'y': round(18 * 6.0 / 35, 4), 'basis': 'interpreted', 'note': 'map 1.4.0: the north terrace and the gate foundation, 18 risers, so the gate stair shows from the arena as 1E.1C paints it (efx-dressed-look-10, his B)'},
    {'id': 'L7', 'y': round(36 * 6.0 / 35 + 6 * 6.0 / 35, 4), 'basis': 'interpreted', 'note': 'map 1.4.0: the gate platform, 24 risers over the north terrace (map 1.3.0 had it at L10)'},
    {'id': 'L12', 'y': 12.0, 'basis': 'bible', 'note': '1E.3 +12 m: traversal top (summit)'},
]

solids, anchors = [], []

def slab(id, x0, z0, x1, z1, top, role, base=0.0, **k):
    solids.append({'id': id, 'kind': 'slab', 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'y0': base, 'top': round(top, 4), 'role': role, **k})

def disc(id, x, z, r, top, role, **k):
    solids.append({'id': id, 'kind': 'disc', 'x': x, 'z': z, 'r': r, 'y0': 0.0, 'top': round(top, 4), 'role': role, **k})

def ramp(id, x0, z0, x1, z1, axis, ya, yb, role='ramp', **k):
    """axis: the direction of ascent, one of +x -x +z -z. ya is the low end, yb the high end."""
    solids.append({'id': id, 'kind': 'ramp', 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'axis': axis, 'ya': round(ya, 4), 'yb': round(yb, 4), 'y0': 0.0, 'role': role, **k})

def blocker(id, x0, z0, x1, z1, y0, y1, role, **k):
    solids.append({'id': id, 'kind': 'blocker', 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'y0': y0, 'y1': y1, 'role': role, **k})

def stair(id, across, start, axis, y0, flights=(18, 17)):
    """A stair as flights of treads and a landing between them. across: (a0, a1) on the axis that does not climb.
    start: the coordinate of the first riser on the climbing axis. axis: the direction of ascent. Returns the far end."""
    sgn = 1 if axis[0] == '+' else -1
    along = axis[1]
    pos, y, k = start, y0, 0
    for fi, n in enumerate(flights):
        for i in range(n):
            y += RISER
            a, b = pos, pos + sgn * TREAD
            lo, hi = min(a, b), max(a, b)
            r = {'x0': lo, 'x1': hi, 'z0': across[0], 'z1': across[1]} if along == 'x' else {'x0': across[0], 'x1': across[1], 'z0': lo, 'z1': hi}
            solids.append({'id': f'{id}-t{k:02d}', 'kind': 'slab', **{q: round(v, 4) for q, v in r.items()}, 'y0': 0.0, 'top': round(y, 4), 'role': 'stair', 'stair': id})
            pos += sgn * TREAD; k += 1
        if fi < len(flights) - 1:
            a, b = pos, pos + sgn * LANDING
            lo, hi = min(a, b), max(a, b)
            r = {'x0': lo, 'x1': hi, 'z0': across[0], 'z1': across[1]} if along == 'x' else {'x0': across[0], 'x1': across[1], 'z0': lo, 'z1': hi}
            solids.append({'id': f'{id}-landing', 'kind': 'slab', **{q: round(v, 4) for q, v in r.items()}, 'y0': 0.0, 'top': round(y, 4), 'role': 'landing', 'stair': id})
            pos += sgn * LANDING
    return round(pos, 4)

# ---- footprint and levels ------------------------------------------------------------------------------------------
BOUNDS = {'x0': -42, 'z0': -58, 'x1': 42, 'z1': 30}   # 84 x 88 m: 1E.3's 84 x 60 m (basis: bible) plus 28 m north for the gate (map 1.3.0, his A on efx-dressed-look-9)
slab('ground', -42, -30, 42, 30, 0.0, 'floor')
slab('T-still', -42, -27.3, -16, -8, H, 'terrace', level='L6')  # map 1.4.0: its back 2.7 m strip is now the ramp R4
# map 1.2.0 (Wendell's A on efx-dressed-look-7, 2026-12-01): the north terrace opens in the middle for a broad stair up to
# the gate, as 1E.1A draws it. The terrace is now a west wing, an east wing and a back strip behind the stairwell.
GS = (-4.0, 4.0)       # the gate stair's width on x: 8 m, two primary widths (basis: interpreted, 1E.1A's broad stair)
slab('T-north-w', -16, -30, GS[0], -22, NT, 'terrace', level='L3')
slab('T-north-e', GS[1], -30, 16, -22, NT, 'terrace', level='L3')
slab('T-trav', 16, -24.3, 42, -8, H, 'terrace', level='L6')  # map 1.4.0: its back strip is now the folded ramp R5, L5, R6
slab('T-summit', 32, -30, 42, -20, 2 * H, 'terrace', level='L12')

# ---- the arena: 24 m across (1E.3), one riser above the court so its edge reads ---------------------------------
disc('arena', 0, -2, 12, RISER, 'arena_floor')

# ---- lineup plinths ----------------------------------------------------------------------------------------------
for i, x in enumerate((-34, -29, -24)):
    disc(f'plinth-{i + 1}', x, 14, 0.9, RISER, 'plinth')

# ---- stairs (35 risers each, 18 + landing + 17) --------------------------------------------------------------------
end = stair('S1', (-24, -20), 3.6, '-z', 0.0)          # lineup up to stillness
assert abs(end - (-8.0)) < 1e-6, end
end = stair('S2', (-22, -18), -4.4, '-x', 0.0)         # north apron up to stillness
assert abs(end - (-16.0)) < 1e-6, end
end = stair('S3', (-22, -18), 4.4, '+x', 0.0)          # north apron up to traversal
assert abs(end - 16.0) < 1e-6, end
end = stair('S4', (-24, -20), 20.4, '+x', H)           # traversal up to summit, climbing east (map 1.4.0: 2 m south, for R6)
assert abs(end - 32.0) < 1e-6, end
end = stair('S5', GS, -14.0, '-z', 0.0, flights=(18,))  # the gate stair: north apron up through the north terrace (map 1.2.0; 18 risers in 1.4.0)
slab('T-north-c', GS[0], -30, GS[1], end, NT, 'terrace', level='L3')
GATE_STAIR_TOP = end
# map 1.4.0: the north terrace sits 17 risers (2.91 m) below stillness and traversal. Two 1:8 ramps join it to them, so the
# stair-free route the Bible asks for (1B.1, 1:8 ramp) still reaches stillness and the north terrace from the spawn.
RW = 2.7                       # ramp width: the Bible's minimum clear width
DROP = round(H - NT, 4)        # 2.914 m
# R4: along the back of stillness, climbing west from the north terrace's west end (23.3 m), then a landing onto stillness
R4X = math.floor((-16.0 - DROP * 8) * 100) / 100
ramp('R4', R4X, -30, -16, -30 + RW, '-x', NT, H)
slab('L4', -42, -30, R4X, -30 + RW, H, 'landing', ramp_route=True)
# R5, L5, R6: folded behind traversal (the summit stands where a straight ramp would run): east 13.3 m, a turn, west back
R5X1 = 29.3
r5 = (R5X1 - 16.0) / 8
ramp('R5', 16, -30, R5X1, -30 + RW, '+x', NT, NT + r5)
slab('L5', R5X1, -30, 32, -30 + 2 * RW + RAIL, NT + r5, 'landing', ramp_route=True)
R6X0 = math.floor((R5X1 - (DROP - r5) * 8) * 100) / 100
ramp('R6', R6X0, -30 + RW + RAIL, R5X1, -30 + 2 * RW + RAIL, '-x', NT + r5, H)
slab('L6x', 16, -30 + RW + RAIL, R6X0, -24.3, H, 'landing', ramp_route=True)

# the arena dais (map 1.2.0): the rise 1E.1A's viewer stands on, five risers up from the court and five down to the arena
DAIS = (-5.0, 5.0)
end = stair('S6', DAIS, 10.0, '+z', RISER, flights=(5,))   # up from the arena's south rim
slab('dais', DAIS[0], end, DAIS[1], end + 3.2, RISER * 6, 'landing', dais=True)
DAIS_Z = (10.0, end + 3.2)
end = stair('S7', DAIS, DAIS_Z[1] + 6 * TREAD, '-z', 0.0, flights=(6,))   # up from the court, climbing north
assert abs(end - DAIS_Z[1]) < 1e-6, end
# the gate (map 1.3.0, Wendell's A on efx-dressed-look-9, "Let players climb to the gate"): the north terrace runs on under the
# gate as a foundation; a 22.4 m stair S8 climbs from the terrace's back edge (z -30) 24 risers to the gate platform, where the
# portal stands. Footprints match dress.js gateBackdrop (gz -42.8, scale 1.6), so the dressed gate is what a player walks on.
GW = (-11.2, 11.2)
slab('T-gate', -27.2, -58, 27.2, -30, NT, 'terrace', level='L3')
end = stair('S8', GW, -30.0, '-z', NT, flights=(24,))
GATE_TOP = round(NT + 24 * RISER, 4)
slab('gate-deck', GW[0], -55.6, GW[1], end, GATE_TOP, 'terrace', level='L7')

# ---- the 1:8 ramp route, locomotion (0) up to traversal (+6): 20 m + 20 m + 8 m of ramp ------------------------------
ramp('R1', 39, -5, 42, 15, '-z', 0.0, 2.5)
slab('L1', 35, -8, 42, -5, 2.5, 'landing', ramp_route=True)
ramp('R2', 35, -5, 38, 15, '+z', 2.5, 5.0)
slab('L2', 29.5, 15, 38, 18, 5.0, 'landing', ramp_route=True)
ramp('R3', 29.5, 7, 33.5, 15, '-z', 5.0, 6.0)
slab('causeway', 29.5, -8, 33.5, 7, H, 'causeway')
blocker('W-mid', 38, -5, 39, 15, 0.0, 6.0, 'wall', note='between R1 and R2')

# ---- rails and parapets: every edge with a drop over step_down, except the openings that the routes use --------------
P = 1.0
def rail(id, x0, z0, x1, z1, top):
    blocker(id, x0, z0, x1, z1, 0.0, top + P, 'parapet')
# stillness terrace
rail('p-still-s1', -42, -8.3, -24, -8, H); rail('p-still-s2', -20, -8.3, -16, -8, H)
rail('p-still-e', -16.3, -18, -16, -8, H)
# north terrace
# map 1.5.0 (his B on efx-bible-v1-parapet-q-2, Bible v1.0): the south edge, which a viewer in the arena must see over, is a two-riser kerb
# (0.34 m) with stone posts, not a 1 m parapet. The posts stand 0.6 m apart, under the 0.7 m capsule, so nobody steps through the gaps.
KERB_H, POST_W, POST_H, POST_PITCH = 2 * RISER, 0.5, 0.9, 1.1
def kerb(id, x0, x1, z0, z1):
    slab(id, x0, z0, x1, z1, NT + KERB_H, 'kerb', base=0.0)
    n = max(1, round((x1 - x0 - POST_W) / POST_PITCH))
    zc = (z0 + z1) / 2
    for i in range(n + 1):
        xc = x0 + POST_W / 2 + i * (x1 - x0 - POST_W) / n
        blocker(f'{id}-post{i}', round(xc - POST_W / 2, 4), round(zc - POST_W / 2, 4), round(xc + POST_W / 2, 4), round(zc + POST_W / 2, 4), 0.0, round(NT + POST_H, 4), 'kerb_post')
kerb('p-north-s1', -16, GS[0] - 0.4, -22.4, -22.0); kerb('p-north-s2', GS[1] + 0.4, 16, -22.4, -22.0)
# map 1.4.0: S5 now tops out at z -19.04, so the middle of the terrace stands 2.96 m proud of the wings; these rails guard its sides
NC = sorted((GATE_STAIR_TOP, -22.0))
rail('p-north-cw', GS[0] - 0.3, NC[0], GS[0], NC[1], NT); rail('p-north-ce', GS[1], NC[0], GS[1] + 0.3, NC[1], NT)
# map 1.4.0: stillness and traversal now stand 17 risers over the north terrace, so their edges to it get rails except at S9 and S10,
# and S9 and S10 get cheek walls on the terrace side
rail('p-still-ne', -16.3, -27.0, -16, -22, H); rail('p-trav-nw', 16, -27.0, 16.3, -22, H)
# the ramps' inner walls: R4 below stillness, R5 below R6 and the landing L6x, R6 below traversal and S4
rail('p-R4-s', R4X, -27.3, -16, -27.0, H)
rail('p-R5-s', 16, -27.3, R5X1, -27.0, H)
rail('p-R6-s', R6X0, -24.3, 32, -24.0, 2 * H)
# the gate stair's cheek walls below the terrace: stepped, each 1 m over the highest tread beside it
for i in range(3):
    za, zb = -14.0 - i * 2.0, -14.0 - (i + 1) * 2.0
    top = min(NT, (abs(zb + 14.0) // TREAD + 1) * RISER)
    blocker(f'p-S5-w{i}', GS[0] - 0.3, zb, GS[0], za, 0.0, round(top + P, 4), 'parapet')
    blocker(f'p-S5-e{i}', GS[1], zb, GS[1] + 0.3, za, 0.0, round(top + P, 4), 'parapet')
# the dais's cheek blocks, as 1E.1A puts at its stair's sides
for sx in (-1, 1):
    x0, x1 = (DAIS[0] - 0.6, DAIS[0]) if sx < 0 else (DAIS[1], DAIS[1] + 0.6)
    blocker(f'dais-cheek-{"w" if sx < 0 else "e"}', x0, 10.0, x1, DAIS_Z[1] + 6 * TREAD, 0.0, round(RISER * 6 + P, 4), 'parapet')
# traversal terrace
rail('p-trav-s1', 16, -8.3, 29.5, -8, H); rail('p-trav-s2', 33.5, -8.3, 42, -8, H)
rail('p-trav-w', 16, -18, 16.3, -8, H)
# summit
rail('p-sum-s', 32, -20.3, 42, -20, 2 * H)
rail('p-sum-w1', 32, -30, 32.3, -24, 2 * H)
# stair rails
rail('p-S1-w', -24, -8, -23.7, 3.6, H); rail('p-S1-e', -20.3, -8, -20, 3.6, H)
rail('p-S2-s', -16, -18.3, -4.4, -18, H)
rail('p-S3-s', 4.4, -18.3, 16, -18, H)
rail('p-S4-s', 20.4, -20.0, 32, -19.7, 2 * H)  # map 1.4.0: p-R6-s is S4's north wall
# ramp route
rail('p-R2-w', 35, -5, 35.3, 15, 5.0); rail('p-L1-w', 35, -8, 35.3, -5, 2.5)
rail('p-L2-s', 29.5, 17.7, 38, 18, 5.0); rail('p-L2-e', 37.7, 15, 38, 17.7, 5.0)
rail('p-L2-n', 33.5, 15, 35, 15.3, 5.0); rail('p-L2-w', 29.5, 15, 29.8, 17.7, 5.0)
rail('p-R3-w', 29.5, 7, 29.8, 15, H); rail('p-R3-e', 33.2, 7, 33.5, 15, H)
rail('p-C-w', 29.5, -8, 29.8, 7, H); rail('p-C-e', 33.2, -8, 33.5, 7, H)

# the gate: its cheek blocks either side of S8, the portal's jambs, the altar, the fins behind it, the deck's back rail,
# and rails where the old north edge (z -30) drops to nothing beside the gate's foundation
for sx, nm in ((-1, 'w'), (1, 'e')):
    lo, hi = sorted((sx * 11.2, sx * 27.2))
    blocker(f'gate-cheek-{nm}', lo, -55.6, hi, -30.0, 0.0, round(GATE_TOP + P, 4), 'parapet')
    lo, hi = sorted((sx * 5.28, sx * 13.8))
    blocker(f'gate-jamb-{nm}', lo, -48.7, hi, -38.0, 0.0, GATE_TOP + 25.0, 'wall', note='the portal ring')
    lo, hi = sorted((sx * 5.76, sx * 7.68))
    blocker(f'gate-fin-{nm}', lo, -55.6, hi, -52.9, 0.0, GATE_TOP + 8.0, 'wall')
blocker('gate-altar', -4.0, -54.3, 4.0, -50.5, 0.0, GATE_TOP + 1.92, 'altar')
rail('p-gate-n', GW[0], -55.9, GW[1], -55.6, GATE_TOP)
rail('p-still-n', -42, -30.3, -16.3, -30, H); rail('p-trav-n', 16.3, -30.3, 32, -30, H)  # map 1.4.0: on to the north terrace, which now sits below; rail('p-sum-n', 32, -30.3, 42, -30, 2 * H)

# ---- the threshold at the entrance: two posts, a 4.4 m opening -------------------------------------------------------
blocker('gate-w', -3.4, 28.6, -2.2, 29.8, 0.0, 4.2, 'gate_post')
blocker('gate-e', 2.2, 28.6, 3.4, 29.8, 0.0, 4.2, 'gate_post')

# ---- traversal course obstacles on the +6 terrace ----------------------------------------------------------------
slab('kerb-1', 20, -13, 22, -11, H + RISER, 'obstacle', test='one riser: walk up')
slab('kerb-2', 23, -13, 25, -11, H + 2 * RISER, 'obstacle', test='two risers (0.34 m): walk up, under step_up')
slab('block-1', 26, -13, 28, -11, H + 0.5, 'obstacle', test='0.5 m: blocks walking, a jump (apex 0.74 m) clears it')
blocker('pillar-1', 21.65, -17.35, 22.35, -16.65, H, H + 2.2, 'obstacle', test='a pillar: walk round it')

# ---- stillness furniture (blocking only where it stands) ---------------------------------------------------------
blocker('lantern-still', -25.2, -15.2, -24.8, -14.8, H, H + 1.1, 'lantern')
blocker('tree-still', -38.4, -26.4, -37.6, -25.6, H, H + 3.0, 'tree_trunk')

# ---- anchors: where a figure stands to do the zone's thing ---------------------------------------------------------
def anchor(id, kind, x, z, facing, zone, r=0.6, **k):
    anchors.append({'id': id, 'kind': kind, 'x': x, 'z': z, 'facing_deg': facing, 'zone': zone, 'radius_m': r, **k})
# facing_deg: 0 faces north (-z), 90 east (+x), 180 south (+z), 270 west
anchor('A-spawn', 'spawn', 0, 27, 0, 'entrance')
anchor('A-orient', 'orient', 0, 23, 0, 'entrance', r=1.0, note='the whole loop is in view from here')
for i, x in enumerate((-34, -29, -24)):
    anchor(f'A-plinth-{i + 1}', 'display', x, 14, 180, 'lineup', r=0.8)
anchor('A-inspect', 'inspect', -29, 19, 0, 'lineup', r=1.0)
anchor('A-lane-start', 'lane_start', 17, 24.5, 90, 'locomotion')
anchor('A-lane-end', 'lane_end', 39, 24.5, 270, 'locomotion', note='turn here and walk back')
anchor('A-arena-centre', 'practice', 0, -2, 0, 'arena', r=1.5)
anchor('A-pair-a', 'partner', -2, -2, 90, 'arena', pair='A-pair-b')
anchor('A-pair-b', 'partner', 2, -2, 270, 'arena', pair='A-pair-a')
for i, a in enumerate((45, 135, 225, 315)):
    anchor(f'A-form-{i + 1}', 'practice', round(7 * math.cos(math.radians(a)), 2), round(-2 + 7 * math.sin(math.radians(a)), 2), 0, 'arena')
for i, a in enumerate((90, 210, 330)):
    anchor(f'A-sit-{i + 1}', 'sit', round(-29 + 2.2 * math.cos(math.radians(a)), 2), round(-19 + 2.2 * math.sin(math.radians(a)), 2), (a + 180) % 360, 'stillness', r=0.7, note='seated or kneeling meditation')
anchor('A-north-vista', 'vista', 0, -28, 180, 'north_terrace', r=1.0)  # map 1.2.0: back 2 m, clear of the gate stair's top
anchor('A-trav-kerbs', 'test', 23.5, -9.5, 0, 'traversal', r=0.8)
anchor('A-summit', 'vista', 35.5, -22, 240, 'summit', r=1.0)
anchor('A-gate', 'vista', 0, -42, 180, 'gate', r=1.0, note='in the portal, looking back over the grounds')
anchor('A-ramp-mid', 'rest', 38.5, -6.5, 270, 'ramp_route', r=0.8, note='landing L1, half way up')

ZONES = [
    {'id': 'entrance', 'name': 'Entrance', 'pattern': ['Threshold', 'Vista'], 'level': 'L0', 'bounds': [-8, 20, 8, 30], 'affordances': ['arrive', 'orient'], 'basis': 'bible'},
    {'id': 'lineup', 'name': 'Character Lineup', 'pattern': ['Workshop'], 'level': 'L0', 'bounds': [-40, 8, -18, 28], 'affordances': ['inspect', 'compare'], 'basis': 'bible'},
    {'id': 'locomotion', 'name': 'Locomotion Lane', 'pattern': ['Passage'], 'level': 'L0', 'bounds': [14, 19, 42, 30], 'affordances': ['walk', 'run', 'turn'], 'basis': 'bible'},
    {'id': 'arena', 'name': 'Practice Arena', 'pattern': ['Arena', 'Circle'], 'level': 'L0', 'bounds': [-12, -14, 12, 10], 'affordances': ['practice', 'partner practice', 'watch from the edge'], 'basis': 'bible'},
    {'id': 'north_apron', 'name': 'North Apron', 'pattern': ['Junction'], 'level': 'L0', 'bounds': [-16, -22, 16, -14], 'affordances': ['choose', 'climb'], 'basis': 'interpreted'},
    {'id': 'stillness', 'name': 'Stillness Terrace', 'pattern': ['Nook'], 'level': 'L6', 'bounds': [-42, -30, -16, -8], 'affordances': ['sit', 'meditate', 'withdraw'], 'basis': 'bible'},
    {'id': 'north_terrace', 'name': 'North Terrace', 'pattern': ['Passage', 'Vista'], 'level': 'L3', 'bounds': [-16, -30, 16, -22], 'affordances': ['cross', 'overlook the arena'], 'basis': 'interpreted', 'note': '1E.3 draws an unlabelled seventh node north of the arena; read here as an overlook joining the two +6 terraces'},
    {'id': 'traversal', 'name': 'Traversal Course', 'pattern': ['Arena'], 'level': 'L6', 'bounds': [16, -30, 42, -8], 'affordances': ['stairs', 'ramps', 'obstacles', 'jump'], 'basis': 'bible'},
    {'id': 'summit', 'name': 'Summit', 'pattern': ['Vista'], 'level': 'L12', 'bounds': [32, -30, 42, -20], 'affordances': ['look out', 'rest'], 'basis': 'bible', 'note': '1E.3 places traversal at +6 to +12; the +12 top is made a separate optional station'},
    {'id': 'gate', 'name': 'Gate', 'pattern': ['Threshold', 'Vista'], 'level': 'L7', 'bounds': [-11.2, -55.6, 11.2, -36.7], 'affordances': ['climb', 'pass the portal', 'look back over the grounds'], 'basis': 'interpreted', 'note': 'map 1.3.0: the 1E.1A gate made walkable (efx-dressed-look-9, his A)'},
    {'id': 'ramp_route', 'name': 'Ramp Path', 'pattern': ['Passage'], 'level': 'L0-L6', 'bounds': [29.5, -8, 42, 18], 'affordances': ['climb without stairs'], 'kind': 'connector', 'basis': 'interpreted'},
]

NODES = [{'id': z['id'], 'zone': z['id']} for z in ZONES if z['id'] != 'ramp_route']
EDGES = [
    {'id': 'e1', 'from': 'entrance', 'to': 'arena', 'kind': 'flat', 'route': 'primary', 'basis': 'bible', 'source': 'draft json entrance-arena; 1E.3 spoke 1-4'},
    {'id': 'e2', 'from': 'entrance', 'to': 'lineup', 'kind': 'flat', 'route': 'loop', 'basis': 'bible', 'source': 'draft json; 1E.3'},
    {'id': 'e3', 'from': 'entrance', 'to': 'locomotion', 'kind': 'flat', 'route': 'loop', 'basis': 'bible', 'source': 'draft json; 1E.3'},
    {'id': 'e4', 'from': 'lineup', 'to': 'stillness', 'kind': 'stair', 'via': ['S1'], 'route': 'loop', 'basis': 'bible', 'source': 'draft json lineup-stillness; 1E.3 2-5'},
    {'id': 'e5', 'from': 'stillness', 'to': 'north_terrace', 'kind': 'ramp', 'via': ['R4'], 'route': 'loop', 'basis': 'interpreted', 'source': 'closes the loop at +6 so the +6 level has a stair-free route', 'note': 'map 1.4.0: the north terrace dropped to L3 (his B on efx-dressed-look-10), so this edge climbs the 1:8 ramp R4'},
    {'id': 'e6', 'from': 'north_terrace', 'to': 'traversal', 'kind': 'ramp', 'via': ['R5', 'R6'], 'route': 'loop', 'basis': 'interpreted', 'note': 'map 1.4.0: the north terrace dropped to L3 (his B on efx-dressed-look-10), so this edge climbs the folded 1:8 ramp R5, L5, R6'},
    {'id': 'e7', 'from': 'traversal', 'to': 'locomotion', 'kind': 'ramp', 'via': ['R1', 'L1', 'R2', 'L2', 'R3', 'causeway'], 'route': 'loop', 'accessible': True, 'basis': 'bible', 'source': 'draft json traversal-locomotion; 1E.3 3-6; 1B.1 ramp 1:8'},
    {'id': 'e8', 'from': 'stillness', 'to': 'north_apron', 'kind': 'stair', 'via': ['S2', 'S5'], 'route': 'secondary', 'basis': 'bible', 'source': 'draft json stillness-arena'},
    {'id': 'e9', 'from': 'north_apron', 'to': 'traversal', 'kind': 'stair', 'via': ['S3', 'S5'], 'route': 'secondary', 'basis': 'bible', 'source': 'draft json arena-traversal'},
    {'id': 'e10', 'from': 'north_apron', 'to': 'arena', 'kind': 'flat', 'route': 'secondary', 'basis': 'interpreted'},
    {'id': 'e11', 'from': 'lineup', 'to': 'arena', 'kind': 'flat', 'route': 'secondary', 'basis': 'bible', 'source': '1E.3 spoke 2-4 (not in the draft json)'},
    {'id': 'e12', 'from': 'locomotion', 'to': 'arena', 'kind': 'flat', 'route': 'secondary', 'basis': 'bible', 'source': '1E.3 spoke 3-4 (not in the draft json)'},
    {'id': 'e14', 'from': 'north_apron', 'to': 'north_terrace', 'kind': 'stair', 'via': ['S5'], 'route': 'primary', 'basis': 'interpreted', 'source': "1E.1A's broad stair up to the gate (map 1.2.0)"},
    {'id': 'e15', 'from': 'north_terrace', 'to': 'gate', 'kind': 'stair', 'via': ['S8'], 'route': 'optional', 'basis': 'interpreted', 'source': "1E.1A's gate stair (map 1.3.0, his A on efx-dressed-look-9)"},
    {'id': 'e13', 'from': 'traversal', 'to': 'summit', 'kind': 'stair', 'via': ['S4'], 'route': 'optional', 'basis': 'bible', 'source': '1E.3 traversal +6 to +12'},
]
LOOP = ['A-spawn', 'A-inspect', 'A-sit-1', 'A-north-vista', 'A-trav-kerbs', 'A-ramp-mid', 'A-lane-end', 'A-lane-start', 'A-spawn']
ZONE_ANCHOR = {'entrance': 'A-orient', 'lineup': 'A-inspect', 'locomotion': 'A-lane-start', 'arena': 'A-arena-centre', 'north_apron': None,
               'stillness': 'A-sit-1', 'north_terrace': 'A-north-vista', 'traversal': 'A-trav-kerbs', 'summit': 'A-summit', 'gate': 'A-gate'}

CAMERAS = [
    {'id': 'CAM-00', 'purpose': 'plan: the whole map from above', 'ortho': True, 'position': [0, 120, 0.01], 'target': [0, 0, 0], 'fov': 50},
    {'id': 'CAM-01', 'purpose': 'arrival: the loop seen from the entrance', 'position': [0, 8, 29.4], 'target': [0, 0, 0], 'fov': 78, 'must_see': ['A-orient', 'arena', 'T-north-c'], 'note': 'map 1.4.0: the 3 m north terrace parapet now stands behind the 7 m walls of S2 and S3, so the stop checks the terrace seen through the gate stair'},
    {'id': 'CAM-02', 'purpose': 'lineup: three figures side by side from the entrance side', 'position': [-29, 3.0, 29.5], 'target': [-29, 1.0, 14], 'fov': 78, 'must_see': ['A-plinth-1', 'A-plinth-2', 'A-plinth-3']},
    {'id': 'CAM-03', 'purpose': 'locomotion: the lane end-on from its west end', 'position': [14.2, 2.6, 24.5], 'target': [38, 0.0, 24.5], 'fov': 70, 'must_see': ['A-lane-start', 'A-lane-end']},
    {'id': 'CAM-04', 'purpose': 'arena: the practice floor from the north terrace', 'position': [0, 14, -29], 'target': [0, 0, 2], 'fov': 75, 'must_see': ['arena', 'A-arena-centre', 'A-pair-a', 'A-pair-b']},
    {'id': 'CAM-05', 'purpose': 'stillness: the meditation circle', 'position': [-19, 9.5, -11], 'target': [-29, 6.5, -19], 'fov': 50, 'must_see': ['A-sit-1', 'A-sit-2', 'A-sit-3']},
    {'id': 'CAM-06', 'purpose': 'traversal: the two kerbs and the block, end-on from the west', 'position': [17.4, 9.0, -12], 'target': [27, 6.2, -12], 'fov': 65, 'must_see': ['kerb-1', 'kerb-2', 'block-1']},
    {'id': 'CAM-07', 'purpose': 'summit: the view back over the grounds', 'position': [36, 16, -22.5], 'target': [0, 1, 4], 'fov': 72, 'must_see': ['arena', 'plinth-2']},
    {'id': 'CAM-08', 'purpose': 'ramp path: the switchback seen from above the lane', 'position': [36, 26, 29.5], 'target': [36, 2, 5], 'fov': 60, 'must_see': ['R1', 'R2', 'R3', 'L2']},
]

doc = {
    'id': 'bare-mountain-proving-grounds',
    'version': '1.5.0',
    'bible': 'Calrunian Environment Art Bible v0.10',
    'status': 'greybox map; validated by validate.mjs, see report.json',
    'supersedes': 'bare_mountain_draft.json 0.1 (draft_unvalidated); map 1.0.0 (its camera stops failed the Bible v0.10 stop rule: seven moved)',
    'intent': 'neutral reusable embodied character validation',
    'regional_context': 'Argyra / Heaven Sect inspiration; canonical placement left undecided (Bible v0.9 leaves it open)',
    'units': {'world': 'metres', 'axes': 'x east, z south, y up; origin at the arena centre on the ground', 'facing_deg': '0 north (-z), 90 east, 180 south, 270 west'},
    'bounds': BOUNDS,
    'metrics': METRICS,
    'levels': LEVELS,
    'zones': ZONES,
    'graph': {'nodes': NODES, 'edges': EDGES, 'zone_anchor': ZONE_ANCHOR, 'primary_loop': LOOP},
    'solids': solids,
    'anchors': anchors,
    'cameras': CAMERAS,
    'kinds': {
        'slab': 'a solid box from y0 to top; its top is ground',
        'disc': 'a solid cylinder from y0 to top; its top is ground',
        'ramp': 'a solid wedge; ground rises from ya to yb along axis',
        'blocker': 'a solid box from y0 to y1 that is never ground (rails, posts, pillars, trunks)',
    },
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(doc, indent=1) + '\n')
print(OUT, len(solids), 'solids', len(anchors), 'anchors')
