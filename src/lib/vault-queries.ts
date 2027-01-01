/**
 * Shared Prisma loaders for Vault lobby (`/vault`) and room pages (`/vault/charges`, …).
 * @see .specify/specs/vault-page-experience/spec.md
 */
import { dbBase } from '@/lib/db'
import { looseBars } from '@/lib/live/bench-bars'
import { CAPTURE_BAR_TYPES, daysAgoDate, VAULT_ROOM_LIST_CAP, VAULT_SERVER_LIST_CAP, VAULT_STALE_DAYS } from '@/lib/vault-ui'
import { whoContactGrammarOrFilter } from '@/lib/vault-who-contacts'

export const draftWhere = (playerId: string) => ({
    creatorId: playerId,
    visibility: 'private' as const,
    claimedById: null,
    status: 'active' as const,
    archivedAt: null,
    type: { not: 'quest' as const },
    inviteId: null,
    // A workbench BAR is on its creation. It is not a draft, and never counts toward how many drafts a player may hold.
    AND: [looseBars],
})

/** Private drafts that are not on the Who / contacts ledger (see `whoContactVaultWhere`). */
export function genericPrivateDraftWhere(playerId: string) {
    return {
        AND: [draftWhere(playerId), { NOT: { OR: whoContactGrammarOrFilter() } }],
    }
}

/** Party moments + future WHO captures — same visibility rules as drafts, different room in Vault. */
export function whoContactVaultWhere(playerId: string) {
    return {
        AND: [draftWhere(playerId), { OR: whoContactGrammarOrFilter() }],
    }
}

/** Charge-room contents (Wake Up): capture-type BARs plus deck-seeded practice BARs.
 * Deck cards "Sent to BARS" are self-claimed active `bar` BARs (rootId `deck_*`); the
 * rootId branch keeps surfacing them here as "what's alive" regardless of type. */
export function chargeRoomWhere(playerId: string) {
    return {
        creatorId: playerId,
        status: 'active' as const,
        OR: [
            { type: { in: [...CAPTURE_BAR_TYPES] } },
            { rootId: { startsWith: 'deck_' } },
        ],
    }
}

export const unplacedPersonalQuestWhere = (playerId: string) => ({
    creatorId: playerId,
    type: 'quest' as const,
    // Personal quests: grown from a BAR, from a 3·2·1 session, or born from a
    // Tap-the-Vein commit (QLA — `questSource` tags the origin, e.g. 'tap_the_vein').
    OR: [
        { sourceBarId: { not: null } },
        { source321SessionId: { not: null } },
        { questSource: { not: null } },
    ],
    parentId: null,
    status: 'active' as const,
    archivedAt: null,
    threadQuests: { none: {} },
})

/** Private drafts or unplaced personal quests; not system, not merged away (Vault Compost v1). */
export function compostEligibleWhere(playerId: string) {
    return {
        AND: [
            { isSystem: false },
            { mergedIntoId: null },
            {
                OR: [draftWhere(playerId), unplacedPersonalQuestWhere(playerId)],
            },
        ],
    }
}

export async function loadCompostEligibleBars(playerId: string) {
    return dbBase.customBar.findMany({
        where: compostEligibleWhere(playerId),
        orderBy: { createdAt: 'asc' },
        select: {
            id: true,
            title: true,
            type: true,
            createdAt: true,
        },
    })
}

export type VaultScope = 'lobby' | 'room'

export function vaultListTake(scope: VaultScope): number {
    return scope === 'room' ? VAULT_ROOM_LIST_CAP : VAULT_SERVER_LIST_CAP
}

export function getVaultBaseUrl(): string {
    return typeof process.env.NEXT_PUBLIC_APP_URL === 'string'
        ? process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')
        : ''
}

const chargeSelect = {
    id: true,
    title: true,
    description: true,
    createdAt: true,
    assets: {
        where: { type: 'bar_attachment' as const },
        orderBy: { createdAt: 'asc' as const },
        select: { id: true, url: true, mimeType: true, metadataJson: true },
    },
} as const

const unplacedQuestSelect = {
    id: true,
    title: true,
    description: true,
    moveType: true,
    createdAt: true,
} as const

const invitationSelect = {
    id: true,
    title: true,
    invite: { select: { token: true } },
} as const

