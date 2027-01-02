# Local Engine Usage

Use 3D lashes on all faces. Presets 1–12 use their corresponding shapes, while preset 0 is a 3D shape that allows adjustment of lashes, tips, and cross section. Even if lashes were previously disabled, loading will switch to the 3D shape.

Check the temple junction using `node Engine/check_temple.cjs`. Compare the normals of 41 points on each side within the 75~95% range of the eye level half-width against the reference points at ±0.002W.

`nostrilShade` adjusts the vertex shading of the nostril across all palettes from 0 to 1. The default and previous setting value is 0. The mesh shape and normals are preserved.

The vertical height of vertical eyes is limited to 1.35 times the horizontal width, with constraints applied to facial height and upper eyelid boundaries. Use the 3D lash controls to set lash length. `chinRound` adjusts the roundness of the chin tip in the frontal view, ranging from 0 to 1 with a default value of 0. Palette 9 provides a cyan iris and golden brow. The landmark for thick brows is set at the lower boundary of the strip center.

When generating the open-mouth export key, pass the reference mesh as the third argument. Adjust the lip region around the mouth corner to the point where the triangular projection area between poses is minimized. Fix the lip free boundary and outer cheek. The package folder checks the base shape, 12 presets, and 5 eye shapes in `node Engine/check_morph.cjs`. This check is limited to the frontal projection of a single open-mouth key.

