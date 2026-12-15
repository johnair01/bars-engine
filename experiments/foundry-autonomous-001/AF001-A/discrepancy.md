# Numeric checks and discrepancy log (frame-space, vs the reference photo, 4 px edge tolerance, dark threshold 45)

| iter | tris | edge precision | edge recall | dark IoU low L/C/R | dark IoU up L/C/R |
|---|---|---|---|---|---|
| 1 | 60 | 0.602 | 0.048 | 0 / 0 / 0 | 0 / 0 / 0 |
| 2 | 684 | 0.781 | 0.234 | 0.89 / 0.69 / 0.84 | 0.90 / 0.49 / 0.92 |
| 3 | 852 | 0.757 | 0.226 | 0.86 / 0.65 / 0.82 | 0.90 / 0.49 / 0.92 |

Iteration 3 did not improve the numbers (edge precision and lower-arch IoU slipped slightly). I report that as is.
Dark IoU for the arches is near-circular: openings were placed from the same pixel boxes the check reads, so it tests projection and rendering, not understanding of the scene.

Misses, from the side-by-side (out/it3_side_by_side.png):
1. Foreground piers are flat dark slabs filling too much of the frame; the photo shows carved piers with capitals and a visible left wall ledge.
2. Cornice and gallery read as a flat grey block; the photo has an overhanging, deeply carved, multi-tier gallery.
3. Pool is too wide near the camera and has no stepped ledges that read; no reflection or tile grid.
4. Centre upper window (IoU 0.49) lacks its recessed balcony interior; centre lower bay's inner arch is not matched.
5. No ceiling, no side wall depth recession, no carved ornament. Colours are flat material swatches, not matched to the photo.
Visual acceptance: UNVERIFIED (no independent verifier; my own reading of the side-by-side is that the arch rhythm and tier layout match and the rest is a blockout).
