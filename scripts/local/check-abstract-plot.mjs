import assert from 'node:assert/strict'
import {
  scopeAbstractPlot, appendProvisionalRepair, readyForReconciliation,
  reconcileAbstractPlot, cancelAbstractPlot,
} from '../../src/lib/homestead/abstract-plot.ts'

const scope = {
  id: 'repair-one', ownerId: 'owner', sourceBarId: 'original-bar', sourceRevision: 'bar-r1',
  goalId: 'goal', milestoneId: 'milestone', blockerId: 'boss', encounterId: 'fight',
  intendedScene: 'village-homestead-002', targetPlotId: null,
}
const receipt = { key: 'worker-event', actorId: 'worker', kind: 'implementationRepair', evidence: 'check:one', sourceRevision: 'bar-r1' }
const current = { ...scope }
const initial = scopeAbstractPlot(scope, current)
assert.ok(initial)
assert.equal(scopeAbstractPlot({ ...scope, targetPlotId: 'legacy-slot' }, current), null)
for (const field of ['ownerId', 'sourceBarId', 'sourceRevision', 'goalId', 'milestoneId', 'blockerId', 'encounterId', 'intendedScene']) {
  assert.equal(scopeAbstractPlot({ ...scope, [field]: 'foreign' }, current), null)
}
const repairing = appendProvisionalRepair(initial, 0, receipt, 'worker')
assert.ok(repairing)
assert.equal(repairing.scope.targetPlotId, null)
assert.equal(repairing.landing, null)
assert.equal(appendProvisionalRepair(repairing, 1, receipt, 'worker'), repairing)
assert.equal(appendProvisionalRepair(repairing, 1, { ...receipt, evidence: 'changed' }, 'worker'), null)
assert.equal(appendProvisionalRepair(repairing, 0, receipt, 'worker'), null)
assert.equal(appendProvisionalRepair(repairing, 1, { ...receipt, key: 'two' }, 'other'), null)
const pending = readyForReconciliation(repairing, 1, 'build:green')
assert.equal(pending?.state, 'reconciliationPending')
const event = {
  ownerId: 'owner', sourceBarId: 'original-bar', sourceRevision: 'bar-r1',
  goalId: 'goal', milestoneId: 'milestone', scene: 'village-homestead-002',
  instanceId: 'instance', plotId: 'canonical-bed', plantingEventId: 'seed-landed',
  sceneRevision: 'scene-r2', signedInActorId: 'owner', landed: true, committed: true, reloaded: true,
}
for (const invalid of [
  { ...event, scene: 'deprecated-between' }, { ...event, plotId: '' },
  { ...event, milestoneId: 'other' }, { ...event, sourceBarId: 'shadow-seed' },
  { ...event, committed: false }, { ...event, reloaded: false },
  { ...event, signedInActorId: 'other' },
]) assert.equal(reconcileAbstractPlot(pending, 2, invalid, 'owner'), null)
assert.equal(reconcileAbstractPlot(pending, 2, event, 'worker'), null)
const bound = reconcileAbstractPlot(pending, 2, event, 'owner')
assert.equal(bound?.state, 'physicalBound')
assert.equal(bound?.landing?.plotId, 'canonical-bed')
assert.equal(cancelAbstractPlot(bound, 3, 'owner'), null)
assert.equal(cancelAbstractPlot(pending, 2, 'owner')?.state, 'cancelled')
console.log('Abstract repair boundary passed')
