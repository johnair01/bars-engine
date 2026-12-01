# Concepts and tools considered
Used: python3.13, numpy 2.5.3, Pillow 13 (pinhole projection, painter's-algorithm render, hand-written OBJ and GLB 2.0 writer, edge and dark-mask overlap checks). Operation and evidence of output delta: metrics JSON per iteration.
Considered and rejected: Blender/bpy (not installed), trimesh and scipy (not installed, import failed), any depth-estimation model (none available; not tried), Foundry ontology and prior Bare Mountain tracing (excluded by Condition A, not read).
Concepts used: the five moves only. Time: roughly 10 min setup and image retrieval (3 min of it 429 waits), 15 min writing and running the generator. Failures: Wikimedia 429s; first arch-profile and scipy draft lines were wrong and rewritten. Missing capability: a vision verifier, an image-to-depth tool, and a mesh library for boolean cutouts (arches are placed as prisms in front of a slab, not cut).
Causal leverage is not claimed from this self-report.
