'use server'

import { randomBytes, createHash } from 'crypto'
import { db } from '@/lib/db'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import {
    effectiveMaturity,
    mergeSeedMetabolization,
    parseSeedMetabolization,
    type MaturityPhase,
    type SoilKind,
} from '@/lib/bar-seed-metabolization'
import { assertCanCreateUnplacedVaultQuest } from '@/lib/vault-limits'
import { CAPTURE_BAR_TYPES } from '@/lib/vault-ui'
// Plain module (no 'use server') — safe to import from this server-action file.
import { addBarToHandForPlayer } from '@/lib/hand-service'
import { mintQuestFromText } from '@/lib/quests/mint'
import type { LensGoalTrace } from '@/lib/lenses/lineage-types'

// Element channel ('nation' column) — valid capture-time field-tint values.
// Mirrors ElementKey in src/lib/ui/card-tokens.ts (kept inline to avoid pulling
// UI tokens into the server-action bundle).
const ELEMENT_KEYS = ['fire', 'water', 'wood', 'metal', 'earth'] as const
function normalizeFieldTint(raw: string | null | undefined): string | null {
    const v = (raw || '').trim().toLowerCase()
    return (ELEMENT_KEYS as readonly string[]).includes(v) ? v : null
}

/** Maturity + provenance stamped on every fresh capture (G2/G3). createdAt is auto. */
const CAPTURE_SEED_METABOLIZATION = mergeSeedMetabolization(null, {
    maturity: 'captured',
    soilKind: 'holding_pen',
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function getPlayerId(): Promise<string | null> {
    const cookieStore = await cookies()
    const fromCookie = cookieStore.get('bars_player_id')?.value
    if (fromCookie) return fromCookie
    // DEV BYPASS: mirror getCurrentPlayer() so dogfooding (capture, tune, listings)
    // works without a logged-in session. Dev-only; never applies in production.
    if (process.env.NODE_ENV === 'development' && process.env.DEV_PLAYER_ID) {
        return process.env.DEV_PLAYER_ID
    }
    return null
}

/**
 * Resolve a recipient identifier (email OR player name) to a player ID.
 * Returns null if not found.
 */
async function resolveRecipient(identifier: string): Promise<string | null> {
    if (!identifier) return null
    const trimmed = identifier.trim().toLowerCase()

    // Try by email first (via Account)
    const account = await db.account.findUnique({
        where: { email: trimmed },
        include: { players: { select: { id: true }, take: 1 } }
    })
    if (account?.players[0]) return account.players[0].id

    // Try by contactValue (legacy email on Player)
    const byContact = await db.player.findFirst({
        where: { contactValue: { equals: trimmed, mode: 'insensitive' } },
        select: { id: true }
    })
    if (byContact) return byContact.id

    // Try by player name (case-insensitive)
    const byName = await db.player.findFirst({
        where: { name: { equals: identifier.trim(), mode: 'insensitive' } },
        select: { id: true }
    })
    if (byName) return byName.id

    return null
}

// ---------------------------------------------------------------------------
// CREATE BAR
// ---------------------------------------------------------------------------

function deriveTitle(content: string): string {
    const firstLine = content.trim().split(/\r?\n/)[0] || ''
    if (firstLine.length <= 80) return firstLine || 'Untitled'
    return firstLine.slice(0, 77) + '...'
}

/**
 * Create a BAR without photos. Used when client uploads photos via Vercel Blob
 * (client-side) to avoid FUNCTION_PAYLOAD_TOO_LARGE. Returns barId for client
 * to pass to /api/assets/upload.
 */
export async function createBarForUpload(data: {
    content?: string
    tags?: string
    socialLinks?: string
    hasPhotos?: boolean
    fieldTint?: string
    captureAttemptId?: string
}): Promise<{ barId?: string; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const content = (data.content || '').trim()
    const tags = (data.tags || '').trim()
    const socialLinksRaw = (data.socialLinks || '').trim()
    const hasPhotos = !!data.hasPhotos
    const fieldTint = normalizeFieldTint(data.fieldTint)

    if (content.length < 1 && !hasPhotos) {
        return { error: 'Add a line of text or a photo to keep' }
    }

    const title = content.length >= 1 ? deriveTitle(content) : 'Photo'
    const description = content.length >= 1 ? content : 'Photo'

    try {
        if (data.captureAttemptId !== undefined) {
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.captureAttemptId) || hasPhotos || socialLinksRaw) {
                return { error: 'Invalid text capture attempt' }
            }
            const id = 'capture-' + createHash('sha256').update(JSON.stringify([playerId, data.captureAttemptId])).digest('hex')
            const bar = await db.customBar.upsert({
                where: { id },
                update: {},
                create: { id, creatorId: playerId, title, description, type: 'bar', reward: 0, visibility: 'private', status: 'active', storyContent: tags || null, inputs: '[]', rootId: id, nation: fieldTint, seedMetabolization: CAPTURE_SEED_METABOLIZATION },
            })
            if (bar.creatorId !== playerId || bar.description !== description || bar.storyContent !== (tags || null)) {
                return { error: 'Capture attempt already used for different evidence' }
            }
            revalidatePath('/bars')
            revalidatePath('/bars/garden')
            revalidatePath('/vault')
            revalidatePath('/')
            return { barId: bar.id }
        }
        const bar = await db.customBar.create({
            data: {
                creatorId: playerId,
                title,
                description,
                type: 'bar',
                reward: 0,
                visibility: 'private',
                status: 'active',
                storyContent: tags || null,
                inputs: '[]',
                rootId: 'temp',
                // Capture-time element tint (optional) + maturity/provenance stamp (G2/G3).
                nation: fieldTint,
                seedMetabolization: CAPTURE_SEED_METABOLIZATION,
            }
        })

        await db.customBar.update({
            where: { id: bar.id },
            data: { rootId: bar.id }
        })

        const { validateSocialUrl, getMaxLinksPerBar } = await import('@/lib/bar-social-links')
        const urls = socialLinksRaw
            .split(/[\n,]+/)
            .map((u) => u.trim())
            .filter((u) => u.length > 0)
            .slice(0, getMaxLinksPerBar())
        for (let i = 0; i < urls.length; i++) {
            const result = validateSocialUrl(urls[i])
            if (result.ok) {
                await db.barSocialLink.create({
                    data: { barId: bar.id, platform: result.platform, url: urls[i], sortOrder: i },
                })
            }
        }

        revalidatePath('/bars')
        revalidatePath('/bars/garden')
        revalidatePath('/vault')
        revalidatePath('/')
        return { barId: bar.id }
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Unknown error'
        console.error('[BAR] Create failed:', message)
        return { error: 'Failed to create BAR. Please try again.' }
    }
}

