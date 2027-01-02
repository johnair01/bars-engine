/**
 * Account saving for the first-hour walk (live page first-hour-walk-001): a player's answer, the BAR it became, how far
 * it grew, the asset they made and what changed for them land on their account, and come back after a reload or on
 * another device.
 *
 * Built on what the Commons saves already use (src/lib/commons/player-saves.ts), with no new table:
 *   - the BAR is a private `CustomBar` made once per player;
 *   - the walk's progress is one `Asset` (type `first_hour_walk`) whose metadata holds stage, tending step and reflection;
 *   - the made asset is an `Asset` (type `crafted_asset`) linked to the BAR, so it shows in the same inventory;
 *   - `ProofClaim` keys (`walk:first-hour`, `walk:first-hour:asset`) make each of these save once.
 * Progress only moves forward. Making an asset earns nothing; campaign quests and milestones the walk reports done pay once
 * each (campaign-completions.ts).
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { awardCompletions } from './campaign-completions'

type Tx = Prisma.TransactionClient | PrismaClient

export const WALK_STAGES = ['bar', 'planted', 'tended', 'ripe', 'picked', 'made', 'finished'] as const
export type WalkStage = (typeof WALK_STAGES)[number]
export const WALK_GOALS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] as const
export const WALK_FORMS = ['lantern', 'stone', 'banner'] as const
export const WALK_KEY = 'walk:first-hour'
export const WALK_ASSET_KEY = 'walk:first-hour:asset'
export const WALK_ASSET_TYPE = 'first_hour_walk'

export type WalkInput = {
    stage?: string
    goal?: string
    bar?: string
    tend?: string
    changed?: string
    asset?: { title?: string; form?: string; formName?: string }
    /** Progress in every quest of the commons walk: flat facts such as done.q-clear or polarity. */
    facts?: unknown
}
export type WalkState = {
    stage: WalkStage
    goal: string
    bar: string
    tend: string
    changed: string
    asset: { title: string; form: string } | null
    facts: Record<string, string | number>
}
export type WalkResult = { ok: true; created: boolean; barId: string; assetId: string | null; walk: WalkState; minted: number }
export type WalkRefusal = { status: 400; error: string }

export const MAX_FACTS = 300
/** Keep only flat facts: a short key of letters, digits and . _ : - with a number or a short text. Anything else is dropped. */
export function cleanFacts(raw: unknown): Record<string, string | number> {
    const out: Record<string, string | number> = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (Object.keys(out).length >= MAX_FACTS) break
        if (!/^[a-z0-9][a-z0-9._:-]{0,59}$/i.test(k)) continue
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
        else if (typeof v === 'boolean') out[k] = v ? 1 : 0
        else if (typeof v === 'string') out[k] = v.slice(0, 200)
    }
    return out
}

const clean = (s: unknown, max: number): string => (typeof s === 'string' ? s.trim().slice(0, max) : '')
const rank = (s: string) => WALK_STAGES.indexOf(s as WalkStage)

/** Validate what a walk sent. The answer, its goal and a known stage are required; everything else is optional. */
export function checkWalk(input: WalkInput): WalkRefusal | { stage: WalkStage; goal: string; bar: string; tend: string; changed: string; asset: { title: string; form: string } | null; facts: Record<string, string | number> } {
    const stage = input.stage ?? ''
    if (rank(stage) < 0) return { status: 400, error: `stage must be one of ${WALK_STAGES.join(', ')}.` }
    const bar = clean(input.bar, 300)
    if (bar.length < 3) return { status: 400, error: 'Write your answer on the BAR first.' }
    const goal = (WALK_GOALS as readonly string[]).includes(input.goal ?? '') ? (input.goal as string) : ''
    if (!goal) return { status: 400, error: 'Pick the nearest goal first.' }
    const tend = clean(input.tend, 300)
    const changed = clean(input.changed, 300)
    const title = clean(input.asset?.title, 120)
    const form = (WALK_FORMS as readonly string[]).includes(input.asset?.form ?? '') ? (input.asset!.form as string) : ''
    if (rank(stage) >= rank('tended') && !tend) return { status: 400, error: 'Tending needs the one small step you named.' }
    if (rank(stage) >= rank('made') && (!title || !form)) return { status: 400, error: 'A made asset needs a name and a shape.' }
    return { stage: stage as WalkStage, goal, bar, tend, changed, asset: title && form ? { title, form } : null, facts: cleanFacts(input.facts) }
}

const parse = (s: string | null): Partial<WalkState> => { try { return JSON.parse(s ?? '{}') as Partial<WalkState> } catch { return {} } }

