/**
 * Count outcomes on public BARs. Board row m6-cred-signal-1, answer C (Wendell, 2026-12-24): a public BAR earns cred when
 * someone other than its author charges it or builds on it. Reads only; awards nothing.
 *
 * The author of an agent-made BAR is the agent (`provenance.agentPlayerId`), though the row is filed under the owner's
 * account. So the owner's delight or building on it counts (Wendell, 2026-12-24: "If an agent makes something with a
 * colorless vibeulon and it delights me the colorless turns to the delight"). A choice made here: only a person's act
 * counts, so agents cannot raise each other's score.
 */

export type Bar = { id: string; title: string; creatorId: string; parentId: string | null; sourceBarId: string | null; forkedFromId: string | null; collapsedFromQuestId: string | null; strandMetadata: string | null }
export type Coin = { originSource: string; originId: string; ownerId: string | null; energy: unknown; stakedOnBarId: string | null }

/** The two reads the scorer needs, so a test can stand in for the database. */
export type Reads = {
  customBar: { findMany(args: { where: { visibility: 'public' }; select: Record<string, true> }): Promise<Bar[]> }
  vibulon: { findMany(args: { where: Record<string, unknown>; select: Record<string, true> }): Promise<Coin[]> }
}

export type Outcome = { barId: string; title: string; builtOnBy: string[]; chargedBy: string[] }

/** The agent that made this BAR, or null when a person did. */
function agentOf(b: Bar): string | null {
  try {
    const id = (JSON.parse(b.strandMetadata ?? '{}') as { provenance?: { agentPlayerId?: unknown } }).provenance?.agentPlayerId
    return typeof id === 'string' && id ? id : null
  } catch {
    return null
  }
}

const LINKS = ['parentId', 'sourceBarId', 'forkedFromId', 'collapsedFromQuestId'] as const

export async function scorePublicBars(db: Reads): Promise<{ read: number; outcomes: Outcome[] }> {
  const bars = await db.customBar.findMany({
    where: { visibility: 'public' },
    select: { id: true, title: true, creatorId: true, parentId: true, sourceBarId: true, forkedFromId: true, collapsedFromQuestId: true, strandMetadata: true },
  })
  const byId = new Map(bars.map((b) => [b.id, b]))
  const ids = [...byId.keys()]
  const coins = await db.vibulon.findMany({
    where: { OR: [{ stakedOnBarId: { in: ids } }, { originId: { in: ids } }] },
    select: { originSource: true, originId: true, ownerId: true, energy: true, stakedOnBarId: true },
  })
  const found = new Map<string, { builtOnBy: Set<string>; chargedBy: Set<string> }>()
  const add = (barId: string, field: 'builtOnBy' | 'chargedBy', who: string) => {
    const bar = byId.get(barId)
    if (!bar || who === (agentOf(bar) ?? bar.creatorId)) return
    const entry = found.get(barId) ?? { builtOnBy: new Set<string>(), chargedBy: new Set<string>() }
    entry[field].add(who)
    found.set(barId, entry)
  }
  for (const child of bars) for (const link of LINKS) if (child[link] && !agentOf(child)) add(child[link]!, 'builtOnBy', child.creatorId)
  for (const c of coins) {
    if (!c.ownerId) continue
    if (c.stakedOnBarId) add(c.stakedOnBarId, 'chargedBy', c.ownerId)
    if (c.energy != null) add(c.originId, 'chargedBy', c.ownerId)
  }
  const outcomes = [...found].map(([barId, e]) => ({ barId, title: byId.get(barId)!.title, builtOnBy: [...e.builtOnBy], chargedBy: [...e.chargedBy] }))
  return { read: bars.length, outcomes }
}