/** @deprecated Use captureBarFromCanvas via /bars/capture instead. */
export async function createPlayerBar(prevState: { error?: string; success?: boolean } | null, formData: FormData) {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const content = (formData.get('content') as string || '').trim()
    const tags = (formData.get('tags') as string || '').trim()
    const socialLinksRaw = (formData.get('socialLinks') as string || '').trim()
    const fieldTint = normalizeFieldTint(formData.get('fieldTint') as string | null)
    const photoFront = formData.get('photoFront') as File | null
    const photoBack = formData.get('photoBack') as File | null

    const hasContent = content.length >= 1
    const hasPhoto = (photoFront && photoFront.size > 0) || (photoBack && photoBack.size > 0)

    if (!hasContent && !hasPhoto) {
        return { error: 'Add a line of text or a photo to keep' }
    }

    const title = hasContent ? deriveTitle(content) : 'Photo'
    const description = hasContent ? content : 'Photo'

    try {
        const bar = await db.customBar.create({
            data: {
                creatorId: playerId,
                title,
                description,
                type: 'bar',
                reward: 0,
                visibility: 'private',
                status: 'active',
                storyContent: tags || null,
                inputs: '[]',
                rootId: 'temp',
                // Capture-time element tint (optional) + maturity/provenance stamp (G2/G3).
                nation: fieldTint,
                seedMetabolization: CAPTURE_SEED_METABOLIZATION,
            }
        })

        // Self-reference rootId
        await db.customBar.update({
            where: { id: bar.id },
            data: { rootId: bar.id }
        })

        // Photos must be uploaded via client-side Blob (/api/assets/upload), not through
        // server actions — avoids FUNCTION_PAYLOAD_TOO_LARGE. createBarForUpload + uploadBarAsset.
        if (photoFront?.size || photoBack?.size) {
            console.warn('[BAR] createPlayerBar received photos — use createBarForUpload + client upload instead')
        }

        const { validateSocialUrl, getMaxLinksPerBar } = await import('@/lib/bar-social-links')
        const urls = socialLinksRaw
            .split(/[\n,]+/)
            .map((u) => u.trim())
            .filter((u) => u.length > 0)
            .slice(0, getMaxLinksPerBar())
        for (let i = 0; i < urls.length; i++) {
            const result = validateSocialUrl(urls[i])
            if (result.ok) {
                await db.barSocialLink.create({
                    data: { barId: bar.id, platform: result.platform, url: urls[i], sortOrder: i },
                })
            }
        }

        console.log(`[BAR] Created bar (${bar.id}) by player ${playerId}`)

        revalidatePath('/bars')
        revalidatePath('/bars/garden')
        revalidatePath('/vault')
        revalidatePath('/')
        return { success: true, barId: bar.id }
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Unknown error'
        console.error('[BAR] Create failed:', message)
        return { error: 'Failed to create BAR. Please try again.' }
    }
}

// ---------------------------------------------------------------------------
// UPDATE BAR (owner only)
// ---------------------------------------------------------------------------

