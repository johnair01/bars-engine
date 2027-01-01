/**
 * Player saves for the Commons: what a player proves, makes and earns in an exhibit lands on their account.
 *
 * Three things persist, each in a model bars-engine already has:
 *   - a proved practice is a private BAR (`CustomBar`, visibility private) that holds the player's four proof sentences;
 *   - a talisman or other crafted asset is an `Asset` (type talisman or crafted_asset) whose `customBarId` is its source BAR;
 *   - vibeulons are `Vibulon` rows (source `practice_proof`) with the usual `VibulonEvent` and `VibulonMark`.
 *
 * Rules from the board records (iching-state-engine-loop-002, iching-state-engine-build-001):
 *   - no proof, no mint: only a tried proof with all four fields saves and mints;
 *   - the same proof never mints twice: `ProofClaim` has a unique (playerId, proofKey), claimed first in the transaction;
 *   - the server sets the coin count, never the page that asked;
 *   - a proof's sentences are private reflections: no read in this file returns them (`readInventory` lists titles only).
 *
 * A crafted item needs a source BAR that this player proved. It earns no coins: what a craft earns is not ruled yet
 * (board row commons-craft-earn-q-1).
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { coinFace } from '@/lib/economy/coin-face'
import { markCoins, withCoinIds } from '@/lib/economy/coin-marks'
import { spendableWhere } from '@/lib/economy/bar-mint'

type Tx = Prisma.TransactionClient | PrismaClient

/** Whole vibeulons a tried proof mints (data/vibeulons.json: three for each quest, one id per unit). */
/** Wendell, 2026-12-30: vibeulons are earned for campaign milestones and campaign quests; practice earns nothing. Set above 0 to pay practice proofs again. */
export const PROOF_COIN_COUNT = 0
export const PRACTICE_PROOF_SOURCE = 'practice_proof'
export const PLACE = 'commons-iching'

export const ITEM_KINDS = ['talisman', 'crafted_asset'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

const PRACTICE_KEY = /^bar-(0[1-9]|[1-5][0-9]|6[0-4])$/
const WORKSHOP = /^[a-z0-9-]{1,40}$/
const FIELD_MAX = 2000

export type ProofInput = { practiceKey: string; outcome: string; fields: string[]; practice?: string; hexagram?: number }
export type ItemInput = { kind: string; title: string; sourceBarId: string; workshop?: string; note?: string }
export type Refusal = { status: 400 | 403 | 404; error: string }

export type ProofResult = { ok: true; duplicate: boolean; barId: string; minted: number }
export type ItemResult = { ok: true; duplicate: boolean; assetId: string }

const clean = (s: unknown, max: number): string => (typeof s === 'string' ? s.trim().slice(0, max) : '')

/** Validate a proof. A tried proof needs all four sentences; anything else is not saved (no proof, no mint). */
export function checkProof(input: ProofInput): Refusal | { practiceKey: string; fields: string[]; practice: string; hexagram: number | null } {
    if (!PRACTICE_KEY.test(input.practiceKey ?? '')) return { status: 400, error: 'practiceKey must be bar-01 to bar-64.' }
    if (input.outcome !== 'tried') return { status: 400, error: 'Only a tried proof is saved.' }
    const fields = Array.isArray(input.fields) ? input.fields.map((f) => clean(f, FIELD_MAX)) : []
    if (fields.length !== 4 || fields.some((f) => !f)) return { status: 400, error: 'A tried proof needs all four BAR fields.' }
    const hexagram = Number.isInteger(input.hexagram) && (input.hexagram as number) >= 1 && (input.hexagram as number) <= 64 ? (input.hexagram as number) : null
    return { practiceKey: input.practiceKey, fields, practice: clean(input.practice, 120), hexagram }
}

/** Save a tried proof as a private BAR and mint its coins once. Run inside a transaction. */
export async function saveProof(tx: Tx, playerId: string, raw: ProofInput): Promise<ProofResult | Refusal> {
    const v = checkProof(raw)
    if ('error' in v) return v
    const proofKey = `proof:${v.practiceKey}`

    const claimed = await tx.proofClaim.createMany({ data: [{ playerId, proofKey, kind: 'practice_proof' }], skipDuplicates: true })
    if (claimed.count === 0) {
        const had = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey } }, select: { barId: true, coinCount: true } })
        return { ok: true, duplicate: true, barId: had?.barId ?? '', minted: 0 }
    }

    const title = v.practice ? `Proof: ${v.practice}` : `Proof: ${v.practiceKey}`
    const bar = await tx.customBar.create({
        data: {
            creatorId: playerId,
            title: title.slice(0, 160),
            description: ['What I did', 'Who it reached', 'What happened', 'What I tell the Elder'].map((label, i) => `${label}: ${v.fields[i]}`).join('\n\n'),
            type: 'bar',
            reward: 0,
            visibility: 'private',
            status: 'active',
            inputs: '[]',
            rootId: 'temp',
            hexagramId: v.hexagram,
            moveType: 'growUp',
        },
        select: { id: true },
    })
    await tx.customBar.update({ where: { id: bar.id }, data: { rootId: bar.id } })

    const coins = withCoinIds(
        Array.from({ length: PROOF_COIN_COUNT }, () => ({
            ownerId: playerId,
            creatorId: playerId,
            originSource: PRACTICE_PROOF_SOURCE,
            originId: bar.id,
            originTitle: title.slice(0, 200),
            energy: { move: 'growUp', feel: null } as Prisma.InputJsonValue,
            face: coinFace(null, null, null) as unknown as Prisma.InputJsonValue,
        })),
    )
    if (PROOF_COIN_COUNT > 0) {
        await tx.vibulon.createMany({ data: coins })
        await markCoins(tx, coins, 'minted', { playerId, place: PLACE, barId: bar.id })
        await tx.vibulonEvent.create({
            data: { playerId, source: PRACTICE_PROOF_SOURCE, amount: PROOF_COIN_COUNT, notes: `Proved a practice: ${v.practiceKey}`, questId: bar.id },
        })
    }
    await tx.proofClaim.update({ where: { playerId_proofKey: { playerId, proofKey } }, data: { barId: bar.id, coinCount: PROOF_COIN_COUNT } })
    return { ok: true, duplicate: false, barId: bar.id, minted: PROOF_COIN_COUNT }
}

