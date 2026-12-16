import { getCurrentPlayer } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { getBarDetail, getBarRecipients } from '@/actions/bars'
import { getCampaignInvitationForBar } from '@/actions/campaign-invitation'
import Link from 'next/link'
import { SendBarForm } from './SendBarForm'
import { ShareOutsideForm } from './ShareOutsideForm'
import { ExternalShareRevokeButton } from './ExternalShareRevokeButton'
import { BarPhotoForm } from '@/components/bars/BarPhotoForm'
import { BarDetailClient } from './BarDetailClient'
import { CampaignInvitationAccept } from './CampaignInvitationAccept'
import { BarFaceBackTabs } from '@/components/bars/BarFaceBackTabs'
import { CanvasPreview } from '@/components/bars/CanvasPreview'
import { GrowFromBar } from '@/components/bars/GrowFromBar'
import { PlantBarInGarden } from '@/components/bars/PlantBarInGarden'
import { CultivationOraclePanel } from '@/components/bars/CultivationOraclePanel'
import { OfferToCampaign } from '@/components/bars/OfferToCampaign'
import { listAttachableCampaigns } from '@/actions/campaign-attach'
import { BarSocialLinks } from '@/components/bars/BarSocialLinks'
import { BarSocialLinksForm } from '@/components/bars/BarSocialLinksForm'
import { DeleteBarButton } from '@/components/bars/DeleteBarButton'
import { HandLocationToggle } from '@/components/hand/HandLocationToggle'
import { SlipSeedPanel } from '@/components/bars/SlipSeedPanel'
import { QuestLineagePanel } from '@/components/quests/QuestLineagePanel'
import { getQuestLineage, listActiveWeeklyGoals } from '@/actions/quests'
import { readHandDb } from '@/lib/hand-service'
import { effectiveMaturity, parseSeedMetabolization } from '@/lib/bar-seed-metabolization'
import { isHandVaultMovable } from '@/lib/hand-movement'
import { ELEMENT_TOKENS, type ElementKey } from '@/lib/ui/card-tokens'
import { getTaskWorkspaceForBar } from '@/actions/tap-the-vein'
import { CommitmentWorkspace } from './CommitmentWorkspace'

// Charge level → human label (mirrors the Seed Capture Whiteboard).
const CHARGE_LABELS: Record<number, string> = {
    1: 'barely a flicker',
    2: 'a low hum',
    3: "it's sitting with me",
    4: 'hard to shake',
    5: "can't put it down",
}

/**
 * @page /bars/:id
 * @entity BAR
 * @description Full BAR detail page with face/back tabs, sharing, photo upload, social links, and growth options
 * @permissions authenticated
 * @params id:string (BAR ID, required)
 * @searchParams share:string ('external' for share confirmation, optional)
 * @relationships BAR (owner/recipient), PLAYER (creator, recipients), CAMPAIGN (invitations, collapsed provenance)
 * @dimensions WHO:player (owner/recipient), WHAT:bar detail, WHERE:bar, ENERGY:bar.id
 * @example /bars/bar-123?share=external
 * @agentDiscoverable false
 */