export async function updateBar(
    barId: string,
    data: { description?: string; storyContent?: string }
): Promise<{ success?: boolean; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        select: { creatorId: true, type: true },
    })
    if (!bar) return { error: 'BAR not found' }
    if (bar.creatorId !== playerId) return { error: 'Only the owner can edit this BAR' }
    if (bar.type !== 'bar') return { error: 'Only BARs can be edited' }

    const updates: { description?: string; title?: string; storyContent?: string | null } = {}
    if (data.description !== undefined) {
        const content = data.description.trim()
        if (content.length < 3) return { error: 'Content must be at least 3 characters' }
        updates.description = content
        updates.title = deriveTitle(content)
    }
    if (data.storyContent !== undefined) {
        const trimmed = data.storyContent.trim()
        updates.storyContent = trimmed || null
    }
    if (Object.keys(updates).length === 0) return { success: true }

    await db.customBar.update({
        where: { id: barId },
        data: updates,
    })
    revalidatePath('/bars')
    revalidatePath(`/bars/${barId}`)
    return { success: true }
}

// ---------------------------------------------------------------------------
// SEND / SHARE BAR
// ---------------------------------------------------------------------------

export async function sendBar(prevState: { error?: string; success?: boolean } | null, formData: FormData) {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const barId = (formData.get('barId') as string || '').trim()
    const recipientIdentifier = (formData.get('recipient') as string || '').trim()
    const note = (formData.get('note') as string || '').trim()

    if (!barId) return { error: 'BAR ID is required' }
    if (!recipientIdentifier) return { error: 'Recipient is required (enter email or username)' }

    // 1. Verify BAR exists and sender owns it
    const bar = await db.customBar.findUnique({ where: { id: barId } })
    if (!bar) return { error: 'BAR not found' }
    if (bar.type !== 'bar') return { error: 'Only BARs can be sent from this page' }
    if (bar.creatorId !== playerId) return { error: "You don't own this BAR" }
    if (bar.status !== 'active') return { error: 'BAR is not active' }

    // 2. Resolve recipient
    const recipientId = await resolveRecipient(recipientIdentifier)
    if (!recipientId) return { error: `Recipient not found: "${recipientIdentifier}". Try their email or username.` }
    if (recipientId === playerId) return { error: 'Cannot send a BAR to yourself' }

    // 3. Create BarShare record
    try {
        await db.barShare.create({
            data: {
                barId,
                fromUserId: playerId,
                toUserId: recipientId,
                note: note || null,
            }
        })

        const recipient = await db.player.findUnique({ where: { id: recipientId }, select: { name: true } })
        console.log(`[BAR] Shared bar "${bar.title}" (${barId}) from ${playerId} to ${recipient?.name} (${recipientId})`)

        revalidatePath('/bars')
        revalidatePath(`/bars/${barId}`)
        return { success: true }
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Unknown error'
        console.error('[BAR] Send failed:', message)
        return { error: 'Failed to send BAR. Please try again.' }
    }
}

// ---------------------------------------------------------------------------
// SEND BAR OUTSIDE THE GAME (generates an invite link)
// ---------------------------------------------------------------------------

export type SendBarExternalResult =
    | { success: true; shareUrl: string; inviteUrl: string; token: string }
    | { error: string }

/** Generate a secure share token (url-safe, 32 chars). */
function generateShareToken(): string {
    return randomBytes(24).toString('base64url')
}

export async function sendBarExternal(
    prevState: SendBarExternalResult | null,
    formData: FormData
): Promise<SendBarExternalResult> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const barId = (formData.get('barId') as string || '').trim()
    if (!barId) return { error: 'BAR ID is required' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        select: { id: true, type: true, creatorId: true, status: true, title: true, collapsedFromInstanceId: true },
    })
    if (!bar) return { error: 'BAR not found' }
    if (bar.type !== 'bar') return { error: 'Only BARs can be shared outside the game' }
    if (bar.creatorId !== playerId) return { error: "You don't own this BAR" }
    if (bar.status !== 'active') return { error: 'BAR is not active' }

    try {
        const shareToken = generateShareToken()
        const expiresAt = new Date()
        expiresAt.setHours(expiresAt.getHours() + 72)

        await db.barShareExternal.create({
            data: {
                barId,
                fromUserId: playerId,
                shareToken,
                status: 'pending',
                instanceId: bar.collapsedFromInstanceId ?? undefined,
                expiresAt,
            },
        })

        const baseUrl =
            typeof process.env.NEXT_PUBLIC_APP_URL === 'string'
                ? process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')
                : typeof process.env.VERCEL_URL === 'string'
                  ? `https://${process.env.VERCEL_URL}`
                  : ''
        const shareUrl = baseUrl ? `${baseUrl}/bar/share/${shareToken}` : `/bar/share/${shareToken}`

        revalidatePath(`/bars/${barId}`)
        return { success: true, shareUrl, inviteUrl: shareUrl, token: shareToken }
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Unknown error'
        console.error('[BAR] sendBarExternal failed:', message)
        return { error: 'Failed to generate share link. Please try again.' }
    }
}

