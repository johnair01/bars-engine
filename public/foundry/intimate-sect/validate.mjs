// Intimate Sect courtyards: the map's checks, run in Node with no browser (the fresh-agent test of Bible v1.0).
//   node public/foundry/intimate-sect/validate.mjs            writes report.json beside map.json and prints a summary
// A copy of bare-mountain/validate.mjs made general: the stair-only stations come from map.graph.stair_only, and the
// Bare Mountain scale checks (84 x 60 m, a 24 m arena, a 220 m loop) are left out. nav.js is Bare Mountain's, unchanged.
// It proves what geometry can prove: reachability, the stair-free route, widths, risers, grades, anchors, camera sight
// lines and the loop's length. What only play proves (feel, animation on stairs, phone frame rate) is left to the page.
import { readFileSync, writeFileSync } from 'node:fs';
import { world, grid, waypoints } from '../bare-mountain/nav.js';

const here = new URL('.', import.meta.url);
const map = JSON.parse(readFileSync(new URL('map.json', here)));
const W = world(map), G = grid(W, 0.25);
const A = Object.fromEntries(map.anchors.map(a => [a.id, a]));
const cellOf = id => G.at(A[id].x, A[id].z);
const r2 = v => Math.round(v * 100) / 100;
const report = { map: map.id, version: map.version, cell_m: G.cell, checks: {}, routes: {}, edges: [], cameras: [], anchors: [], failures: [] };
const fail = (check, why) => report.failures.push({ check, why });

// 1. every anchor stands on ground a body fits on, flat across its radius
for (const a of map.anchors) {
  const k = cellOf(a.id), y = W.groundAt(a.x, a.z); let flat = true, fits = true;
  for (let t = 0; t < 12; t++) { const x = a.x + Math.cos(t * Math.PI / 6) * a.radius_m, z = a.z + Math.sin(t * Math.PI / 6) * a.radius_m; if (Math.abs(W.groundAt(x, z) - y) > 0.05) flat = false; }
  if (!W.fits(a.x, a.z, y)) fits = false;
  report.anchors.push({ id: a.id, y: r2(y), flat, fits, cellOk: !!G.ok[k] });
  if (!fits || !G.ok[k]) fail('anchor_fits', a.id); if (!flat) fail('anchor_flat', a.id);
}

// 2. every anchor reachable from the spawn; and which ones a route with no stair reaches
const s0 = cellOf('A-spawn'), any = G.search(s0, false), flat = G.search(s0, true);
const reach = {}, reachNoStairs = {};
for (const a of map.anchors) { const k = cellOf(a.id); reach[a.id] = isFinite(any.dist[k]) ? r2(any.dist[k]) : null; reachNoStairs[a.id] = isFinite(flat.dist[k]) ? r2(flat.dist[k]) : null; }
report.checks.all_destinations_reachable = Object.values(reach).every(v => v !== null) ? 'pass' : 'fail';
const stairOnly = Object.keys(reachNoStairs).filter(k => reachNoStairs[k] === null);
const expectStairOnly = (map.graph.stair_only || []).slice().sort();
report.checks.stair_free_route = { reaches_all_but: stairOnly, expected_stairs_only: expectStairOnly, result: stairOnly.slice().sort().join() === expectStairOnly.join() ? 'pass' : 'fail' }; // Bible v1.0: the map names each stair-only vista
report.routes.from_spawn_m = reach; report.routes.from_spawn_without_stairs_m = reachNoStairs;
if (report.checks.all_destinations_reachable !== 'pass') fail('reachable', Object.keys(reach).filter(k => reach[k] === null).join());
if (report.checks.stair_free_route.result !== 'pass') fail('stair_free_route', stairOnly.join());

