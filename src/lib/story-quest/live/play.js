// Plays a quest inside any three.js world. The world hands over a small host object and keeps its own walking, camera and people.
// host { THREE, scene, camera, renderer, avatar(), rig, person(id) -> Vector3, groundAt(x, z), busy(), tight(), zone(), travel(zone),
//        hold(on) keeps the world's own camera still, figure(id) -> Object3D, talk(id, on, beat), go(page, save), plot(view) -> [x, z] on the homestead }
// A place in a binding is a spot in this world, a person, or a `page`: another world the save walks to.
import { check, compile, start, view, act, standing, pack, placeOf, stopOf } from './runner.js';
const CSS = `
.oq,.oq *{box-sizing:border-box}.oq[hidden]{display:none!important}
.oq{font-family:ui-rounded,"Nunito",system-ui,sans-serif;color:#2f2118}
#oq-cue{position:fixed;z-index:60;left:0;right:0;margin:0 auto;width:fit-content;top:calc(10px + env(safe-area-inset-top,0px));max-width:min(calc(100vw - 132px),340px);min-height:44px;display:flex;align-items:center;gap:10px;padding:6px 14px;border-radius:16px;background:linear-gradient(#fbf1e0,#f1e2c8);border:1.5px solid #b8914a;box-shadow:0 3px 10px #0005;pointer-events:none}
#oq-cue b{display:block;font:600 16px/1.15 Marcellus,Georgia,serif}#oq-cue small{font-size:12.5px;color:#5b4433}
#oq-cue i{flex:none;width:22px;height:22px;display:grid;place-items:center;font-style:normal;color:#7a5316;font-size:18px}
#oq-act{position:fixed;z-index:61;left:0;right:0;margin:0 auto;width:fit-content;bottom:calc(172px + env(safe-area-inset-bottom,0px));min-height:52px;max-width:86vw;padding:10px 24px;border-radius:26px;border:1.5px solid #f0d088;background:linear-gradient(#5a3825,#33201a);color:#fff3da;font:700 17px/1.2 ui-rounded,"Nunito",system-ui,sans-serif;box-shadow:0 4px 14px #0007;touch-action:manipulation}
#oq-sheet{position:fixed;z-index:120;left:0;right:0;bottom:0;max-width:520px;margin:0 auto;padding:16px 18px calc(18px + env(safe-area-inset-bottom,0px));border-radius:20px 20px 0 0;border:1.5px solid #b8914a;border-bottom:0;background:linear-gradient(#fbf1e0,#f1e2c8);box-shadow:0 -6px 22px #0006;max-height:62dvh;overflow:auto}
#oq-sheet h2{margin:0 0 4px;font:600 20px/1.2 Marcellus,Georgia,serif}#oq-sheet h3{margin:0 0 6px;font:700 13.5px/1.2 ui-rounded,"Nunito",system-ui,sans-serif;color:#6b4a1e}#oq-sheet p{margin:0 0 14px;font-size:17px;line-height:1.4}
#oq-sheet .r{display:grid;gap:8px}#oq-sheet .r.n{grid-template-columns:1fr 1fr}
#oq-sheet button{min-height:50px;padding:10px 14px;border-radius:25px;border:1.5px solid #f0d088;background:linear-gradient(#5a3825,#33201a);color:#fff3da;font:700 16px/1.2 ui-rounded,"Nunito",system-ui,sans-serif;touch-action:manipulation;display:flex;align-items:center;justify-content:center;gap:9px}
#oq-sheet button i{flex:none;width:14px;height:14px;border-radius:50%;border:1.5px solid #fff3da}
#oq-sheet dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0 0 14px;font-size:16px}#oq-sheet dt{color:#5b4433}#oq-sheet dd{margin:0;font-weight:700}
#oq-act:focus-visible,#oq-sheet button:focus-visible{outline:3px solid #7a5316;outline-offset:2px}
#oq-dots{display:flex;gap:5px;margin:0 0 10px}#oq-dots i{flex:1;height:5px;border-radius:3px;background:#d8c29a}#oq-dots i.on{background:#7a5316}
@media (min-aspect-ratio:1/1){#oq-sheet{left:auto;right:14px;bottom:14px;width:min(380px,42vw);border-radius:20px;border-bottom:1.5px solid #b8914a;max-height:calc(100dvh - 20px)}#oq-act{bottom:calc(40px + env(safe-area-inset-bottom,0px))}}
@media (min-aspect-ratio:1/1) and (max-height:480px){#oq-sheet{bottom:10px;padding:12px 16px;width:min(420px,44vw)}#oq-sheet p{margin-bottom:10px;font-size:16px;line-height:1.3}#oq-sheet button{min-height:46px;padding:8px 10px}#oq-sheet .r{gap:6px}}
@media (min-aspect-ratio:1/1) and (max-height:350px){#oq-sheet{width:min(420px,60vw)}#oq-sheet .r.n{display:flex;flex-wrap:wrap}#oq-sheet .r.n button{flex:1 0 auto;font-size:15px;gap:6px}}
`;
const LOAD = [1, 0.8, 0.58]; // walking speed with no sack, one, two
export async function mountQuest(host, written, binding, { save, onChange } = {}) {
  const quest = compile(written), bad = check(quest, binding); if (bad.length) throw new Error('Quest check failed: ' + bad.join('; '));
  const T = host.THREE, RM = matchMedia('(prefers-reduced-motion: reduce)').matches, still = f => RM ? 1 : f;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));
  const el = (tag, id, attrs) => { const e = Object.assign(document.createElement(tag), { id, className: 'oq', hidden: true }, attrs); document.body.appendChild(e); return e; };
  const cue = el('div', 'oq-cue'), btn = el('button', 'oq-act', { type: 'button' }), sheet = el('section', 'oq-sheet'); cue.setAttribute('role', 'status'); sheet.setAttribute('role', 'dialog');
  cue.innerHTML = '<i aria-hidden="true">▲</i><span><b></b><small></small></span>';
  let S = start(quest, save), refused = null, note = null, soon = false, open = false, load = 0, finished = false; const anims = [];
  const at = id => { const s = stopOf(quest, id); return s ? placeOf(s) : id; }, P = id => binding.places[at(id)], // two stops can share one place
    who = id => P(id).who, V = () => view(quest, S, who(quest.nodes.find(n => n.id === S.at).stop));
  const spot = id => { const p = P(id), a = p.person ? host.person(p.person) : p.plots ? host.plot(V()) : new T.Vector3(p.at[0], 0, p.at[1]); return a ? new T.Vector3(a.x, host.groundAt(a.x, a.z), a.z) : null; };
  const anim = (secs, f, end) => { if (RM) { f(1); end && end(); return; } anims.push({ t: 0, secs, f, end }); };

  // ---- the things the quest brings with it ----
  const mat = (c, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: .85, ...o });
  const mk = (g, geo, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const wood = mat(0x7a5232), brass = mat(0xc79a45, { metalness: .5, roughness: .4 }), stone = mat(0x9a9284), cloth = mat(0xcbb387), cord = mat(0x6b4426), soil = mat(0x4b3020), leaf = mat(0x6ec24a);
  const sack = () => { const g = new T.Group(); const b = mk(g, new T.SphereGeometry(.2, 14, 10), cloth, 0, .2, 0); b.scale.set(1, 1.12, .82); mk(g, new T.CylinderGeometry(.05, .085, .1, 10), cloth, 0, .46, 0); const c = mk(g, new T.TorusGeometry(.062, .016, 6, 14), cord, 0, .42, 0); c.rotation.x = Math.PI / 2; return g; };
  const pods = () => { const g = new T.Group(); [[-.1, 0, .06], [.1, .02, .04], [0, .06, -.09]].forEach(([x, y, z]) => mk(g, new T.SphereGeometry(.075, 12, 9), mat(0xe0a93b), x, y, z)); return g; }; // the farm's plain crop: three golden pods
  const KIT = {
    field: g => { g.userData.sacks = [[-.24, 0], [.24, .05]].map(([x, z]) => { const s = sack(); s.position.set(x, 0, z); g.add(s); return s; }); },
    court: g => { mk(g, new T.BoxGeometry(1.1, .1, .7), wood, 0, .05, 0); },
    gate: g => { for (const x of [-.42, .42]) mk(g, new T.BoxGeometry(.2, 1.05, .24), stone, x, .52, 0); mk(g, new T.BoxGeometry(1.04, .2, .28), stone, 0, 1.14, 0); const h = new T.Group(); h.position.set(-.31, 0, 0); mk(h, new T.BoxGeometry(.62, 1.0, .07), wood, .31, .5, 0); mk(h, new T.SphereGeometry(.035, 8, 8), brass, .53, .5, .06); g.add(h); g.userData.door = h; },
    bell: g => { for (const x of [-.55, .55]) mk(g, new T.CylinderGeometry(.05, .07, 1.9, 8), wood, x, .95, 0); mk(g, new T.BoxGeometry(1.35, .1, .12), wood, 0, 1.9, 0); const b = new T.Group(); b.position.set(0, 1.84, 0); mk(b, new T.CylinderGeometry(.13, .27, .46, 18), brass, 0, -.32, 0); mk(b, new T.SphereGeometry(.06, 8, 8), brass, 0, -.58, 0); g.add(b); g.userData.bell = b; },
    farm: g => { g.userData.beds = [-.72, 0, .72].map(x => { const b = mk(g, new T.BoxGeometry(.6, .14, .75), soil, x, .07, 0); b.visible = false; return b; }); g.userData.weeds = [-.72, 0, .72].map(x => { const w = new T.Group(); for (const [a, b] of [[-.15, .1], [.1, -.15], [.02, .2]]) mk(w, new T.ConeGeometry(.05, .24, 5), leaf, x + a, .2, b); g.add(w); return w; }); const s = new T.Group(); s.position.set(0, .14, 0); mk(s, new T.CylinderGeometry(.02, .03, .34, 6), leaf, 0, .17, 0); for (const d of [-1, 1]) { const l = mk(s, new T.SphereGeometry(.1, 8, 6), leaf, d * .1, .3, 0); l.scale.set(1.4, .35, .9); } s.visible = false; g.add(s); g.userData.sprout = s; const fruit = g.userData.fruit = pods(); fruit.position.y = .3; fruit.visible = false; s.add(fruit); g.userData.tuft = [-.2, -.05, .1, .22].map((x, i) => { const w = mk(g, new T.ConeGeometry(.05, .34, 5), mat(0x7d8a3a), x, .3, i % 2 ? .17 : -.14); w.visible = false; return w; }); g.userData.drops = [0, 1, 2, 3, 4, 5].map(i => { const d = mk(g, new T.SphereGeometry(.03, 6, 6), mat(0x7fb8d8), Math.cos(i) * .16, 1, Math.sin(i) * .16); d.visible = false; return d; }); const h = new T.Group(); mk(h, new T.CylinderGeometry(.022, .022, 1.3, 7), wood, 0, .65, 0); mk(h, new T.BoxGeometry(.26, .05, .1), stone, .09, 1.3, 0); h.position.set(1.3, 0, .1); h.rotation.z = -.25; g.add(h); g.userData.hoe = h; },
    hollow: g => { for (let i = 0; i < 7; i++) { const a = Math.PI * (.12 + i / 6 * .76) + Math.PI, r = 1.9, s = mk(g, new T.DodecahedronGeometry(.42 + (i % 3) * .12), mat(0x4d6478), Math.cos(a) * r, .4, Math.sin(a) * r); s.scale.y = 1.7 + (i % 2) * .5; s.rotation.y = i; } const pool = mk(g, new T.CircleGeometry(.75, 28), mat(0x2b5566, { emissive: 0x16495c, roughness: .2 }), 0, .03, -.75); pool.rotation.x = -Math.PI / 2; },
    grove: g => { // three old trees: green when both people are heard, grey when one is not. Three benches fit between them.
      const u = g.userData; u.leaf = mat(0x5d9a48); u.trees = [[-2.3, -3.6], [.1, -5], [2.3, -3.8]].map(([x, z], i) => { const t = new T.Group(); t.position.set(x, 0, z); t.scale.setScalar(.8); mk(t, new T.CylinderGeometry(.2, .38, 2.5, 9), cord, 0, 1.25, 0); for (let r = 0; r < 4; r++) { const a = r * 1.57 + i, m = mk(t, new T.CylinderGeometry(.07, .12, .8, 6), cord, Math.cos(a) * .45, .08, Math.sin(a) * .45); m.rotation.set(Math.sin(a) * 1.35, 0, -Math.cos(a) * 1.35); } [[0, 2.9, 0, 1.05], [-.65, 2.5, .2, .75], [.65, 2.55, -.15, .8]].forEach(([a, b, c, s]) => mk(t, new T.IcosahedronGeometry(s, 1), u.leaf, a, b, c)); g.add(t); return t; });
      u.benches = [[-1.5, -1.7], [-.1, -3.1], [1.2, -2.3]].map(([x, z]) => { const b = new T.Group(); mk(b, new T.BoxGeometry(1, .08, .4), wood, 0, .5, 0); for (const a of [-.4, .4]) mk(b, new T.BoxGeometry(.08, .5, .34), wood, a, .25, 0); b.position.set(x, 0, z); b.visible = false; g.add(b); return b; }); },
    trail: g => { // a bar across the way out, and a lamp at each bend: lit when both people are heard
      const u = g.userData; for (const x of [-1.5, 1.5]) mk(g, new T.CylinderGeometry(.09, .12, 1.2, 8), wood, x, .6, -1.6); const bar = u.bar = new T.Group(); bar.position.set(-1.5, 1, -1.6); mk(bar, new T.BoxGeometry(3.1, .13, .13), wood, 1.5, 0, 0); g.add(bar);
      u.lamps = [[-1.9, -3.4], [1.7, -5.6]].map(([x, z]) => { mk(g, new T.CylinderGeometry(.05, .08, 2.1, 8), wood, x, 1.05, z); mk(g, new T.CylinderGeometry(.2, .24, .07, 10), brass, x, 2.1, z); const flame = mat(0x4a453c); mk(g, new T.SphereGeometry(.17, 12, 10), flame, x, 2.3, z); mk(g, new T.ConeGeometry(.24, .18, 10), brass, x, 2.56, z); return flame; }); },
    hedge: g => { for (const [x, z, s] of [[-.9, -.1, .5], [-.35, -.4, .42], [1.5, .1, .6], [2.2, -.3, .5]]) { const b = mk(g, new T.IcosahedronGeometry(s, 1), mat(0x4f7a3a), x, s * .75, z); b.scale.y = .9; } const b = g.userData.bell = new T.Group(); mk(b, new T.CylinderGeometry(.02, .02, 1.1, 6), wood, .15, .55, 0); mk(b, new T.CylinderGeometry(.06, .12, .18, 12), brass, .15, 1.02, .08); b.position.set(-1.9, 0, .15); b.scale.setScalar(1.35); b.visible = false; g.add(b); }, // the gap at the end of the bar, and the bell he hangs there after
    resin: g => { mk(g, new T.CylinderGeometry(.24, .4, 2.6, 9), cord, 0, 1.3, 0); [[0, 3, 0, 1.1], [-.7, 2.6, .2, .75], [.7, 2.6, -.1, .8]].forEach(([x, y, z, s]) => mk(g, new T.IcosahedronGeometry(s, 1), mat(0x6f8f42), x, y, z)); mk(g, new T.DodecahedronGeometry(.34), mat(0xc89445, { roughness: .3 }), .1, .75, .38); },
    crystal: g => { for (const [x, z, s] of [[0, 0, .6], [-.5, .15, .36], [.48, .1, .42]]) { const c = mk(g, new T.OctahedronGeometry(s), mat(0x79bed1, { roughness: .2 }), x, s * 1.1, z); c.scale.y = 1.5; } },
    mirror: g => { const own = P('mirror').glass; if (!own) { for (const x of [-.72, .72]) mk(g, new T.BoxGeometry(.18, 2.7, .22), wood, x, 1.35, 0); mk(g, new T.BoxGeometry(1.9, .2, .26), wood, 0, 2.75, 0); mk(g, new T.BoxGeometry(1.9, .22, .6), stone, 0, .11, 0); }
      const m = g.userData.glass = mat(0x4b5759, { roughness: .25, metalness: .2, side: T.DoubleSide }); const d = mk(g, new T.CircleGeometry(.6, 36), m, 0, own ? 1.72 : 1.55, own ? .18 : .02); d.scale.set(own ? .8 : 1, own ? 1.5 : 1.65, 1); d.castShadow = false; },
    tea: () => {}, joiner: () => {}, road: () => {},
    stone: g => { mk(g, new T.CylinderGeometry(.42, .52, .55, 8), stone, 0, .27, 0); mk(g, new T.IcosahedronGeometry(.24, 0), mat(0xe8c264, { emissive: 0x6a4a10 }), 0, .78, 0); const c = new T.Group(); c.position.set(0, 1.12, 0); g.add(c); g.userData.cup = c; }
  };
  const prop = {};
  for (const id of quest.places) { const g = new T.Group(); KIT[id](g); g.visible = false; host.scene.add(g); prop[id] = g; }
  const seat = () => { for (const id of quest.places) { if (prop[id].visible || !P(id).prop) continue; const a = spot(id); if (!a) continue; const [dx, dz, up = 0] = P(id).prop, x = a.x + dx, z = a.z + dz; prop[id].position.set(x, host.groundAt(x, z) + up, z); prop[id].visible = true; } };
  const beam = new T.Group(); { const glow = o => new T.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: o, side: T.DoubleSide, depthWrite: false }); const c = new T.Mesh(new T.CylinderGeometry(.16, .3, 7, 16, 1, true), glow(.2)); c.position.y = 3.5; const r = new T.Mesh(new T.RingGeometry(.75, .92, 40), glow(.7)); r.rotation.x = -Math.PI / 2; r.position.y = .05; beam.add(c, r); beam.visible = false; host.scene.add(beam); }
  const pack0 = new T.Group(); const spirit = new T.Group(); const orb = new T.Mesh(new T.SphereGeometry(.13, 16, 12), new T.MeshBasicMaterial({ color: 0xffd98a })), halo = new T.Mesh(new T.SphereGeometry(.24, 16, 12), new T.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: .28, depthWrite: false })); spirit.add(orb, halo); spirit.visible = false; host.scene.add(spirit); host.scene.add(pack0);
  let spiritAt = null;

  // ---- what each verb does in the world ----
  const GREEN = new T.Color(0x5d9a48), GREY = new T.Color(0x8d8a80);
  const held = []; // what the player gathered, carried on the back until the mirror takes it
  const DO = {
    gather: what => { const c = what === 'crystal', n = held.length, o = new T.Mesh(c ? new T.OctahedronGeometry(.1) : new T.DodecahedronGeometry(.1), mat(c ? 0x79bed1 : 0xc89445, { roughness: .3 })); if (!n) pack0.clear(); o.position.set((n % 2 ? .1 : -.1), 1.08 + (n > 1 ? .2 : 0), -.28); held.push(o); pack0.add(o); anim(.5, k => o.scale.setScalar(.2 + .8 * k)); },
    repair: () => { held.length = 0; pack0.clear(); const m = prop.mirror.userData.glass, from = m.color.clone(), to = new T.Color(0xffdb82); chime(); anim(1.8, k => { m.color.copy(from).lerp(to, k); m.emissive.set(0xb8822e).multiplyScalar(k); }); },
    grove: how => { const u = prop.grove.userData, to = how === 'grey' ? GREY : GREEN, n = how === 'whole' ? 3 : how === 'bench' ? 1 : 0; const from = u.leaf.color.clone(); anim(1.6, k => { u.leaf.color.copy(from).lerp(to, k); if (how === 'tree') u.trees[1].scale.setScalar(.8 + .12 * k); }); u.benches.forEach((b, i) => { b.visible = i < n; }); },
    trail: how => { const belled = how === 'belled'; if (belled) prop.hedge.userData.bell.visible = true; const u = prop.trail.userData, lit = how !== 'dark' && !belled, up = how === 'shut' || belled ? 0 : 1.25, was = u.bar.rotation.z; u.lamps.forEach(m => { m.color.set(lit ? 0xffd98a : 0x4a453c); m.emissive.set(lit ? 0xffb347 : 0x000000); }); anim(1.2, k => { u.bar.rotation.z = was + (up - was) * k; }); },
    carry: n => { load = n; pack0.clear(); for (let i = 0; i < n; i++) { const s = sack(); s.position.set(n === 2 ? (i ? .17 : -.17) : 0, n === 2 ? .98 : 1.0, -.3); s.rotation.z = n === 2 ? (i ? -.14 : .14) : 0; pack0.add(s); if (prop.field.userData.sacks[i]) prop.field.userData.sacks[i].visible = false; } },
    drop: (_, e) => { const n = e.count || load || 1; load = 0; pack0.clear(); prop.field.userData.sacks.forEach((s, i) => { s.visible = i >= n; }); for (let i = 0; i < n; i++) { const s = sack(); s.position.set(n === 2 ? (i ? .26 : -.26) : 0, .1, 0); prop.court.add(s); } },
    open: () => { const d = prop.gate.userData.door; anim(.9, k => { d.rotation.y = -1.9 * k * (2 - k); }); },
    kneel: () => { const a = host.avatar(); const was = a.scale.y; anim(1.1, k => { a.scale.y = was * (1 - .28 * Math.sin(Math.PI * k)); }, () => { a.scale.y = was; }); },
    ring: () => { const b = prop.bell.userData.bell; anim(2.4, k => { b.rotation.z = .55 * Math.sin(k * 19) * (1 - k); }, () => { b.rotation.z = 0; }); chime(); },
    till: n => { const f = prop.farm.userData, h = f.hoe; const dig = () => { for (let i = 0; i < n; i++) { f.beds[i].visible = true; f.weeds[i].visible = false; } }; h.position.set(-.72 + (n - 1) * .72, 0, .62); anim(.6, k => { h.rotation.set(-1.15 * Math.sin(Math.PI * Math.min(1, k * 1.15)), Math.PI / 2, 0); }, () => { h.rotation.set(0, 0, -.25); if (n >= 3) h.position.set(1.3, 0, .1); dig(); }); },
    plant: () => { const s = prop.farm.userData.sprout; s.visible = true; anim(1.4, k => s.scale.setScalar(.15 + .85 * k)); },
    water: () => { const f = prop.farm.userData; f.beds[1].material = mat(0x33201a); f.drops.forEach(d => { d.visible = true; }); anim(1.2, k => f.drops.forEach((d, i) => { d.position.y = .16 + .9 * (1 - (k * 2 + i / 6) % 1); }), () => f.drops.forEach(d => { d.visible = false; })); },
    weeds: on => { const f = prop.farm.userData; if (on) f.tuft.forEach(w => { w.visible = true; }); else anim(.6, k => f.tuft.forEach(w => { w.scale.setScalar(Math.max(.01, 1 - k)); }), () => f.tuft.forEach(w => { w.visible = false; w.scale.setScalar(1); })); },
    ripen: () => { const f = prop.farm.userData; f.sprout.visible = f.fruit.visible = true; anim(1.6, k => { f.sprout.scale.setScalar(1 + 1.7 * k); f.fruit.scale.setScalar(Math.max(.01, k)); }); },
    pick: () => { prop.farm.userData.sprout.visible = false; pack0.clear(); const b = pods(); b.position.set(0, 1.12, -.28); b.scale.setScalar(1.5); pack0.add(b); },
    give: place => { const n = quest.nodes.find(x => x.farm === 'give'), to = prop[typeof place === 'string' ? place : n && at(n.stop)]; prop.farm.userData.sprout.visible = false; pack0.clear(); if (!to) return; const b = pods(); b.position.set(0, .1, .42); b.scale.setScalar(1.7); to.add(b); },
    spirit: c => { orb.material.color.set(c); halo.material.color.set(c); spirit.visible = true; spiritAt = 'you'; const a = host.avatar().position; spirit.position.set(a.x, a.y + .3, a.z); },
    bonus: () => { chime(); note = { text: 'Two vibeulons', until: performance.now() + 20000 }; }, // the harvest is already given, so nothing goes back on the player's back
    rest: () => { spirit.visible = true; spiritAt = 'stone'; }
  };
  const run = fx => fx.forEach(e => { const k = Object.keys(e)[0]; DO[k](e[k], e); });
  let ac = null; function chime() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); [523, 1046, 1571].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.setValueAtTime(.11 / (i + 1), ac.currentTime); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + 2.2); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 2.3); }); } catch { /* no sound here */ } }

  // ---- the sheet and the one button ----
  // Talking to a person: they turn to you and the camera comes round to their face, above the sheet (canon/mechanics/npc-talk.yaml).
  let shot = null; const EASE = .45, smooth = k => k * k * (3 - 2 * k), turnTo = (f, p) => { f.rotation.y = Math.atan2(p.x - f.position.x, p.z - f.position.z); };
  const people = v => { const s = stopOf(quest, v.stop), ids = s.with || [s.id]; return ids.map(i => P(i).person).filter(Boolean).map(id => ({ id, fig: host.figure && host.figure(id) })).filter(x => x.fig); };
  function sees(face, from) { try { const d = from.clone().sub(face), far = d.length(), ray = new T.Raycaster(face, d.normalize(), .45, far); ray.camera = host.camera; const skip = new Set([host.avatar(), beam, pack0]); return !host.scene.children.some(o => o.visible && !skip.has(o) && !o.isInstancedMesh && !people(V()).some(w => { for (let f = w.fig; f; f = f.parent) if (f === o) return true; return false; }) && ray.intersectObject(o, true).some(h => !h.object.isSkinnedMesh && !h.object.isSprite)); } catch { return true; } }
  const veil = new Map(), unseen = on => { if (on) for (const c of host.avatar().children) { veil.set(c, c.visible); c.visible = false; } else { for (const [c, v] of veil) c.visible = v; veil.clear(); } }; // the village sets the body's own visibility every frame, so its parts are hidden
  function frameTalk(v) {
    const who = people(v), beat = quest.nodes.find(n => n.id === v.id).beat; if (!who.length || !host.rig) return false;
    who.forEach(w => host.talk && host.talk(w.id, true, beat)); const key = who.map(w => w.id).join(); if (shot && shot.key === key) return true; endShot();
    const A = host.avatar().position, mid = new T.Vector3(); who.forEach(w => mid.add(w.fig.position)); mid.divideScalar(who.length); const at = mid.clone(); at.y = host.groundAt(mid.x, mid.z) + 1.5;
    const away = new T.Vector3(A.x - mid.x, 0, A.z - mid.z); if (away.lengthSq() < .01) away.set(0, 0, 1); away.normalize(); const side = new T.Vector3(-away.z, 0, away.x), two = who.length > 1, back = two ? 4.2 : 2.3;
    // Try the ruled distance first, a little to one side; where a post or a wall is in the way, come round and closer.
    const spots = (two ? [back, 3.4, 2.8] : [2.45, 1.9, 1.5]).flatMap(d => (two ? [0, 10, -10, 25, -25] : [21, -21, 30, -30, 10, -10, 45, -45, 60, -60]).map(a => at.clone().addScaledVector(away, d * Math.cos(a * Math.PI / 180)).addScaledVector(side, d * Math.sin(a * Math.PI / 180)).add(new T.Vector3(0, .13, 0))));
    shot = { key, who, at, to: spots.find(c => [0, .38, -.38].every(k => sees(at.clone().addScaledVector(side, k), c))) || spots.find(c => sees(at, c)) || spots[0], from: host.camera.position.clone(), look: host.camera.getWorldDirection(new T.Vector3()).multiplyScalar(3).add(host.camera.position), t: 0, yaw: host.rig.yaw, two }; host.rig.free = true; host.hold && host.hold(true); if (two) unseen(true); return true; // with two people you see through your own eyes
  }
  function endShot() { if (!shot) return; host.rig.free = false; host.hold && host.hold(false); host.rig.yaw = shot.yaw; unseen(false); shot = null; }
  function endTalk() { if (!shot) return; shot.who.forEach(w => host.talk && host.talk(w.id, false)); endShot(); }
  function talkTick(dt) { if (!shot) return; const A = host.avatar(); shot.who.forEach(w => turnTo(w.fig, A.position)); A.rotation.y = Math.atan2(shot.at.x - A.position.x, shot.at.z - A.position.z); shot.t = RM ? 1 : Math.min(1, shot.t + dt / EASE); const k = smooth(shot.t); host.camera.position.lerpVectors(shot.from, shot.to, k); host.camera.lookAt(shot.look.clone().lerp(shot.at, k)); }
  // The people a stop calls together walk over while you are away, and go back when the stop is done.
  const homeOf = new Map(); let called = '';
  function gather(v) { const s = stopOf(quest, v.stop), z = P(v.stop).zone, ids = !P(v.stop).page && !P(v.stop).plots && s.with ? s.with.map(i => P(i).person).filter(Boolean) : [], key = v.stop + ids.join();
    if (key !== called) { called = key; for (const [id, h] of homeOf) if (!ids.includes(id)) { const f = host.figure(id); f.position.copy(h.p); f.rotation.y = h.y; host.talk && host.talk(id, false); homeOf.delete(id); } }
    if (!ids.length || (z && host.zone && host.zone() !== z)) return; const c = P(v.stop).at; ids.forEach((id, i) => { const f = host.figure(id); if (!f) return; if (!homeOf.has(id)) { homeOf.set(id, { p: f.position.clone(), y: f.rotation.y }); host.talk && host.talk(id, true); } const x = c[0] + (i - (ids.length - 1) / 2) * 1.2, zz = c[1] - 1.3; f.visible = true; f.position.set(x, host.groundAt(x, zz), zz); if (!shot) turnTo(f, host.avatar().position); }); }
  function face(p) { const a = host.avatar().position, r = host.rig; if (!r || r.free || (host.tight && host.tight())) return; const want = Math.atan2(-(p.x - a.x), -(p.z - a.z)), y0 = r.yaw, d = Math.atan2(Math.sin(want - y0), Math.cos(want - y0)); anim(.6, k => { r.yaw = y0 + d * k; }); }
  function show() {
    const v = V(); if (!v.line) { hide(); return; }
    open = true; document.body.classList.add('oq-open'); sheet.innerHTML = ''; sheet.setAttribute('aria-label', P(v.stop).name || v.name);
    const dots = document.createElement('div'); dots.id = 'oq-dots'; dots.setAttribute('aria-hidden', 'true'); quest.stops.forEach((_, i) => { const d = document.createElement('i'); if (i < v.step) d.className = 'on'; dots.appendChild(d); }); sheet.appendChild(dots);
    const add = (tag, text) => { const e = document.createElement(tag); e.textContent = text; sheet.appendChild(e); return e; };
    add('h2', P(v.stop).name || v.name); const by = who(v.stop).replace(/^the /, 'The '); if ((P(v.stop).person || at(v.stop) === 'court') && by !== (P(v.stop).name || v.name)) add('h3', by); add('p', v.line);
    if (v.recap.length) { const dl = document.createElement('dl'); v.recap.forEach(([k, t]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = t; dl.append(a, b); }); sheet.appendChild(dl); }
    const r = document.createElement('div'); r.className = 'r' + (v.choices.length > 2 && v.choices.every(c => c.label.length < 12) ? ' n' : '');
    const list = v.end ? [{ id: '', label: 'Keep exploring' }] : v.choices;
    list.forEach(c => { const b = document.createElement('button'); b.type = 'button'; if (c.color) { const i = document.createElement('i'); i.style.background = c.color; b.append(i); } b.append(c.label); b.dataset.c = c.id; b.onclick = () => { if (v.end) { finished = true; hide(); changed(); } else play(c.id); }; r.appendChild(b); }); sheet.appendChild(r);
    sheet.hidden = false; sheet.scrollTop = 0; r.querySelector('button').focus({ preventScroll: true }); if (!frameTalk(v)) { endTalk(); const p = spot(v.stop); if (p) face(p); }
  }
  function hide() { open = false; endTalk(); sheet.hidden = true; document.body.classList.remove('oq-open'); }
  function play(id, bed = host.bed && host.bed()) { const was = S, r = act(quest, S, id, undefined, bed); refused = r.why ? { text: r.why, until: performance.now() + 5000 } : null; if (r.why) hide(); if (r.state === was && !r.effects.length) return; S = r.state; run(r.effects); changed(); if (r.why) return; const n0 = quest.nodes.find(n => n.id === was.at), n1 = quest.nodes.find(n => n.id === S.at); if (n1.stop === n0.stop && n1 !== n0 && (!n1.act || (n1.line && !n0.farm && !n1.farm))) { soon = true; setTimeout(() => { soon = false; show(); }, r.effects.length && !RM ? 650 : 0); } else hide(); }
  function changed() { if (onChange) onChange(S, pack(S)); }
  btn.onclick = () => { const t = target(); if (!t) return; if (t.page) return host.go(t.page, pack(S)); if (t.travel) return host.travel(t.travel); const v = V(); if (v.line) show(); else play(); };

  // ---- where to go next ---- A page reopened in the middle of a talk has no act of its own, so it offers 'Carry on'.
  function target() {
    if (finished) return null; const v = V(), p = P(v.stop), z = p.zone || 'village', here = host.zone ? host.zone() : 'village';
    if (p.page) { const v0 = !binding.paths || here === 'village'; if (v0) return { pos: new T.Vector3(p.at[0], 0, p.at[1]), cue: v.cue, act: p.act, page: p.page, reach: 2.4, here: p.here || 'Through here' }; }
    if (p.plots) { const a = spot(v.stop); return a && { pos: a, cue: v.cue, act: null, reach: 1.6, here: 'Press Act on a plot' }; }
    if (binding.paths && (p.page ? 'village' : z) !== here) { const to = here === 'village' && !p.page ? z : 'village', path = binding.paths[to], at = here === 'village' ? path.at : path.from[here]; return { pos: new T.Vector3(at[0], 0, at[1]), cue: v.cue, act: path.label, travel: to, reach: 2.2, here: 'Take this path' }; }
    const a = spot(v.stop); return a && { pos: a, cue: v.cue, act: v.act || (soon ? null : 'Carry on'), reach: 2.6, left: v.left };
  }
  const fw = new T.Vector3(), last = new T.Vector3(); let lastT = performance.now(), had = false, near = false;
  let lift = 0, slide = 0; // while the sheet is up, the picture moves so the person you talk to stays in view: up on a tall screen, left on a wide one
  function lens(dt) {
    const c = host.renderer.domElement, w = c.clientWidth, h = c.clientHeight, up = open && h > w ? Math.min(.4, sheet.offsetHeight / h * .66) : 0, left = open && h <= w && shot ? (sheet.offsetWidth + 14) / 2 / w : 0;
    if (!lift && !up && !slide && !left) return; const near = (a, b) => (RM || Math.abs(b - a) < .003 ? b : a + (b - a) * Math.min(1, dt * 6)); lift = near(lift, up); slide = near(slide, left);
    if (lift || slide) host.camera.setViewOffset(w, h, w * slide, h * lift, w, h); else host.camera.clearViewOffset(); host.camera.updateProjectionMatrix();
  }
  function tick(now) {
    requestAnimationFrame(tick); const dt = Math.min(.05, (now - lastT) / 1000); lastT = now; const A = host.avatar(); if (!A) return; seat(); gather(V()); talkTick(dt); lens(dt);
    if (had && load) { const dx = A.position.x - last.x, dz = A.position.z - last.z, m = Math.hypot(dx, dz); if (m > 0 && m < .6) { A.position.x = last.x + dx * LOAD[load]; A.position.z = last.z + dz * LOAD[load]; } } // the sacks slow you: part of each step is given back
    last.copy(A.position); had = true;
    pack0.visible = !(shot && shot.two); pack0.position.copy(A.position); pack0.rotation.y = A.rotation.y; pack0.position.y += load ? Math.sin(now / 160) * .012 : 0;
    for (const a of [...anims]) { a.t += dt; const k = Math.min(1, a.t / a.secs); a.f(k); if (k >= 1) { anims.splice(anims.indexOf(a), 1); a.end && a.end(); } }
    if (spirit.visible) { const g = spiritAt === 'stone' ? prop.stone.localToWorld(new T.Vector3(0, 1.3, 0)) : new T.Vector3(A.position.x + Math.cos(A.rotation.y) * .55, A.position.y + 1.45 + still(Math.sin(now / 600)) * .06, A.position.z - Math.sin(A.rotation.y) * .55); spirit.position.lerp(g, RM ? 1 : Math.min(1, dt * 4)); if (spirit.position.distanceTo(g) > 12) spirit.position.copy(g); }
    const t = target(), busy = host.busy(); beam.visible = !!t && !open; if (t) { beam.position.set(t.pos.x, host.groundAt(t.pos.x, t.pos.z), t.pos.z); }
    const d = t ? Math.hypot(t.pos.x - A.position.x, t.pos.z - A.position.z) : 99; near = !!t && d < t.reach && !busy && !open && !!t.act;
    document.body.classList.toggle('oq-near', near); btn.hidden = !near; if (near) { const label = t.act + (t.left > 1 ? ' · ' + t.left + ' left' : ''); if (btn.textContent !== label) btn.textContent = label; }
    cue.hidden = !t || open || busy; if (t && !cue.hidden) { host.camera.getWorldDirection(fw); const a = Math.atan2(t.pos.x - A.position.x, t.pos.z - A.position.z) - Math.atan2(fw.x, fw.z); cue.firstChild.style.transform = `rotate(${(-Math.atan2(Math.sin(a), Math.cos(a))).toFixed(2)}rad)`; const b = cue.querySelector('b'), s = cue.querySelector('small'), far = d < t.reach ? t.here || 'You are here' : Math.round(d) + ' m away'; const say = refused && now < refused.until ? refused.text : note && now < note.until ? note.text : t.cue; if (b.textContent !== say) b.textContent = say; if (s.textContent !== far) s.textContent = far; }
  }
  seat(); if (save) run(standing(quest, S)); document.body.classList.add('oq-on'); requestAnimationFrame(tick);
  return { get state() { return S; }, view: V, play, show, target, spot, get load() { return load; }, get near() { return near; }, get open() { return open; }, get finished() { return finished; }, get shot() { return shot; }, camera: host.camera, sees, tell(text) { refused = { text, until: performance.now() + 5000 }; }, set(s) { S = s; changed(); }, props: prop, spirit };
}