/** Claim an external BAR share (link share to current player, create BarShare, redirect to BAR). */
export async function claimBarShareExternal(shareToken: string): Promise<{ success: true; barId: string } | { error: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const share = await db.barShareExternal.findUnique({
        where: { shareToken },
        select: { id: true, barId: true, fromUserId: true, status: true, expiresAt: true, claimedById: true },
    })
    if (!share) return { error: 'Share not found' }
    if (share.status !== 'pending') return { error: 'Share no longer available' }
    if (new Date() > share.expiresAt) return { error: 'Share expired' }
    if (share.claimedById) return { error: 'Share already claimed' }
    if (share.fromUserId === playerId) return { error: 'Cannot claim your own share' }

    await db.$transaction([
        db.barShareExternal.update({
            where: { id: share.id },
            data: { status: 'claimed', claimedById: playerId },
        }),
        db.barShare.create({
            data: {
                barId: share.barId,
                fromUserId: share.fromUserId,
                toUserId: playerId,
            },
        }),
    ])
    revalidatePath(`/bar/share/${shareToken}`)
    revalidatePath(`/bars/${share.barId}`)
    return { success: true, barId: share.barId }
}

/** Revoke an external BAR share (sender only). */
export async function revokeBarShareExternal(shareId: string): Promise<{ success: true } | { error: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const share = await db.barShareExternal.findUnique({
        where: { id: shareId },
        select: { fromUserId: true, status: true },
    })
    if (!share) return { error: 'Share not found' }
    if (share.fromUserId !== playerId) return { error: 'Only the sender can revoke' }
    if (share.status !== 'pending') return { error: 'Share already revoked or claimed' }

    await db.barShareExternal.update({
        where: { id: shareId },
        data: { status: 'revoked' },
    })
    return { success: true }
}

/** Server action for useActionState: claim share from formData. */
export async function claimBarShareFromForm(
    _prev: { error?: string; barId?: string } | null,
    formData: FormData
): Promise<{ error?: string; barId?: string } | null> {
    const shareToken = (formData.get('shareToken') as string)?.trim()
    if (!shareToken) return { error: 'Invalid share' }
    const result = await claimBarShareExternal(shareToken)
    if ('success' in result) return { barId: result.barId }
    return { error: result.error }
}

// ---------------------------------------------------------------------------
// LIST: My BARs (created by me)
// ---------------------------------------------------------------------------

export async function listMyBars() {
    const playerId = await getPlayerId()
    if (!playerId) return []

    return db.customBar.findMany({
        where: {
            creatorId: playerId,
            type: { in: [...CAPTURE_BAR_TYPES] },
            status: 'active',
            archivedAt: null,
        },
        orderBy: { createdAt: 'desc' },
        include: {
            shares: {
                select: {
                    id: true,
                    toUserId: true,
                    toUser: { select: { name: true } },
                    createdAt: true,
                }
            },
            assets: {
                where: { type: 'bar_attachment' },
                orderBy: { createdAt: 'asc' },
                take: 2,
                select: { id: true, url: true, mimeType: true, metadataJson: true },
            },
        }
    })
}

export type BarGardenFilters = {
    soil?: SoilKind | 'all'
    maturity?: MaturityPhase | 'all'
    /** When true, include soft-archived (composted) seeds. */
    includeComposted?: boolean
}

/** BSM nursery list: optional filters on soil / maturity; can include composted seeds. */
export async function listMyBarsForGarden(filters: BarGardenFilters = {}) {
    const playerId = await getPlayerId()
    if (!playerId) return []

    const includeComposted = filters.includeComposted === true

    const bars = await db.customBar.findMany({
        where: {
            creatorId: playerId,
            type: { in: [...CAPTURE_BAR_TYPES] },
            status: 'active',
            ...(includeComposted ? {} : { archivedAt: null }),
        },
        orderBy: { createdAt: 'desc' },
        include: {
            shares: {
                select: {
                    id: true,
                    toUserId: true,
                    toUser: { select: { name: true } },
                    createdAt: true,
                },
            },
            assets: {
                where: { type: 'bar_attachment' },
                orderBy: { createdAt: 'asc' },
                take: 2,
                select: { id: true, url: true, mimeType: true, metadataJson: true },
            },
        },
    })

    const soilF = filters.soil
    const matF = filters.maturity

    return bars.filter((b) => {
        const meta = parseSeedMetabolization(b.seedMetabolization)
        if (soilF && soilF !== 'all') {
            if (meta.soilKind !== soilF) return false
        }
        if (matF && matF !== 'all') {
            if (effectiveMaturity(meta) !== matF) return false
        }
        return true
    })
}

// ---------------------------------------------------------------------------
// LIST: Received BARs (shared to me)
// ---------------------------------------------------------------------------

export async function listReceivedBars() {
    const playerId = await getPlayerId()
    if (!playerId) return []

    const shares = await db.barShare.findMany({
        where: {
            toUserId: playerId,
            bar: { type: 'bar', archivedAt: null },
        },
        orderBy: { createdAt: 'desc' },
        include: {
            bar: {
                select: {
                    id: true,
                    title: true,
                    description: true,
                    storyContent: true,
                    createdAt: true,
                    assets: {
                        where: { type: 'bar_attachment' },
                        orderBy: { createdAt: 'asc' },
                        take: 2,
                        select: { id: true, url: true, mimeType: true, metadataJson: true },
                    },
                }
            },
            fromUser: {
                select: { id: true, name: true }
            }
        }
    })

    return shares
}

// ---------------------------------------------------------------------------
// LIST: Sent BARs (shared by me)
// ---------------------------------------------------------------------------

