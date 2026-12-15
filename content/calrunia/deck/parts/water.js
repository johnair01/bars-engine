// Part: the sea and its fog banks. From money gate round 3 (Six-faces-council council/callsheets/stills/2026-10-31-money-gate-3/make/deck.js, the water section).
// The GLSL ShaderMaterial moved to a TSL node material (MeshBasicNodeMaterial) for the three.js 0.187 WebGPU renderer
// (2026-12-15): the same deep/shallow/sky mixing and drifting swells, with the time value as a TSL uniform.
PART("water", "The sea and the fog", "Round 3's water, ported to TSL nodes for WebGPU", () => {
  const uT = uniform(0);
  const waterMat = new THREE.MeshBasicNodeMaterial({ fog: true });
  const P = positionWorld;
  const wave = sin(P.x.mul(0.08).add(uT.mul(0.35))).add(sin(P.z.mul(0.11).add(uT.mul(0.22)))).mul(0.5);
  const dist = length(P.sub(cameraPosition));
  const far = smoothstep(60.0, 260.0, dist);
  const near = smoothstep(10.0, 160.0, dist);
  const base = mix(color(0x6a4676), color(0xc492b2), wave.mul(0.35).add(0.65).mul(near).add(0.35));
  waterMat.colorNode = mix(base, color(0xf4dcd6), far.mul(0.7));
  const water = add(new THREE.PlaneGeometry(3000, 3000), waterMat, 0, -3.2, -300, { rx: -Math.PI / 2, noShadow: true });
  water.receiveShadow = false;
  const banks = [];
  for (let i = 0; i < 34; i++) {
    const x = R(-90, 90), z = R(-150, -40), s = R(10, 26);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: i % 3 ? 0xf2d6da : 0xf8e4d8, transparent: true, opacity: 0.4, depthWrite: false }));
    sp.position.set(x, -2.4 + s * 0.04, z); sp.scale.set(s * 1.6, s * 0.32, 1); into.add(sp); banks.push({ sp, lane: x < -4 && x > -28 && z > -70, k: i / 34 });
  }
  return { update(st) {
    uT.value = st.t;
    const f = st.fog / TH.FOG_MAX; // 0 clear .. 1 thick
    scene.fog.near = 14 + (1 - f) * 30; scene.fog.far = 95 + (1 - f) * 320;
    banks.forEach((b) => { b.sp.visible = b.k < 0.15 + f * 0.85 && !(st.sending != null && b.lane); b.sp.position.x += Math.sin(st.t * 0.05 + b.k * 9) * 0.004; });
  } };
});
