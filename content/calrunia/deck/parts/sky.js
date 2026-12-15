// Part: the stars and the lights. The hand-written dusk sky dome moved to Directed Lighting's physical sky when the deck
// moved to three.js 0.187 WebGPU (2026-12-15): the rig built in deck-page.js owns the sky dome and the sun.
PART("sky", "The sky and the light", "Still B, reused whole; sky dome from Directed Lighting", () => {

// ---- stars ----
{
  const sg = new THREE.BufferGeometry(); const sp = [];
  for (let i = 0; i < 400; i++) { const th = R(0, Math.PI * 2), ph = R(0.35, 1.4); sp.push(1400 * Math.cos(ph) * Math.cos(th), 1400 * Math.sin(ph), 1400 * Math.cos(ph) * Math.sin(th)); }
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  into.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xfff4e0, size: 2.5, sizeAttenuation: false, fog: false })));
}

// ---- lights: directed-lighting drives the shadow-casting sun; the hemisphere light and fill stay in coexist mode ----
into.add(new THREE.HemisphereLight(0xb9a0d8, 0x3a2848, 0.9));
const sun = new THREE.DirectionalLight(0xffc48a, 2.6);
sun.position.set(-60, 30, -120); sun.target.position.set(0, 0, -18);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
into.add(sun, sun.target);
});