export async function listSentBars() {
    const playerId = await getPlayerId()
    if (!playerId) return []

    const shares = await db.barShare.findMany({
        where: {
            fromUserId: playerId,
            bar: { type: 'bar', archivedAt: null },
        },
        orderBy: { createdAt: 'desc' },
        include: {
            bar: {
                select: {
                    id: true,
                    title: true,
                    description: true,
                    createdAt: true,
                }
            },
            toUser: {
                select: { id: true, name: true }
            }
        }
    })

    return shares
}

// ---------------------------------------------------------------------------
// COLLAPSE QUEST TO BAR (Share-as-BAR)
// ---------------------------------------------------------------------------

export async function collapseQuestToBar(questId: string): Promise<{ barId?: string; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const quest = await db.customBar.findUnique({
        where: { id: questId },
        include: {
            assets: { where: { type: 'bar_attachment' }, orderBy: { createdAt: 'asc' }, take: 1 },
        },
    })
    if (!quest) return { error: 'Quest not found' }
    if (quest.type === 'bar') return { error: 'Already a BAR' }

    // Access: creator or has completed/assigned
    const isCreator = quest.creatorId === playerId
    const hasAccess = isCreator || (await db.playerQuest.findFirst({ where: { questId, playerId } }))
    if (!hasAccess) return { error: 'Not authorized to share this quest' }

    const bar = await db.customBar.create({
        data: {
            creatorId: playerId,
            title: quest.title,
            description: quest.description,
            type: 'bar',
            reward: 0,
            visibility: 'private',
            status: 'active',
            storyContent: quest.allyshipDomain || null,
            inputs: '[]',
            rootId: questId,
            collapsedFromQuestId: questId,
        },
    })

    // Self-reference rootId
    await db.customBar.update({
        where: { id: bar.id },
        data: { rootId: bar.id },
    })

    revalidatePath('/bars')
    revalidatePath(`/bars/${bar.id}`)
    return { barId: bar.id }
}

// ---------------------------------------------------------------------------
// RECORD BAR SHARE VIEWED (talisman first-view)
// ---------------------------------------------------------------------------

export async function recordBarShareViewed(shareId: string): Promise<{ success: boolean; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { success: false, error: 'Not logged in' }

    const share = await db.barShare.findUnique({
        where: { id: shareId },
        select: { id: true, barId: true, toUserId: true, viewedAt: true },
    })
    if (!share) return { success: false, error: 'Share not found' }
    if (share.toUserId !== playerId) return { success: false, error: 'Not authorized' }
    if (share.viewedAt) return { success: true } // already viewed

    await db.barShare.update({
        where: { id: shareId },
        data: { viewedAt: new Date() },
    })
    revalidatePath('/bars')
    revalidatePath(`/bars/${share.barId}`)
    return { success: true }
}

// ---------------------------------------------------------------------------
// GET BAR DETAIL (with access check)
// ---------------------------------------------------------------------------

export async function getBarDetail(barId: string) {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        include: {
            creator: { select: { id: true, name: true } },
            shares: {
                include: {
                    toUser: { select: { id: true, name: true } },
                    fromUser: { select: { id: true, name: true } },
                },
                orderBy: { createdAt: 'desc' }
            },
            shareExternals: {
                where: { status: 'pending' },
                include: { instance: { select: { name: true, slug: true } } },
                orderBy: { createdAt: 'desc' },
            },
            assets: {
                where: { type: 'bar_attachment' },
                orderBy: { createdAt: 'asc' },
            },
            socialLinks: {
                orderBy: { sortOrder: 'asc' },
            },
            collapsedFromQuest: { select: { id: true, title: true } },
            collapsedFromInstance: { select: { id: true, slug: true, name: true } },
        }
    })

    if (!bar) return { error: 'BAR not found' }

    // Access check: owner, or has a share addressed to them, or public
    const isPublic = bar.visibility === 'public'
    const isOwner = bar.creatorId === playerId
    const isRecipient = bar.shares.some(s => s.toUserId === playerId)

    // Type guard: public BARs are always viewable; so is anything you created or
    // were sent. Only strangers are held to type 'bar'.
    //
    // This used to allowlist ('bar' | charge_capture | quest), which locked
    // owners out of their own artifacts — a player following a journey BAR to
    // /bars/[id] got "Not a BAR", read as the BAR not existing:
    //   "Got here from a journey BAR and then it gave the feedback that this BAR
    //    doesn't exist. Somehow the journey generated BARs aren't ending up in
    //    players hands to vaults." (site signal, 2026-04-08)
    // The BAR was in their vault the whole time; it was type 'vibe'. At the time
    // of the fix, 146 live private BARs across 13 types were unopenable by the
    // people who made them. Access is still decided by ownership below — type
    // was never the right gate for it.
    const allowedType = bar.type === 'bar' || isOwner || isRecipient
    if (!isPublic && !allowedType) return { error: 'Not a BAR' }
    // Share through which current user received this BAR (most recent if multiple)
    const recipientShare = isRecipient
        ? bar.shares.filter(s => s.toUserId === playerId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
        : null

    if (!isOwner && !isRecipient && !isPublic) {
        return { error: 'Not authorized to view this BAR' }
    }

    return {
        bar,
        isOwner,
        isRecipient,
        recipientShare,
        playerId,
    }
}

