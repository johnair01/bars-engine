"""Steady neutral rig running. One continuous step clock drives support and arm swing.

+Z is forward. Side is -1 for left and +1 for right. Distances are metres,
phase is in radians and the rig's pitch/yaw/roll inputs are degrees.
"""
import numpy as np
from numpy import cos, pi, sin

from . import locomotion
from .actor import armkey, md, span, universal, val
from .motor import bound, bump, handBasis
from .rig import align, chain, mv, rad, tr, vec


def _wave(t):
    # Slow, repeatable variation independent of frame rate and clip duration.
    return .68*sin(2.44*t + .43) + .26*sin(4.12*t - .77) + .117*cos(6.3*t)


def _foot(x, side, beat, stance, length):
    """Keep the landing mark fixed through support, advancing it only in swing."""
    first = int(side < 0)
    k = 2*np.floor((beat - first)/2) + first
    elapsed = beat - k
    swing = bound((elapsed - stance)/(2 - stance))
    # Remap the time in support to the kit's existing foot rocker curves.
    u = .338*bound(elapsed/stance) + .662*swing
    angle, toe, lift, progress, flare = locomotion.footart(side, u, True, length)
    progress = bound(progress - .018*bump(swing, .81, .096)*span(swing, .48, .70, .86, 1.))
    lift *= 1 + .151*bump(swing, .433, .233)

    def mark(i):
        return side*(.041 + .0014*sin(1.08*i)), side*(4.04 + .49*sin(1.17*i))

    x0, yaw0 = mark(k)
    x1, yaw1 = mark(k+2)
    z = (k + .5*stance - .045 - beat[0] + 2*progress)*length
    yaw = md(yaw0, yaw1, progress) + side*1.28*flare
    turn = yaw1 - yaw0
    arc = 2*length*sin(.5*rad*turn)*progress*(1 - progress)
    out = side*(.030 + .019*abs(turn)/55)*flare - .84*arc
    mid = .5*rad*(yaw0 + yaw1)
    pivot = locomotion.rocker(side, angle, toe)*locomotion.rollweight(u, 1.)
    ankle = x.V(md(x0, x1, progress) + out*cos(mid) + pivot*sin(rad*yaw),
                locomotion.floor_pitch(side, angle, toe) + lift,
                z - out*sin(mid) + pivot*cos(rad*yaw))
    # Performer.feet adds the remaining 31% of hip yaw.
    pole = .69*yaw + side*(1.41 + 2.14*flare)
    return ankle, (angle, yaw, 0), pole, toe


def _body(x, speed, beat, rate, stance, phase, lead, intensity, drift):
    # Match height and vertical velocity at both ends of the flight parabola.
    t, length = x.t, speed/rate
    u = beat % 1
    half_air = (1 - stance)/(2*rate)
    spring = sin(pi*bound(u/stance))
    support = -9.81*half_air*stance/(rate*pi)*spring - .0083*spring**2
    air = .5*9.81*half_air**2*(1 - 4*((u - stance)/(1 - stance) - .5)**2)
    h = .850 - .07*(length - 1.098) + np.where(u <= stance, support, air)
    h += .00094*sin(1.56*t + .27)
    lateral = .0147*sin(phase + .406) + .00184*sin(2.36*t)
    forward = speed*t - .0062*sin(2*phase - .46)

    # Pelvis and chest counter-rotate. Only a fraction reaches the head.
    twice = 2*phase
    hip = (7.4 + .96*sin(twice - .69) + .24*x.breath,
           -6.96*cos(phase - .052) - .73*sin(twice + .46),
           3.54*sin(phase + .48))
    chest = (7.8 + .91*sin(twice - .69) + .34*x.breath,
             (11.9 + 3.4*intensity)*cos(phase + lead - .145) - .91*sin(twice + .115) + .61*drift,
             -2.91*sin(phase + .31))
    head = (2.34 + .72*sin(twice - .76) + .32*x.breath,
            1.41*cos(phase + lead - .54) + .91*_wave(.82*t),
            -1.19*sin(phase - .24) + .56*drift)
    back = tuple(md(a, b, f) for a, b, f in zip(hip, chest, (.61, .445, .46)))
    neck = (.58*chest[0] + .28*head[0] + .77 + .32*drift, md(chest[1], head[1], .44),
            .5*chest[2] + .47*head[2])
    x.spine(lateral, h, forward, hip, back, chest, head, neck)
    feet = [_foot(x, s, beat, stance, length) for s in (-1, 1)]
    x.feet(*(f[0] for f in feet), angs=[f[1] for f in feet], poles=[f[2] for f in feet])
    for toe, (_, angles, _, pitch) in zip((72, 86), feet):
        x.D[toe] = x.A(pitch, angles[1])


