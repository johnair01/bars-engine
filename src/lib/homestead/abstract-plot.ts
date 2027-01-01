/**
 * A bounded repair workspace while the canonical Homestead is inaccessible.
 * This document is not soil. Its store has no farm, BAR, or milestone writer.
 */
export type AbstractPlotState = 'scoped' | 'repairing' | 'candidateReady' | 'reconciliationPending' | 'physicalBound' | 'cancelled'
export type AbstractPlotScope = Readonly<{
  id: string
  ownerId: string
  sourceBarId: string
  sourceRevision: string
  goalId: string
  milestoneId: string
  blockerId: string
  encounterId: string
  intendedScene: string
  targetPlotId: null
}>
export type ProvisionalReceipt = Readonly<{
  key: string
  actorId: string
  kind: 'investigation' | 'capabilityPractice' | 'implementationRepair'
  evidence: string
  sourceRevision: string
}>
export type LandingReadback = Readonly<{
  ownerId: string
  sourceBarId: string
  sourceRevision: string
  goalId: string
  milestoneId: string
  scene: string
  instanceId: string
  plotId: string
  plantingEventId: string
  sceneRevision: string
  signedInActorId: string
  landed: true
  committed: true
  reloaded: true
}>
export type AbstractPlot = Readonly<{
  scope: AbstractPlotScope
  state: AbstractPlotState
  revision: number
  receipts: readonly ProvisionalReceipt[]
  landing: LandingReadback | null
}>
export type CurrentSource = Readonly<Pick<AbstractPlotScope,
  'ownerId' | 'sourceBarId' | 'sourceRevision' | 'goalId' | 'milestoneId' | 'blockerId' | 'encounterId' | 'intendedScene'>>

const present = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const validScope = (s: AbstractPlotScope) =>
  [s.id, s.ownerId, s.sourceBarId, s.sourceRevision, s.goalId, s.milestoneId,
    s.blockerId, s.encounterId, s.intendedScene].every(present) && s.targetPlotId === null

/** `current` must come from authoritative custody and goal/encounter records. */
export function scopeAbstractPlot(scope: AbstractPlotScope, current: CurrentSource): AbstractPlot | null {
  if (!validScope(scope) || !current ||
      (['ownerId', 'sourceBarId', 'sourceRevision', 'goalId', 'milestoneId',
        'blockerId', 'encounterId', 'intendedScene'] as const).some(k => scope[k] !== current[k])) return null
  return { scope, state: 'scoped', revision: 0, receipts: [], landing: null }
}

/** A caller persists this result with compare-and-swap on `revision` in its separate repair store. */
export function appendProvisionalRepair(
  plot: AbstractPlot, expectedRevision: number, receipt: ProvisionalReceipt, grantedActor: string,
): AbstractPlot | null {
  if (plot.revision !== expectedRevision || !['scoped', 'repairing', 'candidateReady'].includes(plot.state) ||
      !present(receipt.key) || !present(receipt.evidence) || !present(receipt.actorId) ||
      receipt.actorId !== grantedActor || receipt.sourceRevision !== plot.scope.sourceRevision) return null
  const prior = plot.receipts.find(r => r.key === receipt.key)
  if (prior) return JSON.stringify(prior) === JSON.stringify(receipt) ? plot : null
  return { ...plot, state: 'repairing', revision: plot.revision + 1, receipts: [...plot.receipts, receipt] }
}

export function readyForReconciliation(plot: AbstractPlot, expectedRevision: number, evidence: string): AbstractPlot | null {
  if (plot.revision !== expectedRevision || plot.state !== 'repairing' || !plot.receipts.length || !present(evidence)) return null
  return { ...plot, state: 'reconciliationPending', revision: plot.revision + 1 }
}

/** Only accepts a server readback following an independent, authoritative landing commit and reload. */
export function reconcileAbstractPlot(
  plot: AbstractPlot, expectedRevision: number, event: LandingReadback, authenticatedActor: string,
): AbstractPlot | null {
  const s = plot.scope
  if (plot.revision !== expectedRevision || plot.state !== 'reconciliationPending' ||
      !event.committed || !event.landed || !event.reloaded ||
      authenticatedActor !== s.ownerId || event.signedInActorId !== s.ownerId ||
      event.ownerId !== s.ownerId || event.sourceBarId !== s.sourceBarId ||
      event.sourceRevision !== s.sourceRevision || event.goalId !== s.goalId ||
      event.milestoneId !== s.milestoneId || event.scene !== s.intendedScene ||
      ![event.instanceId, event.plotId, event.plantingEventId, event.sceneRevision].every(present)) return null
  return { ...plot, state: 'physicalBound', revision: plot.revision + 1, landing: event }
}

export function cancelAbstractPlot(plot: AbstractPlot, expectedRevision: number, actor: string): AbstractPlot | null {
  if (plot.revision !== expectedRevision || plot.scope.ownerId !== actor || plot.state === 'physicalBound') return null
  return { ...plot, state: 'cancelled', revision: plot.revision + 1 }
}
