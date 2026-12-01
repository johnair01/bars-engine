// Living Sculpture Compatibility 001: the two adaptations of the old cultivation figure (outfit A2, training wrap).
// A1 = surface only (palette, matte, broad colour regions, painted value bands, normal-snapped facets). No vertex moves.
// A2 = A1 plus bounded geometry: recipe parameters (looser cut, closed collar, underwrap, fuller trousers) and three
//      bone/vertex scale moves (head, hands, hair mass). Every move is a number another villager can take.
import * as THREE from 'three';

// Art Bible v1.0 round 3A training-wrap palette, read off references/03a.png and 05a.png (cream tunic, slate trims and
// trousers, brown bracers, tan wraps) and Vesper's own cloth values
const BIBLE = { cream: '#d3c6ab', slate: '#575a6c', trouser: '#4c4e5c', bracer: '#5a4232', wrap: '#a89676', shoe: '#3a2c24', jade: '#7fa58a', hair: '#2e2420' };
// old part colour -> Bible colour (the A2 outfit's own hexes in parts.json)
const REMAP = { '#cfc5b0': BIBLE.cream, '#3c4658': BIBLE.slate, '#a39377': BIBLE.wrap, '#857660': '#8a7a5e', '#2a2522': BIBLE.shoe, '#4a3b2e': BIBLE.bracer, '#7fa58a': BIBLE.jade };

export function lookFor(state) {
  if (state !== 'A2') return {};
  const def = { piece: 'outfit-a2-training-wrap-lsc', name: 'training wrap, Living Sculpture cut (diagnostic)', pieces: [
    { p: 'trousers', color: '#3c4658', loose: 0.06, ...(globalThis.LSC_TR || {}) },
    { p: 'legwraps', color: '#a39377', band: '#857660', ease: 0.04, ds: 0.03 /* round 2: wraps stand clear of the trouser; below 0.04 the tube tears */, ...(globalThis.LSC_WR || {}) },
    { p: 'shoes', color: '#2a2522' },
    { p: 'robe', color: '#cfc5b0', trim: '#3c4658', hem: 0.36, ease: 0.04, flare: 0.09, folds: 0, sleeve: 'narrow', /* round 2: no painted bracer; a short sleeve leaves no forearm shell to paint it on */ foldN: 11, hemBand: 0.04, collarW: 0.055,
      shell: { crossBelowApex: -0.02, collarW: 0.05, ease: 0.03, armEase0: 0.02, armEase1: 0.035, smooth: 400, taubin: true, cuff: 0.5 /* round 2: 3A's sleeve stops at the elbow */, ...(globalThis.LSC_SH || {}) }, ...(globalThis.LSC_ROBE || {}) },
    { p: 'sash', color: '#3c4658', h: 0.085, tails: 0.4, pendant: '#7fa58a', ...(globalThis.LSC_SASH || {}) },
    { p: 'hair', style: 'topknot' }] };
  return { walker: { outfit: 'A2', outfitDef: def, underwrap: true } };
}

const KEEP = 0.06; // how much of the old painted fold value survives
const hex = c => '#' + c.getHexString();
function snapColours(geo, palette) {
  const C = geo.attributes.color; if (!C) return;
  const pal = palette.map(([a, b]) => [new THREE.Color(a), new THREE.Color(b)]);
  const c = new THREE.Color();
  for (let i = 0; i < C.count; i++) {
    c.fromBufferAttribute(C, i); let best = null, bd = 1e9;
    for (const [a, b] of pal) { const d = (a.r - c.r) ** 2 + (a.g - c.g) ** 2 + (a.b - c.b) ** 2; if (d < bd) { bd = d; best = b; } }
    // keep a little of the old value (a painted stroke, not a flat fill), but at a fifth of its strength
    const lum = (c.r + c.g + c.b) / 3, blum = (best.r + best.g + best.b) / 3 || 1, t = THREE.MathUtils.clamp(lum / blum, 0.6, 1.4);
    const k = KEEP; C.setXYZ(i, best.r * (1 + (t - 1) * k), best.g * (1 + (t - 1) * k), best.b * (1 + (t - 1) * k));
  }
  C.needsUpdate = true;
}

