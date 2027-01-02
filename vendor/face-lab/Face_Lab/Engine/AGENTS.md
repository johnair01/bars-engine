# Front and side fitting

Write all interface text, examples, reports, documentation and future agent guides in English. Respond to each user in their requested language. Refer to reference data only as presets. Keep private source names and paths out of all deliverables.

Run the commands in this document from the `Engine` folder with Node.js 20 or later. The linked full-body workflow starts one level up in the package root.

## Full character workflow

Before creating geometry or changing topology, honour the existing density choice or polygon budget. If missing, ask the user in their language for the overall density or limit and wait for the answer. Include the outfit, hair and accessories for a complete character. For a numeric limit, confirm the unit and measurement stage. Inspection alone needs no new choice.

If the user requests high quality, plan a [dedicated finishing pass](../Modeling_Guide.md#plan-a-high-quality-finish) from the outset, including for a single feature or a medium density model. Reserve time for successive renders and corrections within the requested scope.

1. **Fit the face.** Trace the visible skin outline and facial features. Use presets for hidden contours and uncertain depth. Save the fitted face and its reference frame before adjusting the body.
2. **Fit the body.** Keep the face fit and shared neck loop intact. Fit proportions and sections using [Body fitting](../Wrap/README.md#body-fitting). Exclude garments, hair and accessories from measurements. Check the applied values against the request.
3. **Refine the lines yourself.** Overlay the fit on each reference at matching scale and pose. Follow [Editing eye and lip outlines as an agent](#editing-eye-and-lip-outlines-as-an-agent) to trace each opening in six segments. Adjust the handles in `Edit.json` when present. Run the fit again and compare `Report.json` and any `Lines.svg` overlay with the drawing. Check the nose, jaw, neck, shoulders, torso and limb contours. Correct drifting landmarks, proportions and local loops. Recheck the connected cage and the once-subdivided, refitted surface from front, side and oblique views. Record remaining uncertainty before adding layers.
4. **Protect the fitted shape.** Save the refined body. [Check pose changes](../Modeling_Guide.md#preserve-the-fitted-shape-when-posing) on bare hands and feet before dressing. [Trace garment openings and joins](../Modeling_Guide.md#verify-the-garment-structure-before-detailing) on the plain shell before adding trim.
5. **Add clothing, hair and accessories.** Use the corrected mesh in the modelling application. Fit garments to the body. Unless the user already chose a hair method, ask in their language, “Would you like hair built as a mesh with physical thickness or as hair cards?” Wait for their answer before creating hair geometry. Continue independent work while waiting. Record the choice, seat the selected hair geometry on the scalp and attach ornaments to the appropriate layer. Follow [Hair construction](../Modeling_Guide.md#hair-construction). Check ear roots, collar and shoulders with ornaments hidden and restored.
6. **Ask before hiding covered skin.** List regions fully covered by opaque clothing across the intended views and poses. Ask the user in their language whether to keep all skin enabled, hide all listed regions or select specific ones. Honour an existing choice. Keep all skin enabled while awaiting a reply or if the user declines. Use a reversible mask only for approved regions of that outfit. Preserve the complete mesh and restore visibility when the garment comes off. Check openings, motion and export. If the export cannot preserve the mask, retain the intact skin and explain the limitation.
7. **Finish high quality work.** Refine visible geometry and UVs, paint textures and build material-specific shaders. For anime faces use [directional face SDF shading or an equivalent](../Modeling_Guide.md#shade-an-anime-face-with-a-directional-shadow-map). Tune toon shadows, hair highlights, cloth and hardware separately. Run the [render and export checks](../Modeling_Guide.md#review-a-high-quality-delivery) and revise the result.
8. **Verify the evaluated mesh and reopened export.** [Run the boundary sweep](../Modeling_Guide.md#test-every-masked-boundary-from-multiple-angles) for approved cuts. [Record the results](../Modeling_Guide.md#verify-the-fitted-body-and-outfit-before-delivery) for protected shapes, garment structure, coverage and export. Repair failures and repeat affected checks.

For a local revision, preserve accepted work and recheck any dependent layers. Clothing, hair and visibility masks are downstream modelling steps. The fitting commands do not create them.

## Body measurements and slider limits

In **Body fit**, type a measurement directly into its number field to extend the slider. For a custom drag range, open **Edit slider limits**, choose a measurement, set **Min** and **Max**, and select **Apply**. **Default range** restores the original endpoints. Changing the endpoints preserves the current measurement. The range settings last for this session. Turn off **Auto height** to enter centimeters.

The viewer uses percentages for proportions. JSON uses ratios, so 250% becomes `2.5`. Add `body` to a copy of the solved `Fit.json` at the top level. Keep raw observations and `Edit.json` separate. See the [full-body workflow](../Wrap/README.md#agent-task). For example, `"body": {"heightCm": 380, "arm": 2.5, "waist": 0.85}`. Use positive finite numbers. Zero selects automatic height for `heightCm` and minimum volume for `breast` and `glutes`.

Run `node Wrap/fit.cjs --body-ranges` from the project root. For `rangeType: "slider"`, `min` and `max` describe the initial drag range. `manualMax: null` means there is no fixed slider ceiling on direct input. Check `allowZero` for each field. Compare the requested values saved in JSON with `bodyApplied` in the export report. If the low-poly mesh intersects or folds, the solver can move proportions toward the defaults while preserving the requested height. When `bodyAdjusted` is true, hover over the viewer fields to inspect applied values. Check both mesh stages before using extreme proportions.

## Preset notation and information protection

Reference materials used for facial proportions, cross sections, depth, and ear shape are all called **preset**. They are displayed as **preset 01** on the screen and guide, and are represented as `preset` in code and JSON. The four types used for initial cross-section comparison are distinguished as **preset A~D**. The preset number is a public identifier.

- Input shall include only face landmarks, curve coordinates, numerical parameters, and schema-defined items. `estimated` shall contain only keys listed in `optional.estimated` of `node agent.cjs --schema`.
- Do not include developer account, local path and folder name, original filename and model name, or correspondence tables in code, comments, reports, error messages, images, metadata, or tracked files. When describing work, reference only preset numbers and values.
- Before deployment, verify all data included in the viewer, annotations drawn on images, internal names of exported meshes, and all files staged for publication. If identifiable information is found, reorganize it using public-naming conventions and reinspect.

## Using a 2D side view

Select `profileMode: "exact"` only if the user explicitly requests perfect alignment with the side view. Both the provided settings and the generated image default to `features`. Do not switch to precision mode based solely on pixel differences between the side view and the output.

1. Fit 3 upper and 3 lower curves for eyes and lips from the frontal view, maintaining the chin line and nose tip to lip height. Use `face-landmarks/v1` if only the frontal view is available.
2. For a profile, use `face-pair/v1`. Set direction and scale from the bridge at eye level, the visible iris center and the lowest point on the chin. Use the chin for height only. Initialize socket, iris, nose, mouth, cheek and chin depths from 12 presets weighted by frontal proportions. Never copy unobserved depths from another example.
3. Use only the bridge-to-iris distance to place the eye in profile. In `profileArcs`, supply visible curves in order from top to bottom, `bridge`, `underside`, `philtrum`, `upperLip` and `lowerLip`. Keep the forehead, jaw return and mouth corner depth from the preset. Adjust local nose and mouth depth while preserving their heights in the front view.
4. Skip hidden segments. In estimated, mark generated profiles with profile.generated and obscured bridges with profile.bridge. Generated profiles have less influence. Use named curves when present. Otherwise, use silhouette from eye level to the lower lip. Without either input, only iris spacing contributes.
5. In Report.json, inspect depthPrior for the front estimate, sideGuidance for the curve sample counts and iris correction, and differences for large discrepancies. Measure profileArcs error against the original image. Check cheek volume, temples, nasal ridge and lips from oblique, upper and lower views. The viewer uses three landmarks to adjust iris spacing.
6. Precision mode needs 4–128 profile points in silhouette. Only this mode fits forehead and chin depth and the length of the lip line in profile. depthPrior defaults to auto. Use parameters and lock to retain measurements from other views.

```sh
node agent.cjs GuidedExample.json new-guided
node check_guided.cjs
```


## Adjust orbital and eyelid creases separately

Run `node agent.cjs OpalExample.json trial` to output the fitting into a new folder and run `node check_opal.cjs` to verify the independence of two lines and curve deviation. W is half the skin width at eye level.

Compute `W = hypot(right.x - left.x, right.y - left.y) / 2` from the skin landmarks. For a span of 83 px use `frontHalfWidth = 41.5` px. A normalized offset of `0.1 W` is 4.15 px.

1. Fit the six eye segments and the lashes. For the lower crease, set foldGap relative to the upper lid. If the upper orbital crease is visible, divide its height above eye level by W and set orbitFold. Use orbitArch for the inner drop. The default orbitFold of 0 omits this crease. Check both strips at blink values 0, 0.48 and 0.98.
2. In palette 11, use irisBand for iris ring contrast, diamond for pupil shape and pupilWidth for width. Adjust gaze, iris diameter and pupil size separately.
3. In face-pair/v1, enter three upper and three lower lip segments using mouthPaths or mouthControls. Set profilePose to expression. Place the junction of upperLip and lowerLip in profileArcs at the recess between the lips. Measure profileLipDrop downward from the front upper lip center. If the observation falls outside the mouth, register the crease between the lips and move it with the expression. In Report.json, profileArcs.lipRegistration records the upper and lower edges, crease, deviation and depth difference at 9 stations in W. Negative joinDyPx.mouthAt means an upward shift. profileArcs.after uses the original profile. Precision mode derives profileLipDrop from the input unless fixed with lock. Omit the closed-mouth lipCorner in this mode. Use toothPeek for incisor visibility.
4. Inspect upper and lower separately in profileArcs.lipRelief. Subtract the surface depth with lip volume and offset disabled from the actual vertex depth. Record the largest difference as peakW and the vertical distance outward from the mouth edge as distanceW. firstStepW is the distance to the first row. Check that relief tapers toward both corners. Adjust upperRoll and lowerRoll separately.
5. Review frontErrorPx, profileArcs.after, lines, and warnings in Report.json. If the nose tip height differs between front and profile views, compare it at the original angles.

The solver runs locally without a browser or external packages.

```sh
node agent.cjs --schema
node agent.cjs PairExample.json
node agent.cjs PairExample.json run-01
node check_pair.cjs
```

## Editing eye and lip outlines as an agent

```sh
node agent.cjs LinesExample.json lines-01
node agent.cjs lines-01/Edit.json lines-02
node check_lines.cjs

node check_edits.cjs
```

Replay an untouched `Edit.json` in a fresh folder first. Compare `Fit.obj`, `Fit.glb` and `Fit.json` with the initial run. Keep the approved solution intact. If the repeat differs, return to the original observations before changing the curves.

Edit the top-level handles only. Leave `editDefaults` unchanged. The solver ignores generated groups that still match this snapshot. Changing a handle makes that group an explicit input. To retrace the underlying paths, remove the corresponding top-level control group first. Existing explicit controls stay active. Older edits without a snapshot still load as explicit inputs. Regenerate them from the original job to recover the original fitting choices.

For bundled examples compare the current job and its edit with the same engine version. Two archived profile demonstrations explicitly request `exact` and predate the current geometry. The Engine examples use `features` for paired views. See the example notes for the appropriate starting job.

1. When aligning lines only on the existing face, use face-lines/v1. Retrieve the parameters and palette from the previous Fit.json, and provide pixel coordinates for the left and right facial lines at eye level in frame.left and frame.right. Origin is at the top-left, with y increasing downward. Crop the image, align it in scale and position to the face, then input the coordinates. For example, the mouth from the enlarged image is positioned in the same coordinate system as the original face's eyes.
2. Supply eyelids, mouthPaths or both. Each has six paths of 3–2500 [x,y] pairs. Trace the three upper segments first, then the three lower segments in the same direction. Trace the eye on the viewer’s right from inner to outer corner and the mouth from screen left to right. Match adjacent endpoints and both ends of the upper and lower chains. For a closed mouth, copy the upper paths to the lower paths.
3. In `face-pair/v1`, add the frontal paths to the two-view job. Enable `refineEye` for deliberate eye refinement. Keep `profileMode` at `features` unless the user explicitly requests `exact`. Check any profile overlay against the neutral fit. Compare the final eye and lip curves with the frontal drawing after applying the expression.
4. The eyeControls and mouthControls in Edit.json each have 12 pixel coordinates. The first six points are the left end, top division points (two), right end, and bottom division points (two). The last six points are quadratic Bézier control points per segment, ordered as three from top-left and three from bottom-left. In the eyes, the left end corresponds to the inner eye corner. Indexing starts at 0.

| section | start | control | end |
|---|---:|---:|---:|
| top left | 0 | 6 | 1 |
| center top | 1 | 7 | 2 |
| right top | 2 | 8 | 3 |
| left below | 0 | 9 | 4 |
| below center | 4 | 10 | 5 |
| bottom right | 5 | 11 | 3 |

5. For example, to move the center of the mouth down by 2px, increase mouthControls[10][1] by 4. The midpoint of a quadratic curve with fixed endpoints moves half the distance of the control point movement. When editing a double-layered mouth, pair and adjust points 1 with 4, 2 with 5, and 6–8 with 9–11. If control points exist, the path remains unchanged for evaluation. If the path itself is modified, remove the corresponding Controls field and re-estimate.
6. In Lines.svg, colored paths show the target and black paths show the mesh. Check rmsPx and maxPx for segments[0..5] of lines.eye and lines.mouth. The corrections vectors [dx,dy] run from each target sample to the nearest mesh line. Nudge controls in the opposite direction and rerun. Check reverseMaxPx as well. Review alignment and face size if limits or warnings appear. Eyes remain symmetric with constrained center and height. Oversized mouths can trigger correction or a flipped-face error.
7. In the viewer, turn on the top 3 and bottom 3 of the lips and oral tab, and rotate to check. The lip shape example is applied to the current face. In curve mode, the mouth corner position is determined by a line, so the general mouth corner slider turns on again when a default lip line is selected.

## Input Preparation

- Read the required keys, landmark-specific descriptions, and allowable ranges from the result of the first command. PairExample.json provides an input structure example. Replace the positions each time with a new image. The caller specifies the landmarks on the image.
- Input is a UTF-8 JSON file or standard input using '-' instead of a filename. Do not embed image paths or personal information in raw data.
- Use pixel coordinates from the top-left origin. Positive x is to the right, positive y is downward. For frontal points, first define the outer edges at eye level and the chin tip, then add the right eye, brow, and mouth. Fit symmetrically. The jawline is read from top eye level to just before the chin tip along the right outline.
- eyelids are three segments of the upper boundary and three segments of the lower boundary of the white sclera, recorded from inside to outside. Omit if difficult to observe.
- The side profile is defined by the eye level nasal bridge, the center of the visible iris at the same height, and the chin lowest point, with left-right direction automatically determined. The silhouette records one point per height level from top to bottom along the side skin outline, excluding the chin lowest point. The scaling ratios between the two images can differ.
- List obscured and generated features in estimated. Forehead and bridge flags also guide automatic completion. Enter only necessary parameters. The lock list applies to contour and iris-depth refinement after initialization. Default nostril shading is 0.

## Individual curves of the nose and mouth

- In precision mode, first omit profileArcs and lipCorner, and align the overall proportions of the frontal and lateral views. Work with the mouth closed. Use the original pixel coordinates directly, and convert scaling or cropping positions accordingly.
- Insert only the necessary keys into profileArcs. Each value is a sample of 3–96 [x,y] points, with y increasing from top to bottom. Adjacent segments must share the same endpoint and starting point. Omit hidden segments or leave them estimated. Define the full silhouette only in precision mode.
- bridge is the concave start from the eye level nasal bridge to the nose tip, underside is from the nose tip to the curvature point where the lower nose surface bends toward the philtrum, philtrum is the slight inward depression at the philtrum, upperLip is the area where the upper lip retracts and touches the contact line, lowerLip is from the contact line through the lower lip to the chin, chinReturn is from there to the front surface of the chin.
- Separate the outer contour and inner lip line of the lips. If both upper and lower lips were input in precision mode, enter the [x,y] coordinates of the back end of the lip line at lipCorner. Currently, this point controls only the horizontal length. The contact point between the two lips is shared, but the two vertex arrays are separated.
- To retain frontal nose and lip heights, add noseAt and mouthAt to lock. Depth correction uses a cubic spline. Leave meridian0–21 to the solver. Set cornerDepth for mouth corner recession.
- Compare rmsPx, maxPx, dxPx per section in profileArcs.before and after. joinDyPx is the vertical error at the two junction points. seamPx is the projected width of the lip line. If atLimit or warnings exist, recheck coordinates and seam rendering at the same zoom level. Left side of Profile.svg shows the mesh outline right after proportion alignment, right side shows the result after curve correction. Black indicates the actual mesh boundary.

## Hidden Forehead and Nasal Bridge in Precision Mode

- The agent examines the original and side views to indicate the targeted areas. The generated side view does not read the hairline into the skin. upperProfile is default auto; if both sections are unclear, set to hidden; if only the forehead is obscured, set to forehead; if only the nasal bridge is obscured, set to bridge; if both are clearly visible, set to observed. observed disables refinement.
- In auto mode, add profile.forehead to estimated or omit samples higher than 0.23 W above eye level to infer the forehead. Use profile.bridge or bridge.start to infer the nose root. W is half the face width at eye level. The engine does not read images directly.
- For example, set "upperProfile": "hidden", "parameters": {"rootReach": 0.52}. rootReach is the ratio from eye level down to the nose tip. Set it between 0.12 and 0.76 to match where skin starts reappearing. hiddenFore and hiddenRoot define the strength of each curve, with explicit values between 0 and 1 taking precedence over automatic values. Insert a key in lock to disable the automatic correction.
- Omit samples from hidden areas; for essential landmark coordinates at eye level on the nasal bridge, use estimated references. First fit the overall proportions and lower curve, then modify the upper surface while preserving the existing landmark depth defined in upperProfile.datum. estimatedY is a positive W-unit extension above eye level. Horizontal residuals in this extension region are set to null and excluded from RMS calculation. excluded is the number of silhouette samples removed.
- Check that the convex line of the forehead from the side smoothly connects to the concave line slightly above the eye center. Verify the shading at the brow, the connection between the inner eye and the nose bridge, and the adherence of the brow in both frontal and oblique views.

## Lip and Cheek Verification

- The screen-length of lipCorner is a weak constraint. cornerDepth is a coefficient for local mouth corner displacement, capped at the smaller of 8.3% of the total mouth width and 2.1% of facial width. Past large values are also limited. cheekPad adjusts the volume of the mid-cheek region from 0 to 1. Adjust in small increments if necessary and verify with the chin and eye socket.
- cheekCheck measures the lateral cross-section of the skin at the mouth corner and five heights above it, based on facial depth. maxSag is the maximum inward depth from the line connecting the two ends; it serves as a secondary indicator. Local mouth corner creases are allowed, but elongated shadows should be checked in oblique rendering.
- corner_depth_limited indicates the upper limit reached for lip corner adjustment, check_lip_corner checks the length difference of lateral lip lines, and check_cheek_sag refers to the sag evaluation in cross section. The upper limit is not removed when aligning only with lateral views.

## Verification and Saving

- On success, stdout contains true for "ok". On failure, read exit code 1 and the error from stderr, then modify the input. If no save path is specified, only the result report is returned.
- before is the front view initialization right after, after is after additional fitting. frontRmsPx is the front view landmark distance, jawRmsPx is the front view width function, profileRmsPx is the horizontal error of the mesh side cross section. All are in pixels of the input image. A positive horizontal residual means the model is to the right of that point in the screen. clamped is the list of constraints for initial front view fitting.
- Review warnings and per-point residuals. Recheck the view and coordinates for large errors. Protect depth with lock if a generated view conflicts with the original. Landmark error alone cannot establish surface accuracy.
- Use a new destination for each run. `Fit.json` stores solved settings. `Fit.glb` carries the rendered geometry and materials. `Fit.obj` provides geometry for comparison. `Report.json` records the fit. `Preview.png` contains six panels with colour and grayscale views. Inspect the front, three-quarter, profile, high and low angles.
- `Lines.svg` accompanies fitted eye or mouth curves. A landmark-only job can omit it. `Ear.svg` accompanies an ear report. `Profile.svg` requires profile arcs spanning distinct heights. `Edit.json` is available when the run produces editable curves, lash stations or ear handles.

## Feature-guided profile example with blue eyes

- Run `node agent.cjs AzureExample.json azure-test` in the Engine folder. `node check_azure.cjs` verifies whether the forehead depth reverses at the vertex, whether separated contact points match when the mouth is closed, and whether cyan specular reflection alters the geometry.
- This example uses `profileMode` set to `features`. The 360 × 360 frontal view and 1254 × 1254 generated profile have independent pixel frames. Keep `profile.generated` in `estimated`. Compare the eye, nose and lip placement in each frame. Inspect `profileArcs.joinDyPx` and `profileArcs.after` when the report includes them.
- Palette 12 adds cyan reflection glow to a blue iris. parameters.irisGlow ranges from 0 to 1. The iris and upper eyelid are separated so that the glow is obscured when the eyes are closed. When the outer corner of the eye is elevated, the lower lashes are shifted backward along the upper lash line.
- Only use `exact` for a requested full-profile match. In that mode, set `upperProfile` to `observed` for a visible forehead or `hidden` for one covered by hair. Inspect the forehead sweep and chin depth in W. Keep `earPlacement` independent.


### Lashes and eyelid boundary
- The six eyelid segments define the eye opening. Trace the boundary even across gaps in a drawn stroke. Leave the sclera-to-skin transition free of extra outlines where there is no lash.
- `lowerWidth` sets the lower lash band width between `lowerFrom` and `lowerTo`. Set it to zero if the lower stroke is absent. Keep the upper 3D lashes attached through the outer corner.
- Verify that the lashes are not extending beyond the outer edge in frontal, oblique, and half-closed positions.

## Depth estimation when only front and side views are available

- face-pair/v1 uses 12 face presets when depthPrior is omitted or set to "auto". Values derived from oblique data should be specified in parameters and locked for retention in additional optimization. Set depthPrior to "off" when depth has been sufficiently verified across different angles or when reproducing previous results. face-lines/v1 and the existing Fit.json do not perform re-estimation.
- Prioritize frontal proportions and restrict side view representation to visible eye, nose, and mouth lines. Indicate estimation for directions without reference images. Save the generated side view as "estimated" with "profile.generated". First fit each eye and mouth into six segments. Calculate similarity based on chin width and face height, eye position, width, height, and tilt, iris width, nose and mouth positions, and mouth width. Consider variations of the same skin type as a single category.
- Check the depth of the eye socket and the temple slope, iris retraction, based on the gap between the nasal bridge and iris on the side view. Ensure the concavity of the eye socket does not extend past the orbicularis oculi. Examine the horizontal cross section from beneath the eye, extending to the midline of the face, the lip area, and the chin. Adjust the lip position slightly based on the side view lip line. In basic mode, only limitively supplement the preset retraction and current surface difference from a fully open mouth. Do not enforce this value for open mouths or large expressions.
- Fit the nasal ridge and side transitions from the front. Fit the bridge, underside, philtrum and lips separately in profile. Omit hidden curves and undrawn nostrils. If the start of the bridge is hidden, add profile.bridge to estimated.
- The depthPrior.weights in Report.json are preset numbers with weights, and inferred values are automatically adjusted. Check the alignment of the cheek, nasal bridge, and lip areas at front, side, 30°, 45°, 60° angles, and top-bottom oblique views, including facial shading. Review cheekCheck, profileArcs, and warnings together, and adjust values per region if necessary. Verify automatic estimation, manual specification, and front view preservation via node check_depth.cjs.


## Fit with one front view

For a front view alone, use `face-landmarks/v1`. Supply 14 landmarks in `points`. Depth is estimated from 12 presets weighted by frontal proportions. No generated profile is needed. For `face-pair/v1` use visible eye, nose and mouth lines from the side.

```sh
node agent.cjs FrontExample.json front-result
node check_front.cjs
```

- `FrontExample.json` includes landmarks, the jaw contour and six segments each for eyes and lips. See frontJob in `agent.cjs --schema`. Set refineEye to true for finer eyelid fitting. Legacy face.cjs front landmarks use the same depth estimate.
- The nose tip is estimated using the preset protrusion ratio relative to the length from eye level to the chin end. The forehead, nasal bridge, eye socket, iris retraction, and lip-chin positioning are determined using the preset distribution and existing common surface. Reduce lateral face correction for short faces and narrow lips. Do not enforce mouth retraction for widely open mouths.
- Supply known depth values in parameters or exclude them with lock in agent.cjs. Set depthPrior to off to disable inference. Inspect depthPrior.inferred and weights in Report.json. For front-only fitting, after.profileRmsPx is null.
- Check the frontal eyes and mouth, then verify the Preview.png and the viewer's oblique, vertical, and side views. Pay special attention to the nose bridge width, lip contact point, and facial contour. In the viewer's image fitting, preset depth estimation is enabled by default. Side correction primarily adjusts the iris position slightly. When opening a saved model, the estimated values are not reapplied.



## Ear and under-chin fitting

For a new fit, extend the face to the start of the neck. Keep saved values to reproduce an older preset. To extend it, use **Shape → Ears & jaw**. Leave the back of the head and neck open. Each ear root shares 36 vertices with the side of the head.

### Align the ear and chin line from the side view

- Align the ear root to the back end of the jawline. The default is the `preset` of `earPlacement`. Applying only facial shape updates both the ear and the jawline according to the preset. Even when fitting the frontal outline of the ear, the ear depth follows the preset. The ear position does not automatically adjust even if a side-view image or precise side-face fitting is available.
- Set `earPlacement` to `side` only on explicit request with a separate profile. If both views show the ear, supply six frontal curves and the profile pixels in `earSide` for `face-pair/v1`. Use `root` for the midpoint of the front attachment, `rim` for the rearmost point, `lobe` for the lowest point and `jaw` for the start of the neck. Require a visible root and omit other hidden points. If only a side view shows the ear, set earView to side and supply six side curves.
- Use profile ear coordinates only on explicit request. For a generated profile, add profile.generated, profile.ear and, when needed, profile.jaw to estimated. Inspect dx and dy in Report.json under earSide.points. Front-view height takes priority, so check the lobe in particular. Default mode ignores earSide and profile ear curves and records this in auricle.sideIgnored.
- earBase is the depth behind the ear root, earReach is how far the outer ear extends backward, and earSweep is the depth difference between top and bottom. For automatic placement, omit `earBase`, `earReach` and `earSweep` from both `parameters` and `lock`. Supplying or locking a field fixes it during placement. Ensure the jawline follows the ear's position, and verify that the jawline doesn't revert on the lateral and oblique surfaces, and that the cheek does not penetrate the surface.
- Blend the shared skin strips between cheek and ear. Rebuild external deformations if vertex indices change.

### Image with obscured ears

- When fitting a new image, first verify whether the ears are visible from the frontal and available side views. If ears are obscured on both sides, do not guess ear coordinates. Omit earPaths and earControls, or insert six nulls into earPaths without earControls. Do not copy any other example ear parameters or control points.
- Take one rounded ear preset with length, depth, height, position, and end shape, and also retrieve the jawline and neck boundary from the same preset. Set earPoint to 1 if there's evidence of a pointed ear. Keep input values and hidden parameters unchanged. To omit ears, set parameters.ears to 0 and skip the ear line.
- Verify that the preset ID in auricle.presetId of Report.json matches the preset number and applied items in fields. If only part of the ear is visible, prioritize the observed lines. The viewer applies the preset ear to a new image, and after manually adjusting the ear, moving the landmarks on the same image does not alter the adjustment values.

### Agent Input

- `face-landmarks/v1` and `face-pair/v1` include ears. For `face-lines/v1`, set ears to 1 in parameters and supply earPaths or earControls. To use default ears on a face-lab/v1 input, set ears to 1 in face.cjs parameters. Set ears to 0 to reproduce older fits without ears.
- When matching another character, do not copy the example coordinates. Use the eye-level facial half-width W and the height H from eye level to the chin. For a frontal view, set earView to front with the right ear on the screen. If the user specifies side ear position and earPlacement is set to side, input three points on the profile in face-pair/v1 and set earView to side. Ensure both sides have identical shapes.
- Add six segments to earPaths: from the midpoint of the front ear root to the upper ear rim, the farthest ear tip, outer lower part, below the outer ear, through the inner ear, and back to the starting point. Oriented clockwise from the observer's right side as the outer side; for the side view, the back of the head is the outer side. Each segment consists of original pixel [x,y] coordinates ranging from 3 to 512. Adjacent points are shared. Hidden segments are left as null; measure the remaining parts. If only partial visibility is available, first define earLength, earHeight, earPoint, and earY.
- earControls contains six knots followed by six quadratic Bézier control points. In Edit.json, adjust segment i using point 6+i. Explicit controls take precedence. Keep earPaths for evaluation.
- earLength defines frontal projection, earReach specifies rearward extension depth, earHeight and earY set height and vertical position. earPoint establishes the basic curve from rounded to pointed ear. earTilt and earLobe adjust the height of the ear tip and outer ear rim. earRim, earBowl, and earFold control the outer edge width, the indentation inside the ear, and the degree to which the outer ear folds upward. Set an upper limit on the depth of the ear cavity for thin ears. neckCut defines the depth from nasal bridge to neck front boundary at eye level, jawRise specifies the ratio of elevation from jaw minimum point to the boundary.

```sh
node agent.cjs EarExample.json test-ears
node check_ears.cjs
```

### Preset Criteria and Limitations

We compared 12 presets using the bridge at eye level as the origin. We inspected the skin boundary below the chin and the side surfaces of the forehead and temples. Among 11 presets with distinct chin tips and cut boundaries, the median front neck boundary was 0.677 W back and 0.078 H up. These values describe the end of the face mesh.

Record the jaw end depth of the 12 presets in the jawEndW column of Data/EarPresets.csv. For the 5 presets with ears, use the area below the outer ear as reference. Preset 01, with indistinct ear outline, estimates the jaw end and uses a rounded ear shape. The six curves and inner surface are editable approximations.

Check the ear tip and lobe from the front, at 45° and in profile. Inspect behind the ear and under the chin from below and behind. Align any hairline crossing the ear with the root. Leave the rear skin edge open for the back of the head.

### Connection and thickness of the ear

- The root front gradually rises from the cheek and smoothly connects to the inner side of the outer ear. The edge protrudes from the root outward. Looking down from above, ensure there's a deep groove between the cheek and the outer ear. From the back, there should be a natural gap between the outer ear's free edge and the head.
- First match the outer 6-section outline. `earThickness` adjusts the ear's front-back thickness while keeping the outer edge mesh fixed. Default value is 1, range 0.72–1.35. Use the default when viewing from the front. Adjust only when thickness differs on upper or back oblique views. `earRim` controls the rim width of the ear as seen from the front. The thinning toward the ear tip varies according to `earPoint`.
- The preset number in Ears/Sections.csv matches that in Data/EarPresets.csv. Connect the fixed point near the ear root (horizontal 0.99W, rearward 1.01W) to the outermost vertex, level with the eye level at the nasal bridge, and cut vertical cross sections at 74% and 89% of the length. Measure the width between the outer surfaces at 12%, 50%, and 88% of each cross section in units of W. Do not use this to estimate the thickness of the root where skin might overlap.
- The outer ear is shaped as a face-opened semicircle. Start from the top and curve smoothly backward to the outer ear tip, keeping it thick, then gradually lower the height where it meets the cheek. Only adjust the angle and length of long ears to match the reference image. Use six segments for outer fitting, without repeating a closed loop inward.
- The fitting line passing through the front of the ear serves as a landmark for vertex positioning. Ensure the vertical ridge from the cheek to the ear canal does not continue past the end of the outer ear. Adjust both loops smoothly so that the tangent of the cross section gradually transitions from the cheek to the ear canal floor. Verify separately the bright stripe where the brow begins and the padding near the front of the ear rim. Maintain sufficient vertical spacing at the top and bottom of the ear root, and keep the outer knots fixed while aligning the cheek-to-ear canal section in both circumferential and depth directions. Check again in grayscale on the lower edge and side view.
- The outer ear is formed as a single concave surface with the center lowered, smoothly connecting to the face. Do not add any protrusions or ridges in the center. Small cartilage folds and the earhole are detailed in the texture stage. Verify that the skin connects properly from top-to-bottom and side views, ensuring no bulging at the center or penetration into the inner surface.
- At 74% along the root-to-tip distance, the preset central thickness is 0.104 W for the four rounded ear types and 0.051 W for the two long ear types. The new examples are 0.081 W and 0.061 W, respectively. At 89% along the root-to-tip distance, the values are 0.095 W and 0.039 W, respectively. The cross section varies depending on the position passing through the outer ear and concave surface, so during final fitting, both the character's outline and body contours are verified.

### Mask-type boundary fitting

- The face with ears and underchin (`ears: 1`) uses a single open boundary from the forehead top, through behind the ears, to the underchin. It does not create a face covering the neck and back of the head. The previous front-face-only setting extends when ears and underchin are activated.
- Refer to the preset cross-section to establish a shallow horizontal line across the forehead and a gentle vertical line behind the ears. W is half the skin width at eye level. `maskTop` is the height from eye level to the upper sides, set at a default of 1.44 W (range: 1.30–1.58 W), with a central elevation of approximately 0.034 W. `maskBack` is the depth from eye level to the back boundary, set at a default of 1.216 W (range: 1.14–1.31 W).
- Set both values in `parameters`. Keep defaults for hidden boundaries. Only on request, align the top and rear edge in profile, then adjust `neckCut` and `jawRise`. Inspect the jaw return below the ear for folds from below and in profile. Check both ear roots from behind. Use the ear and jaw controls in Shape.



### Check the curvature of the ear rim

After moving the ears backward so that the outer ear tips converge at a single point, verify the lengths and tangent directions of the knots on both sides of the 4th and 5th curves. Even when connecting hidden curves with a preset, ensure the outer ear area does not sharply revert. Check the wire and single-shade rendering along the front slope, side, and back slope, and verify that there is no folding in the rectangular shape connecting the chin to the back of the ear.



## 3D lash guidelines

Generate a 3D eyelash for all faces. Apply the same settings as base face, image fitting, precise cross-section fitting, eyelid fitting, loading, and saving. Set lashSolid to always 1 and omit it from input. Convert previous settings' relaxation value to 1 when loading. Display options such as skin-only view do not affect the saved mesh.

## Fitting individual lash tufts

The default parametric lashes include two upper lashes, one lateral lash near the outer corner, and three lower lashes. Image auto-fitting prioritizes the arrangement of presets with similar eye shape. The number, position, orientation, width, and curve of short lashes are simplified values derived from the 12 frontal outline presets. Lashes that split inside the outer contour and separate decorative lashes are approximations and should be verified per viewpoint.

- To move only the arrangement of small branches while keeping the main body, use 'Branch Pattern Application' in parametric mode. Running it on a preset mesh switches to parametric mode. Each selected branch can be individually modified.
- The agent can specify a value from 1 to 12 for the fitting input's "lashGuide": {"branchPreset": 8}. Individual parameters and locks are maintained, and subsequent target lash endpoints are adjusted via lashGuide.tufts. Set lashPreset to 0 or omit it. The final configuration stores the results in individual lash fields.
- The upper edge is on the upper face, the second curl is on the outer surface of the outer corner of the eye, and the lower edge splits from either the lower line or the outer corner of the eye. Open the face around the root and narrow to a single point at the perimeter, sharing vertices from end to end. If the lower line is omitted, the lower edge is directly embedded into the skin.
- In lashes.branches of Report.json, index values 0~3 are upper lashes, 4~8 are lower lashes, and 9 is the side lash. kind indicates attachment location, root is the model coordinate of the actual lash root, tip is the front-pixel coordinate, and tip3D is the 3D coordinate of the tip. The root is aligned with the nearest face of the main body. Check the wireframe from front, side, and top views, and verify eye closure. If root position or width changes, the connected face may change, so the expression mesh must be regenerated.

## Lash presets

Applying face preset 1~12 together with the eyes loads the corresponding upper lashes. In the 3D viewer, 'Apply with Face' modifies both face and eyes, while 'Apply Lashes' only adds the selected lash shape to the current eye. Enabling mesh flow allows viewing actual triangular faces.

The agent specifies an integer from 1 to 12 in parameters.lashPreset. Each eye is stored independently. When eye shape is identical, the horizontal eye width E is proportionally maintained for frontal outline and face connections. Depth Z is sampled at 33 points on upper and lower eyelids to match skin topology. Along the cross section, the root and projection are distinguished while moving together. The reference depth is automatically corrected, so lashOffsetZ starts at 0. When transferring to different eye shapes, the height difference between upper and lower eyelids is reflected at each vertex for automatic alignment. Remaining errors are adjusted within ±0.2E in height and depth using lashOffsetY and lashOffsetZ. When eye shape differences are significant and only partial lashes appear, a parametric fitting is applied to match the eyelid structure. The outer corner and lower eyelid are verified from front, oblique, and side views, and the upward diagonal wireframe checks for central root elevation and skin penetration. Report.json records the number of vertices and triangular faces for both sides in lashes.sides. Color and creases use the current facial expression. For closed eyes, the eyelid deformation is approximated.

To modify lashes or cross sections directly, set the lashPreset to 0 and use the following approximate fitting. Do not specify both lashGuide and shapes 1 through 12. Images without specified numbers will retain the original automatic fitting.

## Fitting 3D parametric lashes

If lash data is missing in front fitting or basic front and side fitting, start with a preset that closely matches facial and eye proportions. Apply symmetrically to both sides based on the right eye. Basic side and eyelid fitting also uses a 3D cross section. Previous 2D lash shapes are not retained. The tails and tips are matched using 3D lash tabs.

1. First align the six sections of the eyelid. Exclude the brow, eyelid crease, eye socket crease, and additional filaments from the outer boundary measurement. Set the horizontal width from the inner to outer end of the eye as E. If the face has a tilt, establish horizontal alignment based on the two cheeks.
2. In lashGuide.upper, place three pixel coordinates on the top of the main lash at 25%, 50% and 75% of the eye width from the inner corner. Set tip at the outer lash tip. The solver uses Y for width and X to assess error. In depth, supply forward projection from the upper lid in E units at the same three stations. Leave unknown values null. Preserve preset projection when only the front view is available.
3. Adjust additional lashes one by one in lashGuide.tufts. index ranges from 0–3 (top) to 4–8 (bottom). u denotes root position from inner eye corner (0) to outer corner of eye (1), and tip is the pixel coordinate of the lash end. Width and bend represent root width and curvature, respectively, in E units. The second branch at the outer corner of the eye is adjusted using lashFork and forkRise. Actual lash count and positions are matched to the reference image. To remove a lash, set both X and Y of the corresponding tuft to 0 and delete its input coordinates.
4. lowerFrom is the inner end of the lower line. lowerTo is the target position where the line transitions from the outer corner of the eye to the lower line. Limit the transition point to the outer side of the eye to ensure shared cross-section between the outer corner and the lower line. If the line is absent, set lowerWidth to 0 and retain only the stem. If the lower stem is also absent, remove all such stems. If lowerInkSpan is explicitly specified, apply it within the range of the lower line. If new control values are specified, use those values instead.
5. Check lashes in Report.json for presetId, widths and projections at three stations, tip errors and limited fields. A minimum projection can reduce skin interference. Add fixed parameters to lock. Clear old upper and tail targets from Edit.json when changing reference images.
6. Check for kinks at the inner corner, gaps at the outer corner and crease overlap in front, oblique, side and closed-eye views. The upper lash, outer corner and lower line share a single closed volume. Only decorative tufts use separate faces. Preserve connectivity during blinks. Re-export expressions after changing the number of tufts.

7. The upper eyelashes are formed along the eyelid boundary (red), the anterior edge (green), and the upper perimeter (pink) as a triangular cross section. The outer corner extending downward is defined by the lateral boundaries (yellow) and the anterior edge (green), forming a triangular cross section that shares the final triangular cross section with the lower eyelid line, narrowing inward along the lower eyelid line. If no lower eyelid line exists, the outer corner ends at a single point. The protrusion of the outer corner edge is adjusted via parameters.lashCornerDepth. The default value is 0.058 times the eye width, decreasing at the tip and eyelid closure. lashTail is used for horizontal extension.
8. Read the actual coordinates of three vertices at 25%, 50%, and 75% points from Report.json.lashes.sections for the main upper, corner outer, and activated lower eyelash sections. Coordinates are in model space, with upper ordered as bottom–mid–top, and corner and lower ordered as inner–outer–mid. The main upper eyelid line extends continuously to the edge. The face mesh branching downward from this line and the upper face are distinguished by their normals. The edit OBJ shares vertices, while the GLB renders vertices separately by normal direction. In the viewer, enable "3D lashes → mesh flow" and "triangular cross-section" to compare the two central cross-sections at the same scale. Due to altered mesh and vertex ordering, previous expression meshes are not mixed.

9. Separate the vertical width lashT and actual cross-section thickness lashH viewed from the frontal view. Thickness is the vertical distance from the straight line connecting the top and bottom roots of the same cross-section to the contour. This comparison is made using the same reference even if the cross-section is inclined. If only the frontal view is available, maintain the preset thickness. If the attachment surface is ambiguous or decorative elements overlap, reducing reliability, use the preset median value.
10. Set the cross-section thickness at 25%, 50%, and 75% points of lashGuide.thickness in E units. The allowable range is 0.001 to 0.18. If the thickness at these locations is unknown, leave it as null. thickness takes precedence over depth. When directly adjusting protrusion, set lashH to 0 at that point and use lashD instead. Verify the applied results in the report under lashes.stations[].thickness. The depth at the outer corner of the eye decreases toward the end, so the actual mid-thickness differs from the set value.

The following shows an example of the input format. Pixel coordinates are read again from each image.

    "lashGuide": {
      "upper": [[530, 338], [568, 330], [606, 335]],
      "tip": [684, 350],
      "thickness": [null, 0.097, null],
      "tufts": [{"index": 0, "u": 0.62, "tip": [599, 319], "width": 0.064, "bend": -0.008}]
    }

Adjusted vertical width and protrusion, outer corner length per preset to match cross section. Simplified stalk count and placement to represent primary silhouette. Differences in material transparency and iris contrast between facing bilateral eyes are separate fitting targets.


## Full-body base topology

The appearance of the fitted head is verified in the Head_Fitted.glb generated by the texture mode of the full-body base and the Wrap/fit.cjs script. At each stage, solver.appearance(r) matches the skin tone, eyes, brows, and 3D lashes. Confirm that the sclera boundary and inner eyelid loop positions align. Check for white sclera exposure and lash uplift when the eyes are closed, even in oblique views. The skin color in the GLB is vertex color, and the iris is embedded as a PNG. There are no separate parts for the edit head or full-body skin OBJ.

Before inputting body shape, verify fields and ranges using `node Wrap/fit.cjs --body-ranges`. After adjusting the full thickness of arms and legs, fine-tune upperArmWidth, forearmWidth, wristWidth, thighWidth, kneeWidth, shinWidth, and ankleWidth. Set neck length as neck and neck thickness as neckWidth. Adjust wrist and ankle sizes, then verify fingertip and toe sizes. Compare the output bodyApplied with the requested values, and if bodyAdjusted is true, record the items corrected toward default proportions to prevent face mesh overlaps or folding.

See [Body fitting](../Wrap/README.md#body-fitting) and the [example](../Wrap/Body/Sheet03.json). Match the shoulders, pelvis, chin, knees and wrists first. Fit **Rib cage** (`rib`) to the back, sides and underbust. Keep this setting fixed while you adjust **Breast volume** (`breast`). The bust can be wider than the rib cage. Check its outer arc in front view and its depth in profile. Refit the garment and its opening to the new surface, keeping the sternum and back stable. Allow the inner arcs to approach each other while preserving their clearance. Check the underarm transition again after posing the arms. Fit `pelvis` before `glutes`. Exclude clothing and accessories. Keep defaults for hidden areas and flag estimates. Re-read indices after loop insertion. Check the neck, armpits, waist, inner thighs, knees and ankles at both stages.

When attaching a face to a full-body base, follow the [Head Fitting Guide](../Wrap/README.md). Use the 12 landmark points of the low-poly base mesh as reference and align the head and body coordinates and connection order when adjusting neck thickness. First compare the eye, nose, mouth, and ear root areas, from forehead to ear front and back to the chin along the outer loop. Check the loop order and face folding in front view, oblique view, side view, and below the chin.

Omit the fine base guide on the eyelid. Use the existing fitting line once for eyelid creases and treat eye socket creases separately. Preserve the eye opening and inner thickness. Adjust the number and position of lines from outer corner of the eye to the brow ridge based on available margin, and verify the spacing between square faces extending from the forehead to the cheek. Maintain the order of the 36-edge boundary of LowPoly while adjusting eyelid density. After aligning the face, adjust the forehead boundary position to match the frontal bone. Apply Catmull–Clark subdivision once to the full-body skin connected first to the head and body, then refit the parametric skin and eye/lip outlines. The secondary boundary consists of 72 edges in the same order, with the body-shared neck shared by 24 edges. When saving only the head, separate it from the same full-body subdivision result. The default output is the secondary result. When saving only the first iteration, set "low" as the last argument in Wrap/fit.cjs. The number of head vertices varies with shape, so use the fitting result's faces and paths, and do not assume index alignment between expression keys.

In the second fitting of the full-body base, verify the facial boundary and inner loop from ear front through chin to chin tip. On the side view, descend nearly vertically from ear front and curve smoothly below the chin. In the front view, ensure natural continuity and spacing between chin tip left and right. Realign the adjacent cheek and chin-bottom regions, and inspect for overlapping and folding along diagonals and below. Fix the inner chin line midpoint to the target chin tip 3D coordinates and follow the jawline to the outer loop toward the neck. Adjust the vertex spacing and curvature along the neck boundary on both sides. Apply the selected body proportions and subdivide the remaining body. Verify no offset exists in depth and lateral edges at the neck in Wrap/NeckJoined.png. Compare the lowest point of the central cross-section with the chin-bottom curve in the same coordinate system as in Wrap/ChinSection.png. On the side view, separately check the line of cheek transition and the chin-bottom outline from below the ear. Use Wrap/check.cjs to inspect the kinks and spacing between the two loops, referencing the comparison point in Wrap/JawSide.png.

In the full-body base, first perform facial fitting. Adjust the base's forehead-to-occiput proportion based on the width of the outer corners, the distance between the eyebrows and forehead, and the depth of the ear roots. Keep the forehead cross-section line fixed to avoid angular distortion, and smoothly connect the bilateral temporal curvature crossing the boundary. During primary fitting, fix the lower neck shared point and align the upper neck with the relative position of the chin and ear. Re-distribute the spacing of the short segment below the chin to prevent overlapping. Refer to Wrap/BaseHead.png and Wrap/Skull.png, and verify that there is no step or gap along the side, back, or from below to the forehead, brow, and neck base.

In the second fitting, the chin area should be short and rounded, transitioning from the lower jaw to the front of the neck. The neck base should widen from a higher point than the neck front to the back of the head. Check the diagonal wrinkle under the ear and the back of the neck at the angle shown in Wrap/Throat.png. Review the front-back rotation angle in Wrap/Throat.csv and the chin bottom error in Wrap/Chin.csv. Especially for short faces, ensure there is no clustering of bends when transitioning from the chin to the neck.

Along the jawbone boundary beneath the ear, clearly curve the neck inward so it lies inside the jaw. Ensure no overlapping creases form between the jaw and neck by checking both lateral edges from below. View Wrap/Ridge.png and Wrap/RidgeWire.png together, and inspect the depth behind both sides and the neck's lateral position using Wrap/check.cjs.

The length of the chin line should form a smooth, continuous arc from beneath the ear to the chin tip. Check the relationship between the green curve and the red neckline in Wrap/ArcGuide.png. Ensure no sharp corners appear beneath the ear and that the neck front does not shift backward. Wrap/check.cjs verifies the continuity of angles between the chin boundary edges on both sides.