// ---------------------------------------------------------------------------
// GROW QUEST FROM BAR (BUO Phase 3 — BAR as seed)
// ---------------------------------------------------------------------------

export async function growQuestFromBar(barId: string): Promise<{ questId?: string; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        select: {
            id: true, title: true, description: true, type: true, creatorId: true,
            // Lineage — carried onto the grown quest so it keeps its lens connection (QLA).
            lensId: true, lensGoalId: true, plantSnapshot: true,
        },
    })
    if (!bar) return { error: 'BAR not found' }

    // Access: owner, recipient (for type bar), or creator (for charge_capture)
    const isOwner = bar.creatorId === playerId
    const isRecipient =
        bar.type === 'bar' &&
        (await db.barShare.findFirst({ where: { barId, toUserId: playerId }, select: { id: true } }))
    if (!isOwner && !isRecipient) return { error: 'Not authorized to grow from this BAR' }

    const creator = await db.player.findUnique({
        where: { id: playerId },
        select: { nationId: true, archetypeId: true },
    })
    if (!creator?.nationId || !creator?.archetypeId) {
        return { error: 'Complete your profile (nation and archetype) before creating quests.' }
    }

    const title = (bar.title || 'Quest from BAR').trim().slice(0, 200)
    const description = (bar.description || '').trim() || title

    const cap = await assertCanCreateUnplacedVaultQuest(playerId)
    if (!cap.ok) return { error: cap.error }

    try {
        // Mint through the shared primitive so the quest carries the source BAR's
        // lens lineage (previously hardcoded to null — the QLA lineage-loss bug).
        const { questId } = await mintQuestFromText({
            playerId,
            title,
            description,
            sourceBarId: barId,
            lensId: bar.lensId,
            lensGoalId: bar.lensGoalId,
            plantSnapshot: (bar.plantSnapshot ?? null) as unknown as LensGoalTrace | null,
        })

        if (bar.type === 'charge_capture') {
            await db.customBar.update({
                where: { id: barId },
                data: { archivedAt: new Date() },
            })
        }

        const { completeOnboardingStep } = await import('@/actions/onboarding')
        const creatorFull = await db.player.findUnique({
            where: { id: playerId },
            select: { hasCreatedFirstQuest: true },
        })
        if (creatorFull && !creatorFull.hasCreatedFirstQuest) {
            await completeOnboardingStep('firstCreate')
        }

        revalidatePath('/')
        revalidatePath('/vault')
        revalidatePath(`/bars/${barId}`)
        return { questId }
    } catch (e) {
        const msg = e instanceof Error ? e.message : 'Failed to create quest'
        return { error: msg }
    }
}

// ---------------------------------------------------------------------------
// GROW DAEMON FROM BAR (Phase 3 — BAR as seed)
// ---------------------------------------------------------------------------

export async function growDaemonFromBar(barId: string): Promise<{ daemonId?: string; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        select: { id: true, title: true, description: true, type: true, creatorId: true },
    })
    if (!bar) return { error: 'BAR not found' }

    const isOwner = bar.creatorId === playerId
    const isRecipient =
        bar.type === 'bar' &&
        (await db.barShare.findFirst({ where: { barId, toUserId: playerId }, select: { id: true } }))
    if (!isOwner && !isRecipient) return { error: 'Not authorized to grow from this BAR' }

    const firstLine = (bar.description || bar.title || '').trim().split(/\r?\n/)[0] || ''
    const name = firstLine.slice(0, 50) || 'Daemon (from BAR)'

    const { discoverDaemon } = await import('@/actions/daemons')
    const result = await discoverDaemon(playerId, 'bar', {
        name: name.length > 2 ? name : 'Daemon (from BAR)',
        sourceBarId: barId,
    })
    if (result.error) return { error: result.error }
    if (result.daemonId) {
        revalidatePath(`/bars/${barId}`)
        return { daemonId: result.daemonId }
    }
    return { error: 'Failed to create daemon' }
}

// ---------------------------------------------------------------------------
// GROW ARTIFACT FROM BAR (Phase 3 — BAR as seed)
// ---------------------------------------------------------------------------

export async function growArtifactFromBar(barId: string): Promise<{ sceneId?: string; error?: string }> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        select: { id: true, description: true, type: true, creatorId: true },
    })
    if (!bar) return { error: 'BAR not found' }

    const isOwner = bar.creatorId === playerId
    const isRecipient =
        bar.type === 'bar' &&
        (await db.barShare.findFirst({ where: { barId, toUserId: playerId }, select: { id: true } }))
    if (!isOwner && !isRecipient) return { error: 'Not authorized to grow from this BAR' }

    const { generateScene } = await import('@/lib/growth-scene/generator')
    const { getActiveDaemonState } = await import('@/actions/daemons')
    const daemonState = await getActiveDaemonState(playerId).catch(() => null)
    const sceneResult = await generateScene(playerId, {
      daemonChannel: daemonState?.channel ?? undefined,
      daemonAltitude: daemonState?.altitude ?? undefined,
    })
    if ('error' in sceneResult) return { error: sceneResult.error }

    const scene = sceneResult.scene
    if (!scene) return { error: 'Scene generation failed' }

    await db.growthSceneArtifact.create({
        data: {
            sceneId: scene.id,
            type: 'BAR',
            payload: JSON.stringify({ barId }),
        },
    })

    revalidatePath(`/bars/${barId}`)
    return { sceneId: scene.id }
}

