'use server'

import { HELPER_TARGET } from '@/lib/council/access'
import { db } from '@/lib/db'
import { cookies } from 'next/headers'
import { deriveAvatarConfig } from '@/lib/avatar-utils'
import { z } from 'zod'

import { hashPassword } from '@/lib/auth-utils'
import { assignOrientationThreads } from './quest-thread'
import { setPlayerSessionCookie } from '@/lib/player-session'

/** Map a school (GM face) invite target to a Bruised Banana orientation lens. */
const FACE_TO_LENS: Record<string, string> = {
    shaman:     'community',
    challenger: 'strategic',
    regent:     'allyship',
    architect:  'creative',
    diplomat:   'allyship',
    sage:       'creative',
}

/**
 * Derive orientation personalization from an invite record.
 * Player-forged invites (forgerId set) are always Bruised Banana;
 * the lens is derived from the school target when present.
 */
function deriveLensFromInvite(invite: { forgerId: string | null; invitationTargetType: string | null; invitationTargetId: string | null }) {
    if (!invite.forgerId) return undefined
    const lens =
        invite.invitationTargetType === 'school' && invite.invitationTargetId
            ? (FACE_TO_LENS[invite.invitationTargetId.toLowerCase()] ?? 'community')
            : 'community'
    return { lens }
}

const IdentitySchema = z.object({
    name: z.string().min(2),
    pronouns: z.string().optional(),
    contact: z.string().min(3),
    password: z.string().min(6), // Add password validation
})

const CreateCharacterSchema = z.object({
    token: z.string(),
    identity: z.string(), // JSON
    nationId: z.string().min(1),
    playbookId: z.string().min(1),
})

