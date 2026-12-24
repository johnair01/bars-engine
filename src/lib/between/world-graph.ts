/**
 * The world graph (ticket cmx68px8d01ici0pd7gkb8p95, record village-world-direction-2026-12-02): "farm access and
 * Between portals are explicit world graph edges, not adjacency or automatic authorization". Isolated proof: pure.
 *
 * - A place has a stable id and a kind. A portal is an edge with a stable id, a source place, a destination place and an
 *   arrival spot. Every edge names the edge that brings the traveller back, so a round trip always exists.
 * - Two places need not be near each other on any map to be joined. The graph holds no positions at all.
 * - Walking through a portal checks the destination's own access rule, every time. Holding a portal does not grant
 *   entry: a Between stays a two-person table (BetweenMember), a private farm stays its owner's, a shared farm admits
 *   its members only.
 */

export type Kind = 'home' | 'farm' | 'shared-farm' | 'village' | 'between'
export type Place = { id: string; kind: Kind; label: string; owner?: string; spawn: string }
export type Portal = { id: string; from: string; to: string; arrive: string; back: string }
export type Graph = { places: Record<string, Place>; portals: Record<string, Portal> }

/** Who may stand in a place. The caller supplies the real membership reads; the graph never widens them. */
export type Access = {
  /** BetweenMember rows for a Between: two people at most, as the table already holds. */
  betweenMembers: (placeId: string) => string[]
  /** Members of a shared farm (shared-farm.ts). */
  sharedFarmMembers: (placeId: string) => string[]
}

export function mayEnter(g: Graph, access: Access, playerId: string, placeId: string): { ok: true } | { ok: false; why: string } {
  const p = g.places[placeId]
  if (!p) return { ok: false, why: 'No such place' }
  switch (p.kind) {
    case 'village': return { ok: true }
    case 'home':
    case 'farm': return p.owner === playerId ? { ok: true } : { ok: false, why: 'Only its owner enters' }
    case 'between': return access.betweenMembers(placeId).includes(playerId) ? { ok: true } : { ok: false, why: 'Only the two who share this Between enter' }
    case 'shared-farm': return access.sharedFarmMembers(placeId).includes(playerId) ? { ok: true } : { ok: false, why: 'Only members of this farm enter' }
  }
}

export type Traveller = { playerId: string; at: string; trail: string[] }

/** Step through one portal from where the traveller stands. Refused if the portal is elsewhere or the door is not theirs. */
export function travel(g: Graph, access: Access, t: Traveller, portalId: string): { ok: true; t: Traveller; spawn: string } | { ok: false; why: string } {
  const e = g.portals[portalId]
  if (!e) return { ok: false, why: 'No such portal' }
  if (e.from !== t.at) return { ok: false, why: 'That portal is not here' }
  const may = mayEnter(g, access, t.playerId, e.to)
  if (!may.ok) return may
  return { ok: true, t: { playerId: t.playerId, at: e.to, trail: [...t.trail, portalId] }, spawn: e.arrive }
}

/** Walk back along the trail by each portal's return edge. */
export function goBack(g: Graph, access: Access, t: Traveller) {
  const last = t.trail[t.trail.length - 1]
  if (!last) return { ok: false as const, why: 'Nowhere to go back to' }
  const back = g.portals[last]?.back
  if (!back) return { ok: false as const, why: 'That portal has no way back' }
  const r = travel(g, access, { ...t, trail: t.trail.slice(0, -1) }, back)
  return r.ok ? { ...r, t: { ...r.t, trail: t.trail.slice(0, -1) } } : r
}

/** Every portal must have a return edge that leads back to where it started. A graph that fails this is refused at load. */
export function check(g: Graph): string[] {
  const errs: string[] = []
  for (const e of Object.values(g.portals)) {
    if (!g.places[e.from]) errs.push(`${e.id}: no place ${e.from}`)
    if (!g.places[e.to]) errs.push(`${e.id}: no place ${e.to}`)
    const b = g.portals[e.back]
    if (!b) errs.push(`${e.id}: no return edge ${e.back}`)
    else if (b.from !== e.to || b.to !== e.from) errs.push(`${e.id}: return edge ${e.back} does not lead back`)
  }
  return errs
}

/** Join two places with a pair of portals (there and back). Ids are stable strings the caller chooses. */
export function join(g: Graph, a: { id: string; from: string; arrive: string }, b: { id: string; from: string; arrive: string }): Graph {
  return {
    places: g.places,
    portals: {
      ...g.portals,
      [a.id]: { id: a.id, from: a.from, to: b.from, arrive: a.arrive, back: b.id },
      [b.id]: { id: b.id, from: b.from, to: a.from, arrive: b.arrive, back: a.id },
    },
  }
}
