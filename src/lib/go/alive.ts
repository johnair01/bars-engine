/**
 * Which stones are dead when a game ends. The board is played out to the end many times with random turns, neither side filling its
 * own eyes; a chain whose points mostly finish as the other color's is dead. The same board always gives the same answer, so a
 * recorded result can be checked. Wendell, 2026-12-26, on a game a player lost to stones that could not live: "Sect brother
 * shouldn't have won its game. It didn't have any alive stones".
 */
import { rng } from '@/lib/shadow-alchemy/session'

type Signs = readonly (readonly number[])[]
export interface Reading {
  /** The dead stones, as [x, y]. */
  dead: [number, number][]
  /** True when no chain's life is in doubt and no open ground is left to fight over. */
  settled: boolean
}
const PLAYOUTS = 240

export function read(signs: Signs): Reading {
  const n = signs.length, N = n * n, start = Int8Array.from(signs.flat()), next = rng(9)
  const near = Array.from({ length: N }, (_, p) => { const x = p % n, y = (p - x) / n; return [x > 0 && p - 1, x < n - 1 && p + 1, y > 0 && p - n, y < n - 1 && p + n].filter((q): q is number => q !== false) })
  const corners = Array.from({ length: N }, (_, p) => { const x = p % n, y = (p - x) / n; return [[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([i, j]) => x + i >= 0 && x + i < n && y + j >= 0 && y + j < n ? [p + i + j * n] : []) })
  const seen = new Int32Array(N); let stamp = 0
  /** The chain (or empty region) at `p`, and for stones whether it touches an empty point. */
  const chain = (b: Int8Array, p: number) => {
    const c = b[p], out = [p]; let free = false; seen[p] = ++stamp
    for (let i = 0; i < out.length; i++) for (const q of near[out[i]]) { if (b[q] === 0) free = true; if (b[q] === c && seen[q] !== stamp) { seen[q] = stamp; out.push(q) } }
    return { points: out, free }
  }
  const eye = (b: Int8Array, p: number, s: number) => near[p].every((q) => b[q] === s) && corners[p].filter((q) => b[q] === -s).length < (corners[p].length < 4 ? 1 : 2)
  /** Place a stone and take what it captures; a turn that would capture itself is undone. Answers the ko point, -1 for none, or null. */
  const put = (b: Int8Array, p: number, s: number): number | null => {
    b[p] = s; let took = 0, at = -1
    for (const q of near[p]) if (b[q] === -s) { const c = chain(b, q); if (!c.free) { for (const v of c.points) b[v] = 0; took += c.points.length; at = c.points[0] } }
    if (took) return took === 1 ? at : -1
    if (chain(b, p).free) return -1
    b[p] = 0; return null
  }
  /** Each point's owner on a board: its stone, or the only color its empty region touches. */
  const owners = (b: Int8Array) => {
    const own = Int8Array.from(b), done = new Uint8Array(N)
    for (let p = 0; p < N; p++) if (b[p] === 0 && !done[p]) {
      const area = chain(b, p).points, sides = new Set(area.flatMap((v) => near[v].map((q) => b[q])).filter((s) => s !== 0))
      for (const v of area) { done[v] = 1; if (sides.size === 1) own[v] = [...sides][0] }
    }
    return own
  }

  const total = new Float64Array(N), order = new Int32Array(N)
  for (let i = 0; i < PLAYOUTS; i++) {
    const b = Int8Array.from(start); let s = i % 2 ? 1 : -1, passes = 0, ko = -1
    for (let t = 0; t < N * 3 && passes < 2; t++, s = -s) {
      let k = 0; for (let p = 0; p < N; p++) if (b[p] === 0 && p !== ko) order[k++] = p
      ko = -1; let played = false
      while (k && !played) { const j = Math.floor(next() * k), p = order[j]; order[j] = order[--k]; if (eye(b, p, s)) continue; const r = put(b, p, s); if (r !== null) { played = true; ko = r } }
      passes = played ? 0 : passes + 1
    }
    owners(b).forEach((o, p) => { total[p] += o / PLAYOUTS })
  }

  const dead: [number, number][] = [], left = Int8Array.from(start), done = new Uint8Array(N); let settled = true
  for (let p = 0; p < N; p++) if (start[p] !== 0 && !done[p]) {
    const c = chain(start, p).points, hold = c.reduce((a, v) => a + total[v], 0) / c.length * start[p]
    for (const v of c) { done[v] = 1; if (hold < 0) { dead.push([v % n, Math.floor(v / n)]); left[v] = 0 } }
    if (Math.abs(hold) < 0.4) settled = false
  }
  // Open ground: empty points that change hands from one playout to the next. A few are only the neutral points between two walls.
  let open = 0; for (let p = 0; p < N; p++) if (left[p] === 0 && Math.abs(total[p]) < 0.5) open++
  if (open > 6) settled = false
  return { dead, settled }
}
