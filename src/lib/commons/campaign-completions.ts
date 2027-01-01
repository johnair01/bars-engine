/**
 * Vibeulons for campaign completions (Wendell, 2026-12-30: "players earn vibeulons for meeting campaign milestones and
 * completing campaign quests"). Practice earns nothing. The first-hour commons is the campaign `first-hour`; its quests are
 * the thirteen in the commons graph (first-hour-commons-001/residents.json) and its milestones are the five basic moves.
 *
 * One completion record per player, campaign, kind and id: a `ProofClaim` keyed `complete:<campaign>:<kind>:<id>`, unique on
 * (playerId, proofKey), holding the player's walk BAR as its evidence and the coins it paid. The coins are minted in the same
 * transaction that creates the claim, so a retry, a reload or a second resident serving the same milestone pays nothing more.
 *
 * Working defaults, not his rulings (contract section "Vibeulons for players"): one vibeulon per completion, a quest and the
 * milestone it completes each pay once, and a milestone is met when one of its quests is complete (personal campaigns only). The amount lives in
 * COMPLETION_COINS. The campaign's own named vibeulon waits for the campaign contract (draft PR 1545).
 * Limit: the walk reports its own facts, so a completion is as trustworthy as the walk itself; no steward accepts it yet.
 */
import type { Prisma } from '@prisma/client'
import { coinFace } from '@/lib/economy/coin-face'
import { markCoins, withCoinIds } from '@/lib/economy/coin-marks'
import type { Tx } from '@/lib/economy/bar-mint'

export const FIRST_HOUR_CAMPAIGN = 'first-hour'
export const COMPLETION_SOURCE = 'campaign_completion'
export const COMPLETION_COINS = 1
/**
 * Wendell, 2026-12-27 (milestone-completion-author-ruling-001): "For the player that's enough for but the steward has to
 * accept for public campaigns." The first-hour walk is a player's own, so its milestones pay on their written check and
 * evidence. If this campaign is ever made public, milestones stop paying here: the evidence becomes a pending steward
 * acceptance (pending_steward in campaign_milestones.py) and only the steward's acceptance pays. A quest always pays on its own.
 */
export const FIRST_HOUR_IS_PUBLIC = false
const PLACE = 'commons-first-hour'

/** quest id -> the basic move (milestone) it serves, as the graph names them */
export const FIRST_HOUR_QUESTS: Record<string, string> = {
    'q-first-look': 'wakeUp', 'q-who-is-here': 'wakeUp',
    'q-thanks': 'openUp', 'q-count': 'openUp',
    'q-bed': 'cleanUp', 'q-bell': 'cleanUp', 'q-clear': 'cleanUp',
    'q-plant-with-me': 'growUp', 'q-first-make': 'growUp', 'q-record': 'growUp',
    'q-beam': 'showUp', 'q-leaves': 'showUp', 'q-what-changed': 'showUp',
}

export type Completion = { kind: 'quest' | 'milestone'; id: string }

/** The completions a walk's facts state: every finished quest, and every move with at least one finished quest. */
export function completionsFrom(facts: Record<string, string | number> | undefined): Completion[] {
    const out: Completion[] = []
    const moves = new Set<string>()
    for (const [q, move] of Object.entries(FIRST_HOUR_QUESTS)) {
        if (facts?.[`done.${q}`] === 1) { out.push({ kind: 'quest', id: q }); moves.add(move) }
    }
    if (!FIRST_HOUR_IS_PUBLIC) for (const m of moves) out.push({ kind: 'milestone', id: m })
    return out
}

/** Pay each new completion once. Run inside the walk's transaction. Returns the vibeulons minted now. */
export async function awardCompletions(tx: Tx, playerId: string, evidenceBarId: string, facts: Record<string, string | number> | undefined): Promise<number> {
    let minted = 0
    for (const c of completionsFrom(facts)) {
        const proofKey = `complete:${FIRST_HOUR_CAMPAIGN}:${c.kind}:${c.id}`
        const claimed = await tx.proofClaim.createMany({ data: [{ playerId, proofKey, kind: 'campaign_completion', barId: evidenceBarId }], skipDuplicates: true })
        if (claimed.count === 0) continue
        const title = `${c.kind === 'milestone' ? 'Milestone' : 'Quest'}: ${c.id}`
        const coins = withCoinIds(Array.from({ length: COMPLETION_COINS }, () => ({
            ownerId: playerId, creatorId: playerId, originSource: COMPLETION_SOURCE, originId: evidenceBarId, originTitle: title.slice(0, 200),
            energy: { move: c.kind === 'milestone' ? c.id : (FIRST_HOUR_QUESTS[c.id] ?? null), feel: null } as Prisma.InputJsonValue,
            face: coinFace(null, null, null) as unknown as Prisma.InputJsonValue,
        })))
        await tx.vibulon.createMany({ data: coins })
        await markCoins(tx, coins, 'minted', { playerId, place: PLACE, barId: evidenceBarId })
        await tx.vibulonEvent.create({ data: { playerId, source: COMPLETION_SOURCE, amount: COMPLETION_COINS, notes: `${FIRST_HOUR_CAMPAIGN} ${c.kind} met: ${c.id}`, questId: evidenceBarId } })
        await tx.proofClaim.update({ where: { playerId_proofKey: { playerId, proofKey } }, data: { coinCount: COMPLETION_COINS } })
        minted += COMPLETION_COINS
    }
    return minted
}
