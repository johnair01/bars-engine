/**
 * Convene a Perspective: a Grow Up / Skillful Organizing / Sage practice.
 *
 * The Sage notices that a proposed move lacks one perspective, invites exactly one Game Master face to challenge or
 * enrich it, receives that face's reasoning, and the author picks an aligned action. No full Council is convened.
 *
 * Contract (Wisdom BAR, `convene-perspective-wisdom-bar-v0`):
 *  - the BAR is always a draft: `minted: false` is a literal type, and nothing here mints;
 *  - the author's signature is supplied by the author's own act (`attestAuthor`); this module never fabricates one;
 *  - every report names its provenance: `roleplayed` (the author or Sage voicing the face) or `independent_agent`
 *    (a separate agent run that returned its own report, with a receipt id). The two are never merged;
 *  - dissent is kept verbatim and travels with the BAR even when the author overrides it;
 *  - `qualifyInheritance` says whether a fresh thread can continue from the BAR alone.
 *
 * Existing deck: src/lib/allyship-deck (move cards, operations, domains). Faces: council/faces.yaml in the council repo.
 */
import { assembleDeck } from '@/lib/allyship-deck/assemble'
import type { MoveCard, Operation } from '@/lib/allyship-deck/types'

export const CONVENE_CONTRACT = 'convene-perspective-wisdom-bar-v0' as const

export type Provenance = 'roleplayed' | 'independent_agent'
export type Stance = 'challenge' | 'enrich' | 'endorse'

export interface ConveneRequest {
  /** Move card the author proposes, for example GROW-SO-ARCHITECT. */
  proposedCardId: string
  /** What the author means to do, in the author's words. */
  proposedAction: string
  /** The Sage's reading of which perspective is missing. Never the proposing card's own operation. */
  missingFace: Operation
  /** Why that perspective is missing, citing something in the proposal. */
  missingBecause: string
}

export interface Invocation {
  contract: typeof CONVENE_CONTRACT
  face: Operation
  proposedCardId: string
  proposedCardTitle: string
  proposedAction: string
  missingBecause: string
  /** The face is asked for reasoning on this one move, not for a decision. */
  ask: string
  /** One face only: a full Council is out of scope for this practice. */
  invited: readonly [Operation]
}

export interface PerspectiveReport {
  face: Operation
  provenance: Provenance
  /** Required when provenance is independent_agent: the id of the agent run that produced the report. */
  receiptId?: string
  stance: Stance
  reasoning: string
  /** What the face says it could not check. */
  notChecked?: string
}

export interface AuthorChoice {
  /** The card the author now goes ahead with: the proposed card, or another move card. */
  chosenCardId: string
  because: string
}

export interface AuthorAttestation {
  by: 'author'
  attestedAt: string
}

export interface WisdomBarDraft {
  contract: typeof CONVENE_CONTRACT
  status: 'draft'
  minted: false
  kind: 'wisdom'
  proposed: { cardId: string; action: string }
  missingFace: Operation
  missingBecause: string
  report: PerspectiveReport
  chosen: AuthorChoice
  /** True when the author went a different way from the stance of the face. */
  changedCourse: boolean
  /** The face's reasoning when it challenged, kept verbatim whether or not the author accepted it. */
  dissent: string | null
  signature: AuthorAttestation | null
  receipts: string[]
}

const deck = () => assembleDeck()
const findCard = (id: string): MoveCard | undefined =>
  deck().cards.find((c): c is MoveCard => c.kind === 'move' && c.id === id)

/** Sage step: validate the request and build the one-face invitation. */
export function convenePerspective(req: ConveneRequest): Invocation {
  const card = findCard(req.proposedCardId)
  if (!card) throw new Error(`unknown move card: ${req.proposedCardId}`)
  if (!req.proposedAction.trim()) throw new Error('the proposal needs the author\'s action')
  if (!req.missingBecause.trim()) throw new Error('name why this perspective is missing')
  if (req.missingFace === card.operation) {
    throw new Error(`${req.missingFace} already holds this card; name the perspective that is missing`)
  }
  return {
    contract: CONVENE_CONTRACT,
    face: req.missingFace,
    proposedCardId: card.id,
    proposedCardTitle: card.title,
    proposedAction: req.proposedAction,
    missingBecause: req.missingBecause,
    ask: `As the ${req.missingFace}, challenge or enrich this one move. Give reasoning, not a decision.`,
    invited: [req.missingFace],
  }
}

/** Author step: the author's own act. Nothing else in this module creates a signature. */
export function attestAuthor(now: Date): AuthorAttestation {
  return { by: 'author', attestedAt: now.toISOString() }
}

/** Resolve: check the report answers the invitation, record the author's pick, keep dissent. Never mints. */
export function resolveConvening(
  inv: Invocation,
  report: PerspectiveReport,
  choice: AuthorChoice,
  signature: AuthorAttestation | null = null,
): WisdomBarDraft {
  if (report.face !== inv.face) throw new Error(`report is from ${report.face}, invited ${inv.face}`)
  if (!report.reasoning.trim()) throw new Error('a report without reasoning is not a perspective')
  if (report.provenance === 'independent_agent' && !report.receiptId) {
    throw new Error('an independent agent report needs its receipt id; otherwise label it roleplayed')
  }
  if (report.provenance === 'roleplayed' && report.receiptId) {
    throw new Error('a roleplayed report carries no agent receipt')
  }
  if (!findCard(choice.chosenCardId)) throw new Error(`unknown move card: ${choice.chosenCardId}`)
  if (!choice.because.trim()) throw new Error('the author gives a reason for the choice')
  if (signature && signature.by !== 'author') throw new Error('only the author signs')
  return {
    contract: CONVENE_CONTRACT,
    status: 'draft',
    minted: false,
    kind: 'wisdom',
    proposed: { cardId: inv.proposedCardId, action: inv.proposedAction },
    missingFace: inv.face,
    missingBecause: inv.missingBecause,
    report,
    chosen: choice,
    changedCourse: choice.chosenCardId !== inv.proposedCardId,
    dissent: report.stance === 'challenge' ? report.reasoning : null,
    signature,
    receipts: report.receiptId ? [report.receiptId] : [],
  }
}

/** Can a fresh thread, holding only this BAR, say what was proposed, who weighed in, how, and what was chosen? */
export function qualifyInheritance(bar: WisdomBarDraft): { ok: boolean; missing: string[] } {
  const missing: string[] = []
  if (bar.minted !== false) missing.push('minted must be false')
  if (!bar.proposed.cardId || !bar.proposed.action) missing.push('the proposal')
  if (!bar.missingBecause) missing.push('why the perspective was missing')
  if (!bar.report.reasoning) missing.push('the face\'s reasoning')
  if (!bar.report.provenance) missing.push('provenance')
  if (bar.report.stance === 'challenge' && !bar.dissent) missing.push('the preserved dissent')
  if (!bar.chosen.chosenCardId || !bar.chosen.because) missing.push('the author\'s choice and reason')
  if (!bar.signature) missing.push('the author\'s signature (draft stays unsigned until the author attests)')
  return { ok: missing.length === 0, missing }
}
