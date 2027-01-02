# Character factory: a drawn outfit goes onto any body

One command takes a traced outfit and its sheet, fits it on several Face Lab bodies, and lets OpenCV judge the result
against the drawing.

```bash
pip install -r requirements.txt            # numpy, opencv, pillow, bpy (Blender as a Python module); Node 22
python3 factory.py --trace traces/a2-training-wrap.json --sheet <Round 5A sheet.png> --head <head.blend> --out out/
```

About five minutes on a CPU. `--head` is optional; without it the render is body and clothes only.

## Inputs
| Input | What it is |
|---|---|
| `--sheet` | The drawing. Her bible sheet is private and is **not** in this repo. Round 5A is store file `foundry-file-b91f3fb9078d66431358531db19afc224b48ea4a361394f89d14cd8e75ca2b51`. |
| `--trace` | One JSON per outfit: chin and floor rows, how far the figure is turned, and a rough polygon round each garment. Making one is the only hand step. |
| `--bodies` | Body presets (`bodies.json`): Face Lab range settings by name. The first one is the body the fit is solved on. |
| `--face` | The Face Lab input every body shares (`face.json`), so all bodies keep one neck. |
| `--head` | A `.blend` holding the head object named in `head-gc01.json`. This folder does not build heads. |

## Steps, in order
1. `fit-bodies.mjs` fits each preset with the vendored Face Lab.
2. `outfit.py trace` has OpenCV (GrabCut) cut each garment out of the drawing. **Look at `trace-check.png` first.**
3. `pose.py` lowers the arms to the drawn angle.
4. `outfit.py fit` solves how loose the cloth is until built widths match drawn widths. `wear` builds it on each body.
5. `stance.py` tries arm and leg angles and keeps the ones that overlap the drawing best.
6. `render.py` renders; `judge.py` scores; the cloth is re-dyed until its colour matches the drawing.

## Reading the judge (`judge.png`, `score.json`)
In the third panel grey is agreement, red is drawn but missing, blue is ours but not drawn.
`overall` averages outline, garment overlap and inner line detail. Colour is left out because the loop dyes to it.
The numbers are lenient: any standing figure overlaps a drawing of a standing figure a good deal.
Use them to compare one run with the next. A person's eye decides whether it looks right.

## Every view and every body (`judge-views.png`, `views-score.json`)
`judge_views.py` judges each figure the sheet holds: the A2 front and back, and the six "same outfits, different
bodies" figures, each against its own body preset. It needs no hand trace, only the figure's box in `views.json`.
Each view scores material zones, shape (widths, hem, cuff) and line work; `overall` is their geometric mean.
It is stricter than `judge.py`, which now only drives the re-dye loop. Check the last two panels of each cell: they
show how the drawing and our render were read, and a wrong reading there makes a wrong score.
The drawn male figures wear our female head and frame, which costs points that no cloth change can win back.

`art-request.md` lists the sides nobody drew and the figures too small to judge detail. It cites the store pictures listed in `views.json`, by id and sha256, and says what each one governs.

## What it does not do yet
- Only one outfit family: wrap tunic, sash with two tails, trousers, shin wraps, boots, sleeves, bracers. A trace must
  use these part names. A long coat or armour needs a new builder in `outfit.py`.
- No skeleton, no textures, no export of one finished model file.
- Cloth is smooth with a few modelled folds; the drawing's seams, piping and layered lapel are missing.
- The broad body tears slightly at the shoulders.

## Credit
Bodies come from Face Lab in `vendor/face-lab`. Where players see them, show: "Anime Character AI Guide by toyxyz,
https://github.com/toyxyz/Anime-Character-AI-Guide, CC BY 4.0."

## Close views, one sheet per view, and part by part rounds
Each view also writes `sheets/<view>.jpg`: the view and its materials on top, then the collar, sash knot, shin wraps and
boots cut at the same box from the drawing and from our render, each with its own score. Look at these sheets, not the
averages. Boots and bracers are their own material (brown leather), read by their slight yellow, so a drawn boot is no
longer counted as shin wrap. Run with `BEFORE=<last kept views-score.json>` and `parts-compare.json` names every part
that scored worse than last time (roll it back) and every part that held or improved (keep it).

## The six close views (`detail_views.py`)
`python3 detail_views.py views.json <turnaround-dir> <out-dir>` judges our slender front and back renders against the
construction sheet `A2-details.png` (sha256 checked): collar, sash knot and boots with shin wraps, front and back. Both
are read into the same materials, and each part scores on how much of each material it holds. It cannot see layout:
a shin that is one tan sleeve and a shin with crossed tan straps over brown leather hold a similar mix, so read
`detail-views.jpg` beside the number.

Turnaround pictures are not kept in git. Pass their folder with `--turnarounds`; `views.json` names each file, its sha256 and
where each figure stands.
