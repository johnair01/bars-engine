# Local animation controls

Use the project root as the working directory. Read examples/index.json for the exact names, durations and gait recipes. Each command below creates a new file. Change the output name if it exists.

```sh
python motion.py --list
python motion.py --example 06-wave --out local/turn-wave.json
python motion.py --example chop-wrist --out local/cuts.json
python motion.py --example run --speed 3.42 --seconds 4 --out local/run.bvh
```

## Dispatch

- **Reconstruction** • custom planted-foot input accepts --keys 7, 13 or 21. The selected library contains gait and stored tracks. Leave --keys off when using --example.
- **Gait** • walk at 0.85–1.48 m/s, run at 1.92–4.05 m/s, sprint with its own acceleration. Use --seconds 1.5–9. Run uses the coordinated controller. Sprint does not accept --speed.
- **Tracks** • 06-wave, 04-shoes, tray-stop, run-hello, raise-cup, offer-left, set-case, forward, back, left, right, open, align, sit, chop-wrist. These replay saved trajectories. Use the Hands view on 35. Its knife, cucumber and grip timing come from the matching cutting take.
- **Timed input** • read docs/FORMAT.md. Explicit poses use --input. A full moving trajectory can be loaded directly into the viewer. Passing it to the planted-foot solver will fail.
- **Transfer** • for a user-supplied compatible VRM, append --vrm FILE --avoidance 0.5 and choose an .npz output. This experimental bridge adjusts the arms for supported skirt rigs. Use 0 for no avoidance. The web viewer takes neutral motion JSON only.

## Scene recipe

Use --scene with an editable JSON file the user supplies or you author. A scene has a plain label, seconds in 1.2–18 and an events array. Use side left or right from the actor's perspective. Angles use degrees, distances metres. Times start at 0.01 seconds or later. End each event at least 0.01 seconds before the clip ends. Prefer a short lead and recovery. Check movement/compose.py for limits and accepted fields.

| Kind | Fields beyond kind, at and duration |
| --- | --- |
| look | yaw, pitch, roll |
| nod, shake | amount, cycles |
| bow | amount |
| shift | side, amount |
| wave | side, cycles, size, yaw |
| arm | side, lift, spread, bend, twist, wrist, roll |
| squat | depth |
| rotate | joint, xyz in degrees |
| walk | count, stride, side |

Use at least 0.86 s for an arm gesture. Limit waves to 1.8 cycles/s. A walking scene accepts a single walking passage with 2–14 steps, 0.42–0.92 seconds per step, 0.15–0.54 m stride. Allow 0.24 s before and 0.28 s after it. This route bypasses the planted-foot model. Face controls and arbitrary text-to-motion are outside the portable skeleton interface.