`Parameters.csv` lists 281 face controls, comprising 68 base and 213 additional controls. The body fitter has 24 independent fields. Follow the [full-body workflow](../Wrap/README.md#agent-task) to transfer a solved face. Previous adjustment values are loaded, and the additional controls are filled with the base values. When the mouth is closed, the boundaries of the two lips meet at the same position while maintaining different vertices and normals. Deformation keys dependent on previous vertex order are regenerated in the new mesh. Check the nose and preset using `node Engine/check_profiles.cjs`, and check the oral region using `node Engine/check_mouth.cjs`. Since oral components traverse depth direction, the eye inspection verifies the triangular spatial area.
## Command line

Run from the package root folder. The second argument is a new folder name that does not yet exist. Abort if the folder already exists.

```powershell
node Engine/face.cjs Model/Face.json Result_Default
node Engine/face.cjs Engine/Landmarks.json Result_Points
```

The first line re-creates the face using adjustment values. The second line aligns with the example synthesis coordinates. The generated folder contains the adjustment values JSON, base GLB, deformed key GLB, cross-section OBJ with faces, and line-only OBJ. When changing values and re-running, specify a new output folder.

## Two inputs

- The `face-lab/v1` format accepts a `parameters` object and a `palette` number. Omitted values are filled with defaults. 0 is purple, 1 is green, 2 is red. 3–7 are pink, magenta, sky blue, pumpkin, and black-purple. 8 uses a combination of blue and gold irises with reflections inside the pupil and soft skin tones. [Parameter ranges](Parameters.csv) are independent ranges. Additional constraints apply to related values such as upper eyelid and iris. Parameter retrieval in the viewer uses the full configuration JSON.
- For `face-landmarks/v1` enter 14 pixel pairs in `points` as shown in the [example](Landmarks.json). Measure rightward and downward from the top left. A `profile` can have a different resolution. Omit `profile` for a front-only fit. Supply depth and other initial estimates in `parameters`.

| key | location |
|---|---|
| left, right | The point where the eye level and the bilateral skin outline meet in the frontal view |
| chin, jaw | symmetric chin tip, right chin line at 72% depth from eye to chin |
| inner, outer | Inner and outer corners of the eye on screen right, at the ends of the visible sclera |
| upper, lower | midway along the horizontal from the outer ends of both eyes to the upper and lower openings |
| iris, limbus | estimated center of the complete iris, right iris border at the same height |
| brow | midway along the eye width, along the lower brow line |
| nose, lip, mouth | symmetric nose tip, lip line center, right mouth corner |
| profile | three pairs in order: nasal bridge at eye level, central iris section visible on horizontal line, chin tip on side view |

Align the coordinate system with the left-right facial outline. If the mid-height of the eyelid differs from the origin or if left-right asymmetry exists relative to the midline, residuals will remain. `rms_px` is the reprojection error across 14 points. `relative_rms` is the error divided by the eye-level skin half-width W. `clamped` indicates features whose values have been altered by geometric constraints.

## Enter six curves directly

Refer to [example](SixArcs.json). Both input formats optionally allow specifying six point sequences in `eyelids`. The sequence order is: upper inner, upper middle, upper outer, lower inner, lower middle, lower outer. Each sequence consists of 3 to 2,500 coordinate pairs. All sequences progress from nose side to outer side. X increases toward the outer side, Y increases toward the top. When using standard screen pixels, invert the Y sign and flip the X for the left eye. Origin and common scaling are arbitrarily set.

Apply landmarks first, then apply six lines. Maintain the horizontal width of one eye while adjusting the vertical width and slope to match the curve. If `keepHeight: true`, also maintain the vertical width. Handle the side reference last. `rms_px` is the residual at the initial landmark fitting. The vertical width and slope after line fitting can be found in `summary.aperture`.

```powershell
node Engine/face.cjs Engine/SixArcs.json Result_Arcs
node Engine/face.cjs Styles/Eye_02.json Result_Eye
node Engine/face.cjs Styles/Ratio_06.json Result_Ratio
```

The `ink` in [Proportion and Eye Shape](library.json) has five eye settings, and the `faces` contains 12 facial adjustment values. You can combine proportion and eye shape without inserting an image.

```js
const { lab, save } = require('./Engine/face.cjs')
const { ink, faces } = require('./Engine/library.json')
const start = lab.limit(faces[2].p)
const eye = ink[1]
const mixed = lab.limit(lab.eyeStyle(start, eye.p, false))
const scaled = lab.resizeEyes(mixed, 0.52)
const result = lab.build(scaled.p, eye.palette)
console.log(scaled.limited, save.counts(result))
```

- If the last argument of `lab.eyeStyle` is true, the eye shape is adjusted to fit the current width and height. The returned raw preset should be passed to `lab.limit` or `lab.build`. The second argument of `lab.resizeEyes` is the target width W.
- `lab.blendForm(start, mixed, 0.45)` reflects the selected shape by 45% from the original settings. Since both inputs apply to the entire configuration, when blending only the eyes, first call `eyeStyle` as in the previous example. The result is a single set of adjustment values with separate color specification. `lab.editorBase(lab.limit(p))` approximates the base ellipse as an editable arc and returns the original setting unchanged if it already has arc influence.
- If `arcMix` is 0, use the basic outline; if 1, use segment curves. `arcSoft` adjusts the softening range near boundaries. `up` and `lo` denote the top and bottom lines. X1 and X2 are horizontal ratios defining the segment boundaries between the two ends. H1 and H2 define the boundary heights. T1~T3 are horizontal positions of quadratic control points within each segment, and B1~B3 are their heights. Height is normalized as the sum of the vertical distances between the two arcs; positive values indicate outward spreading on both sides.
- `reader.extract({data, width, height})` extracts candidates from an RGBA buffer with colored contours. It applies the eye shape to the current settings via `reader.apply(p, candidate, false)`. `reader.paths(six, p)` receives the above six point sequences.
- In `lab.build`, `rims[0]` and `rims[1]` are the 3D eye boundaries on screen left and right. In `lab.lids(p).rim(q, sign, amount)`, q runs from −1 at the inner corner to +1 at the outer corner. Use sign +1 for upper and −1 for lower. Set amount for closure. The function returns X and Y only.

## Check eye and face proportions again

```powershell
node Engine/check_eyes.cjs
node Engine/check_eyes.cjs --full
node Engine/check_eyes.cjs --blend
```

The first command verifies 18 basic presets with open, mid, and nearly closed eyes. The second checks 315 configurations involving proportions and eye shape, including extreme sizes and selective applications, across 11 stages. The third evaluates 550 elliptical transitions and intermediate forms in three stages, comparing results with reversed endpoints and shuffled orders. Validity of vertex coordinates, alignment of skin and sclera boundaries on both sides, orientation of projected faces, consistency of adjustment constraints, and proportional integrity during overall scaling are verified. The inner-facing sclera is excluded from projection direction checks. The separate 3D triangular cross-section test in [Extended Research](../Eye_Forms.md) is not included in this command.

## Use with other programs

```js
const { lab, fit, side, save, compile } = require('./Engine/face.cjs')
const settings = require('./Engine/Landmarks.json')
const { mesh, summary } = compile(settings)
console.log(summary, mesh.p)
const clay = lab.build({ ...mesh.p, cheek: 0.012, turn: 0.01 }, mesh.palette)
console.log(side.measure(clay))
console.log(save.counts(clay))
```

To analyze an image directly, crop the user-selected frontal region, resize it to 384 pixels in width with the original aspect ratio, and prepare it as an RGBA array. `rect` is the selected region in the original image. The example `width` and `height` are dimensions after resizing. A white background is recommended.

```js
const { fit, lab, side } = require('./Engine/face.cjs')
function fromPixels(data, width, height, rect, previous = {}) {
  const initial = fit.estimate({ data, width, height }, rect)
  const fitted = fit.fit(initial.pts, previous)
  const model = lab.build(fitted.p, initial.palette)
  return { model, initial, fitted }
}
// rect = { x, y, w, h } measured in original pixels
```

`initial.pts` contains the coordinates of the original image. You can modify it directly and reinsert it into `fit.fit`. `initial.weak` indicates cases with weak detection evidence. It is not a statistically corrected probability of detection. By substituting the `distance` obtained from `side.target(p, ...profile)` into `side.solve(p, distance)`, you obtain a corrected value reflecting the side profile.

## Check the lateral edge of the nasal bridge again

Run these commands from the Face_Lab folder with Node.js 20 or later. The first checks representative values. The second runs 1,605 checks across the adjustment range. Both run offline.

```sh
node Engine/check_nose.cjs
node Engine/check_nose.cjs --full
```

The output `minimum` is the result of lowering only the protrusion to its minimum in the base form. `maxima` are the per-item maximum values, and `at` indicates the input where these values occur. `reversal_W` refers to the depth where the nasal bridge retracts during forward projection or where the nose tip re-emerges below the tip. `side_excess_W` is the maximum distance by which the lateral skin extends beyond the central line. Both values should be close to zero. `tip_error_W` and `tip_height_error_H` represent the difference between the actual nose tip position in the mesh and the input. `max_turn_deg` is the maximum directional change between adjacent central edges. The evaluation criteria are numerical values adjusted to match the mesh resolution and adjustment range.

## Re-check the surface of the nose and cheek

```sh
node Engine/check_surface.cjs
node Engine/check_surface.cjs --full
node Engine/check_surface.cjs --shell
```

The first command uses 72 combinations. `--full` adds 51 stages of ball transition to 1,296 combinations that modify the roundness of the face, nose width/length/protrusion, and facial length. The third command generates 3,600 inputs with a fixed random seed and checks only the horizontal cross-section of the base mesh with localized lip protrusion. The first two commands allow specifying a JSON file with directly exported adjustment values as the starting point; these values are used as the initial state and then overwritten by each trial's variables, without saving the file or altering the original settings.

- `swing` is measured from eye level to 0.067 H above the mouth center across 46 horizontal cross sections. For each height, the central 26% of the facial width is followed at 1% intervals of the width. The maximum positive deviation from the deepest point encountered during progression is denoted as W. `crest` is the forward deviation from the midline at the same location. For expressions involving significant upper lip elevation, the lip arc should be interpreted in conjunction with the cross sections.
- `fold` is 1 if any face's area is less than or equal to 0 in the front-projected triangular faces or quadrilaterals divided by two diagonals.
- When using both 3D eyelashes and depth keys together, check the gap between the eyelid and the eyeball in mid-expression.
- Round faces are achieved by widening the base with a small nose tip. Adjust the position and angle of the eye socket to calculate the forward movement of the forehead. Fine-tune required sections using B-splines while maintaining the nasal midline, facial width, and frontal boundaries of the eyelid and lip. Skin vertex normals are derived from the tangent plane of the same surface, and at the perimeter, transition to normals calculated per face.

## Configuration

- `model.js` generates eye components separately from the surface. `prior.json` contains aggregated B-spline control point vectors and coefficient arrays. It does not include original vertex data or face indices.
- In the result of `lab.build`, `objs` is an array of parts. `v` is vertex coordinates, `f` is an array of face indices starting from 0, `c` is sRGB vertex color, and `uv` is provided only for the iris. `a.at(x,y)` includes a virtual upper eyelid within the pupil area. Whether a face intersects with the visible surface must be calculated using the mesh.
- `fit.js` and `side.js` handle frontal and optional side inputs respectively. `paint.js`'s image rendering requires injection of a function that creates a Canvas 2D. `export.js`'s file export does not require a canvas.
- `save.contours(model)` and `save.obj(model)` are text files, while `save.glb(model)` is a byte array. `save.glb(model, save.variants(model, lab))` allows inclusion of variant keys. A scaling factor of 0.075 m/W is applied to all saved coordinates.
- Static models are not complete head or face animation rigs. Surface fitting and mesh construction methods are described in the [Analysis Report](../Analysis.md).

## For open mouth and short brows

| Selected adjustment value | Meaning |
| --- | --- |
| `mouthGap` | Gap at the center of the mouth. 0 indicates completely closed |
| `upperRoll`, `lowerRoll`, `lipOffset` | Volume per lip and relative forward displacement of upper lip |
| `toothShow`, `lowerShow`, `tongueLift` | Upper and lower teeth exposure, tongue relative height |
| `profileArc` | Rounded forehead, concave brow, curvature reflecting from nose tip to chin. Maintains frontal eye shape and chin width |
| `cheekSoft` | Blends the width and chin outline with a soft curvature of the cheek and eye area in front-view depth |
| `browBulk`, `browSpan`, `browOffset` | thickness, width, and horizontal position of thin brows. thickness of 0 means default brows |
| foldGap | gap between upper eyelashes and upper eyelid crease |

The basic and extended ranges are read from `lab.bounds` and `lab.detailBounds` respectively. Among the 94 selectable parameters, only specified ones are used; missing values default to those in `lab.details`. If `profileArc` is specified, a face extending below the jaw is generated. In this state, switching values from 0 to 1 maintains the face connection. In previous settings without this key, the original open outline is retained. Additional faces start from the `foreFaces` index of the skin object. Since the front projection's deformation direction is opposite to the front face, each region is checked separately. The front 14-point outline alone cannot determine lip opening or the height of thick brows, so manual correction based on the original image is required. `profilePaths` provides separated cross-sections of the upper and lower skin surfaces when the mouth is open. Configurations with differing component counts at the origin are not merged into the same deformation key.


[Agent Input and Validation](AGENTS.md)