def _clear_hips(x, side, p):
    """Rotate the arm as a unit near the hip, retaining the solved elbow and grip."""
    arm = armkey(side)
    wrist = arm + 2
    frame = x.A(y=x.hip[1])

    def gap(j, radius):
        lateral, height, depth = mv(tr(frame), p[wrist+j] - x.root).T
        return (.068 + radius - side*lateral - .073*((depth - .002)/.143)**2
                - .052*((height - .003)/.193)**2)

    # Smooth maximum across wrist, thumb and fingers avoids switching contact points.
    probes = [(0, .136), (13, .122), (14, .117), (3, .099), (6, .097), (12, .091)]
    excess = .014*np.logaddexp.reduce([gap(j, r)/.014 for j, r in probes])
    excess += .0038*bump(p[wrist][:, 1] - x.root[:, 1], .028, .108)
    lever = np.maximum(.294, p[arm][:, 1] - p[wrist][:, 1])
    angle = 10.95*np.tanh(.023*np.logaddexp(0, excess/.023)/(lever*rad*10.95))
    adjust = frame @ x.A(z=side*angle) @ tr(frame)
    for j in range(arm, wrist + 16):
        x.D[j] = adjust @ x.D[j]


def _arm(x, side, phase, lead, intensity, drive, drift):
    j = armkey(side)
    wave = _wave(.89*x.t + .73*side)
    theta = phase + (pi if side < 0 else 0) + lead + side*.032 + .045*wave
    amplitude = 1 + .019*side + .037*wave + .024*drift
    reach = -cos(theta - .174)
    lift = side*.44*drift + .9*sin(theta + .73) + .42*cos(2*theta - .14) + .69*reach
    x.D[j-1] = x.D[3] @ x.A(0, -side*(1.2 + 4.76*reach*amplitude),
                              side*(lift + .42*x.breath + .24*wave))

    # Close to the ribs on the backswing, then cross inward on the forward swing.
    arm = 16.1 + 4.6*intensity + (20.1 + 15.9*drive)*cos(theta)*amplitude + 1.7*sin(2*theta + .57)
    bend = (88.6 + 5.8*intensity - (9.85 + 3.77*drive)*cos(theta + .108)
            + 7.86*cos(2*theta - .45) + 2.35*sin(3*theta + .55) + 1.68*drift)
    outer = rad*(13.2 + .79*intensity + 6.73*reach - 1.94*sin(theta + .1) - 1.57*cos(2*theta - .48))
    lat = np.clip(-.13 - (.44 + .085*drive)*reach + .079*sin(theta - .17)
                  - .037*sin(2*theta - .67), -.74, .41)
    plane = np.sqrt(1 - lat**2)
    # Solve for the forearm pitch that preserves the desired 3D elbow angle.
    c = (cos(bend*rad) - sin(outer)*lat)/(cos(outer)*plane)
    fore = arm - np.arccos(np.clip(c, -.97, .97))/rad
    wrist = rad*(fore - 1.5 - 5.2*reach + 6.6*sin(theta - .34))
    palm = np.clip(lat - .153 + .075*sin(theta - .63), -.81, .48)

    def direction(pitch, lateral):
        depth = np.sqrt(1 - lateral**2)
        return x.V(side*lateral, -cos(pitch)*depth, -sin(pitch)*depth)

    for k, basis, goal in (
        (j, x.A(arm, -side*12, -side*13), direction(arm*rad, sin(outer))),
        (j+1, x.A(fore, -side*(16 - 21*lat), -side*30), direction(fore*rad, lat)),
    ):
        x.D[k] = align(mv(basis, vec(k+1)), goal) @ basis
    index = x.V(-side*(.595 + .088*drift + .25*sin(theta - .38)), -sin(wrist), cos(wrist))
    x.D[j+2] = handBasis(j+2, direction(wrist, palm), index)
    x.fingers(side, .319 + .021*(.78*wave + .24*drift + .28*x.breath))
    x.hand[side] = val(1, .519 + .069*intensity + .068*sin(theta - .45) + .030*drift)


def generate(speed, duration):
    x = universal(duration, 342, hz=120)
    x.breath = sin(1.537*x.t + .89)
    rate = 3.01 + .445*(speed - 3.42)  # steps per second
    stance = .604 - .073*(speed - 3.42)  # fraction of one step, not a full stride
    beat = .155 + rate*x.t
    phase = pi*beat
    drift = _wave(x.t)
    intensity = bound((speed - 2.75)/1.30)
    lead = .559 + .086*intensity + .045*drift
    _body(x, speed, beat, rate, stance, phase, lead, intensity, drift)
    for side in (-1, 1):
        _arm(x, side, phase, lead, intensity, speed/3.42, drift)
    p = chain(x.root, x.D)
    for side in (-1, 1):
        _clear_hips(x, side, p)
    blink = span((x.t + .79) % 3.161, 2.15, 2.228, 2.247, 2.367)
    x.expression = np.column_stack((blink, .994*blink, .148 + .019*x.breath,
                                    .014*sin(2.4*x.t + .64), x.z + .089, x.z + .159, .32 + .033*drift))
    return x