/** Save or advance a player's walk. Run inside a transaction. Idempotent: the same walk sent twice changes nothing. */
export async function saveWalk(tx: Tx, playerId: string, raw: WalkInput): Promise<WalkResult | WalkRefusal> {
    const v = checkWalk(raw)
    if ('error' in v) return v

    const claimed = await tx.proofClaim.createMany({ data: [{ playerId, proofKey: WALK_KEY, kind: 'first_hour_walk' }], skipDuplicates: true })
    const created = claimed.count > 0
    let barId: string
    let walkAsset: { id: string; metadataJson: string | null }

    if (created) {
        const bar = await tx.customBar.create({
            data: {
                creatorId: playerId,
                title: `First hour: ${v.bar}`.slice(0, 160),
                description: `What brought me here: ${v.bar}`,
                type: 'bar',
                reward: 0,
                visibility: 'private',
                status: 'active',
                inputs: '[]',
                rootId: 'temp',
                moveType: 'showUp',
            },
            select: { id: true },
        })
        await tx.customBar.update({ where: { id: bar.id }, data: { rootId: bar.id } })
        barId = bar.id
        walkAsset = await tx.asset.create({ data: { type: WALK_ASSET_TYPE, url: '', ownerId: playerId, customBarId: barId, metadataJson: '{}' }, select: { id: true, metadataJson: true } })
        await tx.proofClaim.update({ where: { playerId_proofKey: { playerId, proofKey: WALK_KEY } }, data: { barId, assetId: walkAsset.id } })
    } else {
        const had = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey: WALK_KEY } }, select: { barId: true, assetId: true } })
        if (!had?.barId || !had.assetId) return { status: 400, error: 'Your first walk was only half saved. Reload the page and walk it once more.' }
        barId = had.barId
        const found = await tx.asset.findFirst({ where: { id: had.assetId, ownerId: playerId }, select: { id: true, metadataJson: true } })
        if (!found) return { status: 400, error: 'Your first walk was only half saved. Reload the page and walk it once more.' }
        walkAsset = found
    }

    // Progress only moves forward; the answer and the goal stay as first saved.
    const prior = parse(walkAsset.metadataJson)
    const stage = rank(prior.stage ?? '') > rank(v.stage) ? (prior.stage as WalkStage) : v.stage
    const walk: WalkState = {
        stage,
        goal: prior.goal || v.goal,
        bar: prior.bar || v.bar,
        tend: prior.tend || v.tend,
        changed: prior.changed || v.changed,
        asset: prior.asset ?? v.asset,
        // Facts only grow: what was saved stays unless the same key is sent again.
        facts: { ...(prior.facts ?? {}), ...v.facts },
    }
    await tx.asset.update({ where: { id: walkAsset.id }, data: { metadataJson: JSON.stringify({ ...walk, savedAt: new Date().toISOString() }) } })

    let assetId: string | null = null
    if (walk.asset && rank(walk.stage) >= rank('made')) {
        const made = await tx.proofClaim.createMany({ data: [{ playerId, proofKey: WALK_ASSET_KEY, kind: 'crafted_item', barId }], skipDuplicates: true })
        if (made.count > 0) {
            const asset = await tx.asset.create({
                data: {
                    type: 'crafted_asset',
                    url: '',
                    ownerId: playerId,
                    customBarId: barId,
                    metadataJson: JSON.stringify({ title: walk.asset.title, workshop: 'first-hour-workbench', form: walk.asset.form, note: walk.tend || null, madeAt: new Date().toISOString() }),
                },
                select: { id: true },
            })
            await tx.proofClaim.update({ where: { playerId_proofKey: { playerId, proofKey: WALK_ASSET_KEY } }, data: { assetId: asset.id } })
            assetId = asset.id
        } else {
            const had = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey: WALK_ASSET_KEY } }, select: { assetId: true } })
            assetId = had?.assetId ?? null
        }
    }
    const minted = await awardCompletions(tx, playerId, barId, walk.facts)
    return { ok: true, created, barId, assetId, walk, minted }
}

/** The player's own walk, to restore it after a reload or on another device. Null when they have not started. */
export async function readWalk(tx: Tx, playerId: string): Promise<(WalkState & { barId: string }) | null> {
    const claim = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey: WALK_KEY } }, select: { barId: true, assetId: true } })
    if (!claim?.barId || !claim.assetId) return null
    const a = await tx.asset.findFirst({ where: { id: claim.assetId, ownerId: playerId }, select: { metadataJson: true } })
    if (!a) return null
    const m = parse(a.metadataJson)
    if (!m.bar || rank(m.stage ?? '') < 0) return null
    return { barId: claim.barId, stage: m.stage as WalkStage, goal: m.goal ?? '', bar: m.bar, tend: m.tend ?? '', changed: m.changed ?? '', asset: m.asset ?? null, facts: m.facts ?? {} }
}
