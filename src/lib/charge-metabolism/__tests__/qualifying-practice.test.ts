import { describe, it, expect } from 'vitest'
import { chooseMoveAttempt, practiceMoveAttempt, reflectMoveAttempt, completeMoveAttempt } from '../move-attempts'
import type { MoveAttemptDraft, MoveAttemptLifecycleResult } from '../types'
const primitive = 'rhizomia-qualifying-practice-001'
const parent = 'cmxjglzo602qy2oehr3qg6o1p'
const draft: MoveAttemptDraft = {sourceSurface:'allyship_deck',status:'recommended',context:{sourceSurface:'allyship_deck',deckCardId:'GROW-GR-REGENT',questId:parent},vectorStatus:'none',recommendedPrimitiveIds:[primitive]}
function unwrap(r: MoveAttemptLifecycleResult) { if (!r.success) throw new Error(r.reason); return r.attempt }
describe('Qualifying inherited lifecycle', () => {
  it.each(['pass','fail','untested','unclear'])('preserves %s evidence without equating verdict with move completion', verdict => {
    const evidence = JSON.stringify({parent, milestone:'playable integration', expected:'exercise capacity', observation:'recorded observation', verdict, decision:'retain pending evidence'})
    const chosen = unwrap(chooseMoveAttempt(draft,primitive))
    const practiced = unwrap(practiceMoveAttempt(chosen,{artifactText:evidence,outcome:verdict}))
    const reflected = unwrap(reflectMoveAttempt(practiced,'Bounded evidence only'))
    const completed = unwrap(completeMoveAttempt(reflected))
    expect(completed.status).toBe('completed')
    expect(completed.artifactText).toBe(evidence)
    expect(completed.outcome).toBe(verdict)
    expect(completed.context.questId).toBe(parent)
  })
  it('rejects completion before practice',()=>expect(completeMoveAttempt(draft).success).toBe(false))
})
