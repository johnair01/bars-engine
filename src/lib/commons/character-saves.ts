/**
 * Account saving for the character a player makes in the creator room (live page character-creator-room-001): the body,
 * build, skin, shoes, the face and hair they shaped, their name and why they came. It comes back after a reload or on
 * another device.
 *
 * Built like the walk save (src/lib/commons/walk-saves.ts), with no new table: one `Asset` (type `commons_character`)
 * holds the recipe, and the `ProofClaim` key `character:self` keeps it to one per player. Saving again replaces it. It mints nothing.
 * The recipe is rebuilt field by field from what was sent, so nothing unknown is stored.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Tx = Prisma.TransactionClient | PrismaClient

export const CHARACTER_KEY = 'character:self'
export const CHARACTER_ASSET_TYPE = 'commons_character'

type Feeling = { id: string; element: string; state: string }
export type CharacterRecipe = {
    version: 6
    body: { index: number; key: string; door: string; sha256: string }
    head: { mode: string; hair?: string; look?: Record<string, number | number[]> }
    stance: string
    footwear: string
    skin: string
    identity: { name: string; nation: string; archetype: string }
    physique: Record<string, number>
    intent: { why: string; hope: string; came: Feeling[]; leave: Feeling[] }
}
export type CharacterResult = { ok: true; created: boolean; character: CharacterRecipe & { savedAt: string } }
export type CharacterRefusal = { status: 400; error: string }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const word = (v: unknown, max = 60): string => (typeof v === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(v) ? v.slice(0, max) : '')
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const PHYSIQUE = ['width', 'depth', 'chest', 'waist', 'hips', 'shoulders', 'height', 'legs', 'arms', 'trunk'] as const

/** A look is short keys with small numbers, and one skin color as three numbers. */
export function cleanLook(raw: unknown): Record<string, number | number[]> {
    const out: Record<string, number | number[]> = {}
    for (const [k, v] of Object.entries(obj(raw)).slice(0, 60)) {
        if (!/^[a-z]{1,8}$/i.test(k)) continue
        if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 999) out[k] = v
        else if (k === 'sk' && Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 255)) out[k] = v as number[]
    }
    return out
}
const feelings = (raw: unknown): Feeling[] =>
    (Array.isArray(raw) ? raw : []).slice(0, 12).map((f) => { const o = obj(f); return { id: word(o.id), element: word(o.element), state: word(o.state) } }).filter((f) => f.id)

/** Validate what the creator sent. A known shape of body is required; everything else falls back to plain values. */
export function checkCharacter(raw: unknown): CharacterRefusal | CharacterRecipe {
    const r = obj(raw), body = obj(r.body), head = obj(r.head), identity = obj(r.identity), intent = obj(r.intent), ph = obj(r.physique)
    if (r.version !== 6) return { status: 400, error: 'This character was made in an older creator. Open the creator again and keep it once more.' }
    if (!Number.isInteger(body.index) || (body.index as number) < 0 || (body.index as number) > 99 || !word(body.key)) return { status: 400, error: 'Choose a body first.' }
    const mode = head.mode === 'composer' ? 'composer' : 'own-tripo'
    return {
        version: 6,
        body: { index: body.index as number, key: word(body.key), door: word(body.door), sha256: /^[0-9a-f]{64}$/.test(String(body.sha256)) ? String(body.sha256) : '' },
        head: mode === 'composer' ? { mode, look: cleanLook(head.look) } : { mode, hair: word(head.hair) || 'own' },
        stance: word(r.stance) || 'made',
        footwear: word(r.footwear) || 'none',
        skin: word(r.skin) || 'made',
        identity: { name: text(identity.name, 40), nation: word(identity.nation), archetype: word(identity.archetype) },
        physique: Object.fromEntries(PHYSIQUE.map((k) => [k, Number.isInteger(ph[k]) && Math.abs(ph[k] as number) <= 100 ? (ph[k] as number) : 0])),
        intent: { why: text(intent.why, 300), hope: text(intent.hope, 300), came: feelings(intent.came), leave: feelings(intent.leave) },
    }
}

/** Keep the player's character. Run inside a transaction. One per player: saving again replaces it. */
export async function saveCharacter(tx: Tx, playerId: string, raw: { recipe?: unknown }): Promise<CharacterResult | CharacterRefusal> {
    const recipe = checkCharacter(raw.recipe)
    if ('error' in recipe) return recipe
    const character = { ...recipe, savedAt: new Date().toISOString() }
    const metadataJson = JSON.stringify(character)
    await tx.proofClaim.createMany({ data: [{ playerId, proofKey: CHARACTER_KEY, kind: 'commons_character' }], skipDuplicates: true })
    const claim = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey: CHARACTER_KEY } }, select: { assetId: true } })
    const kept = claim?.assetId ? await tx.asset.findFirst({ where: { id: claim.assetId, ownerId: playerId }, select: { id: true } }) : null
    if (kept) {
        await tx.asset.update({ where: { id: kept.id }, data: { metadataJson } })
        return { ok: true, created: false, character }
    }
    const asset = await tx.asset.create({ data: { type: CHARACTER_ASSET_TYPE, url: '', ownerId: playerId, metadataJson }, select: { id: true } })
    await tx.proofClaim.update({ where: { playerId_proofKey: { playerId, proofKey: CHARACTER_KEY } }, data: { assetId: asset.id } })
    return { ok: true, created: true, character }
}

/** The player's own character, or null when they have not made one. */
export async function readCharacter(tx: Tx, playerId: string): Promise<(CharacterRecipe & { savedAt?: string }) | null> {
    const claim = await tx.proofClaim.findUnique({ where: { playerId_proofKey: { playerId, proofKey: CHARACTER_KEY } }, select: { assetId: true } })
    if (!claim?.assetId) return null
    const a = await tx.asset.findFirst({ where: { id: claim.assetId, ownerId: playerId }, select: { metadataJson: true } })
    try {
        const saved = JSON.parse(a?.metadataJson ?? 'null') as { savedAt?: string } | null
        const recipe = checkCharacter(saved)
        return 'error' in recipe ? null : { ...recipe, savedAt: saved?.savedAt }
    } catch { return null }
}