export async function createCharacter(prevState: any, formData: FormData) {
    const rawData = {
        token: formData.get('token'),
        identity: formData.get('identity'),
        nationId: formData.get('nationId'),
        playbookId: formData.get('playbookId'),
    }

    const result = CreateCharacterSchema.safeParse(rawData)
    if (!result.success) {
        console.error("Validation Error", result.error)
        return { error: 'Invalid Data' }
    }

    const { token, nationId, playbookId } = result.data

    // Parse Identity
    let identity
    try {
        const parsed = JSON.parse(result.data.identity)
        identity = IdentitySchema.parse(parsed)
    } catch (e: any) {
        return { error: `Invalid Identity Data: ${e?.message}` }
    }

    try {
        const invite = await db.invite.findUnique({
            where: { token },
            select: {
                id: true,
                status: true,
                uses: true,
                maxUses: true,
                usedAt: true,
                forgerId: true,
                instanceId: true,
                invitationBarId: true,
                invitationTargetType: true,
                invitationTargetId: true,
                invitationMessage: true,
                preassignedRoleKey: true,
            },
        })
        if (!invite || invite.status !== 'active') {
            return { error: 'Invalid Invite' }
        }
        // A helper link gives its Council role only through its campaign's join page; signing up here would spend half of it.
        if (invite.invitationTargetType === HELPER_TARGET) {
            return { error: 'This link opens from its campaign page. Use the link exactly as it was sent to you.' }
        }
        if (invite.uses >= invite.maxUses) {
            return { error: 'This invitation has reached its maximum uses.' }
        }

        // Check if account taken
        const existingAccount = await db.account.findUnique({
            where: { email: identity.contact }
        })

        if (existingAccount) {
            // Edge case: Account exists, but maybe they want to add a character?
            // For now, assume this flow is for NEW users.
            return { error: 'Account already exists. Please log in.' }
        }

        // Check if a player already exists with this contact (legacy data protection)
        const existingPlayer = await db.player.findUnique({
            where: {
                contactType_contactValue: {
                    contactType: 'email',
                    contactValue: identity.contact
                }
            }
        })

        if (existingPlayer) {
            return { error: 'A character already exists with this contact information. Please use a different email or contact support.' }
        }

        const passwordHash = await hashPassword(identity.password)

        const player = await db.$transaction(async (tx) => {
            // 1. Increment invite uses (multi-use golden-path invites)
            const newUses = invite.uses + 1
            const exhausted = newUses >= invite.maxUses
            await tx.invite.update({
                where: { id: invite.id },
                data: {
                    uses: newUses,
                    status: exhausted ? 'used' : 'active',
                    usedAt: exhausted ? new Date() : invite.usedAt,
                },
            })

            // 2. Create Account
            const account = await tx.account.create({
                data: {
                    email: identity.contact,
                    passwordHash,
                }
            })

            // 3. Create Player (Character)
            const newPlayer = await tx.player.create({
                data: {
                    accountId: account.id,
                    name: identity.name,
                    pronouns: identity.pronouns,
                    contactType: 'email', // TODO: Deprecate
                    contactValue: identity.contact, // TODO: Deprecate
                    // passwordHash, // Removed from Player
                    inviteId: invite.id,
                    invitedByPlayerId: invite.forgerId || null,
                    nationId,
                    archetypeId: playbookId,
                },
            })

            // 4. Initialize empty Starter Pack
            await tx.starterPack.create({
                data: {
                    playerId: newPlayer.id,
                    data: JSON.stringify({ completedBars: [] }),
                    initialVibeulons: 0,
                }
            })

            // 4b. Golden path: campaign instance on invite → membership at signup
            if (invite.instanceId) {
                await tx.instanceMembership.upsert({
                    where: {
                        instanceId_playerId: {
                            instanceId: invite.instanceId,
                            playerId: newPlayer.id,
                        },
                    },
                    create: {
                        instanceId: invite.instanceId,
                        playerId: newPlayer.id,
                        roleKey: null,
                    },
                    update: {},
                })
            }

            // 5. Assign Role if preassigned
            if (invite.preassignedRoleKey) {
                const role = await tx.role.findUnique({ where: { key: invite.preassignedRoleKey } })
                if (role) {
                    await tx.playerRole.create({
                        data: {
                            playerId: newPlayer.id,
                            roleId: role.id,
                        },
                    })
                }
            }

            return newPlayer
        })

        // 6. Assign orientation threads (outside transaction for simplicity)
        // Derive lens from player-forged invites so BB-specific orientation thread is assigned
        const orientationPersonalization = deriveLensFromInvite(invite)
        // Persist lens to storyProgress so getStarterQuestsForPlayer can domain-bias quest selection
        if (orientationPersonalization?.lens) {
            await db.player.update({
                where: { id: player.id },
                data: { storyProgress: JSON.stringify({ state: { lens: orientationPersonalization.lens } }) },
            })
        }
        await assignOrientationThreads(player.id, orientationPersonalization)

        // 7. Derive and store avatar config from nation/playbook (use names for stable keys)
        let nationName: string | null = null
        let playbookName: string | null = null
        if (nationId) {
            const n = await db.nation.findUnique({ where: { id: nationId }, select: { name: true } })
            if (n) nationName = n.name
        }
        if (playbookId) {
            const p = await db.archetype.findUnique({ where: { id: playbookId }, select: { name: true } })
            if (p) playbookName = p.name
        }
        const avatarConfig = deriveAvatarConfig(nationId, playbookId, null, {
            nationName,
            archetypeName: playbookName,
            pronouns: identity.pronouns
        })
        if (avatarConfig) {
            await db.player.update({
                where: { id: player.id },
                data: { avatarConfig }
            })
        }

        // 8. Deliver pending BAR if invite has one (send-outside-the-game flow)
        if (invite.invitationBarId) {
            await db.barShare.create({
                data: {
                    barId: invite.invitationBarId,
                    fromUserId: invite.forgerId ?? player.id,
                    toUserId: player.id,
                    note: 'Delivered via invitation',
                },
            })
            console.log(`[Invite] Delivered BAR ${invite.invitationBarId} to new player ${player.id}`)
        }

        // 8.5 Campaign Lead Forge: if this invite was a forged lead, assign the
        // starter quests the owner matched to this invitee and mark the lead
        // onboarded. Best-effort — never block character creation on it.
        try {
            const { claimCampaignLeadForPlayer } = await import('@/lib/campaign-leads/claim')
            const claim = await claimCampaignLeadForPlayer(invite.id, player.id)
            if (claim.claimed) {
                console.log(`[Invite] Claimed campaign lead for ${player.id}; assigned ${claim.assignedQuestIds.length} starter quest(s)`)
            }
        } catch (e) {
            console.error('[Invite] Campaign lead claim failed (non-fatal):', e instanceof Error ? e.message : e)
        }

        // MVP: Seed starter vibeulons so new users can create quests immediately
        const seedAmount = parseInt(process.env.MVP_SEED_VIBEULONS || '3', 10)
        if (seedAmount > 0) {
            const { mintVibulon } = await import('./economy')
            await mintVibulon(player.id, seedAmount, {
                source: 'signup_seed',
                id: 'mvp_starter',
                title: 'Welcome Starter Pack'
            }, { skipRevalidate: true })
            console.log(`[MVP] Seeded ${seedAmount} vibeulons for new player ${player.id}`)
        }

        const cookieStore = await cookies()
        setPlayerSessionCookie(cookieStore, player.id)

    } catch (e: any) {
        console.error("Character creation failed:", e?.message || e)
        return { error: `Failed to create character: ${e?.message || 'Unknown error'}` }
    }

    return { success: true }
}