async function fetchChargeBarsSelect(playerId: string, take: number) {
    return dbBase.customBar.findMany({
        where: chargeRoomWhere(playerId),
        orderBy: { createdAt: 'desc' },
        take,
        select: chargeSelect,
    })
}

async function fetchUnplacedQuestsSelect(playerId: string, take: number) {
    return dbBase.customBar.findMany({
        where: unplacedPersonalQuestWhere(playerId),
        orderBy: { createdAt: 'desc' },
        take,
        select: unplacedQuestSelect,
    })
}

async function fetchPrivateDraftsFull(playerId: string, take: number) {
    return dbBase.customBar.findMany({
        where: genericPrivateDraftWhere(playerId),
        orderBy: { createdAt: 'desc' },
        take,
    })
}

const whoContactSelect = {
    id: true,
    title: true,
    description: true,
    createdAt: true,
    completionEffects: true,
} as const

async function fetchWhoContactBarsSelect(playerId: string, take: number) {
    return dbBase.customBar.findMany({
        where: whoContactVaultWhere(playerId),
        orderBy: { createdAt: 'desc' },
        take,
        select: whoContactSelect,
    })
}

async function fetchInvitationBarsSelect(playerId: string, take: number) {
    return dbBase.customBar.findMany({
        where: {
            creatorId: playerId,
            inviteId: { not: null },
            status: 'active',
        },
        orderBy: { createdAt: 'desc' },
        take,
        select: invitationSelect,
    })
}

/**
 * Counts + bounded lists for Vault lobby and room pages (same filters; different `take`).
 */
export async function loadVaultCoreData(playerId: string, scope: VaultScope) {
    const staleDate = daysAgoDate(VAULT_STALE_DAYS)
    const listTake = vaultListTake(scope)

    const [
        chargeCount,
        draftCount,
        whoContactCount,
        staleDraftCount,
        invitationCount,
        unplacedQuestCount,
        staleUnplacedQuestCount,
        chargeBars,
        personalQuestsRaw,
        privateDrafts,
        whoContactBars,
        invitationBars,
    ] = await Promise.all([
        dbBase.customBar.count({
            where: chargeRoomWhere(playerId),
        }),
        dbBase.customBar.count({ where: genericPrivateDraftWhere(playerId) }),
        dbBase.customBar.count({ where: whoContactVaultWhere(playerId) }),
        dbBase.customBar.count({
            where: { ...draftWhere(playerId), createdAt: { lt: staleDate } },
        }),
        dbBase.customBar.count({
            where: { creatorId: playerId, inviteId: { not: null }, status: 'active' },
        }),
        dbBase.customBar.count({ where: unplacedPersonalQuestWhere(playerId) }),
        dbBase.customBar.count({
            where: {
                ...unplacedPersonalQuestWhere(playerId),
                createdAt: { lt: staleDate },
            },
        }),
        fetchChargeBarsSelect(playerId, listTake),
        fetchUnplacedQuestsSelect(playerId, listTake),
        fetchPrivateDraftsFull(playerId, listTake),
        fetchWhoContactBarsSelect(playerId, listTake),
        fetchInvitationBarsSelect(playerId, listTake),
    ])

    const staleItems = staleDraftCount + staleUnplacedQuestCount

    const personalQuestRows = personalQuestsRaw.map((q) => ({
        id: q.id,
        title: q.title,
        description: q.description,
        moveType: q.moveType,
    }))

    return {
        chargeCount,
        draftCount,
        whoContactCount,
        staleDraftCount,
        invitationCount,
        unplacedQuestCount,
        staleUnplacedQuestCount,
        staleItems,
        chargeBars,
        personalQuestsRaw,
        privateDrafts,
        whoContactBars,
        invitationBars,
        personalQuestRows,
        listTake,
    }
}

export type VaultCoreData = Awaited<ReturnType<typeof loadVaultCoreData>>

export async function loadAcceptedInvitesForVault(playerId: string) {
    return dbBase.invite.findMany({
        where: { forgerId: playerId, status: 'used' },
        include: { players: { select: { id: true, name: true, createdAt: true } } },
        orderBy: { usedAt: 'desc' },
        take: 20,
    })
}
