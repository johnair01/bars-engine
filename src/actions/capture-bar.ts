'use server'

/**
 * Capture-first BAR creation with a destination choice (Pokémon rule).
 *
 * A fresh capture is created as `captured` maturity and routed to either the
 * bounded Hand or the unbounded Vault. Default is Vault — zero friction,
 * capture is never blocked. Choosing Hand with a full hand creates the BAR
 * (parked in the Vault) and returns an OverflowContext for the caller to
 * resolve via resolveOverflow.
 *
 * See .specify/specs/home-vault-ia-redesign/spec.md (captureBar)
 */

import { db } from '@/lib/db'
import { createHash } from 'node:crypto'
import { KEEPSAKE_SOURCE, KEEPSAKE_ARTIFACT, keepsakeInput, type KeepsakeInput, type NativeKeepsake } from '@/lib/commons/keepsake-contract'
import { revalidatePath } from 'next/cache'
import { getCurrentPlayer } from '@/lib/auth'
import { mergeSeedMetabolization } from '@/lib/bar-seed-metabolization/parse'
import { addBarToHandForPlayer, type HandContents, type OverflowContext } from '@/lib/hand-service'

export type CaptureDestination = 'hand' | 'vault'

/** Maturity + provenance stamped on every fresh capture (mirrors bars.ts). */
const CAPTURE_SEED_METABOLIZATION = mergeSeedMetabolization(null, {
    maturity: 'captured',
    soilKind: 'holding_pen',
})

function deriveTitle(content: string): string {
    const firstLine = content.trim().split(/\r?\n/)[0] || ''
    if (firstLine.length <= 80) return firstLine || 'Untitled'
    return firstLine.slice(0, 77) + '...'
}

export type CaptureBarResult =
    | { success: true; barId: string; placedIn: 'vault' }
    | { success: true; barId: string; placedIn: 'hand'; hand: HandContents }
    | { success: false; barId: string; overflow: OverflowContext }
    | { error: string }

/**
 * Create a BAR and route it to the chosen destination.
 * - destination omitted/'vault' → BAR sits in the vault (no HandSlot).
 * - destination 'hand' → auto-fills an empty slot, or returns `overflow` when
 *   the hand is full (the BAR is created and waits in the vault).
 */
export async function captureBar(input: {
    content: string
    title?: string
    destination?: CaptureDestination
}): Promise<CaptureBarResult> {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Not authenticated' }

    const content = (input.content || '').trim()
    if (content.length < 1) return { error: 'Add a line to capture' }

    const title = (input.title || '').trim() || deriveTitle(content)
    const destination: CaptureDestination = input.destination ?? 'vault'

    let barId: string
    try {
        const bar = await db.customBar.create({
            data: {
                creatorId: player.id,
                title,
                description: content,
                type: 'bar',
                reward: 0,
                visibility: 'private',
                status: 'active',
                inputs: '[]',
                rootId: 'temp',
                seedMetabolization: CAPTURE_SEED_METABOLIZATION,
            },
            select: { id: true },
        })
        barId = bar.id
        // Self-reference rootId (capture is its own root).
        await db.customBar.update({ where: { id: barId }, data: { rootId: barId } })
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Unknown error'
        console.error('[captureBar] create failed:', message)
        return { error: 'Failed to capture. Please try again.' }
    }

    revalidatePath('/')
    revalidatePath('/vault')
    revalidatePath('/bars/garden')

    if (destination === 'vault') {
        return { success: true, barId, placedIn: 'vault' }
    }

    // destination === 'hand'
    const handResult = await addBarToHandForPlayer(player.id, barId)
    if ('error' in handResult) {
        // Created but couldn't place — it's safely in the vault.
        return { success: true, barId, placedIn: 'vault' }
    }
    if (handResult.success) {
        return { success: true, barId, placedIn: 'hand', hand: handResult.hand }
    }
    // Hand full → caller resolves the overflow; BAR waits in the vault.
    return { success: false, barId, overflow: handResult.overflow }
}

/** Authenticated explicit keep; one existing CustomBar identity per owner and local reflection.
 * No quest progress, mint, campaign claim, or general-purpose storage API. */
export async function keepCultivatedBar(input: KeepsakeInput): Promise<{ barId: string } | { error: string }> {
    const player = await getCurrentPlayer()
    if (!player) return { error: 'Sign in to keep your discovery.' }
    const parsed = keepsakeInput.safeParse(input)
    if (!parsed.success) return { error: 'Choose a single valid reflection to keep.' }
    const value = parsed.data
    const id = 'keepsake-' + createHash('sha256').update(JSON.stringify([player.id, value.reflectionId])).digest('hex')
    const snapshot = { source: KEEPSAKE_SOURCE, reflectionId: value.reflectionId, artifact: KEEPSAKE_ARTIFACT }
    try {
      await db.customBar.createMany({ skipDuplicates: true, data: { id, creatorId: player.id, title: value.title, description: value.reflection, type: 'bar',
          reward: 0, visibility: 'private', status: 'active', inputs: '[]', rootId: id,
          seedMetabolization: CAPTURE_SEED_METABOLIZATION, plantSnapshot: snapshot } })
      const bar = await db.customBar.findUniqueOrThrow({ where: { id },
        select: { id: true, creatorId: true, title: true, description: true, visibility: true, status: true, archivedAt: true, plantSnapshot: true },
      })
      const prior = bar.plantSnapshot as {source?: string; reflectionId?: string; artifact?: unknown} | null
      if (bar.creatorId !== player.id || bar.visibility !== 'private' || bar.status !== 'active' || bar.archivedAt ||
          prior?.source !== KEEPSAKE_SOURCE || prior.reflectionId !== value.reflectionId ||
          bar.title !== value.title || bar.description !== value.reflection) return { error: 'This reflection has already been kept with different content.' }
      revalidatePath('/vault')
      revalidatePath('/bars/garden')
      return { barId: bar.id }
    } catch { return { error: 'Could not keep your discovery. Try again.' } }
}
export async function readCultivatedBars(): Promise<NativeKeepsake[]> {
    const player = await getCurrentPlayer()
    if (!player) return []
    const rows = await db.customBar.findMany({
      where: { creatorId: player.id, visibility: 'private', status: 'active', archivedAt: null, type: 'bar', plantSnapshot: { path: ['source'], equals: KEEPSAKE_SOURCE } },
      select: { id: true, title: true, description: true, plantSnapshot: true },
      orderBy: { createdAt: 'desc' }, take: 40,
    })
    return rows.flatMap(row => {
      const snap = row.plantSnapshot as { reflectionId?: string; artifact?: Record<string, unknown> } | null
      const value = keepsakeInput.safeParse({ reflectionId: snap?.reflectionId, title: row.title, reflection: row.description })
      if (!value.success || !snap?.artifact || Object.entries(KEEPSAKE_ARTIFACT).some(([k,v]) => snap?.artifact?.[k] !== v)) return []
      return [{ ...value.data, barId: row.id, artifact: KEEPSAKE_ARTIFACT }]
    })
}