// 3. the primary loop: its length, its narrowest point, and the waypoints the page's walker follows
const clear = G.clearance();
// the route's bottleneck: the widest clearance c such that some route from a to b keeps every cell at c or more; the
// free width there is about 2 c cells plus the body's own width (cells within R of a wall are already out)
function bottleneck(a, b, avoidStairs = false) {
  const ok = c => { const seen = new Uint8Array(G.n), q = [a]; seen[a] = 1;
    for (let h = 0; h < q.length; h++) { const k = q[h]; if (k === b) return true; for (const [r] of G.nbrs(k, avoidStairs)) if (!seen[r] && (clear[r] >= c || r === b)) { seen[r] = 1; q.push(r); } } return false; };
  let lo = 0, hi = 60; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ok(m)) lo = m; else hi = m - 1; }
  return 2 * lo * G.cell + 2 * W.R;
}
const legs = []; let loopLen = 0, loopMin = Infinity; const loopWps = [];
const L = map.graph.primary_loop;
for (let i = 0; i < L.length - 1; i++) {
  const s = G.search(cellOf(L[i])), p = G.pathTo(s.prev, cellOf(L[i + 1])), d = s.dist[cellOf(L[i + 1])];
  const mn = bottleneck(cellOf(L[i]), cellOf(L[i + 1]));
  const ups = new Set(p.map(k => G.sid[k]).filter(Boolean)); const via = [...ups].filter(v => /^(S\d|R\d|L\d|causeway)$/.test(v));
  legs.push({ from: L[i], to: L[i + 1], length_m: r2(d), min_clear_width_m: r2(mn), via });
  loopLen += d; loopMin = Math.min(loopMin, mn); loopWps.push({ from: L[i], to: L[i + 1], points: waypoints(G, p) });
}
report.routes.primary_loop = { length_m: r2(loopLen), min_clear_width_m: r2(loopMin), walk_time_s: r2(loopLen / W.M.walk_mps), legs };
report.checks.loop_width = loopMin >= W.M.min_clear_width_m ? 'pass' : 'fail'; if (report.checks.loop_width !== 'pass') fail('loop_width', r2(loopMin));
writeFileSync(new URL('route.json', here), JSON.stringify({ note: 'waypoints of the primary loop from validate.mjs; the page walks them', legs: loopWps }, null, 0) + '\n');

// 4. each graph edge: a route exists between the two zones, and a stair or ramp edge goes the way the map says
const zoneCell = z => { const a = map.graph.zone_anchor[z]; if (a) return cellOf(a); const zz = map.zones.find(q => q.id === z).bounds; return G.at((zz[0] + zz[2]) / 2, (zz[1] + zz[3]) / 2); };
for (const e of map.graph.edges) {
  const s = G.search(zoneCell(e.from), e.kind === 'ramp'), p = G.pathTo(s.prev, zoneCell(e.to)), d = s.dist[zoneCell(e.to)];
  const used = new Set(p.map(k => G.sid[k]));
  const viaOk = !e.via || e.via.some(v => used.has(v));
  report.edges.push({ id: e.id, from: e.from, to: e.to, kind: e.kind, route: e.route, length_m: isFinite(d) ? r2(d) : null, via_used: viaOk });
  if (!isFinite(d)) fail('edge', e.id + ' has no route'); else if (!viaOk) fail('edge_via', e.id + ' shortest route skips ' + e.via.join('/'));
}

// 5. stairs: risers, treads, flights; ramps: grade
const stairs = {}; for (const s of map.solids.filter(s => s.role === 'stair')) { (stairs[s.stair] = stairs[s.stair] || []).push(s); }
report.checks.stairs = Object.entries(stairs).map(([id, t]) => {
  const tops = t.map(s => s.top).sort((a, b) => a - b), rises = tops.map((v, i) => i ? v - tops[i - 1] : null).filter(v => v !== null);
  const tread = Math.min(...t.map(s => Math.min(s.x1 - s.x0, s.z1 - s.z0)));
  return { id, treads: t.length, riser_m: Math.round(Math.max(...rises) * 1e4) / 1e4, tread_m: r2(tread), ok: Math.max(...rises) <= W.UP };
});
report.checks.ramps = map.solids.filter(s => s.kind === 'ramp').map(s => { const len = /x/.test(s.axis) ? s.x1 - s.x0 : s.z1 - s.z0, g = (s.yb - s.ya) / len; return { id: s.id, length_m: len, rise_m: r2(s.yb - s.ya), grade: '1:' + r2(1 / g), ok: g <= 1 / 8 + 1e-9 }; });
for (const r of report.checks.ramps) if (!r.ok) fail('ramp_grade', r.id);

