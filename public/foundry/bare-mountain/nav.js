// Bare Mountain Proving Grounds: the ground, the walls and the walkable grid, read from map.json alone.
// Plain JavaScript with no three.js, so the page's walker and the Node check (validate.mjs) ask the same questions of the
// same map. Map Before Scene: nothing here invents a surface the map does not list.

export function world(map) {
  const M = Object.fromEntries(Object.entries(map.metrics).map(([k, v]) => [k, v.value]));
  const B = map.bounds, R = M.capsule_radius_m, UP = M.step_up_m, DOWN = M.step_down_m;
  const grounds = map.solids.filter(s => s.kind !== 'blocker'), blockers = map.solids.filter(s => s.kind === 'blocker');
  const inRect = (s, x, z) => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1;
  const topOf = (s, x, z) => {
    if (s.kind === 'disc') return Math.hypot(x - s.x, z - s.z) <= s.r ? s.top : -Infinity;
    if (!inRect(s, x, z)) return -Infinity;
    if (s.kind === 'slab') return s.top;
    // ramp: the ground rises from ya at the low end to yb at the high end, along axis
    const t = { '+x': (x - s.x0) / (s.x1 - s.x0), '-x': (s.x1 - x) / (s.x1 - s.x0), '+z': (z - s.z0) / (s.z1 - s.z0), '-z': (s.z1 - z) / (s.z1 - s.z0) }[s.axis];
    return s.ya + (s.yb - s.ya) * t;
  };
  const inside = (x, z) => x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1;
  // the top surface under (x, z), and the solid it belongs to
  function surface(x, z) {
    if (!inside(x, z)) return { y: -Infinity, s: null };
    let y = -Infinity, best = null;
    for (const s of grounds) { const t = topOf(s, x, z); if (t > y + 1e-6) { y = t; best = s; } }
    return { y, s: best };
  }
  const groundAt = (x, z) => surface(x, z).y;
  // the box list in move.js's oriented-box shape, for its camera spring arm
  const camBoxes = blockers.map(b => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hw: (b.x1 - b.x0) / 2, hd: (b.z1 - b.z0) / 2, c: 1, s: 0, y0: b.y0, y1: b.y1 }))
    .concat(grounds.filter(s => s.kind === 'slab' && s.top >= 1).map(b => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, hw: (b.x1 - b.x0) / 2, hd: (b.z1 - b.z0) / 2, c: 1, s: 0, y0: -1, y1: b.top - 0.02 })));
  // a body (radius R, feet at y, 0.3 m to 1.7 m of it) fits at (x, z): no blocker spans it, no face rises over step_up within R
  const RING = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4) * R, Math.sin(i * Math.PI / 4) * R]);
  function fits(x, z, y) {
    if (!inside(x - R, z - R) || !inside(x + R, z + R)) return false;
    for (const b of blockers) {
      if (b.y1 < y + 0.3 || b.y0 > y + 1.7) continue;
      const qx = Math.max(b.x0, Math.min(b.x1, x)), qz = Math.max(b.z0, Math.min(b.z1, z));
      if (Math.hypot(x - qx, z - qz) < R) return false;
    }
    for (const [dx, dz] of RING) if (groundAt(x + dx, z + dz) > y + UP) return false;
    return true;
  }
  // one horizontal move of k metres along the unit direction (ux, uz) from P ({x, y, z}), the walker's own rule: straight on if the
  // body fits there, else slide along x, else along z, else stay. The page and validate.mjs both call it, so a free-navigation check
  // runs the move the player gets. Returns 'free', 'slide' or 'blocked'; P changes in place on the first two.
  function slide(P, ux, uz, k) {
    const ok = (x, z) => fits(x, z, P.y) && groundAt(x, z) - P.y <= UP, nx = P.x + ux * k, nz = P.z + uz * k;
    if (ok(nx, nz)) { P.x = nx; P.z = nz; return 'free'; }
    if (ok(nx, P.z)) { P.x = nx; return 'slide'; }
    if (ok(P.x, nz)) { P.z = nz; return 'slide'; }
    return 'blocked';
  }
  return { map, M, R, UP, DOWN, groundAt, surface, fits, slide, blockers, grounds, camBoxes, inside };
}

