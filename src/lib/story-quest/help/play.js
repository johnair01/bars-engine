// Plays the villagers' days inside a three.js world. It takes the same host object as the other story pages (live/play.js names its parts), so
// host-village.js and host-commons.js run it unchanged. The rules are in runner.js, built from src/lib/keepers/visit.ts.
// @ui-bible ui-aesthetic-sheet003-controls-b, global-user-ui-bible-living-grammar-010-mobile-author-refine-001
import { VOICES, PEOPLE, start, pack, talk, choose, rest, next, over } from './runner.js';
import { makeUi, daySheet, morningSheet, endSheet } from './ui.js';
export async function mountQuest(host, quest, binding, { save, onChange } = {}) {
  const T = host.THREE, RM = matchMedia('(prefers-reduced-motion: reduce)').matches, ui = makeUi(), P = binding.places;
  let S = start(save), to = null, near = null, shot = null;
  const spot = id => { const p = P[id], a = p.person ? host.person(p.person) : new T.Vector3(p.at[0], 0, p.at[1]); return a ? new T.Vector3(a.x, host.groundAt(a.x, a.z), a.z) : null; };
  const set = s => { S = s; paint(); if (onChange) onChange(S, pack(S)); };

  // ---- each villager's plot, and the thing they are making ----
  const mats = new Map(), mat = c => mats.get(c) || mats.set(c, new T.MeshStandardMaterial({ color: c, roughness: .85 })).get(c);
  const mk = (g, geo, c, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, mat(c)); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const box = (g, c, w, h, d, x, y, z) => mk(g, new T.BoxGeometry(w, h, d), c, x, y, z), rod = (g, c, r, h, x, y, z) => mk(g, new T.CylinderGeometry(r, r, h, 7), c, x, y, z), ball = (g, c, r, x, y, z) => mk(g, new T.SphereGeometry(r, 12, 9), c, x, y, z);
  const WOOD = 0x7a5232, SOIL = 0x4b3020, GREEN = 0x5d9a48, STONE = 0x9a9284, STRAW = 0xd6a94a, WHITE = 0xf0ead6, BRASS = 0xc79a45, IRON = 0x3d3a38;
  const CROP = { // one grown plant of each crop, about as tall as it stands in a row
    beans: g => { rod(g, WOOD, .02, .8, 0, .4, 0); [.2, .42, .62].forEach((y, i) => ball(g, GREEN, .1, i % 2 ? .05 : -.05, y, 0)); },
    gourds: g => { ball(g, GREEN, .1, -.1, .08, 0); ball(g, WHITE, .13, .05, .13, .02); ball(g, WHITE, .075, .05, .3, .02); },
    mint: g => { [[-.08, 0], [.08, .04], [0, -.08], [.02, .09]].forEach(([x, z]) => mk(g, new T.ConeGeometry(.08, .3, 6), 0x4fae6a, x, .15, z)); },
    canes: g => { [[-.07, 0], [.06, .05], [.02, -.07]].forEach(([x, z]) => rod(g, 0xb7a65a, .022, 1.1, x, .55, z)); },
    husks: g => { [[-.07, 0], [.07, .03], [0, -.06]].forEach(([x, z]) => { rod(g, STRAW, .012, .55, x, .28, z); ball(g, STRAW, .06, x, .6, z); }); },
    rushes: g => { [[-.08, 0], [-.02, .06], [.05, -.04], [.09, .04]].forEach(([x, z]) => { rod(g, 0x5f8a4a, .012, .8, x, .4, z); rod(g, 0x6b4426, .025, .14, x, .82, z); }); }
  };
  const THING = { // what each villager wants, made with help and made alone
    gate: (g, ok) => [-.5, 0, .5].forEach(x => { rod(g, WOOD, .03, .7, x, .35, 0); if (ok) { ball(g, WHITE, .15, x, .8, 0); ball(g, WHITE, .09, x, 1, 0); } }),
    road: (g, ok) => { box(g, WOOD, .8, .06, .5, 0, .5, 0); for (const x of [-.34, .34]) rod(g, WOOD, .03, .5, x, .25, 0); mk(g, new T.CylinderGeometry(.18, .13, .22, 14), ok ? IRON : WHITE, 0, .64, 0); if (ok) for (const x of [-.06, .07]) mk(g, new T.ConeGeometry(.06, .16, 6), 0x4fae6a, x, .82, 0); },
    tea: (g, ok) => { box(g, WOOD, 1.3, .06, .6, 0, .55, 0); for (const x of [-.58, .58]) rod(g, WOOD, .03, .55, x, .27, 0); for (let i = 0; i < (ok ? 6 : 1); i++) mk(g, new T.CylinderGeometry(.09, .05, .07, 12), WHITE, -.42 + (i % 3) * .42, .62, i < 3 ? -.14 : .14); },
    joiner: (g, ok) => { box(g, WOOD, 1.1, .07, .36, 0, .45, 0); for (const x of [-.5, .5]) { box(g, WOOD, .08, .45, .3, x, .22, 0); rod(g, WOOD, .035, 1.9, x, .95, -.2); } for (let i = 0; i < (ok ? 6 : 4); i++) { const r = box(g, ok ? 0x8f8a4a : 0xb7a65a, .19, .05, .95, -.52 + i * .21, 1.92, 0); r.rotation.x = .16; } },
    seed: (g, ok) => { box(g, SOIL, 1.3, .12, .5, 0, .06, 0); [-.45, -.15, .15, .45].forEach(x => { const c = new T.Group(); CROP.husks(c); c.position.set(x, .1, 0); c.rotation.z = ok ? 0 : -.35; g.add(c); if (ok) rod(g, 0xb7a65a, .02, .9, x + .06, .5, .04); }); if (!ok) { const s = rod(g, STRAW, .015, 1.3, 0, .4, .06); s.rotation.z = Math.PI / 2; } },
    lamp: (g, ok) => [-.5, .5].forEach((x, i) => { rod(g, WOOD, .04, 1.5, x, .75, 0); mk(g, new T.CylinderGeometry(.13, .15, .05, 10), BRASS, x, 1.5, 0); const lit = ok || !i, f = ball(g, lit ? 0xffd98a : 0x4a453c, .12, x, 1.64, 0); if (lit) { f.material = f.material.clone(); f.material.emissive.set(0xffb347); } })
  };
  const props = {}, seated = new Set();
  for (const id of PEOPLE) { const g = new T.Group(), bed = new T.Group(), thing = new T.Group(); g.add(bed, thing); g.visible = false; host.scene.add(g); props[id] = { g, bed, thing, was: '' }; }
  function seat() { for (const id of PEOPLE) { if (seated.has(id)) continue; const a = spot(id); if (!a) continue; const q = props[id]; for (const [o, [dx, dz]] of [[q.bed, P[id].bed], [q.thing, P[id].thing]]) o.position.set(a.x + dx, host.groundAt(a.x + dx, a.z + dz), a.z + dz); q.g.visible = true; seated.add(id); } }
  function paint() {
    for (const p of S.village.people) {
      const q = props[p.id], rows = Array.from({ length: 4 }, (_, i) => { const x = p.farm.slots[String(i)]; return x && x.plant ? (x.plant.ripe ? 7 : x.plant.tendedDays) : -1; }), key = rows.join() + (p.finished ? (p.alone ? 'a' : 'h') : ''); if (q.was === key) continue; q.was = key;
      q.bed.clear(); rows.forEach((d, i) => { const x = -.33 + (i % 2) * .66, z = -.3 + (i > 1) * .6; box(q.bed, SOIL, .56, .1, .5, x, .05, z); if (d < 0) return; const c = new T.Group(); CROP[VOICES[p.id].life.farm.grows](c); c.position.set(x, .1, z); c.scale.setScalar(.25 + .75 * d / 7); q.bed.add(c); });
      q.thing.clear(); if (p.finished) THING[p.id](q.thing, !p.alone);
    }
  }
  const beam = new T.Group(); { const glow = o => new T.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: o, side: T.DoubleSide, depthWrite: false }), c = new T.Mesh(new T.CylinderGeometry(.16, .3, 7, 16, 1, true), glow(.2)), r = new T.Mesh(new T.RingGeometry(.75, .92, 40), glow(.7)); c.position.y = 3.5; r.rotation.x = -Math.PI / 2; r.position.y = .05; beam.add(c, r); beam.visible = false; host.scene.add(beam); }

  // ---- talking ---- They turn to you and the camera comes round to their face, above the sheet (canon/mechanics/npc-talk.yaml).
  function face(id) {
    const f = host.figure(P[id].person); if (!f || !host.rig || shot) return; host.talk && host.talk(P[id].person, true);
    const A = host.avatar().position, at = new T.Vector3(f.position.x, host.groundAt(f.position.x, f.position.z) + 1.5, f.position.z), away = new T.Vector3(A.x - at.x, 0, A.z - at.z); if (away.lengthSq() < .01) away.set(0, 0, 1); away.normalize();
    const clear = c => { const d = c.clone().sub(at), ray = new T.Raycaster(at, d.clone().normalize(), .45, d.length()); ray.camera = host.camera; const skip = new Set([host.avatar(), beam]); return !host.scene.children.some(o => { if (!o.visible || skip.has(o)) return false; for (let q = f; q; q = q.parent) if (q === o) return false; try { return ray.intersectObject(o, true).some(h => !h.object.isSkinnedMesh && !h.object.isSprite); } catch { return false; } }); };
    const spots = [2.45, 1.9, 1.5].flatMap(d => [21, -21, 45, -45, 75, -75].map(a => at.clone().addScaledVector(away.clone().applyAxisAngle(new T.Vector3(0, 1, 0), a * Math.PI / 180), d).setY(at.y + .13)));
    shot = { id, f, at, to: spots.find(clear) || spots[0], from: host.camera.position.clone(), look: host.camera.getWorldDirection(new T.Vector3()).multiplyScalar(3).add(host.camera.position), t: 0, yaw: host.rig.yaw }; host.rig.free = true; host.hold && host.hold(true);
  }
  function leave() { ui.hide(); if (!shot) return; host.talk && host.talk(P[shot.id].person, false); host.rig.free = false; host.hold && host.hold(false); host.rig.yaw = shot.yaw; shot = null; }
  function meet(id) {
    const t = talk(S, id); face(id);
    ui.show({ name: VOICES[id].name, text: t.line, picks: t.picks, two: t.picks.length > 3, on: p => { const r = choose(S, id, p); set(r.visit); if (p === 'more') return meet(id); if (r.line) return ui.show({ name: VOICES[id].name, text: r.line, picks: [{ id: 'bye', label: 'Goodbye' }], on: leave }); leave(); } });
  }
  function sheet() { ui.show({ ...daySheet(S), two: true, on: p => { if (p === 'close') return ui.hide(); const r = rest(S); set(r.visit); ui.show({ ...morningSheet(S, r.news), on: ending }); } }); }
  function ending() { if (over(S) && !S.ended) ui.show({ ...endSheet(S), on: () => { ui.hide(); set({ ...S, ended: true }); } }); else ui.hide(); }
  ui.cue.onclick = sheet; ui.act.onclick = () => { if (!near) return; if (near === 'farm') host.go(P.farm.page, pack(S)); else meet(near); };

  // ---- every frame ----
  const fw = new T.Vector3(); let last = performance.now(), lift = 0, slide = 0;
  function lens(dt) { // while the sheet is up the picture moves, so the person you talk to stays in view
    const c = host.renderer.domElement, w = c.clientWidth, h = c.clientHeight, up = shot && h > w ? Math.min(.4, ui.sheet.offsetHeight / h * .66) : 0, left = shot && h <= w ? (ui.sheet.offsetWidth + 14) / 2 / w : 0;
    if (!lift && !up && !slide && !left) return; const ease = (a, b) => (RM || Math.abs(b - a) < .003 ? b : a + (b - a) * Math.min(1, dt * 6)); lift = ease(lift, up); slide = ease(slide, left);
    if (lift || slide) host.camera.setViewOffset(w, h, w * slide, h * lift, w, h); else host.camera.clearViewOffset(); host.camera.updateProjectionMatrix();
  }
  function tick(now) {
    requestAnimationFrame(tick); const dt = Math.min(.05, (now - last) / 1000), A = host.avatar(); last = now; if (!A) return; seat();
    if (shot) { shot.f.rotation.y = Math.atan2(A.position.x - shot.f.position.x, A.position.z - shot.f.position.z); A.rotation.y = Math.atan2(shot.at.x - A.position.x, shot.at.z - A.position.z); shot.t = RM ? 1 : Math.min(1, shot.t + dt / .45); const k = shot.t * shot.t * (3 - 2 * shot.t); host.camera.position.lerpVectors(shot.from, shot.to, k); host.camera.lookAt(shot.look.clone().lerp(shot.at, k)); }
    lens(dt); to = next(S); const busy = host.busy() || ui.open, d = id => { const p = spot(id); return p ? Math.hypot(p.x - A.position.x, p.z - A.position.z) : 99; };
    near = busy ? null : [...PEOPLE, 'farm'].map(id => [id, d(id)]).filter(x => x[1] < 2.6).sort((a, b) => (b[0] === to.to) - (a[0] === to.to) || a[1] - b[1])[0]?.[0] || null;
    document.body.classList.toggle('oq-near', !!near); ui.act.hidden = !near; if (near) { const l = near === 'farm' ? P.farm.act : 'Talk to ' + P[near].who; if (ui.act.textContent !== l) ui.act.textContent = l; }
    const p = spot(to.to); beam.visible = !!p && !ui.open && !S.ended; if (!p) return; beam.position.copy(p); host.camera.getWorldDirection(fw);
    const a = Math.atan2(p.x - A.position.x, p.z - A.position.z) - Math.atan2(fw.x, fw.z), far = d(to.to); ui.point(S, S.ended ? 'All six have finished' : to.cue, S.ended ? 'press here to see how it went' : far < 2.6 ? 'here' : Math.round(far) + ' m away', S.ended ? null : -Math.atan2(Math.sin(a), Math.cos(a))); if (host.busy()) ui.cue.hidden = true;
  }
  // There is no `finished` here on purpose: a host that sees it hands the screen back to its own panels, and the player still has six people to visit.
  paint(); document.body.classList.add('oq-on'); requestAnimationFrame(tick);
  return { get state() { return S; }, get open() { return ui.open; }, get near() { return near; }, get ended() { return !!S.ended; }, get to() { return to; }, get shot() { return shot; }, set, spot, meet, sheet, props, next: () => next(S) };
}