// ---------------------------------------------------------------------------
// GET RECIPIENTS for send form (reuses wallet pattern)
// ---------------------------------------------------------------------------

export async function getBarRecipients() {
    const playerId = await getPlayerId()
    if (!playerId) return []

    return db.player.findMany({
        where: { id: { not: playerId } },
        select: { id: true, name: true },
        orderBy: { name: 'asc' }
    })
}

// ---------------------------------------------------------------------------
// CREATE SUPPORTING BAR LINKED TO QUEST (Show Up step)
// ---------------------------------------------------------------------------

export async function createSupportingBarForQuest(
  questId: string,
  title: string,
  description?: string
): Promise<{ success: true; barId: string } | { error: string }> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not logged in' }

  const trimmedTitle = title.trim()
  if (!trimmedTitle) return { error: 'Title is required' }

  try {
    const bar = await db.customBar.create({
      data: {
        creatorId: playerId,
        title: trimmedTitle,
        description: description?.trim() || '',
        type: 'vibe',
        status: 'active',
        visibility: 'private',
        parentId: questId,
      },
    })

    revalidatePath('/vault')
    return { success: true, barId: bar.id }
  } catch (e) {
    console.error('[createSupportingBarForQuest]', e)
    return { error: e instanceof Error ? e.message : 'Failed to create BAR' }
  }
}

// ---------------------------------------------------------------------------
// CAPTURE BAR FROM CANVAS (BSCW — Seed Capture Whiteboard)
// ---------------------------------------------------------------------------

export type CanvasItemType = 'text' | 'photo' | 'voice' | 'link'

export interface CanvasItem {
  id: string
  type: CanvasItemType
  x: number
  y: number
  rot: number
  // text sticker
  text?: string
  tint?: string | null
  size?: number
  // media
  assetId?: string | null
  // link
  url?: string
  label?: string
}

export interface CaptureBarFromCanvasInput {
  items: CanvasItem[]
  fieldTint: string | null
  charge: 1 | 2 | 3 | 4 | 5
  provenance?: string
  storyContent?: string      // → CustomBar.storyContent (intent/tags)
  campaignRef?: string       // → CustomBar.campaignRef
  provenanceSource?: string  // appended to contextLines
}

function deriveCanvasTitle(items: CanvasItem[]): string {
  const firstText = items.find(i => i.type === 'text' && i.text?.trim())
  if (!firstText?.text) return 'Untitled seed'
  const firstLine = firstText.text.trim().split('\n')[0].trim()
  return firstLine.slice(0, 120) || 'Untitled seed'
}

function deriveCanvasDescription(items: CanvasItem[]): string {
  const texts = items
    .filter(i => i.type === 'text' && i.text?.trim())
    .map(i => i.text!.trim())
  return texts.join('\n\n') || ''
}

function serializeCanvasInputs(items: CanvasItem[]): string {
  const links = items
    .filter(i => i.type === 'link' && i.url)
    .map(i => ({ type: 'link', url: i.url, label: i.label || i.url }))
  return JSON.stringify(links)
}

export async function captureBarFromCanvas(
  payload: CaptureBarFromCanvasInput
): Promise<
  | { barId: string; title: string; placedIn: 'hand' | 'vault' }
  | { error: string }
> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not logged in' }

  const { items, fieldTint, charge, provenance, storyContent, campaignRef, provenanceSource } = payload

  const hasContent =
    items.some(i => i.type === 'text' && i.text?.trim()) ||
    items.some(i => i.type === 'photo' || i.type === 'voice' || i.type === 'link')

  if (!hasContent) return { error: 'Add something to the canvas first' }

  const title = deriveCanvasTitle(items)
  const description = deriveCanvasDescription(items)
  const nation = normalizeFieldTint(fieldTint)
  const intensity = String(charge)
  const inputs = serializeCanvasInputs(items)
  const canvasLayout = JSON.stringify(items)
  const seedMetabolization = CAPTURE_SEED_METABOLIZATION

  const contextParts = [provenance, provenanceSource].filter(Boolean)
  const contextLines = contextParts.length > 0 ? contextParts.join(' · ') : null

  try {
    const bar = await db.customBar.create({
      data: {
        creatorId: playerId,
        title,
        description: description || title,
        type: 'bar',
        reward: 0,
        visibility: 'private',
        status: 'active',
        inputs,
        rootId: 'temp',
        nation,
        intensity,
        canvasLayout,
        seedMetabolization,
        contextLines,
        storyContent: storyContent?.trim() || null,
        campaignRef: campaignRef || null,
      },
    })

    await db.customBar.update({
      where: { id: bar.id },
      data: { rootId: bar.id },
    })

    // The whiteboard is the "make something now" surface — a fresh canvas
    // capture is held in the Hand. If the Hand is full we keep the BAR in the
    // Vault (no HandSlot bound) and let the caller surface a fallback toast;
    // capture is never blocked. (Fork A — silent Vault fallback.)
    let placedIn: 'hand' | 'vault' = 'vault'
    const handResult = await addBarToHandForPlayer(playerId, bar.id)
    if ('success' in handResult && handResult.success) {
      placedIn = 'hand'
    }

    revalidatePath('/bars')
    revalidatePath('/bars/garden')
    revalidatePath('/hand')
    revalidatePath('/')

    return { barId: bar.id, title, placedIn }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Unknown error'
    console.error('[BAR] Canvas capture failed:', message)
    return { error: 'Failed to capture seed. Please try again.' }
  }
}

