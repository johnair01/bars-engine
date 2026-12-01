/* The Record Book factory (Nook Asset Decomposition 001, Decompose Creation).
   The book the Nook shelf holds, recovered from public/between/coin-table.js book(pos, yaw) at source commit b77d6a99 and
   made callable on its own. Geometry, material colours and the two canvas page textures are copied unchanged; what was
   Nook placement (position, yaw, the 1.35 scale, the 0.55 prop-up tilt) now lives with the caller, in PLACEMENTS below.
   Intrinsic frame: metres, origin at the spine, y up, the open book lying flat with its covers sloping 0.16 rad up from
   the spine, pages facing +y, the spine along z. No DOM beyond the canvas for page textures (injectable as makeCanvas),
   no room, hearth, shelf, hit-test, persistence or page logic. The book's pages and divination stay in iching/book.js. */
import * as THREE from "three";

export const RECIPE = Object.freeze({
  id: "record-book-open",
  sourceCommit: "b77d6a9953872b420ef1e2b0287425aabf913b71",
  sourceFile: "public/between/coin-table.js",
  sourceLines: "128-148 (book(pos, yaw))",
  cloth: 0x2b4a78, clothRoughness: 0.95,
  cover: [0.2, 0.012, 0.27], block: [0.188, 0.018, 0.255], blockColor: 0xe8dcc0, blockRoughness: 0.9,
  page: [0.186, 0.252], pageRoughness: 0.9, pageEmissive: 0xfff0d0, pageEmissiveIntensity: 0.22,
  hingeLift: 0.16, spine: { radius: 0.012, length: 0.27, y: -0.004 },
  ribbon: { size: [0.012, 0.002, 0.16], at: [0.01, 0.03, 0.2], color: 0xa0302a, roughness: 0.7 },
  articulation: { closedAngle: Math.PI, stackLift: 0.047, spineScaleClosed: 2.46, spineYClosed: 0.0235, ribbonClosed: [-0.02, 0.0235] },
  texture: { w: 256, h: 320, left: { bg: "#f2e6cc", mark: "rgba(90,60,40,.28)", lineWidth: 5 }, right: { bg: "#f4e9d0", ink: "#3a2418" } },
});

/* where a context puts the book: the Nook's own prop-up (as the still has it) and a flat reading table */
export const PLACEMENTS = Object.freeze({
  nook: { scale: 1.35, tiltX: 0.55 },
  table: { scale: 1.35, tiltX: 0.0 },
});

const defaultCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

export function makeRecordBook(opts = {}) {
  const R = RECIPE, T = R.texture, makeCanvas = opts.makeCanvas || defaultCanvas;
  const g = new THREE.Group(); g.name = "RecordBook";
  const cloth = new THREE.MeshStandardMaterial({ color: R.cloth, roughness: R.clothRoughness });
  const tex = (draw) => { const c = makeCanvas(T.w, T.h); draw(c.getContext("2d"), T.w, T.h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const pageL = tex((c, w, h) => { c.fillStyle = T.left.bg; c.fillRect(0, 0, w, h); c.strokeStyle = T.left.mark; c.lineWidth = T.left.lineWidth;
    for (let x = w - 40; x > 30; x -= 34) for (let y = 40; y < h - 40; y += 26) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 12); c.stroke(); } });
  const pageR = tex((c, w, h) => { c.fillStyle = T.right.bg; c.fillRect(0, 0, w, h); c.fillStyle = T.right.ink;
    [1, 0, 1, 1, 0, 1].forEach((solid, i) => { const y = 70 + i * 32; if (solid) c.fillRect(56, y, 144, 16); else { c.fillRect(56, y, 60, 16); c.fillRect(140, y, 60, 16); } }); });
  const half = (t, side) => {
    const hg = new THREE.Group(); hg.name = side < 0 ? "LeftHalf" : "RightHalf"; hg.rotation.z = side * R.hingeLift; g.add(hg);
    const cover = new THREE.Mesh(new THREE.BoxGeometry(...R.cover), cloth); cover.position.x = side * 0.1; hg.add(cover);
    const block = new THREE.Mesh(new THREE.BoxGeometry(...R.block), new THREE.MeshStandardMaterial({ color: R.blockColor, roughness: R.blockRoughness })); block.position.set(side * 0.096, 0.014, 0); hg.add(block);
    const pg = new THREE.Mesh(new THREE.PlaneGeometry(...R.page), new THREE.MeshStandardMaterial({ map: t, roughness: R.pageRoughness, emissive: R.pageEmissive, emissiveMap: t, emissiveIntensity: R.pageEmissiveIntensity }));
    pg.rotation.x = -Math.PI / 2; pg.position.set(side * 0.096, 0.0235, 0); hg.add(pg);
    return hg;
  };
  const hgL = half(pageL, -1), hgR = half(pageR, 1);
  const sp = R.spine;
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(sp.radius, sp.radius, sp.length, 8), cloth); spine.rotation.x = Math.PI / 2; spine.position.y = sp.y; g.add(spine);
  const rb = R.ribbon;
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(...rb.size), new THREE.MeshStandardMaterial({ color: rb.color, roughness: rb.roughness })); ribbon.position.set(...rb.at); g.add(ribbon);
  /* Open/close articulation (Nook Asset Decomposition 001, round 2, his B on nook-record-book-look-1: "a version that opens and closes").
     open = 1 is the approved open book, bit for bit; open = 0 is the closed book lying flat: the right half has swung over the left on
     the spine, lifted by the stack so the two page blocks meet, the spine rounds out to the thickness of the stack, and the ribbon
     leaves between the pages. In between, the hinge angle, the lift, the spine and the ribbon move together. */
  const A = R.articulation, stackLift = A.stackLift;
  const setOpen = (t) => {
    t = Math.max(0, Math.min(1, t)); g.userData.open = t;
    hgL.rotation.z = -R.hingeLift * t;
    hgR.rotation.z = A.closedAngle + (R.hingeLift - A.closedAngle) * t; hgR.position.y = stackLift * (1 - t);
    const k = 1 + (A.spineScaleClosed - 1) * (1 - t);
    spine.scale.set(k, 1, k); spine.position.y = sp.y + (A.spineYClosed - sp.y) * (1 - t);
    ribbon.position.set(rb.at[0] + (A.ribbonClosed[0] - rb.at[0]) * (1 - t), rb.at[1] + (A.ribbonClosed[1] - rb.at[1]) * (1 - t), rb.at[2]);
    return g;
  };
  g.userData.setOpen = setOpen; setOpen(opts.open === undefined ? 1 : opts.open);
  if (opts.placement) place(g, opts.placement);
  return g;
}

/* apply a placement (scale and prop-up tilt) to a book; position and yaw are the caller's own */
export function place(book, p) { book.scale.setScalar(p.scale); book.rotation.x = p.tiltX; return book; }
