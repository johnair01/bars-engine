# hoe-bake: Three.js bake A with a rigid hoe

Baker for the hoe tilling clip (ticket cmxnugsaf02krkv9n4zcnh7mo). `bake.html` is the village role clip baker with a hoe pass
added (job option `hoe`): the approved hoe from `/live/homestead-tools-001/tools.js` rides the lead hand, the rear hand is IK'd
onto its rear socket, feet are planted, the clip loops, and the report carries grip drift, foot slide, joint jerk, shaft penetration
and contact timing. Results and gaps: store record `records/hoe-tilling-2of4-bake-a-001`.

Run (needs a static server on :8765 holding `bake.html`, `three/` from `npm pack three@0.170.0`, falling back to the live site for `/live/...`):

    node runhoe.cjs <landmarks.json> job-hoe-till-final.json <out-prefix>      # GLB=1 adds a GLB, SHOTS=<json> adds pictures

Landmarks are the fused MediaPipe file (`hoe-fused.json`, sha256 0a08903bdefec125d44bd2ab79b287dea0dcd1c0657a4aefeb4d3be620f8fd2d).
Not covered by tests; nothing here loads at runtime in the app.