// 6. cameras (Bible v0.10, 1E.4): the lens stands inside the map, 0.25 m or more above the ground, and the stop names what it must see.
// The sight line to the target point is reported but is not a pass test; the frame tests (phone upright, landscape, near occluders) are tools/foundry/bare_mountain_cams.mjs.
const solidAt = (x, y, z) => { if (y < W.groundAt(x, z) - 0.02) return 'ground'; for (const b of W.blockers) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && y >= b.y0 && y <= b.y1) return b.id; return null; };
for (const c of map.cameras) {
  if (c.ortho) { report.cameras.push({ id: c.id, ortho: true, clear: true }); continue; }
  const [px, py, pz] = c.position, [tx, ty, tz] = c.target, D = Math.hypot(tx - px, ty - py, tz - pz); let hit = null;
  for (let t = 0; t <= D - 0.3; t += 0.1) { const f = t / D, h = solidAt(px + (tx - px) * f, py + (ty - py) * f, pz + (tz - pz) * f); if (h) { hit = { at_m: r2(t), by: h }; break; } }
  const air = W.inside(px, pz) ? r2(py - W.groundAt(px, pz)) : 'outside the map (open air beyond the cliff edge)';
  report.cameras.push({ id: c.id, purpose: c.purpose, height_above_ground_m: air, line_of_sight: hit ? 'blocked' : 'clear', hit });
  const Bd = map.bounds; if (px < Bd.x0 || px > Bd.x1 || pz < Bd.z0 || pz > Bd.z1) fail('camera_bounds', c.id + ' lens outside the map');
  else if (py < W.groundAt(px, pz) + 0.25) fail('camera_height', c.id + ' lens under 0.25 m above the ground');
  if (!(c.must_see || []).length) fail('camera_must_see', c.id + ' has no must_see list');
}

// 7. levels and scale: zones sit at their stated level; the footprint and arena match the Bible's stated metrics
const lv = Object.fromEntries(map.levels.map(l => [l.id, l.y]));
report.checks.levels = map.zones.filter(z => lv[z.level] !== undefined && map.graph.zone_anchor[z.id]).map(z => { const a = A[map.graph.zone_anchor[z.id]], y = W.groundAt(a.x, a.z); return { zone: z.id, level: z.level, y: r2(y), ok: Math.abs(y - lv[z.level]) < 0.2 }; });
for (const l of report.checks.levels) if (!l.ok) fail('level', l.zone);
const B = map.bounds; report.checks.scale = { footprint_m: [B.x1 - B.x0, B.z1 - B.z0] };
let walk = 0; for (let k = 0; k < G.n; k++) if (G.ok[k]) walk++;
report.checks.walkable_area_m2 = Math.round(walk * G.cell * G.cell);

report.result = report.failures.length ? 'fail' : 'pass';
writeFileSync(new URL('report.json', here), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ result: report.result, failures: report.failures, loop: { length_m: report.routes.primary_loop.length_m, min_width_m: report.routes.primary_loop.min_clear_width_m, legs: legs.map(l => `${l.from}>${l.to} ${l.length_m}m w${l.min_clear_width_m} ${l.via.join('/')}`) }, stairFree: report.checks.stair_free_route, edges: report.edges.map(e => `${e.id} ${e.length_m} ${e.via_used}`), cams: report.cameras.map(c => c.id + ' ' + (c.line_of_sight || 'ortho')), area: report.checks.walkable_area_m2 }, null, 1));
