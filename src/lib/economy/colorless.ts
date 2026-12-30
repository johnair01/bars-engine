/**
 * @file Colorless vibeulons at birth for agent and system BARs (NPG-12).
 * @description A BAR made by an agent (the `agent` argument) or by the system (the council key) comes with one
 * colorless vibeulon: energy null, originSource 'custom_bar', originId the BAR id, originTitle its title, ownerId
 * the player the BAR reaches. A BAR a player makes by hand gets none. The in-app mint stays in bar-mint.ts.
 */
import type { Prisma } from '@prisma/client'
import type { Tx } from './bar-mint'
import { markCoins } from './coin-marks'

export const COLORLESS_ORIGIN_SOURCE = 'custom_bar'

export type ColorlessVibulonInput = {
    barId: string
    title: string
    ownerId: string
    /** The agent that made the BAR through the MCP; absent for a BAR made by hand. */
    agent?: string | null
    /** True when the system (council key) made the BAR, not a signed-in player. */
    system?: boolean
}

/** True when an agent or the system made the BAR; a BAR a player makes by hand gets no colorless vibeulon. */
export function givesColorlessVibulon(input: Pick<ColorlessVibulonInput, 'agent' | 'system'>): boolean {
    return Boolean((input.agent && input.agent.trim()) || input.system)
}

/**
 * Create one colorless vibeulon for an agent-made or system-made BAR. Returns the new Vibulon id, or null when
 * the BAR gets none (a player made it by hand).
 */
export async function mintColorlessVibulon(tx: Tx, input: ColorlessVibulonInput): Promise<string | null> {
    if (!givesColorlessVibulon(input)) return null
    const v = await tx.vibulon.create({
        data: {
            ownerId: input.ownerId,
            originSource: COLORLESS_ORIGIN_SOURCE,
            originId: input.barId,
            originTitle: input.title.slice(0, 200),
            // Prisma's Json? input type omits plain null; colorless means energy null, which reads back as null.
            energy: null as unknown as Prisma.InputJsonValue,
        },
        select: { id: true, originSource: true, originId: true, originTitle: true, energy: true },
    })
    // Every coin write leaves a mark (fo3-marks-everywhere): the colorless coin's birth is a `minted` mark.
    await markCoins(tx, [v], 'minted', { playerId: input.ownerId, place: 'colorless', barId: input.barId })
    return v.id
}

export type InvestChargeInput = {
    vibeulonId: string
    move: string
    feel: string
    playerId: string
    /** The agent argument or creator type: an agent never invests a player's charge. */
    agent?: unknown
    creatorType?: string | null
}

export type InvestChargeResult =
    | { ok: true; id: string; energy: { move: string; feel: string } }
    | { ok: false; error: string }

/**
 * Give a colorless vibeulon its energy once (NPG-13): only the signed-in player who owns it, never an agent.
 * Sets energy to { move, feel }, the shape coin-marks.ts reads, and marks the coin `set`.
 */
export async function investCharge(tx: Tx, input: InvestChargeInput): Promise<InvestChargeResult> {
    const id = typeof input.vibeulonId === 'string' ? input.vibeulonId.trim() : ''
    if (!id) return { ok: false, error: 'vibeulonId is the vibeulon to invest' }
    const move = typeof input.move === 'string' ? input.move.trim() : ''
    const feel = typeof input.feel === 'string' ? input.feel.trim() : ''
    if (!move || !feel) return { ok: false, error: 'move and feel are the charge to set, both in words' }
    if ((typeof input.agent === 'string' && input.agent.trim()) || input.creatorType === 'agent')
        return { ok: false, error: 'an agent cannot invest a charge; only the signed-in player who holds the vibeulon can' }
    const playerId = typeof input.playerId === 'string' ? input.playerId.trim() : ''
    if (!playerId) return { ok: false, error: 'invest_charge needs a signed-in player' }
    const coin = await tx.vibulon.findFirst({ where: { id }, select: { id: true, ownerId: true, energy: true } })
    if (!coin) return { ok: false, error: `vibeulon ${id} was not found` }
    if (coin.ownerId !== playerId) return { ok: false, error: 'only the player who holds this vibeulon can invest its charge' }
    if (coin.energy !== null && coin.energy !== undefined) return { ok: false, error: 'this vibeulon already has its charge; a second investment is refused' }
    const energy = { move, feel }
    await tx.vibulon.update({ where: { id }, data: { energy: energy as Prisma.InputJsonValue } })
    await markCoins(tx, [id], 'set', { playerId, place: 'invest_charge' })
    return { ok: true, id, energy }
}
