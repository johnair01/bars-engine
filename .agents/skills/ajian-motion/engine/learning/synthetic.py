"""Generate normalized 41-tick training signals. Uses only a seed and geometry."""
import numpy as np

def generate(n, seed):
    rng = np.random.default_rng(seed)
    t = np.linspace(0, 1, 41, dtype=np.float32)[None, :, None]
    def random(*dims):
        return rng.random((n, 1, *dims), dtype=np.float32)
    def unit(u):
        return u / np.linalg.norm(u, axis=-1, keepdims=True).clip(.0001)
    def pulse(delay, width):
        u = np.clip((t - delay) / width, 0., 1.)
        return u**3 * (10 + u * (-15 + 6 * u))
    # Overlapping strokes. Arm timing, head anticipation and the counterweight
    # have shared causes with separate, small phase differences.
    at = random(1) * .28 - .17
    dur = .24 + random(1) * .60
    finish = .41 + random(1) * .48
    release = (random(1) > .27)
    def drive(d):
        return pulse(at + d, dur) * (1 - release * pulse(finish + d, .63 * dur))
    def axis(yaw, elev):
        return np.concatenate((np.sin(yaw)*np.cos(elev), np.cos(yaw)*np.cos(elev), np.sin(elev)), axis=-1)
    side = random(1)*2 - 1
    lean = drive(.015) * (.65*random(1)-.16)
    yaw = drive(.022) * side * 1.10
    up = axis(yaw, np.pi/2 - lean)
    neck = .80 * up
    clav = np.concatenate((np.cos(yaw), -np.sin(yaw), .17*drive(.025)*side), axis=2)*.296
    head = axis(yaw + drive(-.09)*side*.8, -lean + drive(-.06)*(.81*random(1)-.30))
    hip = drive(-.045)*np.concatenate((.19*side, .24*random(1)-.07, -.16*random(1)), axis=2)
    hips = hip - hip[:, :1]
    arms = []
    for sign in (-1, 1):
        d = random(1)*.13-.05
        amp = (.08+.92*random(1)) * np.where(side*sign>0,1.,random(1))
        cycle = random(1)*3.2+.7
        wiggle = np.sin(6.2831853*(t*cycle+random(1))) * (.08+.52*random(1))
        a = drive(d)*amp
        b = drive(d+.046)*amp
        az = yaw + sign*(.42 + random(1)*.81 + a*(random(1)*1.6-.89))
        el = -1.44+.42*random(1) + a*(.52+1.93*random(1)) - lean
        fore = el + (.14+random(1)*.74) + b*(random(1)*1.63 + wiggle)
        upper = .52 * axis(az, el)
        distal = .48 * axis(az*.58 + yaw*.42 - sign*(.15+b*random(1)), fore)
        arms.extend([upper + distal, upper])
    x = np.concatenate(arms + [neck-clav, neck+clav, neck+.29*up, .39*head, hips], axis=2)
    return x.astype('f4'), (.9+random(1)*3.8).ravel()