// the painted-sculpture shading: normals snapped toward the nearest of 160 directions (carved planes, a shader step,
// no vertex moves), soft value bands, a low world-space brush mottle, matte everything
const FIB = 64;
const FOLD_KEEP = globalThis.LSC_FOLD ?? 0.25;
function sculpt(mat, { snap = globalThis.LSC_SNAP ?? 0, mottle = 0.06, bands = globalThis.LSC_BANDS ?? 0.3 } = {}) {
  if (mat.userData.lsc) return; mat.userData.lsc = true;
  mat.roughness = 1; mat.metalness = 0; if ('sheen' in mat) mat.sheen = 0; if ('clearcoat' in mat) mat.clearcoat = 0;
  const prev = mat.onBeforeCompile; // the kit's own paint hooks (trim bands, bracers, hair strands, cleavage shade) run first
  mat.onBeforeCompile = (s, r) => {
    if (prev) prev.call(mat, s, r);
    // round 2: the kit's painted fold strokes, quantised by the value bands, read as dirty smudges on the tunic; cut to a quarter
    if (s.uniforms && s.uniforms.uFoldA) s.uniforms.uFoldA.value *= FOLD_KEEP;
    // round 2: the painted trims take the Bible slate too (uniform colours, not vertex colours)
    for (const u of ['uCollarC', 'uHemC']) if (s.uniforms && s.uniforms[u] && s.uniforms[u].value.getHexString() === '3c4658') s.uniforms[u].value = new THREE.Color(BIBLE.slate);
    s.vertexShader = 'varying vec3 vLscW;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvLscW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = 'varying vec3 vLscW;\n' + `
float lscH(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
float lscN(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(lscH(i),lscH(i+vec3(1,0,0)),f.x),mix(lscH(i+vec3(0,1,0)),lscH(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(lscH(i+vec3(0,0,1)),lscH(i+vec3(1,0,1)),f.x),mix(lscH(i+vec3(0,1,1)),lscH(i+vec3(1,1,1)),f.x),f.y),f.z); }
vec3 lscSnap(vec3 n){ float best=-2.0; vec3 b=n; for(int k=0;k<${FIB};k++){ float y=1.0-2.0*(float(k)+0.5)/${FIB}.0; float r=sqrt(1.0-y*y); float t=2.39996323*float(k);
  vec3 d=vec3(cos(t)*r,y,sin(t)*r); float c=dot(n,d); if(c>best){best=c;b=d;} } return b; }
` + s.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 wn = normalize(inverseTransformDirection(normal, viewMatrix)); vec3 sn = lscSnap(wn);
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(sn, 0.0)).xyz), ${snap.toFixed(2)})); }`)
      .replace('#include <opaque_fragment>', `{ float L = max(1e-4, dot(outgoingLight, vec3(0.299,0.587,0.114))); float q = L * 3.5;
  float Lq = (floor(q) + smoothstep(0.3, 0.7, fract(q))) / 3.5; outgoingLight *= mix(1.0, Lq / L, ${bands.toFixed(2)});
  outgoingLight *= ${(1 - mottle / 2).toFixed(3)} + ${mottle.toFixed(3)} * lscN(vLscW * 9.0); }
#include <opaque_fragment>`);
  };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|lsc' + snap + mottle + bands;
  mat.needsUpdate = true;
}

export function apply(state, X, THREE_) {
  const F = X.F;
  const SETS = { shoes: ['#2a2522'], trousers: ['#3c4658'], legwraps: ['#a39377', '#857660'], robe: ['#cfc5b0', '#3c4658', '#4a3b2e', '#ebe5d6'], underwrap: ['#e8dfcf'], sash: ['#3c4658'] };
  const TO = { ...REMAP, '#ebe5d6': BIBLE.cream, '#e8dfcf': '#e3d9c4', '#3c4658~trousers': BIBLE.trouser };
  for (const pt of X.parts) {
    const base = pt.name.replace(/[LR]$/, '').replace(/-shell$/, ''), isHair = /^hair(-cap|-long)?$/.test(pt.name);
    const set = SETS[base];
    if (isHair) snapColours(pt.geo, [['#000000', BIBLE.hair], ['#ffffff', '#4a3a32']]);
    else if (set) snapColours(pt.geo, set.map(h => [h, TO[h + '~' + base] || TO[h] || h]));
    for (const m of [pt.mesh, pt.back]) if (m && m.material) [].concat(m.material).forEach(x => sculpt(x));
  }
  F.root.traverse(o => { if (o.isMesh && o.material) [].concat(o.material).forEach(x => sculpt(x, o === F.mesh ? { snap: globalThis.LSC_SKIN ?? 0, mottle: 0, bands: 0.15 } : {})); });
  if (state === 'A2') {
    // proportion: the Bible's figures carry a larger head and hands than the realistic UBC body
    F.bones.head && F.bones.head.scale.setScalar(1.09);
    for (const s of ['L', 'R']) F.bones['wrist' + s] && F.bones['wrist' + s].scale.setScalar(1.12);
    // hair mass: every hair part pushed out 4% from the skull centre; the bun (the top 6 cm of the hair) grown 40% about its own centre
    const hc = new THREE.Vector3(); F.bones.head.getWorldPosition(hc); hc.y += 0.09 * (F.stature / 1.75);
    let top = -1e9; const W = [];
    for (const pt of X.parts) if (/^hair(-cap)?$/.test(pt.name)) { const P = pt.geo.attributes.position; for (let i = 0; i < P.count; i++) top = Math.max(top, P.getY(i)); W.push(pt); }
    const bunY = top - 0.06 * (F.stature / 1.75), bc = new THREE.Vector3(); let n = 0;
    for (const pt of W) { const P = pt.geo.attributes.position; for (let i = 0; i < P.count; i++) if (P.getY(i) > bunY) { bc.x += P.getX(i); bc.y += P.getY(i); bc.z += P.getZ(i); n++; } }
    bc.divideScalar(Math.max(1, n));
    for (const pt of W) { const P = pt.geo.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); if (v.y > bunY) v.sub(bc).multiplyScalar(1.4).add(bc); else v.sub(hc).multiplyScalar(1.04).add(hc); P.setXYZ(i, v.x, v.y, v.z); }
      P.needsUpdate = true; pt.geo.computeBoundingSphere(); }
    F.root.updateMatrixWorld(true);
  }
}
export function partNames(X) { return X.parts.map(p => p.name); }