/** Save a crafted item (talisman or other asset) linked to the BAR it came from. Run inside a transaction. */
export async function saveItem(tx: Tx, playerId: string, raw: ItemInput): Promise<ItemResult | Refusal> {
    if (!(ITEM_KINDS as readonly string[]).includes(raw.kind)) return { status: 400, error: 'kind must be talisman or crafted_asset.' }
    const title = clean(raw.title, 120)
    if (!title) return { status: 400, error: 'Name the item.' }
    const workshop = raw.workshop && WORKSHOP.test(raw.workshop) ? raw.workshop : 'commons'
    const sourceBarId = clean(raw.sourceBarId, 80)
    if (!sourceBarId) return { status: 400, error: 'An item needs its source BAR.' }

    // The source must be a BAR this player proved: made by them, and recorded by a practice proof.
    const proof = await tx.proofClaim.findFirst({ where: { playerId, kind: 'practice_proof', barId: sourceBarId }, select: { id: true } })
    if (!proof) return { status: 403, error: 'That BAR is not one of your proved practices.' }

    const proofKey = `item:${raw.kind}:${sourceBarId}:${title.toLowerCase()}`
    const claimed = await tx.proofClaim.createMany({ data: [{ playerId, proofKey, kind: 'crafted_item', barId: sourceBarId }], skipDuplicates: true })
    if (claimed.count === 0) {
        const had = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey } }, select: { assetId: true } })
        return { ok: true, duplicate: true, assetId: had?.assetId ?? '' }
    }
    const asset = await tx.asset.create({
        data: {
            type: raw.kind,
            url: '',
            ownerId: playerId,
            customBarId: sourceBarId,
            metadataJson: JSON.stringify({ title, workshop, note: clean(raw.note, 300) || null, madeAt: new Date().toISOString() }),
        },
        select: { id: true },
    })
    await tx.proofClaim.update({ where: { playerId_proofKey: { playerId, proofKey } }, data: { assetId: asset.id } })
    return { ok: true, duplicate: false, assetId: asset.id }
}

/** What a player holds from the Commons. Titles and links only: a proof's sentences are never returned. */
export async function readInventory(tx: Tx, playerId: string) {
    const [claims, assets, balance] = await Promise.all([
        tx.proofClaim.findMany({ where: { playerId, kind: 'practice_proof' }, orderBy: { createdAt: 'asc' }, select: { proofKey: true, barId: true, coinCount: true, createdAt: true } }),
        tx.asset.findMany({ where: { ownerId: playerId, type: { in: [...ITEM_KINDS] } }, orderBy: { createdAt: 'asc' }, select: { id: true, type: true, customBarId: true, metadataJson: true, createdAt: true } }),
        tx.vibulon.count({ where: spendableWhere(playerId) }),
    ])
    const barIds = claims.map((c) => c.barId).filter((id): id is string => !!id)
    const bars = barIds.length ? await tx.customBar.findMany({ where: { id: { in: barIds }, creatorId: playerId }, select: { id: true, title: true } }) : []
    const titleOf = new Map(bars.map((b) => [b.id, b.title]))
    return {
        bars: claims.map((c) => ({ barId: c.barId, practiceKey: c.proofKey.replace(/^proof:/, ''), title: (c.barId && titleOf.get(c.barId)) || c.proofKey, coins: c.coinCount, at: c.createdAt })),
        items: assets.map((a) => {
            const meta = (() => { try { return JSON.parse(a.metadataJson ?? '{}') as { title?: string; workshop?: string } } catch { return {} }})()
            return { assetId: a.id, kind: a.type, title: meta.title ?? a.type, workshop: meta.workshop ?? 'commons', sourceBarId: a.customBarId, at: a.createdAt }
        }),
        vibeulons: balance,
    }
}
