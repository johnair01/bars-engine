// Village inhabitants 002: six residents in a block-built court. The authored village is residents.json (shared by
// every player); what one player has done is state.js, saved under that player's own key. The bodies are the
// cultivation figures (public/between/cult/player-body.js), never the retired grey figure or 003's stand-ins.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as S from './state.js';

const CULT = new URLSearchParams(location.search).get('cult') || '/between/cult/player-body.js';
const { makeCultBody } = await import(CULT);
const V = await (await fetch('./residents.json')).json();
const $ = s => document.querySelector(s), stage = $('#stage'), panel = $('#panel'), graphBox = $('#graph'), status = $('#status'), dock = $('#dock');
const Q = new URLSearchParams(location.search);

// ---- state: one save per player ----
let playerId = Q.get('player') || 'A', time = Q.get('time') || 'midday', ST;
function load() { try { ST = JSON.parse(localStorage.getItem(S.key(playerId))) || S.fresh(playerId); } catch { ST = S.fresh(playerId); } }
function save() { try { localStorage.setItem(S.key(playerId), JSON.stringify(ST)); } catch {} }
load();

// ---- scene ----
const scene = new THREE.Scene();
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; stage.prepend(renderer.domElement);
const hemi = new THREE.HemisphereLight(0xfff0dc, 0x8a7a70, 1.3); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd8a8, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 }); scene.add(sun, sun.target);
const SKY = { morning: [0xcfdbe0, 0xffe2c0, 1.9, [14, 9, 10]], midday: [0xdcd3c2, 0xfff2dc, 2.4, [6, 20, 8]], evening: [0x8b6f6a, 0xffb07a, 1.6, [-16, 7, 6]] };

const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x8d8a6a, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const pave = new THREE.Mesh(new THREE.CircleGeometry(9.5, 48), new THREE.MeshStandardMaterial({ color: 0xc9b9a3, roughness: 0.95 }));
pave.rotation.x = -Math.PI / 2; pave.position.set(0, 0.01, 1.5); pave.receiveShadow = true; scene.add(pave);

// blocks: every building is a stack of them, so one can be added or composted alone
const mats = {}, mat = c => mats[c] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true });
function block([x, y, z, w, h, d, c]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; }
for (const [k, list] of Object.entries(V.places)) if (Array.isArray(list) && Array.isArray(list[0]) && list[0].length === 7) list.forEach(block);
// the player's beams, from their own state
let beams = [];
const [bw, bh, bd] = V.places['roof-slot-size'];
function drawBeams() {
  beams.forEach(b => b.removeFromParent()); beams = [];
  for (const b of ST.blocks) { const [x, y, z] = V.places['roof-slots'][b.slot]; beams.push(block([x, y, z, bw, bh, bd, '#c9a36b'])); }
}
// empty slots shown as faint outlines while the beam quest is open
const ghost = new THREE.Group(); scene.add(ghost);
const lampGhost = new THREE.Group(); scene.add(lampGhost);
let lamps = []; const [lw, lh, ld] = V.places['lamp-slot-size'];
function drawLamps() {
  lamps.forEach(b => b.removeFromParent()); lamps = [];
  for (const b of (ST.lamps || [])) { const [x, y, z] = V.places['lamp-slots'][b.slot]; const m = block([x, y, z, lw, lh, ld, '#ffd27a']); m.material = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa640, emissiveIntensity: 0.9 }); lamps.push(m); }
}
for (const [x, y, z] of V.places['lamp-slots']) { const g = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(lw, lh, ld)), new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.8 })); g.position.set(x, y + lh / 2, z); lampGhost.add(g); }
for (const [x, y, z] of V.places['roof-slots']) { const g = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(bw, bh, bd)), new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.55 })); g.position.set(x, y + bh / 2, z); ghost.add(g); }