// ---------------------------------------------------------------------------
// TUNE BAR — Capture → Keep → Tune flow
// ---------------------------------------------------------------------------

const VALID_MOVE_TYPES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
type MoveType = (typeof VALID_MOVE_TYPES)[number]

const VALID_ALTITUDES = ['dissatisfied', 'neutral', 'satisfied'] as const

export interface TuneBarInput {
    nation?: string              // element key (fire | water | wood | metal | earth)
    intensity?: string           // altitude (dissatisfied | neutral | satisfied)
    emotionalAlchemyTag?: string // charge name / feeling tag
    moveType?: string            // wakeUp | openUp | cleanUp | growUp | showUp
}

export type TuneBarResult =
    | { success: true; maturity: MaturityPhase }
    | { error: string }

/**
 * Tune a BAR's three channels and advance maturity accordingly.
 * Maturity only moves forward (never back). Channel completion determines the
 * next maturity phase:
 *   nation set               → context_named
 *   intensity + alchemyTag   → elaborated
 *   moveType set             → shared_or_acted
 */
export async function tuneBar(barId: string, patch: TuneBarInput): Promise<TuneBarResult> {
    const playerId = await getPlayerId()
    if (!playerId) return { error: 'Not logged in' }

    const bar = await db.customBar.findUnique({
        where: { id: barId },
        select: {
            id: true,
            creatorId: true,
            type: true,
            seedMetabolization: true,
            nation: true,
            intensity: true,
            emotionalAlchemyTag: true,
            moveType: true,
        },
    })
    if (!bar) return { error: 'BAR not found' }
    if (bar.creatorId !== playerId) return { error: 'Not authorized' }
    if (!['bar', 'charge_capture'].includes(bar.type)) {
        return { error: 'This BAR type does not support tuning' }
    }

    // Merge patch into current state — only accept valid values
    const nextNation = patch.nation
        ? (ELEMENT_KEYS as readonly string[]).includes(patch.nation.toLowerCase())
            ? patch.nation.toLowerCase()
            : bar.nation
        : bar.nation

    const nextIntensity = patch.intensity
        ? (VALID_ALTITUDES as readonly string[]).includes(patch.intensity)
            ? patch.intensity
            : bar.intensity
        : bar.intensity

    const nextAlchemyTag =
        patch.emotionalAlchemyTag !== undefined
            ? (patch.emotionalAlchemyTag || '').trim().slice(0, 60) || null
            : bar.emotionalAlchemyTag

    const nextMoveType = patch.moveType
        ? (VALID_MOVE_TYPES as readonly string[]).includes(patch.moveType)
            ? patch.moveType
            : bar.moveType
        : bar.moveType

    // Derive target maturity from channel completion
    let targetMaturity: MaturityPhase = 'captured'
    if (nextNation) targetMaturity = 'context_named'
    if (nextIntensity && nextAlchemyTag) targetMaturity = 'elaborated'
    if (nextMoveType) targetMaturity = 'shared_or_acted'

    // Maturity only moves forward — clamp to max(current, target)
    const PHASES: MaturityPhase[] = [
        'captured', 'context_named', 'elaborated', 'shared_or_acted', 'integrated',
    ]
    const currentMaturity = effectiveMaturity(parseSeedMetabolization(bar.seedMetabolization))
    const currentIdx = PHASES.indexOf(currentMaturity)
    const targetIdx = PHASES.indexOf(targetMaturity)
    const nextMaturity = PHASES[Math.max(currentIdx, targetIdx)]

    try {
        await db.customBar.update({
            where: { id: barId },
            data: {
                nation: nextNation,
                intensity: nextIntensity,
                emotionalAlchemyTag: nextAlchemyTag,
                moveType: nextMoveType,
                seedMetabolization: mergeSeedMetabolization(bar.seedMetabolization, {
                    maturity: nextMaturity,
                }),
            },
        })
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Unknown error'
        console.error('[tuneBar] update failed:', message)
        return { error: 'Failed to tune BAR. Please try again.' }
    }

    revalidatePath('/bars')
    revalidatePath(`/bars/${barId}`)
    revalidatePath(`/bars/${barId}/tune`)
    revalidatePath('/bars/garden')
    revalidatePath('/vault')

    return { success: true, maturity: nextMaturity }
}