// The walkable grid: cells of `cell` metres, each with its ground height, whether a body fits there and whether it is a stair
// tread. Neighbours join when the rise is within step_up and the drop within step_down (nobody is routed off an edge).
export function grid(W, cell = 0.25) {
  const B = W.map.bounds, nx = Math.round((B.x1 - B.x0) / cell), nz = Math.round((B.z1 - B.z0) / cell), n = nx * nz;
  const y = new Float32Array(n), ok = new Uint8Array(n), stair = new Uint8Array(n), sid = new Array(n);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = B.x0 + (i + 0.5) * cell, z = B.z0 + (j + 0.5) * cell, s = W.surface(x, z);
    y[k] = s.y; sid[k] = s.s ? (s.s.stair || s.s.id) : null; stair[k] = s.s && s.s.role === 'stair' ? 1 : 0;
    ok[k] = s.y > -Infinity && W.fits(x, z, s.y) ? 1 : 0;
  }
  const at = (x, z) => { const i = Math.floor((x - B.x0) / cell), j = Math.floor((z - B.z0) / cell); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
  const xy = k => [B.x0 + ((k % nx) + 0.5) * cell, B.z0 + (Math.floor(k / nx) + 0.5) * cell];
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  function* nbrs(k, avoidStairs) {
    const i = k % nx, j = Math.floor(k / nx);
    for (const [di, dj] of N8) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const q = b * nx + a; if (!ok[q] || (avoidStairs && stair[q])) continue;
      if (di && dj && (!ok[j * nx + a] || !ok[b * nx + i])) continue; // no corner cutting
      const d = y[q] - y[k]; if (d > W.UP || -d > W.DOWN) continue;
      yield [q, (di && dj ? Math.SQRT2 : 1) * cell];
    }
  }
  // Dijkstra from one cell; returns distances and the previous cell of each
  function search(from, avoidStairs = false) {
    const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap = [[0, from]]; dist[from] = 0;
    const push = e => { heap.push(e); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    while (heap.length) { const [d, k] = pop(); if (d > dist[k]) continue; for (const [q, w] of nbrs(k, avoidStairs)) if (d + w < dist[q]) { dist[q] = d + w; prev[q] = k; push([d + w, q]); } }
    return { dist, prev };
  }
  const pathTo = (prev, to) => { const p = []; for (let k = to; k !== -1; k = prev[k]) p.push(k); return p.reverse(); };
  // free half-width at each cell: grid steps to the nearest cell a body cannot stand in, or across a rise over step_up
  function clearance() {
    const d = new Float32Array(n).fill(Infinity), q = [];
    for (let k = 0; k < n; k++) {
      let edge = !ok[k];
      if (!edge) { const i = k % nx, j = Math.floor(k / nx); for (const [di, dj] of N8.slice(0, 4)) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) { edge = true; break; } const r = b * nx + a; if (Math.abs(y[r] - y[k]) > W.UP) { edge = true; break; } } }
      if (edge) { d[k] = 0; q.push(k); }
    }
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % nx, j = Math.floor(k / nx);
      for (const [di, dj] of N8.slice(0, 4)) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const r = b * nx + a; if (d[r] > d[k] + 1) { d[r] = d[k] + 1; q.push(r); } } }
    return d;
  }
  return { cell, nx, nz, n, y, ok, stair, sid, at, xy, nbrs, search, pathTo, clearance };
}

// a cell path to a few waypoints the walker can steer by: one every `every` metres, and every turn of the route
export function waypoints(G, path, every = 2.5) {
  const out = []; let last = null, acc = 0;
  for (let i = 0; i < path.length; i++) {
    const [x, z] = G.xy(path[i]);
    if (last) acc += Math.hypot(x - last[0], z - last[1]);
    const turn = i > 0 && i < path.length - 1 && (() => { const [ax, az] = G.xy(path[i - 1]), [bx, bz] = G.xy(path[i + 1]); return Math.abs((x - ax) * (bz - z) - (z - az) * (bx - x)) > 1e-6; })();
    if (i === 0 || i === path.length - 1 || acc >= every || (turn && acc > 0.6)) { out.push({ x: +x.toFixed(2), z: +z.toFixed(2), y: +G.y[path[i]].toFixed(3) }); acc = 0; }
    last = [x, z];
  }
  return out;
}