export default async function BarDetailPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>
    searchParams: Promise<{ share?: string }>
}) {
    const { id } = await params
    const { share } = await searchParams
    const player = await getCurrentPlayer()
    if (!player) redirect('/login')

    const result = await getBarDetail(id)

    if ('error' in result) {
        return (
            <div className="min-h-screen bg-black text-zinc-200 p-4 sm:p-8 flex items-center justify-center">
                <div className="text-center space-y-4">
                    <div className="text-4xl">🚫</div>
                    <p className="text-red-400 font-bold">{result.error}</p>
                    <Link href="/bars" className="text-zinc-500 hover:text-white text-sm">← Back to BARs</Link>
                </div>
            </div>
        )
    }

    const { bar, isOwner, isRecipient, recipientShare } = result
    const tags = bar.storyContent ? bar.storyContent.split(',').map(t => t.trim()).filter(Boolean) : []

    // Canvas-capture display channels: layout (stickers), element (nation), charge (intensity 1–5).
    const canvasLayout = bar.canvasLayout ?? null
    const element = bar.nation ?? null
    const charge = bar.intensity && /^[1-5]$/.test(bar.intensity) ? Number(bar.intensity) : null

    // Fetch recipients for the send form (only if owner)
    const recipients = isOwner ? await getBarRecipients() : []

    // Pending campaign role invitation for this BAR (if current user is target)
    const campaignInvitation = await getCampaignInvitationForBar(bar.id, player.id)

    // TSG Phase 2 — campaigns this player can offer the BAR to (owner only).
    const attachableCampaigns = isOwner ? await listAttachableCampaigns() : []

    // Hand ↔ Vault movement (owner only). The toggle is offered on capture-type,
    // non-planted BARs; Hand membership is read from HandSlot inline (no extra
    // server action). Fork B restricts which maturities are movable.
    const barMaturity = effectiveMaturity(parseSeedMetabolization(bar.seedMetabolization))
    const canMoveHandVault =
        isOwner &&
        (bar.type === 'bar' || bar.type === 'charge_capture') &&
        isHandVaultMovable(barMaturity)
    const hand = canMoveHandVault ? await readHandDb(player.id) : null
    const inHand = hand ? hand.slots.some(s => s.barId === bar.id) : false
    const handFull = hand ? hand.filledCount >= hand.size : false

    // TTV-CHARGE: if this BAR is a Tap the Vein commitment, the owner works it
    // here — charge, blockers, context, and completion. Players reported wanting
    // exactly this on /bars/[id]; the commitment loop had no surface on the page.
    const commitmentRes = isOwner ? await getTaskWorkspaceForBar(bar.id) : null
    const commitment =
        commitmentRes && !('error' in commitmentRes) ? commitmentRes : null

    // QLA: quests get a lineage panel (week→year) + alignment / shadow state,
    // with fold-in / acknowledge when the quest is a shadow.
    const questLineage =
        isOwner && bar.type === 'quest' ? await getQuestLineage(bar.id) : null
    const questLineageOk = questLineage && !('error' in questLineage) ? questLineage : null
    const shadowWeeklyGoals =
        questLineageOk && !questLineageOk.aligned ? await listActiveWeeklyGoals() : []

    const slipSnap = (bar.plantSnapshot ?? null) as { source?: string; side?: 'inner' | 'outer'; trigram?: string; good?: string } | null
    let slipInputs: { whatHappened?: string | null; storyFit?: string | null } = {}
    try { slipInputs = bar.inputs ? JSON.parse(bar.inputs) : {} } catch { /* a plain BAR's inputs are not ours */ }
    const slipPanel = isOwner && slipSnap?.source === 'iching-two-move' && slipSnap.trigram && slipSnap.good && slipSnap.side ? (
        <SlipSeedPanel barId={bar.id} maturity={barMaturity} trigram={slipSnap.trigram} good={slipSnap.good} side={slipSnap.side}
            whatHappened={slipInputs.whatHappened ?? null} storyFit={slipInputs.storyFit ?? null} />
    ) : null

    return (
        <BarDetailClient bar={bar} isOwner={isOwner} isRecipient={isRecipient} recipientShare={recipientShare ?? null}>
        <div className="min-h-screen bg-black text-zinc-200 p-4 sm:p-8">
            <div className="max-w-2xl mx-auto space-y-8">
                {/* Provenance badges */}
                {(bar.collapsedFromQuest || bar.collapsedFromInstance) && (
                    <div className="flex flex-wrap gap-2">
                        {bar.collapsedFromQuest && (
                            <Link
                                href={`/?focusQuest=${bar.collapsedFromQuest.id}`}
                                className="text-xs bg-purple-900/40 text-purple-300 px-3 py-1 rounded-full hover:bg-purple-800/50 transition-colors"
                            >
                                From quest: {bar.collapsedFromQuest.title?.slice(0, 30)}{bar.collapsedFromQuest.title && bar.collapsedFromQuest.title.length > 30 ? '…' : ''}
                            </Link>
                        )}
                        {bar.collapsedFromInstance && (
                            <Link
                                href={`/campaigns/landing/${bar.collapsedFromInstance.slug}`}
                                className="text-xs bg-amber-900/40 text-amber-300 px-3 py-1 rounded-full hover:bg-amber-800/50 transition-colors"
                            >
                                From campaign: {bar.collapsedFromInstance.name}
                            </Link>
                        )}
                    </div>
                )}

                {/* Campaign role invitation (recipient only) */}
                {campaignInvitation && (
                    <CampaignInvitationAccept invitation={campaignInvitation} />
                )}

                {/* Back + meta */}
                <div className="flex items-center gap-4">
                    <Link href="/bars" className="p-2 bg-zinc-900 rounded-full hover:bg-zinc-800 transition-colors text-sm">
                        ←
                    </Link>
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                        <span>by {bar.creator.name}{bar.proposedByAgentId ? ' (simulated)' : ''}</span>
                        <span>&middot;</span>
                        <span>{new Date(bar.createdAt).toLocaleDateString()}</span>
                        {isOwner && (
                            <span className="bg-purple-900/30 text-purple-400 px-2 py-0.5 rounded-full">Owner</span>
                        )}
                        {isRecipient && !isOwner && (
                            <span className="bg-green-900/30 text-green-400 px-2 py-0.5 rounded-full">Received</span>
                        )}
                    </div>
                    {isOwner && (
                        <div className="ml-auto">
                            <DeleteBarButton barId={bar.id} />
                        </div>
                    )}
                </div>

                {slipPanel}

                {/* QLA — quest lens lineage + alignment / shadow state (fold-in when shadow) */}
                {questLineageOk && (
                    <QuestLineagePanel
                        trace={questLineageOk.trace}
                        aligned={questLineageOk.aligned}
                        questId={bar.id}
                        weeklyGoals={shadowWeeklyGoals}
                        acknowledged={!!bar.shadowAcknowledgedAt}
                    />
                )}

                {/* Canvas preview — the frozen polaroid of placed stickers (canvas BARs only) */}
                {canvasLayout && (
                    <CanvasPreview
                        canvasLayout={canvasLayout}
                        element={element}
                        charge={charge}
                        title={bar.title}
                    />
                )}

                {/* Intent · charge line — context beneath the frozen polaroid (canvas BARs). */}
                {canvasLayout && (
                    <div className="flex items-baseline justify-between gap-3 px-1 font-mono text-[10px] uppercase tracking-[0.06em]">
                        <span className="text-zinc-500 truncate">
                            intent · {tags.length > 0 ? tags.join(' · ') : 'none'}
                        </span>
                        {charge && (
                            <span
                                className="flex-shrink-0"
                                style={{
                                    color:
                                        element && element in ELEMENT_TOKENS
                                            ? ELEMENT_TOKENS[element as ElementKey].gem
                                            : '#a855f7',
                                }}
                            >
                                charge {charge} · {CHARGE_LABELS[charge]}
                            </span>
                        )}
                    </div>
                )}

                {/* Card: Face | Back */}
                <BarFaceBackTabs
                    description={bar.description}
                    imageUrl={bar.assets?.find((a) => a.mimeType?.startsWith('image/'))?.url}
                    assets={bar.assets ?? []}
                    tags={tags}
                    isOwner={isOwner}
                    barId={bar.id}
                    canvasLayout={canvasLayout}
                    element={element}
                    charge={charge}
                />

                {/* TTV-CHARGE: working surface for a Tap the Vein commitment —
                    sits directly under the card so a blocker is the first thing
                    you can reach, not buried under the sharing tools. */}
                {commitment && <CommitmentWorkspace workspace={commitment} />}

                {/* Pending external shares (owner only) */}
                {isOwner && bar.shareExternals && bar.shareExternals.length > 0 && (
                    <section>
                        <div className="flex items-center gap-3 mb-3">
                            <div className="h-px bg-zinc-800 flex-1"></div>
                            <h2 className="text-zinc-600 uppercase tracking-widest text-xs font-bold">
                                Active share links
                            </h2>
                            <div className="h-px bg-zinc-800 flex-1"></div>
                        </div>
                        <div className="space-y-2">
                            {bar.shareExternals.map((ext) => {
                                const baseUrl = typeof process.env.NEXT_PUBLIC_APP_URL === 'string'
                                    ? process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')
                                    : ''
                                const shareUrl = baseUrl ? `${baseUrl}/bar/share/${ext.shareToken}` : `/bar/share/${ext.shareToken}`
                                return (
                                    <div key={ext.id} className="text-xs text-zinc-500 bg-zinc-900/30 rounded-lg px-3 py-2">
                                        <ExternalShareRevokeButton shareId={ext.id} shareUrl={shareUrl} barId={bar.id} />
                                        {ext.instance && (
                                            <div className="mt-1 text-zinc-600">→ {ext.instance.name}</div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </section>
                )}

                {/* Share History */}
                {bar.shares.length > 0 && (
                    <section>
                        <div className="flex items-center gap-3 mb-3">
                            <div className="h-px bg-zinc-800 flex-1"></div>
                            <h2 className="text-zinc-600 uppercase tracking-widest text-xs font-bold">
                                Share History
                            </h2>
                            <div className="h-px bg-zinc-800 flex-1"></div>
                        </div>
                        <div className="space-y-2">
                            {bar.shares.map((share) => (
                                <div key={share.id} className="text-xs text-zinc-500 bg-zinc-900/30 rounded-lg px-3 py-2 space-y-1">
                                    <div className="flex items-center gap-3">
                                        <span className="text-zinc-400">{share.fromUser.name}</span>
                                        <span>→</span>
                                        <span className="text-zinc-400">{share.toUser.name}</span>
                                        <span className="ml-auto text-zinc-600">
                                            {new Date(share.createdAt).toLocaleDateString()}
                                        </span>
                                    </div>
                                    {share.note && (
                                        <div className="text-[11px] text-zinc-600 border-l-2 border-zinc-700/60 pl-3 line-clamp-2">
                                            <span className="text-[10px] uppercase tracking-widest text-zinc-700 mr-2">Note</span>
                                            {share.note}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Hold in Hand / Return to Vault (owner only, non-planted) */}
                {canMoveHandVault && (
                    <section className="bg-zinc-900/30 border border-zinc-800 rounded-xl p-6 flex items-center justify-between gap-4">
                        <div>
                            <h2 className="text-sm font-bold text-white">
                                {inHand ? 'In your Hand' : 'In your Vault'}
                            </h2>
                            <p className="text-xs text-zinc-500 mt-1">
                                {inHand
                                    ? 'Carried into play. Return it to the Vault to free a slot.'
                                    : 'Stored. Hold it in your Hand to work it with your daily charge and moves.'}
                            </p>
                        </div>
                        <HandLocationToggle barId={bar.id} inHand={inHand} handFull={handFull} />
                    </section>
                )}

                {/* Grow from this BAR (owner or recipient) — bar and charge_capture can become quests */}
                {(isOwner || isRecipient) && (bar.type === 'bar' || bar.type === 'charge_capture') && (
                    <GrowFromBar barId={bar.id} />
                )}

                {/* Plant in the Garden (owner, not-yet-planted) — the Hand/Vault → Garden path */}
                {canMoveHandVault && (
                    <PlantBarInGarden barId={bar.id} />
                )}

                {/* Optional oracle tending of this one BAR (owner, active) — Garden and Hand both open this page */}
                {isOwner && bar.status === 'active' && <CultivationOraclePanel barId={bar.id} />}

                {/* Offer to a campaign (owner only) — the personal→collective bridge */}
                {isOwner && (
                    <OfferToCampaign
                        barId={bar.id}
                        currentCampaignRef={bar.campaignRef ?? null}
                        campaigns={attachableCampaigns}
                    />
                )}

                {/* Inspirations (social links) */}
                {(isOwner || (bar.socialLinks?.length ?? 0) > 0) && (
                    <section className="bg-zinc-900/30 border border-zinc-800 rounded-xl p-6">
                        {isOwner ? (
                            <BarSocialLinksForm barId={bar.id} links={bar.socialLinks ?? []} />
                        ) : (
                            <BarSocialLinks links={bar.socialLinks ?? []} />
                        )}
                    </section>
                )}

                {/* Add photo (owner only) */}
                {isOwner && (
                    <section className="bg-zinc-900/30 border border-zinc-800 rounded-xl p-6">
                        <BarPhotoForm customBarId={bar.id} assets={bar.assets ?? []} />
                    </section>
                )}

                {/* Send BAR (owner only) */}
                {isOwner && (
                    <section className="bg-zinc-900/30 border border-zinc-800 rounded-xl p-6">
                        <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                            Share as talisman
                        </h2>
                        <SendBarForm barId={bar.id} recipients={recipients} />
                    </section>
                )}

                {/* Share outside the game (owner only) */}
                {isOwner && (
                    <section
                        id="share-outside"
                        className={`rounded-xl p-6 border ${
                            share === 'external'
                                ? 'bg-indigo-950/40 border-indigo-700/60 ring-2 ring-indigo-500/30'
                                : 'bg-indigo-950/20 border-indigo-900/40'
                        }`}
                    >
                        {share === 'external' && (
                            <p className="mb-4 text-sm font-medium text-indigo-200">
                                BAR created. Share it with someone outside the game below — they get an invite link and the BAR is delivered when they sign up.
                            </p>
                        )}
                        <h2 className="text-lg font-bold text-white mb-1">Share outside the game</h2>
                        <p className="text-zinc-400 text-sm mb-4">
                            Send this BAR to someone who isn&apos;t in the game yet. They get an invite link — when they sign up, the BAR is delivered to them.
                        </p>
                        <ShareOutsideForm barId={bar.id} />
                    </section>
                )}

                <div className="flex flex-wrap gap-4 text-sm text-zinc-500 pt-4 border-t border-zinc-800">
                    <Link href="/bars" className="hover:text-white transition">Inspirations</Link>
                    <Link href="/library/bars" className="hover:text-white transition">Public BARs</Link>
                </div>
            </div>
        </div>
        </BarDetailClient>
    )
}