const cam = new THREE.PerspectiveCamera(50, 1, 0.05, 200), orbit = new OrbitControls(cam, renderer.domElement);
cam.position.set(3, 12, 19); orbit.target.set(2, 0.8, 3); orbit.enableDamping = true; orbit.maxPolarAngle = 1.45; orbit.update();
function resize() { renderer.setSize(stage.clientWidth, stage.clientHeight); cam.aspect = stage.clientWidth / stage.clientHeight; cam.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(stage); resize();

// ---- people ----
const people = {};   // id -> { body, target, tag }
const tagOf = id => { const d = document.createElement('div'); d.className = 'tag'; stage.append(d); return d; };
const short = { 'res-01': 'Tea keeper', 'res-02': 'Joiner', 'res-03': 'Seed carrier', 'res-04': 'Lamp keeper', 'res-05': 'Gate keeper', 'res-06': 'Road walker' };
async function build() {
  for (const r of V.residents) {
    const body = await makeCultBody({ who: r.figure.who, outfit: r.figure.outfit, look: r.figure.look, ring: new THREE.Color(r.figure.ring).getHex(), ringA: 0.7 });
    const w = S.whereNow(V, r.id, time); body.holder.position.set(w.at[0], 0, w.at[1]); scene.add(body.holder);
    people[r.id] = { body, target: w.at, tag: tagOf(r.id), face: 0 };
  }
  const me = await makeCultBody({ who: Q.get('who') === 'm' ? 'm' : 'f', outfit: 'B2', ring: 0xf2d27a });
  me.holder.position.set(0.6, 0, 6.5); me.holder.rotation.y = Math.PI; scene.add(me.holder);
  people.you = { body: me, target: null, tag: tagOf('you') };
}

// ---- the time of day moves each resident to their anchor ----
function setTime(t) {
  time = t; const [bg, sc, si, sp] = SKY[t]; scene.background = new THREE.Color(bg); scene.fog = new THREE.Fog(bg, 30, 70); sun.color.set(sc); sun.intensity = si; sun.position.set(...sp);
  for (const r of V.residents) if (people[r.id]) people[r.id].target = S.whereNow(V, r.id, t).at;
  for (const b of document.querySelectorAll('#times button')) b.classList.toggle('on', b.dataset.t === t);
  refresh();
}
function setPlayer(p) { playerId = p; load(); for (const b of document.querySelectorAll('#players button')) b.classList.toggle('on', b.dataset.p === p); drawBeams(); drawLamps(); closePanel(); refresh(); }

// ---- talk ----
let talking = null, lastSaid = [];
const near = (id, d = 2.2) => { const a = people.you.body.holder.position, b = people[id].body.holder.position; return Math.hypot(a.x - b.x, a.z - b.z) < d; };
function goTalk(id) {
  const p = people[id].body.holder.position, me = people.you.body.holder.position, dx = me.x - p.x, dz = me.z - p.z, n = Math.hypot(dx, dz) || 1;
  people.you.target = [p.x + dx / n * 1.3, p.z + dz / n * 1.3]; people.you.then = () => openTalk(id); status.textContent = `Walking to the ${short[id].toLowerCase()}`;
}
function openTalk(id) { talking = id; lastSaid = S.talk(V, ST, id); save(); faceEach(id); renderPanel(); refresh(); }
function faceEach(id) { const a = people.you.body.holder, b = people[id].body.holder; a.rotation.y = Math.atan2(b.position.x - a.position.x, b.position.z - a.position.z); b.rotation.y = Math.atan2(a.position.x - b.position.x, a.position.z - b.position.z); }
function closePanel() { talking = null; panel.style.display = 'none'; }
const MOVE = { wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function renderPanel() {
  const id = talking; if (!id) return; const r = S.resident(V, id), w = S.whereNow(V, id, time);
  const ties = V.edges.filter(e => e.from === id || e.to === id).map(e => `<li>${esc(e.text)}</li>`).join('');
  const deeds = (ST.deeds[id] || []).map(d => `<li>You ${esc(d)}</li>`).join('') || '<li>Nothing yet.</li>';
  const offers = S.offers(V, ST, id, time).map(q => `<div class="offer"><h3>${esc(q.title)}</h3><div class="said">“${esc(q.ask)}”</div>
    <dl><dt>Why now</dt><dd>${esc(q.because.edge ? V.edges.find(e => e.id === q.because.edge).text : q.because.circumstance)}</dd>
    <dt>Wants</dt><dd>${esc(q.unpacking.q1)}</dd><dt>Right now</dt><dd>${esc(q.unpacking.q3)}</dd><dt>Feels</dt><dd>${esc(q.unpacking.q4)}</dd><dt>Holding back</dt><dd>${esc(q.unpacking.q6)}</dd>
    <dt>Move</dt><dd>${MOVE[q.move] || 'none'}</dd><dt>Done when</dt><dd>${esc(q.steps.map(s => s.text).join(' Then: '))}</dd></dl>
    <button data-accept="${q.id}">Take it on</button></div>`).join('');
  const open = Object.entries(ST.quests).filter(([, s]) => s.status === 'open').map(([qid, s]) => { const q = S.quest(V, qid), step = q.steps[s.step];
    if (step.do === 'build' && step.at === 'lamps' && id === 'res-04') return `<div class="offer"><h3>${esc(q.title)}</h3><div>${esc(step.text)}</div><input id="lampline" maxlength="120" placeholder="What does this lamp light the way to?"><button data-lamp="1">Hang the lamp</button></div>`;
    if (step.do === 'build' && id === 'res-02') return `<div class="offer"><h3>${esc(q.title)}</h3><div>${esc(step.text)}</div><input id="beamline" maxlength="120" placeholder="What does this beam hold up for you?"><button data-beam="1">Lay the beam</button></div>`;
    return `<div class="offer"><h3>${esc(q.title)}</h3><div>Next: ${esc(step.text)}</div></div>`; }).join('');
  panel.innerHTML = `<button class="close">Leave</button><h2>The ${esc(short[id].toLowerCase())}</h2>
    <div class="sub">${esc(r.role)} · ${esc(w.doing)} at ${esc(w.label)} · provisional resident ${esc(r.id)}</div>
    ${lastSaid.map(l => `<div class="said">“${esc(l)}”</div>`).join('')}
    <dl><dt>Wants</dt><dd>${esc(r.desire)}</dd></dl>
    <div class="sub">How they stand with the others</div><ul>${ties}</ul>
    <div class="sub">What you have done together</div><ul>${deeds}</ul>${open}${offers}`;
  panel.style.display = 'block';
}
panel.addEventListener('click', e => {
  const t = e.target; if (t.classList.contains('close')) return closePanel();
  if (t.dataset.accept) { S.accept(V, ST, t.dataset.accept); lastSaid = []; save(); renderPanel(); refresh(); }
  if (t.dataset.lamp) { const line = $('#lampline').value.trim(); if (!line) { $('#lampline').focus(); return; } S.hangLamp(V, ST, line); lastSaid = [S.quest(V, 'q-bell').reply['res-04']]; save(); drawLamps(); renderPanel(); refresh(); }
  if (t.dataset.beam) { const line = $('#beamline').value.trim(); if (!line) { $('#beamline').focus(); return; } S.layBeam(V, ST, line); lastSaid = [S.quest(V, 'q-beam').reply['res-02']]; save(); drawBeams(); renderPanel(); refresh(); }
});

// ---- who knows whom ----
function showGraph(on = graphBox.style.display !== 'block') {
  graphBox.style.display = on ? 'block' : 'none'; for (const P of Object.values(people)) P.tag.style.visibility = on ? 'hidden' : ''; if (!on) return;
  const g = S.graph(V, ST), P = { 'res-01': [110, 60], 'res-02': [300, 40], 'res-03': [490, 60], 'res-04': [510, 300], 'res-05': [300, 350], 'res-06': [90, 300], you: [300, 195] };
  const col = { owes: '#e7b66a', brings: '#8fc28a', strained: '#d9776a', relies: '#8fb2d9', counts: '#b79ad9' };
  const line = (a, b, c, dash, label, k = 0.5) => { const [x1, y1] = P[a], [x2, y2] = P[b], mx = x1 + (x2 - x1) * k, my = y1 + (y2 - y1) * k;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="3" ${dash ? 'stroke-dasharray="7 6"' : ''} marker-end="url(#ar)"/><text x="${mx}" y="${my - 6}" fill="${c}" font-size="14" text-anchor="middle">${esc(label)}</text>`; };
  const svg = `<svg viewBox="0 0 600 400"><defs><marker id="ar" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#c9bba9"/></marker></defs>
    ${g.authored.map(e => line(e.from, e.to, col[e.kind] || '#ccc', false, e.kind)).join('')}
    ${g.yours.map(e => line('you', e.to, '#f2d27a', true, e.deeds.length ? `${e.deeds.length} done together` : 'met', 0.45)).join('')}
    ${g.nodes.map(n => `<circle cx="${P[n.id][0]}" cy="${P[n.id][1]}" r="16" fill="${n.id === 'you' ? '#f2d27a' : V.residents.find(r => r.id === n.id).figure.ring}"/><text x="${P[n.id][0]}" y="${P[n.id][1] + (['res-04', 'res-05', 'res-06', 'you'].includes(n.id) ? 36 : -24)}" fill="#f3ece2" font-size="15" text-anchor="middle">${n.id === 'you' ? 'You (player ' + esc(playerId) + ')' : esc(short[n.id])}</text>`).join('')}</svg>`;
  graphBox.innerHTML = `<button class="close" data-gclose="1">Close</button> <span class="sub">Solid lines are the village's own ties, the same for every player. Dashed lines are yours.</span>${svg}`;
}
$('#gbtn').onclick = () => showGraph();
graphBox.addEventListener('click', e => e.target.dataset.gclose && showGraph(false));

// ---- tags, dock ----
function refresh() {
  for (const r of V.residents) { const P = people[r.id]; if (!P) continue; const has = S.offers(V, ST, r.id, time).length, waits = Object.entries(ST.quests).some(([q, s]) => s.status === 'open' && S.quest(V, q).steps[s.step].to === r.id) || (r.id === 'res-02' && ST.quests['q-beam']?.status === 'open') || (r.id === 'res-04' && lampGhost.visible);
    P.tag.innerHTML = `${short[r.id]}${has ? ' <b>· has an ask</b>' : waits ? ' <b>· waiting on you</b>' : !ST.met[r.id] ? ' · not met' : ''}`; }
  if (people.you) people.you.tag.textContent = ST.carrying ? `You · carrying ${ST.carrying.what}` : 'You';
  ghost.visible = ST.quests['q-beam']?.status === 'open';
  lampGhost.visible = Object.entries(ST.quests).some(([q, s]) => s.status === 'open' && S.quest(V, q).steps[s.step].at === 'lamps');
  const done = Object.values(ST.quests).filter(s => s.status === 'done').length;
  status.textContent = `Player ${playerId} · ${time} · ${Object.keys(ST.met).length} of ${V.residents.length} met · ${done} of ${V.quests.length} asks done · tap a resident to talk`;
}
function ui() {
  $('#times').innerHTML = V.clock.map(t => `<button data-t="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join(' ');
  $('#players').innerHTML = ['A', 'B'].map(p => `<button data-p="${p}">Player ${p}</button>`).join(' ');
  $('#times').onclick = e => e.target.dataset.t && setTime(e.target.dataset.t);
  $('#players').onclick = e => e.target.dataset.p && setPlayer(e.target.dataset.p);
  for (const r of V.residents) { const b = document.createElement('button'); b.textContent = `Talk to the ${short[r.id].toLowerCase()}`; b.onclick = () => goTalk(r.id); dock.append(b); }
}

// tap the ground to walk; tap a resident to talk
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
renderer.domElement.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
renderer.domElement.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; const rc = renderer.domElement.getBoundingClientRect();
  ptr.set((e.clientX - rc.left) / rc.width * 2 - 1, -(e.clientY - rc.top) / rc.height * 2 + 1); ray.setFromCamera(ptr, cam);
  for (const r of V.residents) { const h = people[r.id].body.holder.position, c = new THREE.Vector3(h.x, 0.9, h.z); if (ray.ray.distanceToPoint(c) < 0.6) return goTalk(r.id); }
  const hit = ray.intersectObject(ground)[0]; if (hit) { people.you.target = [hit.point.x, hit.point.z]; people.you.then = null; }
});

// ---- frame ----
const _v = new THREE.Vector3(); let last = performance.now();
function step(P, dt, speed) {
  const h = P.body.holder.position; if (!P.target) { P.body.setWalking(false); return false; }
  const dx = P.target[0] - h.x, dz = P.target[1] - h.z, n = Math.hypot(dx, dz);
  if (n < 0.05) { P.body.setWalking(false); if (P === people.you) { P.target = null; const f = P.then; P.then = null; f && f(); } return false; }
  const s = Math.min(n, speed * dt); h.x += dx / n * s; h.z += dz / n * s; P.body.holder.rotation.y = Math.atan2(dx, dz); P.body.setWalking(true); return true;
}
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000; last = now;
  for (const r of V.residents) { const P = people[r.id]; if (!P) continue; const moving = step(P, dt, 1.1);
    const act = S.whereNow(V, r.id, time).act; P.body.breathe(!moving && act === 'breathe' ? 0.5 + 0.5 * Math.sin(t * 0.8 + r.id.length) : 0); P.body.hold(!moving && act === 'hold'); P.body.pose(t, dt, false, false); }
  if (people.you) { step(people.you, dt, 1.6); people.you.body.pose(t, dt, false, false); }
  for (const [id, P] of Object.entries(people)) { const h = P.body.holder.position; _v.set(h.x, 2.05, h.z).project(cam);
    P.tag.style.display = _v.z < 1 ? 'block' : 'none'; P.tag.style.left = (_v.x + 1) / 2 * stage.clientWidth + 'px'; P.tag.style.top = (1 - _v.y) / 2 * stage.clientHeight + 'px'; }
  orbit.update(); renderer.render(scene, cam);
}

ui();
try { await build(); } catch (e) { console.error('the cultivation figures did not build; nothing stands in for them', e); status.textContent = 'The figures did not load.'; }
setTime(time); setPlayer(playerId); requestAnimationFrame(frame);

// for scripted stills: settle everyone at their anchor, talk without walking, frame a view
window.__api = {
  settle() { for (const P of Object.values(people)) if (P.target) { P.body.holder.position.set(P.target[0], 0, P.target[1]); if (P === people.you) P.target = null; } },
  talk(id) { const p = people[id].body.holder.position; people.you.body.holder.position.set(p.x + 1.1, 0, p.z + 0.9); openTalk(id); },
  accept(q) { S.accept(V, ST, q); save(); renderPanel(); refresh(); },
  lamp(line) { S.hangLamp(V, ST, line); save(); drawLamps(); renderPanel(); refresh(); },
  beam(line) { S.layBeam(V, ST, line); save(); drawBeams(); renderPanel(); refresh(); },
  view(p, tg) { cam.position.set(...p); orbit.target.set(...tg); orbit.update(); },
  setTime, setPlayer, showGraph, closePanel, reset(p) { localStorage.removeItem(S.key(p)); },
};
window.__ready = true;
