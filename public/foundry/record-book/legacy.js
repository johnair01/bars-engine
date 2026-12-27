/* FROZEN COPY of the Nook book constructor as it stood at b77d6a99 (public/between/coin-table.js lines 128-148), kept only so the harness can prove the factory draws the same book. Do not use in product code. */
import * as THREE from "three";
export function legacyBook(pos, yaw) {
    const g = new THREE.Group(); g.position.copy(pos); g.rotation.y = yaw;
    const cloth = new THREE.MeshStandardMaterial({ color: 0x2b4a78, roughness: 0.95 });
    const tex = (draw) => { const c = document.createElement("canvas"); c.width = 256; c.height = 320; draw(c.getContext("2d"), 256, 320); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const pageL = tex((c, w, h) => { c.fillStyle = "#f2e6cc"; c.fillRect(0, 0, w, h); c.strokeStyle = "rgba(90,60,40,.28)"; c.lineWidth = 5;
      for (let x = w - 40; x > 30; x -= 34) for (let y = 40; y < h - 40; y += 26) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 12); c.stroke(); } });
    const pageR = tex((c, w, h) => { c.fillStyle = "#f4e9d0"; c.fillRect(0, 0, w, h); c.fillStyle = "#3a2418";
      [1, 0, 1, 1, 0, 1].forEach((solid, i) => { const y = 70 + i * 32; if (solid) c.fillRect(56, y, 144, 16); else { c.fillRect(56, y, 60, 16); c.fillRect(140, y, 60, 16); } }); });
    const half = (t, side) => {
      const hg = new THREE.Group(); hg.rotation.z = side * 0.16; g.add(hg);
      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.27), cloth); cover.position.x = side * 0.1; hg.add(cover);
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.188, 0.018, 0.255), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9 })); block.position.set(side * 0.096, 0.014, 0); hg.add(block);
      const pg = new THREE.Mesh(new THREE.PlaneGeometry(0.186, 0.252), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, emissive: 0xfff0d0, emissiveMap: t, emissiveIntensity: 0.22 }));
      pg.rotation.x = -Math.PI / 2; pg.position.set(side * 0.096, 0.0235, 0); hg.add(pg);
    };
    half(pageL, -1); half(pageR, 1);
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.27, 8), cloth); spine.rotation.x = Math.PI / 2; spine.position.y = -0.004; g.add(spine);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.002, 0.16), new THREE.MeshStandardMaterial({ color: 0xa0302a, roughness: 0.7 })); ribbon.position.set(0.01, 0.03, 0.2); g.add(ribbon);
    g.scale.setScalar(1.35); g.rotation.x = 0.55; // propped toward the room, as on a reading stand
    return g;
}
